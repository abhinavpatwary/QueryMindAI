import { GoogleGenAI, Type } from '@google/genai';
import crypto from 'node:crypto';
import { analyzeQuestionAmbiguity, type ClarificationResult } from './analytics.ts';
import {
  inspectSchema,
  recordTelemetryEvent,
  type SampleDbId,
  type TableSchema,
} from './db.ts';
import { retrieveSchemaContext } from './ragSchema.ts';
import { validateAndSanitizeSql } from './sqlValidator.ts';

export type AnalystMode = 'demo' | 'ai';

export interface ConversationContext {
  previousQuestion: string;
  previousSql: string;
}

export interface GenerateSqlParams {
  question: string;
  dbId: SampleDbId;
  mode: AnalystMode;
  conversationContext?: ConversationContext | null;
  skipClarification?: boolean;
  memoryNotes?: string[];
}

export interface GenerateSqlOutput {
  sql: string;
  explanation: string;
  simpleExplanation: string;
  technicalExplanation: string;
  modeUsed: AnalystMode;
  tablesUsed: string[];
  relevantTables: string[];
  joinPaths: string[];
  correctionTrace: string[];
  cacheHit: boolean;
  tokensUsed: number;
  llmLatencyMs: number;
  clarification?: ClarificationResult;
}

export interface ChartConfig {
  type: 'line' | 'bar' | 'pie' | 'histogram' | 'scatter' | 'none';
  xKey: string;
  yKey: string;
  yLabel: string;
  isCurrency: boolean;
}

export class MissingApiKeyError extends Error {
  code: string;
  statusCode: number;

  constructor(message: string) {
    super(message);
    this.name = 'MissingApiKeyError';
    this.code = 'MISSING_API_KEY';
    this.statusCode = 503;
  }
}

export class DemoTemplateError extends Error {
  code: string;
  statusCode: number;

  constructor(message: string) {
    super(message);
    this.name = 'DemoTemplateError';
    this.code = 'DEMO_TEMPLATE_UNMATCHED';
    this.statusCode = 400;
  }
}

interface CachedSqlEntry {
  output: GenerateSqlOutput;
  expiresAt: number;
}

const SQL_CACHE = new Map<string, CachedSqlEntry>();
const CACHE_TTL_MS = 10 * 60 * 1000;

export function clearSqlCache(): number {
  const size = SQL_CACHE.size;
  SQL_CACHE.clear();
  return size;
}

export function getSqlCacheSize(): number {
  return SQL_CACHE.size;
}

export function isGeminiConfigured(): boolean {
  const key = (process.env.GEMINI_API_KEY ?? '').trim();
  if (!key) return false;
  if (key === 'MY_GEMINI_API_KEY' || key.startsWith('YOUR_')) return false;
  return true;
}

function buildCacheKey(
  dbId: SampleDbId,
  mode: AnalystMode,
  question: string,
  schema: TableSchema[],
  prevSql: string,
): string {
  const schemaSig = schema.map((t) => `${t.name}:${t.rowCount}`).join('|');
  const raw = `${dbId}::${mode}::${schemaSig}::${prevSql.trim()}::${question.trim().toLowerCase()}`;
  return crypto.createHash('sha256').update(raw).digest('hex');
}

function extractBoundedLimit(question: string, fallback: number): number {
  const match = question.match(/\btop\s+(\d{1,2})\b/i);
  if (!match) return fallback;
  const n = Number(match[1]);
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(n, 50);
}

