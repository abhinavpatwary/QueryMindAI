import crypto from 'node:crypto';
import { Type } from '@google/genai';
import { getDashboardMetrics, inspectSchema, openReadOnlyDb, resolveSampleDbId, type SampleDbId } from './db.ts';
import { generateGeminiJson, isGeminiConfigured } from './geminiClient.ts';
import { validateAndSanitizeSql } from './sqlValidator.ts';
import { openStateDb, recordAuditEvent, resolveWorkspaceId } from './workspaceDb.ts';

export interface DashboardWidget {
  id: string;
  kind: 'kpi' | 'chart';
  title: string;
  description: string;
  sql: string;
  chartType: 'bar' | 'line' | 'pie';
  isCurrency: boolean;
  colSpan: 1 | 2 | 3 | 4;
  kpiValue?: string;
  kpiDeltaLabel?: string;
  columns: string[];
  rows: Array<Record<string, unknown>>;
}

export interface StudioDashboard {
  id?: number;
  workspaceId: string;
  title: string;
  description: string;
  prompt: string;
  dbId: SampleDbId;
  summary: string;
  filters: {
    year?: string;
    region?: string;
    category?: string;
  };
  widgets: DashboardWidget[];
  shareToken: string;
  createdAt?: string;
  updatedAt?: string;
}

function nowUtc(): string {
  return new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
}

function executeWidgetSql(
  dbId: SampleDbId,
  rawSql: string,
  filters?: StudioDashboard['filters'],
): { columns: string[]; rows: Array<Record<string, unknown>>; safeSql: string } {
  let sqlToRun = rawSql.trim();
  const extraConds: string[] = [];

  if (filters?.year && /^\d{4}$/.test(filters.year) && /\border_date\b/i.test(sqlToRun)) {
    extraConds.push(`strftime('%Y', o.order_date) = '${filters.year}'`);
  }
  // Only inject region/category filters if the query already aliases or joins those tables safely
  if (filters?.region && /^[a-zA-Z\s&]+$/.test(filters.region) && /\bregions\b/i.test(sqlToRun)) {
    const aliasMatch = sqlToRun.match(/\bJOIN\s+regions\s+([a-zA-Z]\w*)/i);
    if (aliasMatch?.[1]) {
      extraConds.push(`${aliasMatch[1]}.name = '${filters.region}'`);
    }
  }
  if (filters?.category && /^[a-zA-Z\s&]+$/.test(filters.category) && /\bproducts\b/i.test(sqlToRun)) {
    const aliasMatch = sqlToRun.match(/\bJOIN\s+products\s+([a-zA-Z]\w*)/i);
    if (aliasMatch?.[1]) {
      extraConds.push(`${aliasMatch[1]}.category = '${filters.category}'`);
    }
  }

  if (extraConds.length > 0 && /\bWHERE\b/i.test(sqlToRun)) {
    sqlToRun = sqlToRun.replace(/\bWHERE\s+/i, `WHERE ${extraConds.join(' AND ')} AND `);
  }

  const validated = validateAndSanitizeSql(sqlToRun);
  const db = openReadOnlyDb(dbId);
  try {
    const stmt = db.prepare(validated.safeSql);
    const rows = stmt.all() as Array<Record<string, unknown>>;
    const columns = rows.length > 0 ? Object.keys(rows[0]!) : [];
    return { columns, rows, safeSql: validated.safeSql };
  } finally {
    db.close();
  }
}

