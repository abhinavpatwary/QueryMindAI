import { inspectSchema, openReadOnlyDb, type SampleDbId } from './db.ts';
import { retrieveSchemaContext } from './ragSchema.ts';
import { generateSqlForQuestion, matchDemoTemplate, type AnalystMode } from './sqlGenerator.ts';
import { validateAndSanitizeSql } from './sqlValidator.ts';

export interface BenchmarkQuestion {
  id: number;
  category:
    | 'Products & Categories'
    | 'Time-Series & YoY'
    | 'Regions & Geography'
    | 'Customers & Segments'
    | 'Payments & Status'
    | 'CTEs & Margins';
  question: string;
  expectedTables: string[];
  referenceSql: string;
}

export interface BenchmarkItemResult {
  id: number;
  category: string;
  question: string;
  generatedSql: string;
  expectedTables: string[];
  linkedTables: string[];
  schemaLinked: boolean;
  executedOk: boolean;
  executionMatch: boolean;
  selfCorrected: boolean;
  latencyMs: number;
  tokensUsed: number;
  rowCount: number;
  error?: string;
}

export interface BenchmarkSummaryReport {
  dbId: SampleDbId;
  mode: AnalystMode;
  totalQuestions: number;
  executionAccuracyPct: number;
  querySuccessRatePct: number;
  schemaLinkingAccuracyPct: number;
  selfCorrectionRatePct: number;
  avgLatencyMs: number;
  totalTokensUsed: number;
  estimatedCostUsd: number;
  categoryBreakdown: Array<{
    category: string;
    total: number;
    passed: number;
    accuracyPct: number;
    avgLatencyMs: number;
  }>;
  items: BenchmarkItemResult[];
}