function matchFollowUpModification(
  question: string,
  ctx: ConversationContext,
): { sql: string; simpleExplanation: string; technicalExplanation: string } | null {
  const q = question.toLowerCase().trim();
  const prevSql = ctx.previousSql.trim();
  if (!prevSql) return null;

  // Follow-up: filter to a specific category (e.g. "Now show only electronics.")
  const categoryMap: Array<[RegExp, string]> = [
    [/\belectronics\b/, 'Electronics'],
    [/\bhome\b|\bkitchen\b/, 'Home & Kitchen'],
    [/\bapparel\b|\bclothing\b/, 'Apparel'],
    [/\bsports?\b|\boutdoors?\b/, 'Sports & Outdoors'],
    [/\boffice\b|\bbooks?\b/, 'Office & Books'],
  ];
  for (const [re, cat] of categoryMap) {
    if (re.test(q) && /\b(only|filter|just|show)\b/.test(q) && /FROM\s+order_items/i.test(prevSql)) {
      let modified = prevSql.replace(/\bLIMIT\s+\d+\s*$/i, '').trim();
      if (/WHERE\b/i.test(modified)) {
        modified = modified.replace(/WHERE\s+/i, `WHERE p.category = '${cat}' AND `);
      } else {
        modified = `${modified} WHERE p.category = '${cat}'`;
      }
      return {
        sql: `${modified}\nLIMIT 10`,
        simpleExplanation: `Follow-up refinement: Filtered your previous query (${ctx.previousQuestion}) to include only products in the ${cat} category.`,
        technicalExplanation: `Injected a predicate p.category = '${cat}' into the previous joined SQL query while preserving its grouping and ranking logic.`,
      };
    }
  }

  // Follow-up: compare with last year (YoY)
  if (/\b(compare|last year|2024|previous year|yoy)\b/.test(q)) {
    if (/products?/i.test(ctx.previousQuestion) || /products?/i.test(prevSql)) {
      return {
        sql: `SELECT
  p.name AS product_name,
  p.category AS category,
  ROUND(SUM(CASE WHEN strftime('%Y', o.order_date) = '2024' THEN oi.line_total ELSE 0 END), 2) AS revenue_2024,
  ROUND(SUM(CASE WHEN strftime('%Y', o.order_date) = '2025' THEN oi.line_total ELSE 0 END), 2) AS revenue_2025,
  ROUND(SUM(CASE WHEN strftime('%Y', o.order_date) = '2025' THEN oi.line_total ELSE 0 END) - SUM(CASE WHEN strftime('%Y', o.order_date) = '2024' THEN oi.line_total ELSE 0 END), 2) AS yoy_change
FROM order_items oi
JOIN orders o ON o.id = oi.order_id
JOIN products p ON p.id = oi.product_id
WHERE o.status != 'cancelled'
GROUP BY p.id, p.name, p.category
ORDER BY revenue_2025 DESC
LIMIT 10`,
        simpleExplanation: 'Follow-up comparison: Extended your product analysis to compare 2024 revenue side-by-side with 2025 revenue.',
        technicalExplanation: 'Uses conditional aggregation (CASE WHEN strftime(\'%Y\', o.order_date) = \'2024\' / \'2025\') across joined order_items, orders, and products tables.',
      };
    }
  }

  // Follow-up: filter to a region or VIP segment
  if (/\bvip\b/i.test(q) && /\borders\b/i.test(prevSql) && /\bcustomers\b/i.test(prevSql)) {
    let modified = prevSql.replace(/\bLIMIT\s+\d+\s*$/i, '').trim();
    modified = modified.replace(/WHERE\s+/i, "WHERE c.segment = 'VIP' AND ");
    return {
      sql: `${modified}\nLIMIT 15`,
      simpleExplanation: 'Follow-up refinement: Restricted the previous customer query to VIP segment accounts only.',
      technicalExplanation: "Prepended c.segment = 'VIP' to the existing WHERE clause on the previous SQL query.",
    };
  }

  return null;
}