function formatKpiValue(row: Record<string, unknown> | undefined, isCurrency: boolean): string {
  if (!row) return '0';
  const firstKey = Object.keys(row)[0];
  if (!firstKey) return '0';
  const val = row[firstKey];
  if (typeof val === 'number') {
    return isCurrency
      ? `$${val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
      : val.toLocaleString('en-US');
  }
  return String(val ?? '0');
}

function buildBlueprintSpecs(prompt: string): {
  title: string;
  description: string;
  specs: Array<{
    kind: 'kpi' | 'chart';
    title: string;
    description: string;
    sql: string;
    chartType: 'bar' | 'line' | 'pie';
    isCurrency: boolean;
    colSpan: 1 | 2 | 3 | 4;
  }>;
} {
  const q = prompt.toLowerCase();

  if (/\bretention|customer|churn|cohort|repeat\b/.test(q)) {
    return {
      title: 'Customer Retention & Lifetime Value Dashboard',
      description: 'Live SQL tracking of active buyers, repeat purchase share, segment revenue, and top accounts.',
      specs: [
        {
          kind: 'kpi',
          title: 'Active Customers',
          description: 'Customers with at least 1 non-cancelled order',
          sql: "SELECT COUNT(DISTINCT o.customer_id) AS active_customers FROM orders o WHERE o.status != 'cancelled'",
          chartType: 'bar',
          isCurrency: false,
          colSpan: 1,
        },
        {
          kind: 'kpi',
          title: 'Repeat Buyer Rate (%)',
          description: 'Share of customers placing 2+ orders',
          sql: "SELECT ROUND(100.0 * SUM(CASE WHEN cnt >= 2 THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0), 1) AS repeat_rate_pct FROM (SELECT customer_id, COUNT(*) AS cnt FROM orders o WHERE o.status != 'cancelled' GROUP BY customer_id)",
          chartType: 'bar',
          isCurrency: false,
          colSpan: 1,
        },
        {
          kind: 'kpi',
          title: 'Customer Revenue',
          description: 'Cumulative net revenue across active accounts',
          sql: "SELECT ROUND(SUM(o.total_amount), 2) AS net_revenue FROM orders o WHERE o.status != 'cancelled'",
          chartType: 'bar',
          isCurrency: true,
          colSpan: 1,
        },
        {
          kind: 'kpi',
          title: 'Average Order Value',
          description: 'Mean order value across retained buyers',
          sql: "SELECT ROUND(AVG(o.total_amount), 2) AS avg_order_value FROM orders o WHERE o.status != 'cancelled'",
          chartType: 'bar',
          isCurrency: true,
          colSpan: 1,
        },
        {
          kind: 'chart',
          title: 'Revenue by Customer Segment',
          description: 'Segment contribution across Consumer, VIP, Small Business & Enterprise',
          sql: "SELECT c.segment AS segment, ROUND(SUM(o.total_amount), 2) AS revenue, COUNT(DISTINCT c.id) AS customers FROM orders o JOIN customers c ON c.id = o.customer_id WHERE o.status != 'cancelled' GROUP BY c.segment ORDER BY revenue DESC LIMIT 10",
          chartType: 'pie',
          isCurrency: true,
          colSpan: 2,
        },
        {
          kind: 'chart',
          title: 'Top 8 High-Value Customers',
          description: 'Highest spending accounts ranked by net lifetime revenue',
          sql: "SELECT c.name AS customer, ROUND(SUM(o.total_amount), 2) AS lifetime_spend, COUNT(o.id) AS orders FROM orders o JOIN customers c ON c.id = o.customer_id WHERE o.status != 'cancelled' GROUP BY c.id, c.name ORDER BY lifetime_spend DESC LIMIT 8",
          chartType: 'bar',
          isCurrency: true,
          colSpan: 2,
        },
      ],
    };
  }

  if (/\bregion|geography|territory|area\b/.test(q)) {
    return {
      title: 'Regional Performance Dashboard',
      description: 'Cross-territory revenue, order volume, AOV, and top regional cities.',
      specs: [
        {
          kind: 'kpi',
          title: 'Total Revenue',
          description: 'Consolidated global revenue excluding cancelled orders',
          sql: "SELECT ROUND(SUM(o.total_amount), 2) AS total_revenue FROM orders o WHERE o.status != 'cancelled'",
          chartType: 'bar',
          isCurrency: true,
          colSpan: 1,
        },
        {
          kind: 'kpi',
          title: 'Total Orders',
          description: 'Completed, shipped, and processing order count',
          sql: "SELECT COUNT(*) AS total_orders FROM orders o WHERE o.status != 'cancelled'",
          chartType: 'bar',
          isCurrency: false,
          colSpan: 1,
        },
        {
          kind: 'kpi',
          title: 'Active Regions',
          description: 'Operating geographic sales territories',
          sql: 'SELECT COUNT(*) AS region_count FROM regions',
          chartType: 'bar',
          isCurrency: false,
          colSpan: 1,
        },
        {
          kind: 'kpi',
          title: 'Global AOV',
          description: 'Average basket size across territories',
          sql: "SELECT ROUND(AVG(o.total_amount), 2) AS aov FROM orders o WHERE o.status != 'cancelled'",
          chartType: 'bar',
          isCurrency: true,
          colSpan: 1,
        },
        {
          kind: 'chart',
          title: 'Revenue by Region',
          description: 'Regional revenue ranking across all 5 territories',
          sql: "SELECT r.name AS region, ROUND(SUM(o.total_amount), 2) AS revenue, COUNT(o.id) AS orders FROM orders o JOIN regions r ON r.id = o.region_id WHERE o.status != 'cancelled' GROUP BY r.id, r.name ORDER BY revenue DESC LIMIT 10",
          chartType: 'bar',
          isCurrency: true,
          colSpan: 2,
        },
        {
          kind: 'chart',
          title: 'Top 8 Performing Cities',
          description: 'Highest revenue cities worldwide',
          sql: "SELECT c.city AS city, ROUND(SUM(o.total_amount), 2) AS revenue, COUNT(o.id) AS orders FROM orders o JOIN customers c ON c.id = o.customer_id WHERE o.status != 'cancelled' GROUP BY c.city ORDER BY revenue DESC LIMIT 8",
          chartType: 'bar',
          isCurrency: true,
          colSpan: 2,
        },
      ],
    };
  }

  // Default: Sales / Profit / Executive Management Dashboard
  return {
    title: /\bexecutive|management\b/.test(q)
      ? 'Executive Management Analytics Dashboard'
      : 'Sales & Profit Performance Dashboard',
    description:
      'Live SQLite executive view tracking net revenue, gross profit, order volume, AOV, monthly momentum, categories, and top products.',
    specs: [
      {
        kind: 'kpi',
        title: 'Total Revenue',
        description: 'Net order revenue (excluding cancelled orders)',
        sql: "SELECT ROUND(SUM(o.total_amount), 2) AS total_revenue FROM orders o WHERE o.status != 'cancelled'",
        chartType: 'bar',
        isCurrency: true,
        colSpan: 1,
      },
      {
        kind: 'kpi',
        title: 'Gross Profit',
        description: 'Line revenue minus product unit cost',
        sql: "SELECT ROUND(SUM(oi.line_total - (oi.quantity * p.unit_cost)), 2) AS gross_profit FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN products p ON p.id = oi.product_id WHERE o.status != 'cancelled'",
        chartType: 'bar',
        isCurrency: true,
        colSpan: 1,
      },
      {
        kind: 'kpi',
        title: 'Total Orders',
        description: 'Confirmed active & fulfilled orders',
        sql: "SELECT COUNT(*) AS total_orders FROM orders o WHERE o.status != 'cancelled'",
        chartType: 'bar',
        isCurrency: false,
        colSpan: 1,
      },
      {
        kind: 'kpi',
        title: 'Average Order Value',
        description: 'Mean revenue per order',
        sql: "SELECT ROUND(AVG(o.total_amount), 2) AS average_order_value FROM orders o WHERE o.status != 'cancelled'",
        chartType: 'bar',
        isCurrency: true,
        colSpan: 1,
      },
      {
        kind: 'chart',
        title: 'Monthly Revenue Trend',
        description: 'Chronological monthly revenue trajectory',
        sql: "SELECT strftime('%Y-%m', o.order_date) AS month, ROUND(SUM(o.total_amount), 2) AS revenue, COUNT(*) AS orders FROM orders o WHERE o.status != 'cancelled' GROUP BY month ORDER BY month ASC LIMIT 36",
        chartType: 'line',
        isCurrency: true,
        colSpan: 2,
      },
      {
        kind: 'chart',
        title: 'Revenue by Product Category',
        description: 'Share of sales across catalog categories',
        sql: "SELECT p.category AS category, ROUND(SUM(oi.line_total), 2) AS revenue, SUM(oi.quantity) AS units FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN products p ON p.id = oi.product_id WHERE o.status != 'cancelled' GROUP BY p.category ORDER BY revenue DESC LIMIT 10",
        chartType: 'pie',
        isCurrency: true,
        colSpan: 2,
      },
      {
        kind: 'chart',
        title: 'Top 8 Products by Revenue',
        description: 'Highest revenue SKUs',
        sql: "SELECT p.name AS product, ROUND(SUM(oi.line_total), 2) AS revenue, SUM(oi.quantity) AS units FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN products p ON p.id = oi.product_id WHERE o.status != 'cancelled' GROUP BY p.id, p.name ORDER BY revenue DESC LIMIT 8",
        chartType: 'bar',
        isCurrency: true,
        colSpan: 2,
      },
      {
        kind: 'chart',
        title: 'Revenue by Region',
        description: 'Territory performance comparison',
        sql: "SELECT r.name AS region, ROUND(SUM(o.total_amount), 2) AS revenue, COUNT(o.id) AS orders FROM orders o JOIN regions r ON r.id = o.region_id WHERE o.status != 'cancelled' GROUP BY r.id, r.name ORDER BY revenue DESC LIMIT 10",
        chartType: 'bar',
        isCurrency: true,
        colSpan: 2,
      },
    ],
  };
}

export async function generateDashboardFromPrompt(params: {
  workspaceId: string;
  dbId: SampleDbId;
  prompt: string;
  filters?: StudioDashboard['filters'];
  useAi?: boolean;
}): Promise<StudioDashboard> {
  const wsId = resolveWorkspaceId(params.workspaceId);
  const blueprint = buildBlueprintSpecs(params.prompt);
  let title = blueprint.title;
  let description = blueprint.description;
  let specs = blueprint.specs;

  if (params.useAi && isGeminiConfigured()) {
    try {
      const schema = inspectSchema(params.dbId);
      const aiRes = await generateGeminiJson<{
        title: string;
        description: string;
        widgets: Array<{
          kind: 'kpi' | 'chart';
          title: string;
          description: string;
          sql: string;
          chartType: 'bar' | 'line' | 'pie';
          isCurrency: boolean;
          colSpan: number;
        }>;
      }>({
        systemInstruction: [
          'You are QueryPilot Visualization & Dashboard Architect.',
          'Generate 4 KPI SQL widgets (colSpan=1) and 3-4 analytical Chart SQL widgets (colSpan=2) using ONLY the provided SQLite tables.',
          'Always alias orders as `o` and filter `o.status != \'cancelled\'` for revenue/profit.',
        ].join('\n'),
        prompt: `Dashboard request: ${params.prompt}\nSchema:\n${schema
          .map((t) => `${t.name}(${t.columns.map((c) => c.name).join(', ')})`)
          .join('\n')}`,
        schema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            description: { type: Type.STRING },
            widgets: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  kind: { type: Type.STRING },
                  title: { type: Type.STRING },
                  description: { type: Type.STRING },
                  sql: { type: Type.STRING },
                  chartType: { type: Type.STRING },
                  isCurrency: { type: Type.BOOLEAN },
                  colSpan: { type: Type.INTEGER },
                },
                required: ['kind', 'title', 'description', 'sql', 'chartType', 'isCurrency', 'colSpan'],
              },
            },
          },
          required: ['title', 'description', 'widgets'],
        },
      });
      if (aiRes.data.widgets?.length >= 4) {
        title = aiRes.data.title || title;
        description = aiRes.data.description || description;
        specs = aiRes.data.widgets.slice(0, 8).map((w) => ({
          kind: w.kind === 'kpi' ? 'kpi' : 'chart',
          title: w.title,
          description: w.description,
          sql: w.sql,
          chartType: w.chartType === 'line' ? 'line' : w.chartType === 'pie' ? 'pie' : 'bar',
          isCurrency: Boolean(w.isCurrency),
          colSpan: w.colSpan === 1 ? 1 : w.colSpan === 4 ? 4 : w.colSpan === 3 ? 3 : 2,
        }));
      }
    } catch {
      // Fall back smoothly to deterministic SQLite blueprint
    }
  }

  const widgets: DashboardWidget[] = [];
  for (let i = 0; i < specs.length; i++) {
    const spec = specs[i]!;
    try {
      const res = executeWidgetSql(params.dbId, spec.sql, params.filters);
      widgets.push({
        id: `w-${Date.now().toString(36)}-${i}`,
        kind: spec.kind,
        title: spec.title,
        description: spec.description,
        sql: res.safeSql,
        chartType: spec.chartType,
        isCurrency: spec.isCurrency,
        colSpan: spec.colSpan,
        kpiValue: spec.kind === 'kpi' ? formatKpiValue(res.rows[0], spec.isCurrency) : undefined,
        columns: res.columns,
        rows: res.rows,
      });
    } catch {
      // Skip invalid individual widget without failing whole dashboard
    }
  }

  // Ensure guaranteed widgets if AI generated unusable SQL
  if (widgets.length === 0) {
    for (let i = 0; i < blueprint.specs.length; i++) {
      const spec = blueprint.specs[i]!;
      const res = executeWidgetSql(params.dbId, spec.sql, params.filters);
      widgets.push({
        id: `w-fb-${i}`,
        kind: spec.kind,
        title: spec.title,
        description: spec.description,
        sql: res.safeSql,
        chartType: spec.chartType,
        isCurrency: spec.isCurrency,
        colSpan: spec.colSpan,
        kpiValue: spec.kind === 'kpi' ? formatKpiValue(res.rows[0], spec.isCurrency) : undefined,
        columns: res.columns,
        rows: res.rows,
      });
    }
  }

  const live = getDashboardMetrics(params.dbId);
  const summary = `Synthesized ${widgets.length} live SQLite widgets for "${title}". Connected dataset reports $${live.kpis.totalRevenue.toLocaleString('en-US', { minimumFractionDigits: 2 })} across ${live.kpis.totalOrders.toLocaleString('en-US')} orders and ${live.kpis.totalCustomers.toLocaleString('en-US')} customers.`;

  return {
    workspaceId: wsId,
    title,
    description,
    prompt: params.prompt,
    dbId: params.dbId,
    summary,
    filters: params.filters ?? {},
    widgets,
    shareToken: crypto.randomBytes(8).toString('hex'),
  };
}