function buildBenchmarkDataset(): BenchmarkQuestion[] {
  const dataset: BenchmarkQuestion[] = [];
  let nextId = 1;

  const push = (
    category: BenchmarkQuestion['category'],
    question: string,
    expectedTables: string[],
    referenceSql: string,
  ) => {
    dataset.push({ id: nextId++, category, question, expectedTables, referenceSql });
  };

  // 1. Products & Categories (20 questions)
  for (const n of [3, 5, 8, 10, 12]) {
    push(
      'Products & Categories',
      `What are the top ${n} products by revenue?`,
      ['order_items', 'orders', 'products'],
      `SELECT p.name AS product_name, p.category AS category, SUM(oi.quantity) AS units_sold, ROUND(SUM(oi.line_total), 2) AS total_revenue FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN products p ON p.id = oi.product_id WHERE o.status != 'cancelled' GROUP BY p.id, p.name, p.category ORDER BY total_revenue DESC LIMIT ${n}`,
    );
    push(
      'Products & Categories',
      `Show the top ${n} best-selling products by units sold.`,
      ['order_items', 'orders', 'products'],
      `SELECT p.name AS product_name, p.category AS category, SUM(oi.quantity) AS units_sold, ROUND(SUM(oi.line_total), 2) AS total_revenue FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN products p ON p.id = oi.product_id WHERE o.status != 'cancelled' GROUP BY p.id, p.name, p.category ORDER BY units_sold DESC LIMIT ${n}`,
    );
  }
  for (const q of [
    'What is the total revenue by product category?',
    'Rank product categories by revenue and units sold.',
    'Compare sales revenue across all product categories.',
    'Which product category generates the highest total revenue?',
    'Show category revenue breakdown excluding cancelled orders.',
  ]) {
    push(
      'Products & Categories',
      q,
      ['order_items', 'orders', 'products'],
      `SELECT p.category AS category, COUNT(DISTINCT oi.order_id) AS orders_with_category, SUM(oi.quantity) AS units_sold, ROUND(SUM(oi.line_total), 2) AS total_revenue FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN products p ON p.id = oi.product_id WHERE o.status != 'cancelled' GROUP BY p.category ORDER BY total_revenue DESC LIMIT 20`,
    );
  }
  for (const q of [
    'Show products with low stock inventory.',
    'Which products have the lowest remaining stock quantity?',
    'List product inventory sorted from lowest stock.',
    'Check stock levels across all products.',
    'Show products needing inventory restock.',
  ]) {
    push(
      'Products & Categories',
      q,
      ['products'],
      `SELECT sku, name AS product_name, category, unit_price, unit_cost, stock_qty FROM products ORDER BY stock_qty ASC LIMIT 20`,
    );
  }

  // 2. Time-Series & YoY (20 questions)
  for (const q of [
    'Show monthly revenue for 2025.',
    'What are the monthly sales trends in 2025?',
    'Show monthly order count and revenue for 2025.',
    'How did monthly revenue perform over 2025?',
    'Show 2025 monthly revenue and average order value.',
    'Plot sales trend by month for 2025.',
    'Give me monthly revenue numbers for 2025.',
    'Which month in 2025 had the highest sales revenue?',
  ]) {
    push(
      'Time-Series & YoY',
      q,
      ['orders'],
      `SELECT strftime('%Y-%m', order_date) AS month, COUNT(*) AS order_count, ROUND(SUM(total_amount), 2) AS monthly_revenue, ROUND(AVG(total_amount), 2) AS avg_order_value FROM orders WHERE status != 'cancelled' AND strftime('%Y', order_date) = '2025' GROUP BY strftime('%Y-%m', order_date) ORDER BY month ASC LIMIT 24`,
    );
  }
  for (const q of [
    'Show quarterly sales revenue breakdown.',
    'Compare revenue by quarter across the dataset.',
    'What is the quarterly order count and average order value?',
    'Show Q1 through Q4 revenue trends.',
  ]) {
    push(
      'Time-Series & YoY',
      q,
      ['orders'],
      `SELECT strftime('%Y', order_date) || '-Q' || (((CAST(strftime('%m', order_date) AS INTEGER) - 1) / 3) + 1) AS quarter, COUNT(*) AS order_count, ROUND(SUM(total_amount), 2) AS total_revenue, ROUND(AVG(total_amount), 2) AS avg_order_value FROM orders WHERE status != 'cancelled' GROUP BY quarter ORDER BY quarter ASC LIMIT 12`,
    );
  }
  for (const q of [
    "Compare this year's revenue with last year's revenue.",
    'Compare 2025 revenue versus 2024 revenue.',
    'What is our year over year sales growth between 2024 and 2025?',
    'Show YoY comparison of orders and revenue.',
    'Compare total sales from last year to this year.',
    'Show annual revenue comparison for 2024 and 2025.',
    'How does 2025 order volume compare with last year?',
    'Summarize yearly revenue and average order value vs 2024.',
  ]) {
    push(
      'Time-Series & YoY',
      q,
      ['orders'],
      `SELECT strftime('%Y', order_date) AS sales_year, COUNT(*) AS total_orders, COUNT(DISTINCT customer_id) AS active_customers, ROUND(SUM(total_amount), 2) AS total_revenue, ROUND(AVG(total_amount), 2) AS avg_order_value FROM orders WHERE status != 'cancelled' AND strftime('%Y', order_date) IN ('2024', '2025') GROUP BY strftime('%Y', order_date) ORDER BY sales_year ASC LIMIT 5`,
    );
  }

  // 3. Regions & Geography (15 questions)
  for (const q of [
    'Which region has the highest sales?',
    'Which region generated the highest revenue?',
    'Compare total revenue across all regions.',
    'Show regional sales and order counts.',
    'Rank sales regions by revenue and AOV.',
    'What is the regional performance summary?',
    'Which sales territory generates the most revenue?',
    'Show geographic revenue breakdown by region.',
  ]) {
    push(
      'Regions & Geography',
      q,
      ['orders', 'regions'],
      `SELECT r.name AS region, r.manager AS regional_manager, COUNT(o.id) AS total_orders, ROUND(SUM(o.total_amount), 2) AS total_revenue, ROUND(AVG(o.total_amount), 2) AS avg_order_value FROM orders o JOIN regions r ON r.id = o.region_id WHERE o.status != 'cancelled' GROUP BY r.id, r.name, r.manager ORDER BY total_revenue DESC LIMIT 10`,
    );
  }
  for (const n of [3, 5, 8, 10, 12, 15, 20]) {
    push(
      'Regions & Geography',
      `Show the top ${n} cities by sales revenue.`,
      ['orders', 'customers', 'regions'],
      `SELECT c.city AS city, r.name AS region, COUNT(o.id) AS total_orders, ROUND(SUM(o.total_amount), 2) AS total_revenue FROM orders o JOIN customers c ON c.id = o.customer_id JOIN regions r ON r.id = c.region_id WHERE o.status != 'cancelled' GROUP BY c.city, r.name ORDER BY total_revenue DESC LIMIT ${n}`,
    );
  }

  // 4. Customers & Segments (17 questions)
  for (const n of [5, 10, 15, 20, 25]) {
    push(
      'Customers & Segments',
      `Who are the top ${n} customers by total spend?`,
      ['orders', 'customers', 'regions'],
      `SELECT c.name AS customer_name, c.segment AS segment, c.city AS city, r.name AS region, COUNT(o.id) AS order_count, ROUND(SUM(o.total_amount), 2) AS total_spent FROM orders o JOIN customers c ON c.id = o.customer_id JOIN regions r ON r.id = c.region_id WHERE o.status != 'cancelled' GROUP BY c.id, c.name, c.segment, c.city, r.name ORDER BY total_spent DESC LIMIT ${n}`,
    );
  }
  for (const q of [
    'Who are our most valuable customers?',
    'List our VIP customers with highest spending.',
    'Which customers generated the highest lifetime revenue?',
    'Show best customers ranked by revenue.',
    'Who are the most loyal high-spend customers?',
  ]) {
    push(
      'Customers & Segments',
      q,
      ['orders', 'customers', 'regions'],
      `SELECT c.name AS customer_name, c.segment AS segment, c.city AS city, r.name AS region, COUNT(o.id) AS order_count, ROUND(SUM(o.total_amount), 2) AS total_spent FROM orders o JOIN customers c ON c.id = o.customer_id JOIN regions r ON r.id = c.region_id WHERE o.status != 'cancelled' GROUP BY c.id, c.name, c.segment, c.city, r.name ORDER BY total_spent DESC LIMIT 10`,
    );
  }
  for (const q of [
    'Show revenue by customer segment.',
    'Compare VIP, Enterprise, Small Business, and Consumer segments.',
    'Which customer segment has the highest average order value?',
    'How many customers and orders are in each segment?',
    'Analyze customer segment performance.',
    'Break down revenue and customer counts by segment.',
    'Which customer segment contributes the most revenue?',
  ]) {
    push(
      'Customers & Segments',
      q,
      ['customers', 'orders'],
      `SELECT c.segment AS segment, COUNT(DISTINCT c.id) AS customer_count, COUNT(o.id) AS total_orders, ROUND(SUM(o.total_amount), 2) AS total_revenue, ROUND(AVG(o.total_amount), 2) AS avg_order_value FROM customers c JOIN orders o ON o.customer_id = c.id WHERE o.status != 'cancelled' GROUP BY c.segment ORDER BY total_revenue DESC LIMIT 10`,
    );
  }

  // 5. Payments & Status (14 questions)
  for (const q of [
    'Show payment totals by payment method and status.',
    'Which payment method has the highest transaction volume?',
    'Compare Card, PayPal, Apple Pay, and Wire Transfer payments.',
    'How much revenue was settled vs refunded by payment method?',
    'Break down payments by method and settlement status.',
    'Show payment method summary across orders.',
    'What is the distribution of payment methods?',
  ]) {
    push(
      'Payments & Status',
      q,
      ['payments'],
      `SELECT method AS payment_method, status AS payment_status, COUNT(*) AS transaction_count, ROUND(SUM(amount), 2) AS total_amount FROM payments GROUP BY method, status ORDER BY total_amount DESC LIMIT 20`,
    );
  }
  for (const q of [
    'Show order counts by fulfillment status.',
    'How many orders were returned or cancelled?',
    'Compare completed, shipped, processing, returned, and cancelled orders.',
    'What is the order status breakdown and gross amount?',
    'Check return and cancellation counts across orders.',
    'Summarize order fulfillment statuses.',
    'Show gross revenue and order count for each order status.',
  ]) {
    push(
      'Payments & Status',
      q,
      ['orders'],
      `SELECT status, COUNT(*) AS order_count, ROUND(SUM(total_amount), 2) AS gross_amount, ROUND(AVG(total_amount), 2) AS avg_order_value FROM orders GROUP BY status ORDER BY order_count DESC LIMIT 10`,
    );
  }

  // 6. CTEs & Margins (14 questions)
  for (const q of [
    'Which products have declining sales?',
    'Find products with declining revenue compared to 2024.',
    'Show products whose sales dropped from 2024 to 2025.',
    'Identify products experiencing downward sales trends.',
    'Which items lost revenue year over year?',
  ]) {
    push(
      'CTEs & Margins',
      q,
      ['order_items', 'orders', 'products'],
      `WITH yearly_product_sales AS (SELECT p.id, p.name AS product_name, p.category AS category, ROUND(SUM(CASE WHEN strftime('%Y', o.order_date) = '2024' THEN oi.line_total ELSE 0 END), 2) AS revenue_2024, ROUND(SUM(CASE WHEN strftime('%Y', o.order_date) = '2025' THEN oi.line_total ELSE 0 END), 2) AS revenue_2025 FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN products p ON p.id = oi.product_id WHERE o.status != 'cancelled' GROUP BY p.id, p.name, p.category) SELECT product_name, category, revenue_2024, revenue_2025, ROUND(revenue_2025 - revenue_2024, 2) AS revenue_change, ROUND(((revenue_2025 - revenue_2024) / NULLIF(revenue_2024, 0)) * 100, 1) AS change_pct FROM yearly_product_sales WHERE revenue_2024 > 0 AND revenue_2025 < revenue_2024 ORDER BY revenue_change ASC LIMIT 12`,
    );
  }
  for (const q of [
    'Show products with the lowest gross profit margin.',
    'Calculate profit margin percentage for products.',
    'Which products have the lowest profit margin?',
    'Rank products by profit margin ascending.',
    'Evaluate product profit margin and unit cost.',
  ]) {
    push(
      'CTEs & Margins',
      q,
      ['products'],
      `SELECT sku, name AS product_name, category, unit_price, unit_cost, ROUND(((unit_price - unit_cost) / unit_price) * 100, 1) AS margin_pct FROM products ORDER BY margin_pct ASC LIMIT 20`,
    );
  }
  for (const q of [
    'What is the overall total revenue and average order value?',
    'Show total orders, active customers, and average order value.',
    'Give me headline sales KPIs and total revenue.',
    'Compute overall sales overview metrics.',
  ]) {
    push(
      'CTEs & Margins',
      q,
      ['orders'],
      `SELECT COUNT(*) AS total_orders, COUNT(DISTINCT customer_id) AS active_customers, ROUND(SUM(total_amount), 2) AS total_revenue, ROUND(AVG(total_amount), 2) AS average_order_value FROM orders WHERE status != 'cancelled' LIMIT 1`,
    );
  }

  return dataset; // Exactly 100 questions!
}