export function matchDemoTemplate(
  question: string,
  conversationContext?: ConversationContext | null,
): { sql: string; simpleExplanation: string; technicalExplanation: string } {
  if (conversationContext?.previousSql) {
    const followUp = matchFollowUpModification(question, conversationContext);
    if (followUp) return followUp;
  }

  const q = question.toLowerCase().trim();

  // 1. Declining products / declining sales
  if (
    /\b(declin(e|ing)|drop(ping|ped)?|decreas(e|ing)|downward|lost)\b/.test(q) &&
    /\b(product(s)?|item(s)?|sales|revenue)\b/.test(q)
  ) {
    return {
      sql: `WITH yearly_product_sales AS (
  SELECT
    p.id,
    p.name AS product_name,
    p.category AS category,
    ROUND(SUM(CASE WHEN strftime('%Y', o.order_date) = '2024' THEN oi.line_total ELSE 0 END), 2) AS revenue_2024,
    ROUND(SUM(CASE WHEN strftime('%Y', o.order_date) = '2025' THEN oi.line_total ELSE 0 END), 2) AS revenue_2025
  FROM order_items oi
  JOIN orders o ON o.id = oi.order_id
  JOIN products p ON p.id = oi.product_id
  WHERE o.status != 'cancelled'
  GROUP BY p.id, p.name, p.category
)
SELECT
  product_name,
  category,
  revenue_2024,
  revenue_2025,
  ROUND(revenue_2025 - revenue_2024, 2) AS revenue_change,
  ROUND(((revenue_2025 - revenue_2024) / NULLIF(revenue_2024, 0)) * 100, 1) AS change_pct
FROM yearly_product_sales
WHERE revenue_2024 > 0 AND revenue_2025 < revenue_2024
ORDER BY revenue_change ASC
LIMIT 12`,
      simpleExplanation: 'Compares each product’s 2024 sales against its 2025 sales and highlights products whose revenue decreased.',
      technicalExplanation: 'Uses a CTE (yearly_product_sales) with conditional SUM aggregation over 2024 and 2025 joined across order_items, orders, and products, filtering where 2025 revenue fell below 2024.',
    };
  }

  // 2. Year-over-Year comparison ("Compare this year's revenue with last year's revenue")
  if (
    (/\bcompare\b|\byoy\b|\bvs\b|\bversus\b|\byear over year\b|\bannual\b/.test(q) && /\b(year|2024|2025|last year|this year|annual|yoy)\b/.test(q)) ||
    /\blast year\b/.test(q) ||
    (/\b2024\b/.test(q) && /\b2025\b/.test(q))
  ) {
    return {
      sql: `SELECT
  strftime('%Y', order_date) AS sales_year,
  COUNT(*) AS total_orders,
  COUNT(DISTINCT customer_id) AS active_customers,
  ROUND(SUM(total_amount), 2) AS total_revenue,
  ROUND(AVG(total_amount), 2) AS avg_order_value
FROM orders
WHERE status != 'cancelled'
  AND strftime('%Y', order_date) IN ('2024', '2025')
GROUP BY strftime('%Y', order_date)
ORDER BY sales_year ASC
LIMIT 5`,
      simpleExplanation: 'Compares total orders, active customers, revenue, and average order value between 2024 and 2025.',
      technicalExplanation: 'Groups non-cancelled records in orders by year via strftime(\'%Y\', order_date) and computes COUNT, COUNT(DISTINCT), SUM, and AVG.',
    };
  }

  // 3. Revenue by product category (checked BEFORE generic product ranking)
  if (/\bcategor(y|ies)\b/.test(q)) {
    return {
      sql: `SELECT
  p.category AS category,
  COUNT(DISTINCT oi.order_id) AS orders_with_category,
  SUM(oi.quantity) AS units_sold,
  ROUND(SUM(oi.line_total), 2) AS total_revenue
FROM order_items oi
JOIN orders o ON o.id = oi.order_id
JOIN products p ON p.id = oi.product_id
WHERE o.status != 'cancelled'
GROUP BY p.category
ORDER BY total_revenue DESC
LIMIT 20`,
      simpleExplanation: 'Grouped every purchased item into its product category to show total revenue, units sold, and order reach.',
      technicalExplanation: 'Joins order_items, orders, and products; excludes cancelled orders; groups by p.category; and computes COUNT(DISTINCT order_id), SUM(quantity), and ROUND(SUM(line_total), 2).',
    };
  }

  // 4. Customer segments (checked BEFORE top customers)
  if (/\bsegment(s)?\b/.test(q)) {
    return {
      sql: `SELECT
  c.segment AS segment,
  COUNT(DISTINCT c.id) AS customer_count,
  COUNT(o.id) AS total_orders,
  ROUND(SUM(o.total_amount), 2) AS total_revenue,
  ROUND(AVG(o.total_amount), 2) AS avg_order_value
FROM customers c
JOIN orders o ON o.customer_id = c.id
WHERE o.status != 'cancelled'
GROUP BY c.segment
ORDER BY total_revenue DESC
LIMIT 10`,
      simpleExplanation: 'Groups customers into segments (such as VIP and Enterprise) to compare customer count, orders, and total revenue.',
      technicalExplanation: 'Joins customers and orders on customer_id, filters active orders, groups by c.segment, and computes distinct buyers plus revenue aggregates.',
    };
  }

  // 5. Top N products by revenue / units / best-selling products
  if (
    (/\bproduct(s)?\b/.test(q) || /\bsku\b/.test(q) || /\bbest[- ]?selling\b/.test(q)) &&
    (/\btop\b|\bbest\b|\bhighest\b|\bleading\b|\bmost\b/.test(q))
  ) {
    const limit = extractBoundedLimit(q, 5);
    const sortByUnits = /\bunit(s)?\b|\bquantity\b|\bvolume\b/.test(q) && !/\brevenue\b|\bsales\b/.test(q);
    return {
      sql: `SELECT
  p.name AS product_name,
  p.category AS category,
  SUM(oi.quantity) AS units_sold,
  ROUND(SUM(oi.line_total), 2) AS total_revenue
FROM order_items oi
JOIN orders o ON o.id = oi.order_id
JOIN products p ON p.id = oi.product_id
WHERE o.status != 'cancelled'
GROUP BY p.id, p.name, p.category
ORDER BY ${sortByUnits ? 'units_sold' : 'total_revenue'} DESC
LIMIT ${limit}`,
      simpleExplanation: `Combined product catalog and order line-items, excluded cancelled transactions, and ranked the top ${limit} products from highest to lowest ${sortByUnits ? 'units sold' : 'revenue'}.`,
      technicalExplanation: `Joins order_items, orders, and products with WHERE o.status != 'cancelled', groups by product ID/name/category, aggregates SUM(quantity) and SUM(line_total), and orders descending with LIMIT ${limit}.`,
    };
  }

  // 6. Monthly sales / revenue for 2025 or general monthly trend
  if (/\bmonth(ly)?\b|\btrend\b|\bover time\b|\b2025\b/.test(q)) {
    const filter2025 = /\b2025\b/.test(q) || !/\b2024\b|\ball\b/.test(q);
    return {
      sql: `SELECT
  strftime('%Y-%m', order_date) AS month,
  COUNT(*) AS order_count,
  ROUND(SUM(total_amount), 2) AS monthly_revenue,
  ROUND(AVG(total_amount), 2) AS avg_order_value
FROM orders
WHERE status != 'cancelled'${filter2025 ? "\n  AND strftime('%Y', order_date) = '2025'" : ''}
GROUP BY strftime('%Y-%m', order_date)
ORDER BY month ASC
LIMIT 24`,
      simpleExplanation: `Grouped ${filter2025 ? '2025 ' : ''}sales orders by calendar month to show how order volume, revenue, and average order size changed over time.`,
      technicalExplanation: `Extracts YYYY-MM using strftime('%Y-%m', order_date) on non-cancelled orders${filter2025 ? " filtered to year '2025'" : ''}, computing COUNT(*), SUM(total_amount), and AVG(total_amount) ordered chronologically.`,
    };
  }

  // 7. Quarterly revenue breakdown
  if (/\bquarter(ly)?\b|\bq[1-4]\b/.test(q)) {
    return {
      sql: `SELECT
  strftime('%Y', order_date) || '-Q' || (((CAST(strftime('%m', order_date) AS INTEGER) - 1) / 3) + 1) AS quarter,
  COUNT(*) AS order_count,
  ROUND(SUM(total_amount), 2) AS total_revenue,
  ROUND(AVG(total_amount), 2) AS avg_order_value
FROM orders
WHERE status != 'cancelled'
GROUP BY quarter
ORDER BY quarter ASC
LIMIT 12`,
      simpleExplanation: 'Groups orders into calendar quarters and calculates order counts, total revenue, and average order value per quarter.',
      technicalExplanation: 'Derives YYYY-QN quarter labels from order_date using strftime and integer division, then aggregates order counts and monetary totals.',
    };
  }

  // 8. Region revenue ("Which region has the highest sales?" / "Which region generated the highest revenue?")
  if (/\bregion(s|al)?\b|\bterritory\b|\bgeograph/.test(q)) {
    return {
      sql: `SELECT
  r.name AS region,
  r.manager AS regional_manager,
  COUNT(o.id) AS total_orders,
  ROUND(SUM(o.total_amount), 2) AS total_revenue,
  ROUND(AVG(o.total_amount), 2) AS avg_order_value
FROM orders o
JOIN regions r ON r.id = o.region_id
WHERE o.status != 'cancelled'
GROUP BY r.id, r.name, r.manager
ORDER BY total_revenue DESC
LIMIT 10`,
      simpleExplanation: 'Matched every non-cancelled order to its geographic region and ranked regions from highest to lowest total sales.',
      technicalExplanation: 'Inner-joins orders and regions on region_id, filters out cancelled orders, groups by region attributes, and sorts descending by SUM(o.total_amount).',
    };
  }

  // 9. Most valuable / top N customers
  if (/\bcustomer(s)?\b/.test(q) && /\b(top|best|highest|valuable|spend|vip|revenue|loyal)\b/.test(q)) {
    const limit = extractBoundedLimit(q, 10);
    return {
      sql: `SELECT
  c.name AS customer_name,
  c.segment AS segment,
  c.city AS city,
  r.name AS region,
  COUNT(o.id) AS order_count,
  ROUND(SUM(o.total_amount), 2) AS total_spent
FROM orders o
JOIN customers c ON c.id = o.customer_id
JOIN regions r ON r.id = c.region_id
WHERE o.status != 'cancelled'
GROUP BY c.id, c.name, c.segment, c.city, r.name
ORDER BY total_spent DESC
LIMIT ${limit}`,
      simpleExplanation: `Calculated cumulative spending for every customer across non-cancelled orders and listed the top ${limit} highest-value buyers.`,
      technicalExplanation: `Joins orders, customers, and regions; excludes cancelled orders; aggregates order count and total_spent per customer; and limits to the top ${limit}.`,
    };
  }

  // 9. Payments breakdown
  if (/\bpayment(s)?\b|\bmethod\b|\bpaypal\b|\bcard\b|\brefund/.test(q)) {
    return {
      sql: `SELECT
  method AS payment_method,
  status AS payment_status,
  COUNT(*) AS transaction_count,
  ROUND(SUM(amount), 2) AS total_amount
FROM payments
GROUP BY method, status
ORDER BY total_amount DESC
LIMIT 20`,
      simpleExplanation: 'Summarizes payment transaction counts and dollar totals grouped by payment method and settlement status.',
      technicalExplanation: 'Queries the payments table directly, grouping by method and status with COUNT(*) and ROUND(SUM(amount), 2) sorted descending.',
    };
  }

  // 10. Customer segments
  if (/\bsegment(s)?\b/.test(q)) {
    return {
      sql: `SELECT
  c.segment AS segment,
  COUNT(DISTINCT c.id) AS customer_count,
  COUNT(o.id) AS total_orders,
  ROUND(SUM(o.total_amount), 2) AS total_revenue,
  ROUND(AVG(o.total_amount), 2) AS avg_order_value
FROM customers c
JOIN orders o ON o.customer_id = c.id
WHERE o.status != 'cancelled'
GROUP BY c.segment
ORDER BY total_revenue DESC
LIMIT 10`,
      simpleExplanation: 'Groups customers into segments (such as VIP and Enterprise) to compare customer count, orders, and total revenue.',
      technicalExplanation: 'Joins customers and orders on customer_id, filters active orders, groups by c.segment, and computes distinct buyers plus revenue aggregates.',
    };
  }

  // 11. Order status
  if (/\bstatus\b|\breturn(ed|s)?\b|\bcancel(led|ed)?\b|\bfulfill/.test(q)) {
    return {
      sql: `SELECT
  status,
  COUNT(*) AS order_count,
  ROUND(SUM(total_amount), 2) AS gross_amount,
  ROUND(AVG(total_amount), 2) AS avg_order_value
FROM orders
GROUP BY status
ORDER BY order_count DESC
LIMIT 10`,
      simpleExplanation: 'Counts how many orders fall into each fulfillment status (completed, shipped, processing, returned, or cancelled).',
      technicalExplanation: 'Aggregates the orders table by status column without exclusions, computing order counts, gross dollar volume, and mean order value.',
    };
  }

  // 12. Top cities
  if (/\bcit(y|ies)\b/.test(q)) {
    const limit = extractBoundedLimit(q, 10);
    return {
      sql: `SELECT
  c.city AS city,
  r.name AS region,
  COUNT(o.id) AS total_orders,
  ROUND(SUM(o.total_amount), 2) AS total_revenue
FROM orders o
JOIN customers c ON c.id = o.customer_id
JOIN regions r ON r.id = c.region_id
WHERE o.status != 'cancelled'
GROUP BY c.city, r.name
ORDER BY total_revenue DESC
LIMIT ${limit}`,
      simpleExplanation: `Ranks the top ${limit} cities by total sales revenue and order volume.`,
      technicalExplanation: `Joins orders, customers, and regions; groups by city and region name; and returns the top ${limit} ranked by SUM(o.total_amount).`,
    };
  }

  // 13. Inventory / margin / stock / products list
  if (/\bstock\b|\binventory\b|\blow\b|\bmargin\b|\bprofit\b|\bproduct(s)?\b/.test(q)) {
    const byMargin = /\bmargin\b|\bprofit\b/.test(q);
    return {
      sql: byMargin
        ? `SELECT
  sku,
  name AS product_name,
  category,
  unit_price,
  unit_cost,
  ROUND(((unit_price - unit_cost) / unit_price) * 100, 1) AS margin_pct
FROM products
ORDER BY margin_pct ASC
LIMIT 20`
        : `SELECT
  sku,
  name AS product_name,
  category,
  unit_price,
  unit_cost,
  stock_qty
FROM products
ORDER BY stock_qty ASC
LIMIT 20`,
      simpleExplanation: byMargin
        ? 'Calculates profit margin percentage for every product and sorts from lowest to highest margin.'
        : 'Lists products ordered from lowest to highest remaining stock quantity.',
      technicalExplanation: byMargin
        ? 'Computes ((unit_price - unit_cost) / unit_price) * 100 across the products table sorted ascending.'
        : 'Queries the products catalog sorted ascending by stock_qty with LIMIT 20.',
    };
  }

  // 14. Overall summary / KPIs
  if (/\btotal\b|\bsummary\b|\boverview\b|\baverage\b|\baov\b|\brevenue\b|\bsales\b|\borders?\b/.test(q)) {
    return {
      sql: `SELECT
  COUNT(*) AS total_orders,
  COUNT(DISTINCT customer_id) AS active_customers,
  ROUND(SUM(total_amount), 2) AS total_revenue,
  ROUND(AVG(total_amount), 2) AS average_order_value
FROM orders
WHERE status != 'cancelled'
LIMIT 1`,
      simpleExplanation: 'Computes overall total orders, active buyers, cumulative revenue, and average order value across non-cancelled transactions.',
      technicalExplanation: 'Executes a single-row aggregation over orders excluding cancelled rows.',
    };
  }

  throw new DemoTemplateError(
    'Demo Mode could not match that question to a built-in SQL template. Try one of the sample questions (top products, monthly revenue, regions, categories, valuable customers, declining products, YoY comparison, payments, or inventory), or switch to AI Mode with GEMINI_API_KEY configured.',
  );
}

