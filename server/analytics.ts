import { openReadOnlyDb, type SampleDbId } from './db.ts';
import type { ChartConfig } from './sqlGenerator.ts';

export interface ClarificationResult {
  needsClarification: boolean;
  message: string;
  suggestions: string[];
}

export interface AnomalyPoint {
  period: string;
  metric: 'revenue' | 'orders';
  value: number;
  rollingAvg: number;
  zScore: number;
  iqrFlag: boolean;
  direction: 'spike' | 'drop';
  severity: 'high' | 'moderate';
  explanation: string;
}

export interface AnomalyReport {
  dbId: SampleDbId;
  metric: 'revenue' | 'orders';
  methodSummary: string;
  mean: number;
  stdDev: number;
  q1: number;
  q3: number;
  iqr: number;
  pointsEvaluated: number;
  anomalies: AnomalyPoint[];
  series: Array<{
    period: string;
    value: number;
    rollingAvg: number;
    zScore: number;
    isAnomaly: boolean;
  }>;
}

export interface ForecastPoint {
  period: string;
  actual: number | null;
  forecast: number | null;
  lowerBound: number | null;
  upperBound: number | null;
  isEstimate: boolean;
}

export interface ForecastReport {
  dbId: SampleDbId;
  metric: 'revenue' | 'orders' | 'units';
  method: 'exponential_smoothing' | 'moving_average';
  methodLabel: string;
  disclaimer: string;
  points: ForecastPoint[];
  projectedNextTotal: number;
  growthRatePct: number;
}

export interface QueryOptimizationReport {
  planSteps: Array<{ id: number; parent: number; detail: string }>;
  recommendations: Array<{
    severity: 'info' | 'warning';
    title: string;
    detail: string;
  }>;
  usesFullScan: boolean;
  usesTempBtree: boolean;
}

export interface StructuredInsights {
  summary: string;
  takeaways: string[];
  recommendations: string[];
}

export function analyzeQuestionAmbiguity(question: string): ClarificationResult {
  const q = question.toLowerCase().trim();
  const wordCount = q.split(/\s+/).filter(Boolean).length;

  if (wordCount <= 3 && /^(show |get |list |display )?(sales|revenue|orders|data|metrics|analytics)\.?$/i.test(q)) {
    return {
      needsClarification: true,
      message: 'Your question is broad. Would you like sales broken down by month, region, category, or top products?',
      suggestions: [
        'Show monthly revenue for 2025.',
        'Which region has the highest sales?',
        'What are the top 5 products by revenue?',
        'Compare this year\'s revenue with last year\'s revenue.',
      ],
    };
  }

  if (
    /\bproducts?\b/.test(q) &&
    /\b(bad|badly|poor|poorly|worst|struggling|underperform)\b/.test(q) &&
    !/\b(declining|drop|stock|inventory|revenue|volume|units|profit|margin)\b/.test(q)
  ) {
    return {
      needsClarification: true,
      message: 'Do you mean products with declining revenue year-over-year, lowest units sold, or lowest gross profit margin?',
      suggestions: [
        'Which products have declining sales?',
        'Show products with the lowest units sold in 2025.',
        'Show products with the lowest gross profit margin.',
      ],
    };
  }

  if (wordCount <= 3 && /^(show |list )?(customers|products)\.?$/i.test(q)) {
    return {
      needsClarification: true,
      message: `Clarify how you want ${q.includes('customer') ? 'customers' : 'products'} ranked or segmented:`,
      suggestions: q.includes('customer')
        ? [
            'Who are our most valuable customers?',
            'Show revenue by customer segment.',
            'Who are the top 10 customers?',
          ]
        : [
            'What are the top 5 products by revenue?',
            'Which products have declining sales?',
            'Show products with low stock inventory.',
          ],
    };
  }

  return {
    needsClarification: false,
    message: '',
    suggestions: [],
  };
}

function quantile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo]!;
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (idx - lo);
}