export const BENCHMARK_DATASET = buildBenchmarkDataset();

function normalizeResultRows(rows: Array<Record<string, unknown>>): string {
  // Compare execution equivalence via sorted row values (independent of column alias spelling)
  const normalized = rows.map((row) =>
    Object.values(row)
      .map((v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : String(v ?? '')))
      .join('|'),
  );
  return normalized.join('\n');
}

export async function runBenchmarkEvaluation(params: {
  dbId: SampleDbId;
  mode: AnalystMode;
  sampleLimit?: number;
}): Promise<BenchmarkSummaryReport> {
  const schema = inspectSchema(params.dbId);
  const db = openReadOnlyDb(params.dbId);

  const itemsToRun =
    params.mode === 'ai' && params.sampleLimit
      ? BENCHMARK_DATASET.slice(0, Math.min(params.sampleLimit, BENCHMARK_DATASET.length))
      : BENCHMARK_DATASET;

  const results: BenchmarkItemResult[] = [];
  let totalTokens = 0;
  let totalLatency = 0;

  try {
    for (const item of itemsToRun) {
      const startNs = performance.now();
      const rag = retrieveSchemaContext(item.question, schema);
      const schemaLinked = item.expectedTables.every((t) => rag.relevantTables.includes(t));

      try {
        let generatedSql = '';
        let tokensUsed = 0;
        let selfCorrected = false;

        if (params.mode === 'demo') {
          const demoOut = matchDemoTemplate(item.question);
          const validated = validateAndSanitizeSql(demoOut.sql);
          generatedSql = validated.safeSql;
        } else {
          const aiOut = await generateSqlForQuestion({
            question: item.question,
            dbId: params.dbId,
            mode: 'ai',
            skipClarification: true,
          });
          generatedSql = aiOut.sql;
          tokensUsed = aiOut.tokensUsed;
          selfCorrected = aiOut.correctionTrace.some((s) => /Corrected/i.test(s));
        }

        const genRows = db.prepare(generatedSql).all() as Array<Record<string, unknown>>;
        const refValidated = validateAndSanitizeSql(item.referenceSql);
        const refRows = db.prepare(refValidated.safeSql).all() as Array<Record<string, unknown>>;

        const executionMatch =
          genRows.length === refRows.length &&
          normalizeResultRows(genRows) === normalizeResultRows(refRows);

        const latencyMs = Math.round((performance.now() - startNs) * 100) / 100;
        totalTokens += tokensUsed;
        totalLatency += latencyMs;

        results.push({
          id: item.id,
          category: item.category,
          question: item.question,
          generatedSql,
          expectedTables: item.expectedTables,
          linkedTables: rag.relevantTables,
          schemaLinked,
          executedOk: true,
          executionMatch,
          selfCorrected,
          latencyMs,
          tokensUsed,
          rowCount: genRows.length,
        });
      } catch (err) {
        const latencyMs = Math.round((performance.now() - startNs) * 100) / 100;
        totalLatency += latencyMs;
        results.push({
          id: item.id,
          category: item.category,
          question: item.question,
          generatedSql: '',
          expectedTables: item.expectedTables,
          linkedTables: rag.relevantTables,
          schemaLinked,
          executedOk: false,
          executionMatch: false,
          selfCorrected: false,
          latencyMs,
          tokensUsed: 0,
          rowCount: 0,
          error: err instanceof Error ? err.message : 'Evaluation failed',
        });
      }
    }
  } finally {
    db.close();
  }

  const total = Math.max(1, results.length);
  const execPassed = results.filter((r) => r.executionMatch).length;
  const querySuccess = results.filter((r) => r.executedOk).length;
  const schemaPassed = results.filter((r) => r.schemaLinked).length;
  const correctedCount = results.filter((r) => r.selfCorrected && r.executedOk).length;

  const categoryMap = new Map<string, BenchmarkItemResult[]>();
  for (const r of results) {
    const arr = categoryMap.get(r.category) ?? [];
    arr.push(r);
    categoryMap.set(r.category, arr);
  }

  const categoryBreakdown = Array.from(categoryMap.entries()).map(([category, group]) => {
    const passed = group.filter((g) => g.executionMatch).length;
    const avgLat = group.reduce((s, g) => s + g.latencyMs, 0) / group.length;
    return {
      category,
      total: group.length,
      passed,
      accuracyPct: Math.round((passed / group.length) * 1000) / 10,
      avgLatencyMs: Math.round(avgLat * 100) / 100,
    };
  });

  // Standard Gemini Flash-tier estimate (~$0.15 per 1M blended tokens)
  const estimatedCostUsd = Math.round(totalTokens * 0.00000015 * 100000) / 100000;

  return {
    dbId: params.dbId,
    mode: params.mode,
    totalQuestions: results.length,
    executionAccuracyPct: Math.round((execPassed / total) * 1000) / 10,
    querySuccessRatePct: Math.round((querySuccess / total) * 1000) / 10,
    schemaLinkingAccuracyPct: Math.round((schemaPassed / total) * 1000) / 10,
    selfCorrectionRatePct: Math.round((correctedCount / total) * 1000) / 10,
    avgLatencyMs: Math.round((totalLatency / total) * 100) / 100,
    totalTokensUsed: totalTokens,
    estimatedCostUsd,
    categoryBreakdown,
    items: results,
  };
}