async function generateWithGemini(
  question: string,
  schemaContextPrompt: string,
  conversationContext?: ConversationContext | null,
  memoryNotes?: string[],
): Promise<{
  sql: string;
  simpleExplanation: string;
  technicalExplanation: string;
  correctionTrace: string[];
  tokensUsed: number;
  llmLatencyMs: number;
}> {
  const apiKey = (process.env.GEMINI_API_KEY ?? '').trim();
  if (!isGeminiConfigured()) {
    throw new MissingApiKeyError(
      'GEMINI_API_KEY is not configured. Add GEMINI_API_KEY in AI Studio Settings > Secrets to use AI Mode, or switch to Demo Mode.',
    );
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const systemInstruction = [
    'You are QueryCart AI, a precision SQLite Text-to-SQL engineer.',
    'Generate a SINGLE read-only SQLite SELECT query (or WITH ... SELECT CTE) answering the user business question.',
    'Rules:',
    '1. Use ONLY tables and columns from the provided SQLite schema context.',
    '2. NEVER generate INSERT, UPDATE, DELETE, DROP, ALTER, CREATE, PRAGMA, ATTACH, or sqlite_master queries.',
    '3. Exclude cancelled orders (status != \'cancelled\') for revenue/sales queries unless specifically asked about cancellations.',
    '4. Support joins, CTEs, window functions (SQLite 3.25+), and strftime(\'%Y-%m\', order_date) date grouping.',
    '5. Round monetary values with ROUND(..., 2) and keep LIMIT <= 100.',
    '6. Return JSON with fields: "sql", "simpleExplanation" (non-technical 1 sentence), and "technicalExplanation" (accurate 1 sentence SQL breakdown).',
  ].join('\n');

  const callModel = async (promptText: string) => {
    const started = performance.now();
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: promptText,
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            sql: { type: Type.STRING, description: 'Valid read-only SQLite SELECT query.' },
            simpleExplanation: {
              type: Type.STRING,
              description: 'Plain-English 1-sentence explanation for non-technical stakeholders.',
            },
            technicalExplanation: {
              type: Type.STRING,
              description: 'Technical 1-sentence SQL logic explanation.',
            },
          },
          required: ['sql', 'simpleExplanation', 'technicalExplanation'],
        },
      },
    });
    const latencyMs = Math.round(performance.now() - started);
    const usage = response.usageMetadata;
    const tokens = Number(usage?.totalTokenCount ?? 0);

    const rawText = (response.text ?? '').trim();
    if (!rawText) {
      throw new Error('Gemini returned an empty response.');
    }
    const parsed = JSON.parse(rawText) as {
      sql?: string;
      simpleExplanation?: string;
      technicalExplanation?: string;
    };
    if (!parsed.sql || typeof parsed.sql !== 'string') {
      throw new Error('Gemini response did not include a SQL query.');
    }
    return {
      sql: parsed.sql,
      simpleExplanation: parsed.simpleExplanation?.trim() || 'Generated query results from your database.',
      technicalExplanation: parsed.technicalExplanation?.trim() || 'Generated read-only SQLite SELECT query.',
      tokensUsed: tokens,
      llmLatencyMs: latencyMs,
    };
  };

  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  const callModelWithRetry = async (promptText: string) => {
    const delays = [0, 600, 1400];
    let lastErr: unknown;
    for (let i = 0; i < delays.length; i++) {
      if (delays[i]! > 0) await sleep(delays[i]!);
      try {
        return await callModel(promptText);
      } catch (err) {
        lastErr = err;
        const msg = err instanceof Error ? err.message : String(err);
        if (!/503|UNAVAILABLE|high demand|temporarily/i.test(msg) || i === delays.length - 1) {
          throw err;
        }
      }
    }
    throw lastErr;
  };

  const contextBlock = conversationContext?.previousSql
    ? `\nPrevious Question: ${conversationContext.previousQuestion}\nPrevious SQL:\n${conversationContext.previousSql}\n(If the new question is a follow-up, adapt this SQL cleanly.)\n`
    : '';
  const memoryBlock =
    memoryNotes && memoryNotes.length > 0
      ? `\nWorkspace Business Definitions:\n- ${memoryNotes.join('\n- ')}\n`
      : '';

  const basePrompt = `Relevant SQLite Schema Context:\n${schemaContextPrompt}${memoryBlock}${contextBlock}\nUser Question: ${question}`;
  const trace = ['Schema context retrieved'];
  let totalTokens = 0;
  let totalLatency = 0;

  let current = await callModelWithRetry(basePrompt);
  totalTokens += current.tokensUsed;
  totalLatency += current.llmLatencyMs;
  trace.push('SQL generated');

  // Self-correction loop (max 2 retries)
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      validateAndSanitizeSql(current.sql);
      trace.push('Validation passed');
      return {
        sql: current.sql,
        simpleExplanation: current.simpleExplanation,
        technicalExplanation: current.technicalExplanation,
        correctionTrace: trace,
        tokensUsed: totalTokens,
        llmLatencyMs: totalLatency,
      };
    } catch (validationErr) {
      const errMsg = validationErr instanceof Error ? validationErr.message : String(validationErr);
      trace.push(`Validation failed (attempt ${attempt}): ${errMsg}`);
      if (attempt === 2) {
        throw validationErr;
      }
      const fixPrompt = `${basePrompt}\n\nYour generated SQL failed validation with error: ${errMsg}\nFailed SQL:\n${current.sql}\n\nGenerate a corrected read-only SQLite SELECT query using ONLY the provided schema tables and columns.`;
      current = await callModelWithRetry(fixPrompt);
      totalTokens += current.tokensUsed;
      totalLatency += current.llmLatencyMs;
      trace.push('Corrected query generated');
    }
  }

  return {
    sql: current.sql,
    simpleExplanation: current.simpleExplanation,
    technicalExplanation: current.technicalExplanation,
    correctionTrace: trace,
    tokensUsed: totalTokens,
    llmLatencyMs: totalLatency,
  };
}