export function detectAnomalies(dbId: SampleDbId, metric: 'revenue' | 'orders'): AnomalyReport {
  const db = openReadOnlyDb(dbId);
  try {
    // Weekly granularity gives enough observations (>= 12 to 80+ periods) for statistically meaningful Z-score & IQR detection
    const rows = db
      .prepare(
        `
        SELECT
          strftime('%Y-W%W', order_date) AS period,
          ROUND(SUM(total_amount), 2) AS revenue,
          COUNT(*) AS orders
        FROM orders
        WHERE status != 'cancelled'
        GROUP BY strftime('%Y-W%W', order_date)
        ORDER BY period ASC
      `,
      )
      .all() as Array<{ period: string; revenue: number; orders: number }>;

    const values = rows.map((r) => (metric === 'orders' ? Number(r.orders) : Number(r.revenue)));
    const n = values.length;
    const mean = n > 0 ? values.reduce((a, b) => a + b, 0) / n : 0;
    const variance =
      n > 1 ? values.reduce((sum, v) => sum + Math.pow(v - mean, 2), 0) / n : 0;
    const stdDev = Math.sqrt(variance);

    const sorted = [...values].sort((a, b) => a - b);
    const q1 = quantile(sorted, 0.25);
    const q3 = quantile(sorted, 0.75);
    const iqr = q3 - q1;
    const upperIqr = q3 + 1.5 * iqr;
    const lowerIqr = Math.max(0, q1 - 1.5 * iqr);

    const anomalies: AnomalyPoint[] = [];
    const series = rows.map((r, idx) => {
      const val = values[idx]!;
      const winStart = Math.max(0, idx - 3);
      const windowSlice = values.slice(winStart, idx);
      const rollingAvg =
        windowSlice.length > 0
          ? Math.round((windowSlice.reduce((a, b) => a + b, 0) / windowSlice.length) * 100) / 100
          : Math.round(mean * 100) / 100;
      const zScore = stdDev > 0 ? Math.round(((val - mean) / stdDev) * 100) / 100 : 0;
      const iqrFlag = iqr > 0 && (val > upperIqr || val < lowerIqr);
      const isZAnomaly = Math.abs(zScore) >= 1.65;
      const isAnomaly = isZAnomaly || iqrFlag;

      if (isAnomaly) {
        const direction: 'spike' | 'drop' = val >= mean ? 'spike' : 'drop';
        const severity: 'high' | 'moderate' = Math.abs(zScore) >= 2.2 || iqrFlag ? 'high' : 'moderate';
        const formattedVal =
          metric === 'revenue'
            ? `$${val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
            : `${val.toLocaleString('en-US')} orders`;
        const formattedAvg =
          metric === 'revenue'
            ? `$${rollingAvg.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
            : `${rollingAvg.toFixed(1)} orders`;
        const pctDelta = rollingAvg > 0 ? Math.round(((val - rollingAvg) / rollingAvg) * 1000) / 10 : 0;

        anomalies.push({
          period: r.period,
          metric,
          value: val,
          rollingAvg,
          zScore,
          iqrFlag,
          direction,
          severity,
          explanation: `${r.period} recorded ${formattedVal} (${pctDelta >= 0 ? '+' : ''}${pctDelta}% vs. trailing 3-week average of ${formattedAvg}, Z-score ${zScore}).`,
        });
      }

      return {
        period: r.period,
        value: val,
        rollingAvg,
        zScore,
        isAnomaly,
      };
    });

    anomalies.sort((a, b) => Math.abs(b.zScore) - Math.abs(a.zScore));

    return {
      dbId,
      metric,
      methodSummary: 'Weekly aggregation evaluated with Z-score (|z| >= 1.65), Tukey IQR (1.5x IQR fences), and 3-period trailing rolling average.',
      mean: Math.round(mean * 100) / 100,
      stdDev: Math.round(stdDev * 100) / 100,
      q1: Math.round(q1 * 100) / 100,
      q3: Math.round(q3 * 100) / 100,
      iqr: Math.round(iqr * 100) / 100,
      pointsEvaluated: n,
      anomalies,
      series,
    };
  } finally {
    db.close();
  }
}

function addMonths(ym: string, offset: number): string {
  const [yStr, mStr] = ym.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const date = new Date(Date.UTC(y, m - 1 + offset, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function generateForecast(
  dbId: SampleDbId,
  metric: 'revenue' | 'orders' | 'units',
  method: 'exponential_smoothing' | 'moving_average' = 'exponential_smoothing',
  horizonMonths = 3,
): ForecastReport {
  const safeHorizon = Math.min(Math.max(1, Math.floor(horizonMonths)), 6);
  const db = openReadOnlyDb(dbId);
  try {
    const sql =
      metric === 'units'
        ? `
          SELECT
            strftime('%Y-%m', o.order_date) AS period,
            COALESCE(SUM(oi.quantity), 0) AS val
          FROM order_items oi
          JOIN orders o ON o.id = oi.order_id
          WHERE o.status != 'cancelled'
          GROUP BY strftime('%Y-%m', o.order_date)
          ORDER BY period ASC
        `
        : metric === 'orders'
          ? `
          SELECT
            strftime('%Y-%m', order_date) AS period,
            COUNT(*) AS val
          FROM orders
          WHERE status != 'cancelled'
          GROUP BY strftime('%Y-%m', order_date)
          ORDER BY period ASC
        `
          : `
          SELECT
            strftime('%Y-%m', order_date) AS period,
            ROUND(SUM(total_amount), 2) AS val
          FROM orders
          WHERE status != 'cancelled'
          GROUP BY strftime('%Y-%m', order_date)
          ORDER BY period ASC
        `;

    const rows = db.prepare(sql).all() as Array<{ period: string; val: number }>;
    const values = rows.map((r) => Number(r.val ?? 0));

    if (values.length === 0) {
      return {
        dbId,
        metric,
        method,
        methodLabel: method === 'exponential_smoothing' ? 'Holt Double Exponential Smoothing' : '3-Month Moving Average',
        disclaimer: 'Estimate only. Insufficient historical observations.',
        points: [],
        projectedNextTotal: 0,
        growthRatePct: 0,
      };
    }

    const points: ForecastPoint[] = [];
    const residuals: number[] = [];

    let level = values[0]!;
    let trend = values.length > 1 ? values[1]! - values[0]! : 0;
    const alpha = 0.45;
    const beta = 0.25;

    for (let i = 0; i < rows.length; i++) {
      const actual = values[i]!;
      let fitted = actual;

      if (method === 'moving_average') {
        const start = Math.max(0, i - 3);
        const slice = values.slice(start, i);
        fitted = slice.length > 0 ? slice.reduce((a, b) => a + b, 0) / slice.length : actual;
      } else if (i > 0) {
        fitted = level + trend;
        const prevLevel = level;
        level = alpha * actual + (1 - alpha) * (level + trend);
        trend = beta * (level - prevLevel) + (1 - beta) * trend;
      }

      if (i > 0) {
        residuals.push(actual - fitted);
      }

      points.push({
        period: rows[i]!.period,
        actual: Math.round(actual * 100) / 100,
        forecast: i === rows.length - 1 ? Math.round(actual * 100) / 100 : null,
        lowerBound: null,
        upperBound: null,
        isEstimate: false,
      });
    }

    const rmse =
      residuals.length > 0
        ? Math.sqrt(residuals.reduce((sum, r) => sum + r * r, 0) / residuals.length)
        : Math.max(1, values[values.length - 1]! * 0.12);

    const lastPeriod = rows[rows.length - 1]!.period;
    const recentSlice = values.slice(-Math.min(3, values.length));
    const recentAvg = recentSlice.reduce((a, b) => a + b, 0) / recentSlice.length;

    let projectedNextTotal = 0;
    for (let h = 1; h <= safeHorizon; h++) {
      const rawEst =
        method === 'moving_average'
          ? recentAvg
          : Math.max(0, level + h * trend);
      const est = Math.round(rawEst * 100) / 100;
      const band = Math.round(1.645 * rmse * Math.sqrt(h) * 100) / 100;
      projectedNextTotal += est;

      points.push({
        period: addMonths(lastPeriod, h),
        actual: null,
        forecast: est,
        lowerBound: Math.max(0, Math.round((est - band) * 100) / 100),
        upperBound: Math.round((est + band) * 100) / 100,
        isEstimate: true,
      });
    }

    const lastActual = values[values.length - 1]!;
    const firstForecast = points[rows.length]?.forecast ?? lastActual;
    const growthRatePct =
      lastActual > 0 ? Math.round(((firstForecast - lastActual) / lastActual) * 1000) / 10 : 0;

    return {
      dbId,
      metric,
      method,
      methodLabel:
        method === 'exponential_smoothing'
          ? 'Holt Double Exponential Smoothing (alpha=0.45, beta=0.25)'
          : 'Trailing 3-Month Moving Average',
      disclaimer:
        'Statistical estimate derived from historical SQLite records with 90% residual confidence intervals. Forecasts are projections, not guaranteed outcomes.',
      points,
      projectedNextTotal: Math.round(projectedNextTotal * 100) / 100,
      growthRatePct,
    };
  } finally {
    db.close();
  }
}

export interface ForecastAccuracyEvaluation {
  dbId: SampleDbId;
  metric: 'revenue' | 'orders' | 'units';
  method: 'exponential_smoothing' | 'moving_average';
  holdoutPeriodsEvaluated: number;
  mae: number;
  rmse: number;
  mapePct: number;
}

export function evaluateForecastAccuracy(
  dbId: SampleDbId,
  metric: 'revenue' | 'orders' | 'units' = 'revenue',
  method: 'exponential_smoothing' | 'moving_average' = 'exponential_smoothing',
): ForecastAccuracyEvaluation {
  const db = openReadOnlyDb(dbId);
  try {
    const sql =
      metric === 'units'
        ? `SELECT strftime('%Y-%m', o.order_date) AS period, COALESCE(SUM(oi.quantity), 0) AS val
           FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE o.status != 'cancelled'
           GROUP BY period ORDER BY period ASC`
        : metric === 'orders'
          ? `SELECT strftime('%Y-%m', order_date) AS period, COUNT(*) AS val
             FROM orders WHERE status != 'cancelled' GROUP BY period ORDER BY period ASC`
          : `SELECT strftime('%Y-%m', order_date) AS period, ROUND(SUM(total_amount), 2) AS val
             FROM orders WHERE status != 'cancelled' GROUP BY period ORDER BY period ASC`;

    const rows = db.prepare(sql).all() as Array<{ period: string; val: number }>;
    const values = rows.map((r) => Number(r.val ?? 0));
    if (values.length < 4) {
      return { dbId, metric, method, holdoutPeriodsEvaluated: 0, mae: 0, rmse: 0, mapePct: 0 };
    }

    const errors: number[] = [];
    const pctErrors: number[] = [];
    const startHoldout = Math.max(3, values.length - 6);

    for (let t = startHoldout; t < values.length; t++) {
      const train = values.slice(0, t);
      let pred = train[train.length - 1]!;
      if (method === 'moving_average') {
        const w = train.slice(-3);
        pred = w.reduce((a, b) => a + b, 0) / w.length;
      } else {
        let level = train[0]!;
        let trend = train.length > 1 ? train[1]! - train[0]! : 0;
        for (let i = 1; i < train.length; i++) {
          const prevLevel = level;
          level = 0.45 * train[i]! + 0.55 * (level + trend);
          trend = 0.25 * (level - prevLevel) + 0.75 * trend;
        }
        pred = Math.max(0, level + trend);
      }
      const actual = values[t]!;
      const err = Math.abs(actual - pred);
      errors.push(err);
      if (actual > 0) pctErrors.push((err / actual) * 100);
    }

    const n = Math.max(1, errors.length);
    const mae = Math.round((errors.reduce((a, b) => a + b, 0) / n) * 100) / 100;
    const rmse = Math.round(Math.sqrt(errors.reduce((a, b) => a + b * b, 0) / n) * 100) / 100;
    const mapePct =
      pctErrors.length > 0
        ? Math.round((pctErrors.reduce((a, b) => a + b, 0) / pctErrors.length) * 10) / 10
        : 0;

    return {
      dbId,
      metric,
      method,
      holdoutPeriodsEvaluated: errors.length,
      mae,
      rmse,
      mapePct,
    };
  } finally {
    db.close();
  }
}

export function analyzeQueryPlan(dbId: SampleDbId, safeSql: string): QueryOptimizationReport {
  const db = openReadOnlyDb(dbId);
  try {
    const rawPlan = db.prepare(`EXPLAIN QUERY PLAN ${safeSql}`).all() as Array<{
      id: number;
      parent: number;
      detail: string;
    }>;

    const planSteps = rawPlan.map((step) => ({
      id: Number(step.id ?? 0),
      parent: Number(step.parent ?? 0),
      detail: String(step.detail ?? ''),
    }));

    const fullDetails = planSteps.map((s) => s.detail);
    const usesFullScan = fullDetails.some((d) => /\bSCAN\b/i.test(d) && !/COVERING INDEX/i.test(d));
    const usesTempBtree = fullDetails.some((d) => /USE TEMP B-TREE/i.test(d));

    const recommendations: Array<{ severity: 'info' | 'warning'; title: string; detail: string }> = [];

    for (const step of planSteps) {
      if (/\bSCAN\s+(\w+)/i.test(step.detail)) {
        const tblMatch = step.detail.match(/\bSCAN\s+(\w+)/i);
        const tbl = tblMatch?.[1] ?? 'table';
        recommendations.push({
          severity: 'warning',
          title: `Full Table Scan on "${tbl}"`,
          detail: `SQLite executes "${step.detail}". Adding selective WHERE filters or a covering index on frequently filtered columns in "${tbl}" can reduce scan overhead at larger scales.`,
        });
      }
    }

    if (usesTempBtree) {
      recommendations.push({
        severity: 'info',
        title: 'Temporary B-Tree Sort/Grouping',
        detail:
          'SQLite allocates an in-memory temporary B-tree for GROUP BY / ORDER BY. A composite index matching the grouping and sorting keys would avoid sorting at runtime.',
      });
    }

    if (!/\bWHERE\b/i.test(safeSql) && /\bFROM\s+orders\b/i.test(safeSql)) {
      recommendations.push({
        severity: 'info',
        title: 'Unbounded Date Range',
        detail:
          'Consider adding an order_date predicate (e.g., WHERE order_date >= \'2025-01-01\') to leverage idx_orders_date when analyzing single-year cohorts.',
      });
    }

    if (recommendations.length === 0) {
      recommendations.push({
        severity: 'info',
        title: 'Index-Backed Execution Plan',
        detail: 'All lookups leverage existing SQLite indexes cleanly with no extra optimization flags detected.',
      });
    }

    return {
      planSteps,
      recommendations,
      usesFullScan,
      usesTempBtree,
    };
  } finally {
    db.close();
  }
}

export function buildStructuredInsights(
  _question: string,
  columns: string[],
  rows: Array<Record<string, unknown>>,
  chartConfig: ChartConfig,
): StructuredInsights {
  if (rows.length === 0) {
    return {
      summary: 'Query executed successfully and returned 0 matching rows.',
      takeaways: ['No records matched the active SQL filters.'],
      recommendations: ['Broaden date, status, or segment predicates and re-run the query.'],
    };
  }

  const first = rows[0]!;
  if (rows.length === 1) {
    const metrics = columns.slice(0, 5).map((col) => {
      const val = first[col];
      const label = col.replace(/_/g, ' ');
      if (typeof val === 'number' && /revenue|sales|amount|value|spent|price|gross/i.test(col)) {
        return `${label}: $${val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
      }
      return `${label}: ${String(val ?? '')}`;
    });
    return {
      summary: metrics.join(' · '),
      takeaways: metrics,
      recommendations: ['Compare this aggregate against monthly or regional cohorts in Explore to identify drivers.'],
    };
  }

  const xKey = chartConfig.xKey || columns[0]!;
  const numericCols = columns.filter((c) => c !== xKey && typeof first[c] === 'number');
  const yKey = chartConfig.yKey || numericCols[0] || columns[1]!;

  const fmtVal = (col: string, val: unknown) => {
    if (typeof val !== 'number') return String(val ?? '');
    if (/revenue|sales|amount|spent|price|cost|value|gross|aov|2024|2025/i.test(col) && !/count|qty|units|orders/i.test(col)) {
      return `$${val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    }
    return val.toLocaleString('en-US');
  };

  const takeaways: string[] = [];
  const recommendations: string[] = [];

  if (typeof first[yKey] === 'number') {
    const sortedByY = [...rows].sort((a, b) => Number(b[yKey] ?? 0) - Number(a[yKey] ?? 0));
    const top = sortedByY[0]!;
    const bottom = sortedByY[sortedByY.length - 1]!;
    const totalY = sortedByY.reduce((s, r) => s + Number(r[yKey] ?? 0), 0);

    takeaways.push(
      `Highest ${yKey.replace(/_/g, ' ')}: ${String(top[xKey])} at ${fmtVal(yKey, top[yKey])}${
        totalY > 0 ? ` (${((Number(top[yKey] ?? 0) / totalY) * 100).toFixed(1)}% of returned total)` : ''
      }.`,
    );
    takeaways.push(
      `Lowest ${yKey.replace(/_/g, ' ')}: ${String(bottom[xKey])} at ${fmtVal(yKey, bottom[yKey])}.`,
    );

    if (/month|quarter|date/i.test(xKey) && rows.length >= 3) {
      const startRow = rows[0]!;
      const endRow = rows[rows.length - 1]!;
      const startVal = Number(startRow[yKey] ?? 0);
      const endVal = Number(endRow[yKey] ?? 0);
      if (startVal !== 0) {
        const changePct = (((endVal - startVal) / Math.abs(startVal)) * 100).toFixed(1);
        takeaways.push(
          `Period change from ${String(startRow[xKey])} (${fmtVal(yKey, startVal)}) to ${String(endRow[xKey])} (${fmtVal(yKey, endVal)}): ${Number(changePct) >= 0 ? '+' : ''}${changePct}%.`,
        );
      }
      recommendations.push(
        `Inspect peak period ${String(top[xKey])} (${fmtVal(yKey, top[yKey])}) alongside AI Insights anomaly and forecast models before planning inventory.`,
      );
    } else {
      recommendations.push(
        `Prioritize retention or inventory allocation around top-performing ${String(top[xKey])}, while auditing conversion drivers for ${String(bottom[xKey])}.`,
      );
    }
  } else {
    takeaways.push(`Returned ${rows.length} rows across ${columns.length} columns.`);
    recommendations.push('Include these results in Reports for executive documentation and cross-query synthesis.');
  }

  return {
    summary: takeaways[0] ?? `Returned ${rows.length} rows.`,
    takeaways,
    recommendations,
  };
}
