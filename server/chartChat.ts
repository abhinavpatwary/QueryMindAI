import { openReadOnlyDb, type SampleDbId } from './db.ts';
import { generateGeminiText, isGeminiConfigured } from './geminiClient.ts';
import { validateAndSanitizeSql } from './sqlValidator.ts';

export interface ChartChatRequest {
  dbId: SampleDbId;
  question: string;
  chartTitle: string;
  chartType: string;
  sql: string;
  selectedLabel?: string;
  selectedValue?: number;
  rows: Array<Record<string, unknown>>;
}

export interface ChartChatResponse {
  answer: string;
  drilldownSql?: string;
  drilldownColumns?: string[];
  drilldownRows?: Array<Record<string, unknown>>;
  suggestedFollowUps: string[];
  modeUsed: 'sql_drilldown' | 'gemini_chart_ai';
}

export async function handleChartConversation(req: ChartChatRequest): Promise<ChartChatResponse> {
  const q = req.question.toLowerCase();
  const label = req.selectedLabel?.trim();
  const db = openReadOnlyDb(req.dbId);

  try {
    let drilldownSql: string | undefined;
    let drilldownRows: Array<Record<string, unknown>> = [];
    let drilldownColumns: string[] = [];

    // Real SQL drill-downs based on selected data point / question
    if (label && /^\d{4}-\d{2}$/.test(label)) {
      if (/\bcompare|last month|previous|increase|decrease|why\b/.test(q)) {
        const sql = `SELECT
          r.name AS region,
          p.category AS category,
          COUNT(DISTINCT o.id) AS orders,
          ROUND(SUM(oi.line_total), 2) AS revenue
        FROM order_items oi
        JOIN orders o ON o.id = oi.order_id
        JOIN products p ON p.id = oi.product_id
        JOIN regions r ON r.id = o.region_id
        WHERE o.status != 'cancelled' AND strftime('%Y-%m', o.order_date) = '${label}'
        GROUP BY r.name, p.category
        ORDER BY revenue DESC
        LIMIT 12`;
        drilldownSql = validateAndSanitizeSql(sql).safeSql;
        drilldownRows = db.prepare(drilldownSql).all() as Array<Record<string, unknown>>;
      } else {
        const sql = `SELECT
          o.id AS order_id,
          o.order_date,
          c.name AS customer,
          r.name AS region,
          o.status,
          o.total_amount
        FROM orders o
        JOIN customers c ON c.id = o.customer_id
        JOIN regions r ON r.id = o.region_id
        WHERE strftime('%Y-%m', o.order_date) = '${label}'
        ORDER BY o.total_amount DESC
        LIMIT 15`;
        drilldownSql = validateAndSanitizeSql(sql).safeSql;
        drilldownRows = db.prepare(drilldownSql).all() as Array<Record<string, unknown>>;
      }
    } else if (/\bregion\b|\bbreak.*region\b/.test(q)) {
      const safeFilter =
        label && /^[a-zA-Z0-9\s&"'-]+$/.test(label)
          ? ` AND (p.category = '${label.replace(/'/g, "''")}' OR p.name = '${label.replace(/'/g, "''")}')`
          : '';
      const sql = `SELECT
        r.name AS region,
        COUNT(DISTINCT o.id) AS orders,
        SUM(oi.quantity) AS units_sold,
        ROUND(SUM(oi.line_total), 2) AS revenue
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id
      JOIN regions r ON r.id = o.region_id
      JOIN products p ON p.id = oi.product_id
      WHERE o.status != 'cancelled'${safeFilter}
      GROUP BY r.id, r.name
      ORDER BY revenue DESC
      LIMIT 10`;
      drilldownSql = validateAndSanitizeSql(sql).safeSql;
      drilldownRows = db.prepare(drilldownSql).all() as Array<Record<string, unknown>>;
    } else if (/\bcategory\b|\bcontributed most\b/.test(q)) {
      const safeMonth = label && /^\d{4}-\d{2}$/.test(label) ? ` AND strftime('%Y-%m', o.order_date) = '${label}'` : '';
      const sql = `SELECT
        p.category,
        SUM(oi.quantity) AS units_sold,
        ROUND(SUM(oi.line_total), 2) AS revenue
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id
      JOIN products p ON p.id = oi.product_id
      WHERE o.status != 'cancelled'${safeMonth}
      GROUP BY p.category
      ORDER BY revenue DESC
      LIMIT 10`;
      drilldownSql = validateAndSanitizeSql(sql).safeSql;
      drilldownRows = db.prepare(drilldownSql).all() as Array<Record<string, unknown>>;
    } else if (label) {
      const safeLbl = label.replace(/'/g, "''");
      const sql = `SELECT
        o.id AS order_id,
        o.order_date,
        c.name AS customer,
        r.name AS region,
        p.name AS product,
        p.category,
        oi.quantity,
        oi.line_total
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id
      JOIN customers c ON c.id = o.customer_id
      JOIN regions r ON r.id = o.region_id
      JOIN products p ON p.id = oi.product_id
      WHERE o.status != 'cancelled'
        AND (r.name = '${safeLbl}' OR p.category = '${safeLbl}' OR p.name = '${safeLbl}' OR c.name = '${safeLbl}' OR c.segment = '${safeLbl}')
      ORDER BY oi.line_total DESC
      LIMIT 15`;
      drilldownSql = validateAndSanitizeSql(sql).safeSql;
      drilldownRows = db.prepare(drilldownSql).all() as Array<Record<string, unknown>>;
    }

    if (drilldownRows.length > 0) {
      drilldownColumns = Object.keys(drilldownRows[0]!);
    }

    if (/\bsql\b|\bgenerate sql\b/.test(q) && req.sql) {
      return {
        answer: `Here is the verified SQL query backing "${req.chartTitle}":\n\n${req.sql}`,
        drilldownSql: req.sql,
        suggestedFollowUps: [
          'Break this down by region.',
          'Which category contributed most?',
          'Show the records behind this data point.',
        ],
        modeUsed: 'sql_drilldown',
      };
    }

    if (isGeminiConfigured()) {
      try {
        const aiRes = await generateGeminiText({
          systemInstruction:
            'You are QueryPilot Visualization Analyst. Answer concisely using ONLY the chart data and drill-down SQLite records provided. Never invent unobserved values or unproven causal claims.',
          prompt: JSON.stringify({
            chartTitle: req.chartTitle,
            chartType: req.chartType,
            selectedPoint: label ? { label, value: req.selectedValue } : null,
            question: req.question,
            chartRowsSample: req.rows.slice(0, 15),
            drilldownRows: drilldownRows.slice(0, 12),
          }),
        });
        if (aiRes.text) {
          return {
            answer: aiRes.text,
            drilldownSql,
            drilldownColumns,
            drilldownRows,
            suggestedFollowUps: [
              'Show the records behind this data point.',
              'Break this down by region.',
              'Which category contributed most?',
            ],
            modeUsed: 'gemini_chart_ai',
          };
        }
      } catch {
        // Fallback to structured SQL-backed response
      }
    }

    const total = req.rows.reduce((s, r) => {
      const nums = Object.values(r).filter((v) => typeof v === 'number') as number[];
      return s + (nums[0] ?? 0);
    }, 0);

    const pointMsg =
      label && req.selectedValue !== undefined
        ? `Selected point "${label}" accounts for ${req.selectedValue.toLocaleString('en-US')}${
            total > 0 ? ` (${((req.selectedValue / total) * 100).toFixed(1)}% of chart total)` : ''
          }.`
        : `Chart "${req.chartTitle}" displays ${req.rows.length} aggregated rows.`;

    const drillMsg =
      drilldownRows.length > 0
        ? ` Executed drill-down query returning ${drilldownRows.length} supporting records below.`
        : ' Click any bar/point or ask to break down by region, category, or inspect underlying records.';

    return {
      answer: `${pointMsg}${drillMsg}`,
      drilldownSql,
      drilldownColumns,
      drilldownRows,
      suggestedFollowUps: [
        'Show the records behind this data point.',
        'Break this down by region.',
        'Which category contributed most?',
        'Generate SQL for this chart.',
      ],
      modeUsed: 'sql_drilldown',
    };
  } finally {
    db.close();
  }
}