export async function generateSqlForQuestion(params: GenerateSqlParams): Promise<GenerateSqlOutput> {
  const cleanQuestion = params.question.trim();
  if (!cleanQuestion) {
    throw new Error('Please enter a business question before generating SQL.');
  }
  if (cleanQuestion.length > 1000) {
    throw new Error('Question must be 1,000 characters or fewer.');
  }

  const schema = inspectSchema(params.dbId);
  const rag = retrieveSchemaContext(cleanQuestion, schema);

  // Check Query Assistant ambiguity unless user explicitly confirmed or used follow-up context
  if (!params.skipClarification && !params.conversationContext?.previousSql) {
    const clarification = analyzeQuestionAmbiguity(cleanQuestion);
    if (clarification.needsClarification) {
      return {
        sql: '',
        explanation: clarification.message,
        simpleExplanation: '',
        technicalExplanation: '',
        modeUsed: params.mode,
        tablesUsed: [],
        relevantTables: rag.relevantTables,
        joinPaths: rag.joinPaths,
        correctionTrace: ['Ambiguity detected -> Clarification requested'],
        cacheHit: false,
        tokensUsed: 0,
        llmLatencyMs: 0,
        clarification,
      };
    }
  }

  const prevSql = params.conversationContext?.previousSql ?? '';
  const cacheKey = buildCacheKey(params.dbId, params.mode, cleanQuestion, schema, prevSql);
  const cached = SQL_CACHE.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    recordTelemetryEvent({
      eventType: 'sql_gen',
      latencyMs: 1,
      tokensUsed: 0,
      cacheHit: true,
      success: true,
    });
    return {
      ...cached.output,
      cacheHit: true,
      correctionTrace: [...cached.output.correctionTrace, 'Served from schema-scoped cache'],
    };
  }

  const startMs = performance.now();
  let output: GenerateSqlOutput;

  if (params.mode === 'ai') {
    const aiResult = await generateWithGemini(
      cleanQuestion,
      rag.contextPrompt,
      params.conversationContext,
      params.memoryNotes,
    );
    const validated = validateAndSanitizeSql(aiResult.sql);
    output = {
      sql: validated.safeSql,
      explanation: aiResult.technicalExplanation,
      simpleExplanation: aiResult.simpleExplanation,
      technicalExplanation: aiResult.technicalExplanation,
      modeUsed: 'ai',
      tablesUsed: validated.tablesUsed,
      relevantTables: rag.relevantTables,
      joinPaths: rag.joinPaths,
      correctionTrace: aiResult.correctionTrace,
      cacheHit: false,
      tokensUsed: aiResult.tokensUsed,
      llmLatencyMs: aiResult.llmLatencyMs,
    };
  } else {
    const demoResult = matchDemoTemplate(cleanQuestion, params.conversationContext);
    const validated = validateAndSanitizeSql(demoResult.sql);
    const latency = Math.round(performance.now() - startMs);
    output = {
      sql: validated.safeSql,
      explanation: demoResult.technicalExplanation,
      simpleExplanation: demoResult.simpleExplanation,
      technicalExplanation: demoResult.technicalExplanation,
      modeUsed: 'demo',
      tablesUsed: validated.tablesUsed,
      relevantTables: rag.relevantTables,
      joinPaths: rag.joinPaths,
      correctionTrace: [
        'Schema context retrieved',
        'Demo template SQL generated',
        'Validation passed',
      ],
      cacheHit: false,
      tokensUsed: 0,
      llmLatencyMs: latency,
    };
  }

  SQL_CACHE.set(cacheKey, {
    output,
    expiresAt: Date.now() + CACHE_TTL_MS,
  });

  recordTelemetryEvent({
    eventType: 'sql_gen',
    latencyMs: output.llmLatencyMs,
    tokensUsed: output.tokensUsed,
    cacheHit: false,
    success: true,
  });

  return output;
}