export function refreshDashboardWidgets(dashboard: StudioDashboard): StudioDashboard {
  const refreshedWidgets = dashboard.widgets.map((w) => {
    try {
      const res = executeWidgetSql(dashboard.dbId, w.sql, dashboard.filters);
      return {
        ...w,
        kpiValue: w.kind === 'kpi' ? formatKpiValue(res.rows[0], w.isCurrency) : undefined,
        columns: res.columns,
        rows: res.rows,
      };
    } catch {
      return w;
    }
  });
  return {
    ...dashboard,
    widgets: refreshedWidgets,
    updatedAt: nowUtc(),
  };
}

export function saveStudioDashboard(dashboard: StudioDashboard): StudioDashboard {
  const db = openStateDb();
  try {
    const wsId = resolveWorkspaceId(dashboard.workspaceId);
    const ts = nowUtc();
    const shareToken = dashboard.shareToken || crypto.randomBytes(8).toString('hex');

    if (dashboard.id) {
      db.prepare(
        `UPDATE custom_dashboards
         SET title = ?, description = ?, prompt = ?, db_id = ?, summary = ?, filters_json = ?, widgets_json = ?, updated_at = ?
         WHERE id = ? AND workspace_id = ?`,
      ).run(
        dashboard.title,
        dashboard.description,
        dashboard.prompt,
        dashboard.dbId,
        dashboard.summary,
        JSON.stringify(dashboard.filters ?? {}),
        JSON.stringify(dashboard.widgets ?? []),
        ts,
        dashboard.id,
        wsId,
      );
      recordAuditEvent({
        workspaceId: wsId,
        action: 'DASHBOARD_UPDATED',
        resourceType: 'dashboard',
        resourceId: String(dashboard.id),
        detail: dashboard.title,
      });
      return { ...dashboard, workspaceId: wsId, shareToken, updatedAt: ts };
    }

    const info = db
      .prepare(
        `INSERT INTO custom_dashboards (workspace_id, title, description, prompt, db_id, summary, filters_json, widgets_json, share_token, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        wsId,
        dashboard.title,
        dashboard.description,
        dashboard.prompt,
        dashboard.dbId,
        dashboard.summary,
        JSON.stringify(dashboard.filters ?? {}),
        JSON.stringify(dashboard.widgets ?? []),
        shareToken,
        ts,
        ts,
      );
    const id = Number(info.lastInsertRowid);
    recordAuditEvent({
      workspaceId: wsId,
      action: 'DASHBOARD_CREATED',
      resourceType: 'dashboard',
      resourceId: String(id),
      detail: dashboard.title,
    });
    return { ...dashboard, id, workspaceId: wsId, shareToken, createdAt: ts, updatedAt: ts };
  } finally {
    db.close();
  }
}

export function listStudioDashboards(workspaceId: string): StudioDashboard[] {
  const db = openStateDb();
  try {
    const rows = db
      .prepare('SELECT * FROM custom_dashboards WHERE workspace_id = ? ORDER BY updated_at DESC, id DESC')
      .all(resolveWorkspaceId(workspaceId)) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: Number(r.id),
      workspaceId: String(r.workspace_id),
      title: String(r.title),
      description: String(r.description ?? ''),
      prompt: String(r.prompt ?? ''),
      dbId: resolveSampleDbId(String(r.db_id ?? 'retail_2025')),
      summary: String(r.summary ?? ''),
      filters: JSON.parse(String(r.filters_json || '{}')) as StudioDashboard['filters'],
      widgets: JSON.parse(String(r.widgets_json || '[]')) as DashboardWidget[],
      shareToken: String(r.share_token ?? ''),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));
  } finally {
    db.close();
  }
}

export function deleteStudioDashboard(workspaceId: string, id: number): void {
  const db = openStateDb();
  try {
    db.prepare('DELETE FROM custom_dashboards WHERE id = ? AND workspace_id = ?').run(
      id,
      resolveWorkspaceId(workspaceId),
    );
  } finally {
    db.close();
  }
}