export async function attemptSqlSelfCorrection(params: {
  question: string;
  failedSql: string;
  errorMessage: string;
  dbId: SampleDbId;
}): Promise<{ sql: string; explanation: string } | null> {
  if (!isGeminiConfigured()) return null;

  const schema = inspectSchema(params.dbId);
  const rag = retrieveSchemaContext(params.question, schema);
  const ai = new GoogleGenAI({
    apiKey: (process.env.GEMINI_API_KEY ?? '').trim(),
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const prompt = [
    `Relevant Schema:\n${rag.contextPrompt}`,
    `User Question: ${params.question}`,
    `Failed SQLite SQL:\n${params.failedSql}`,
    `Error encountered: ${params.errorMessage}`,
    'Return JSON with corrected read-only SQLite SELECT "sql" and "explanation".',
  ].join('\n\n');

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: prompt,
    config: {
      systemInstruction:
        'Fix the broken SQLite SELECT query using ONLY the provided schema. Never use non-SELECT statements.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          sql: { type: Type.STRING },
          explanation: { type: Type.STRING },
        },
        required: ['sql', 'explanation'],
      },
    },
  });

  const raw = (response.text ?? '').trim();
  if (!raw) return null;
  const parsed = JSON.parse(raw) as { sql?: string; explanation?: string };
  if (!parsed.sql) return null;
  const validated = validateAndSanitizeSql(parsed.sql);
  return {
    sql: validated.safeSql,
    explanation: parsed.explanation?.trim() || 'Corrected SQL query.',
  };
}

export function inferChartConfig(columns: string[], rows: Array<Record<string, unknown>>): ChartConfig {
  if (columns.length < 2 || rows.length < 2 || rows.length > 50) {
    return { type: 'none', xKey: '', yKey: '', yLabel: '', isCurrency: false };
  }

  const sampleRow = rows[0]!;
  const xKey =
    columns.find((c) => typeof sampleRow[c] === 'string' && !/sku|email/i.test(c)) ?? columns[0]!;

  const numericCols = columns.filter((c) => c !== xKey && typeof sampleRow[c] === 'number');
  if (numericCols.length === 0) {
    return { type: 'none', xKey: '', yKey: '', yLabel: '', isCurrency: false };
  }

  const preferredY =
    numericCols.find((c) => /revenue_2025|revenue|sales|spent|amount|gross|total_revenue|change/i.test(c)) ??
    numericCols.find((c) => /count|orders|units|qty/i.test(c)) ??
    numericCols[0]!;

  const isTimeSeries = /month|date|quarter|week|year/i.test(xKey);
  const isCurrency =
    /revenue|sales|spent|amount|price|cost|aov|value|gross|change/i.test(preferredY) &&
    !/pct|percent|count|orders|units|qty/i.test(preferredY);

  return {
    type: isTimeSeries ? 'line' : 'bar',
    xKey,
    yKey: preferredY,
    yLabel: preferredY.replace(/_/g, ' '),
    isCurrency,
  };
}

export function buildFactualInsight(
  _question: string,
  columns: string[],
  rows: Array<Record<string, unknown>>,
): string {
  if (rows.length === 0) {
    return 'Query executed successfully and returned 0 matching rows.';
  }

  const first = rows[0]!;
  if (rows.length === 1) {
    const parts = columns.slice(0, 4).map((col) => {
      const val = first[col];
      const label = col.replace(/_/g, ' ');
      if (typeof val === 'number' && /revenue|sales|amount|value|spent|price|gross/i.test(col)) {
        return `${label}: $${val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
      }
      return `${label}: ${String(val ?? '')}`;
    });
    return parts.join(' · ');
  }

  const chart = inferChartConfig(columns, rows);
  if (chart.type !== 'none') {
    const topLabel = String(first[chart.xKey] ?? '');
    const topVal = first[chart.yKey];
    const formattedTop =
      typeof topVal === 'number'
        ? chart.isCurrency
          ? `$${topVal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
          : topVal.toLocaleString('en-US')
        : String(topVal ?? '');
    return `Returned ${rows.length} rows. First entry: ${topLabel} (${formattedTop} ${chart.yLabel}).`;
  }

  return `Returned ${rows.length} rows across ${columns.length} columns.`;
}
