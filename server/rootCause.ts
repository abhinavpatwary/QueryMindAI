import { openReadOnlyDb, type SampleDbId } from './db.ts';
import { generateGeminiJson, isGeminiConfigured } from './geminiClient.ts';
import { Type } from '@google/genai';

export interface ContributingSegment {
  dimension: 'Region' | 'Category' | 'Customer Segment' | 'Order Status' | 'Product';
  name: string;
  baselineValue: number;
  currentValue: number;
  deltaAmount: number;
  deltaPct: number;
  contributionSharePct: number;
}

export interface SupportingQueryEvidence {
  title: string;
  sql: string;
  rows: Array<Record<string, unknown>>;
}

export interface RootCauseReport {
  dbId: SampleDbId;
  question: string;
  metric: 'revenue' | 'profit' | 'orders' | 'aov';
  baselineLabel: string;
  currentLabel: string;
  baselineValue: number;
  currentValue: number;
  absoluteDelta: number;
  percentDelta: number;
  contributingSegments: ContributingSegment[];
  cancellationImpact: {
    baselineCancelledOrders: number;
    currentCancelledOrders: number;
    baselineReturnedOrders: number;
    currentReturnedOrders: number;
    lostRevenueCurrent: number;
  };
  supportingQueries: SupportingQueryEvidence[];
  hypotheses: string[];
  uncertaintyNotice: string;
  recommendedNextInvestigations: string[];
  modeUsed: 'statistical' | 'ai_synthesized';
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function pctChange(base: number, curr: number): number {
  if (base === 0) return curr === 0 ? 0 : 100;
  return Math.round(((curr - base) / Math.abs(base)) * 1000) / 10;
}

export async function runRootCauseInvestigation(params: {
  dbId: SampleDbId;
  question: string;
  targetMonth?: string;
  useAi?: boolean;
}): Promise<RootCauseReport> {
  const db = openReadOnlyDb(params.dbId);
  try {
    const q = params.question.toLowerCase();
    const metric: RootCauseReport['metric'] = /\bprofit|margin\b/.test(q)
      ? 'profit'
      : /\borders?\b/.test(q)
        ? 'orders'
        : /\baov|average order\b/.test(q)
          ? 'aov'
          : 'revenue';

    const months = db
      .prepare(
        `SELECT DISTINCT strftime('%Y-%m', order_date) AS ym
         FROM orders
         ORDER BY ym ASC`,
      )
      .all() as Array<{ ym: string }>;

    let currentLabel = months[months.length - 1]?.ym ?? '2025-12';
    let baselineLabel = months[months.length - 2]?.ym ?? '2025-11';
    let periodWhereCurr = `strftime('%Y-%m', o.order_date) = '${currentLabel}'`;
    let periodWhereBase = `strftime('%Y-%m', o.order_date) = '${baselineLabel}'`;

    if (params.targetMonth && /^\d{4}-\d{2}$/.test(params.targetMonth)) {
      const idx = months.findIndex((m) => m.ym === params.targetMonth);
      if (idx > 0) {
        currentLabel = months[idx]!.ym;
        baselineLabel = months[idx - 1]!.ym;
        periodWhereCurr = `strftime('%Y-%m', o.order_date) = '${currentLabel}'`;
        periodWhereBase = `strftime('%Y-%m', o.order_date) = '${baselineLabel}'`;
      }
    } else if (/\byoy|last year|2024|annual|this year\b/.test(q)) {
      const has2024 = months.some((m) => m.ym.startsWith('2024-'));
      if (has2024) {
        baselineLabel = '2024';
        currentLabel = '2025';
        periodWhereBase = `strftime('%Y', o.order_date) = '2024'`;
        periodWhereCurr = `strftime('%Y', o.order_date) = '2025'`;
      }
    } else if (/\bfall|drop|decreas|declin|down|lowest\b/.test(q) && months.length >= 4) {
      // Find the sharpest month-over-month drop if user asks why metric fell without specifying a month
      const monthlyAgg = db
        .prepare(
          `SELECT strftime('%Y-%m', order_date) AS ym, ROUND(SUM(total_amount), 2) AS rev
           FROM orders WHERE status != 'cancelled' GROUP BY ym ORDER BY ym ASC`,
        )
        .all() as Array<{ ym: string; rev: number }>;
      let worstDrop = 0;
      for (let i = 1; i < monthlyAgg.length; i++) {
        const prev = monthlyAgg[i - 1]!;
        const curr = monthlyAgg[i]!;
        const drop = curr.rev - prev.rev;
        if (drop < worstDrop) {
          worstDrop = drop;
          baselineLabel = prev.ym;
          currentLabel = curr.ym;
          periodWhereBase = `strftime('%Y-%m', o.order_date) = '${baselineLabel}'`;
          periodWhereCurr = `strftime('%Y-%m', o.order_date) = '${currentLabel}'`;
        }
      }
    }

    const metricExpr =
      metric === 'profit'
        ? "ROUND(SUM(oi.line_total - (oi.quantity * p.unit_cost)), 2)"
        : metric === 'orders'
          ? 'COUNT(DISTINCT o.id)'
          : metric === 'aov'
            ? 'ROUND(AVG(o.total_amount), 2)'
            : 'ROUND(SUM(o.total_amount), 2)';

    const summarySql =
      metric === 'profit'
        ? `SELECT
            ROUND(COALESCE(SUM(CASE WHEN ${periodWhereBase} THEN oi.line_total - (oi.quantity * p.unit_cost) ELSE 0 END), 0), 2) AS baseline_val,
            ROUND(COALESCE(SUM(CASE WHEN ${periodWhereCurr} THEN oi.line_total - (oi.quantity * p.unit_cost) ELSE 0 END), 0), 2) AS current_val
           FROM order_items oi
           JOIN orders o ON o.id = oi.order_id
           JOIN products p ON p.id = oi.product_id
           WHERE o.status != 'cancelled'`
        : `SELECT
            ROUND(COALESCE(CASE WHEN '${metric}' = 'orders' THEN COUNT(CASE WHEN ${periodWhereBase} THEN 1 END)
                                WHEN '${metric}' = 'aov' THEN AVG(CASE WHEN ${periodWhereBase} THEN o.total_amount END)
                                ELSE SUM(CASE WHEN ${periodWhereBase} THEN o.total_amount ELSE 0 END) END, 0), 2) AS baseline_val,
            ROUND(COALESCE(CASE WHEN '${metric}' = 'orders' THEN COUNT(CASE WHEN ${periodWhereCurr} THEN 1 END)
                                WHEN '${metric}' = 'aov' THEN AVG(CASE WHEN ${periodWhereCurr} THEN o.total_amount END)
                                ELSE SUM(CASE WHEN ${periodWhereCurr} THEN o.total_amount ELSE 0 END) END, 0), 2) AS current_val
           FROM orders o
           WHERE o.status != 'cancelled'`;

    const summaryRow = db.prepare(summarySql).get() as { baseline_val: number; current_val: number };
    const baselineValue = Number(summaryRow.baseline_val ?? 0);
    const currentValue = Number(summaryRow.current_val ?? 0);
    const absoluteDelta = round2(currentValue - baselineValue);
    const percentDelta = pctChange(baselineValue, currentValue);

    const regionSql = `SELECT
        r.name AS segment_name,
        ROUND(COALESCE(SUM(CASE WHEN ${periodWhereBase} THEN o.total_amount ELSE 0 END), 0), 2) AS baseline_val,
        ROUND(COALESCE(SUM(CASE WHEN ${periodWhereCurr} THEN o.total_amount ELSE 0 END), 0), 2) AS current_val
      FROM orders o
      JOIN regions r ON r.id = o.region_id
      WHERE o.status != 'cancelled'
      GROUP BY r.id, r.name
      ORDER BY (current_val - baseline_val) ASC`;
    const regionRows = db.prepare(regionSql).all() as Array<{
      segment_name: string;
      baseline_val: number;
      current_val: number;
    }>;

    const categorySql = `SELECT
        p.category AS segment_name,
        ROUND(COALESCE(SUM(CASE WHEN ${periodWhereBase} THEN ${
          metric === 'profit' ? 'oi.line_total - (oi.quantity * p.unit_cost)' : 'oi.line_total'
        } ELSE 0 END), 0), 2) AS baseline_val,
        ROUND(COALESCE(SUM(CASE WHEN ${periodWhereCurr} THEN ${
          metric === 'profit' ? 'oi.line_total - (oi.quantity * p.unit_cost)' : 'oi.line_total'
        } ELSE 0 END), 0), 2) AS current_val
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id
      JOIN products p ON p.id = oi.product_id
      WHERE o.status != 'cancelled'
      GROUP BY p.category
      ORDER BY (current_val - baseline_val) ASC`;
    const categoryRows = db.prepare(categorySql).all() as Array<{
      segment_name: string;
      baseline_val: number;
      current_val: number;
    }>;

    const customerSegSql = `SELECT
        c.segment AS segment_name,
        ROUND(COALESCE(SUM(CASE WHEN ${periodWhereBase} THEN o.total_amount ELSE 0 END), 0), 2) AS baseline_val,
        ROUND(COALESCE(SUM(CASE WHEN ${periodWhereCurr} THEN o.total_amount ELSE 0 END), 0), 2) AS current_val
      FROM orders o
      JOIN customers c ON c.id = o.customer_id
      WHERE o.status != 'cancelled'
      GROUP BY c.segment
      ORDER BY (current_val - baseline_val) ASC`;
    const customerSegRows = db.prepare(customerSegSql).all() as Array<{
      segment_name: string;
      baseline_val: number;
      current_val: number;
    }>;

    const productSql = `SELECT
        p.name AS segment_name,
        ROUND(COALESCE(SUM(CASE WHEN ${periodWhereBase} THEN oi.line_total ELSE 0 END), 0), 2) AS baseline_val,
        ROUND(COALESCE(SUM(CASE WHEN ${periodWhereCurr} THEN oi.line_total ELSE 0 END), 0), 2) AS current_val
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id
      JOIN products p ON p.id = oi.product_id
      WHERE o.status != 'cancelled'
      GROUP BY p.id, p.name
      ORDER BY (current_val - baseline_val) ASC
      LIMIT 6`;
    const productRows = db.prepare(productSql).all() as Array<{
      segment_name: string;
      baseline_val: number;
      current_val: number;
    }>;

    const cancelSql = `SELECT
        COUNT(CASE WHEN ${periodWhereBase} AND o.status = 'cancelled' THEN 1 END) AS base_cancel,
        COUNT(CASE WHEN ${periodWhereCurr} AND o.status = 'cancelled' THEN 1 END) AS curr_cancel,
        COUNT(CASE WHEN ${periodWhereBase} AND o.status = 'returned' THEN 1 END) AS base_return,
        COUNT(CASE WHEN ${periodWhereCurr} AND o.status = 'returned' THEN 1 END) AS curr_return,
        ROUND(COALESCE(SUM(CASE WHEN ${periodWhereCurr} AND o.status IN ('cancelled', 'returned') THEN o.total_amount ELSE 0 END), 0), 2) AS lost_rev_curr
      FROM orders o`;
    const cancelRow = db.prepare(cancelSql).get() as Record<string, unknown>;

    const totalRevDelta =
      regionRows.reduce((s, r) => s + (Number(r.current_val) - Number(r.baseline_val)), 0) || absoluteDelta || 1;

    const mapSegments = (
      dimension: ContributingSegment['dimension'],
      rows: Array<{ segment_name: string; baseline_val: number; current_val: number }>,
    ): ContributingSegment[] =>
      rows.map((r) => {
        const b = Number(r.baseline_val ?? 0);
        const c = Number(r.current_val ?? 0);
        const delta = round2(c - b);
        const share = totalRevDelta !== 0 ? Math.round((delta / Math.abs(totalRevDelta)) * 1000) / 10 : 0;
        return {
          dimension,
          name: r.segment_name,
          baselineValue: b,
          currentValue: c,
          deltaAmount: delta,
          deltaPct: pctChange(b, c),
          contributionSharePct: share,
        };
      });

    const contributingSegments: ContributingSegment[] = [
      ...mapSegments('Region', regionRows),
      ...mapSegments('Category', categoryRows),
      ...mapSegments('Customer Segment', customerSegRows),
      ...mapSegments('Product', productRows.slice(0, 4)),
    ];

    const sortedByWorst = [...contributingSegments].sort((a, b) => a.deltaAmount - b.deltaAmount);
    const worstRegion = mapSegments('Region', regionRows)[0];
    const worstCat = mapSegments('Category', categoryRows)[0];
    const worstProd = mapSegments('Product', productRows)[0];

    let hypotheses = [
      `Established Comparison: ${metric.toUpperCase()} moved from ${baselineValue.toLocaleString('en-US')} (${baselineLabel}) to ${currentValue.toLocaleString('en-US')} (${currentLabel}), a ${percentDelta >= 0 ? '+' : ''}${percentDelta}% change.`,
      worstRegion
        ? `Regional Variance: ${worstRegion.name} shifted by $${worstRegion.deltaAmount.toLocaleString('en-US')} (${worstRegion.deltaPct >= 0 ? '+' : ''}${worstRegion.deltaPct}%).`
        : '',
      worstCat
        ? `Category Variance: ${worstCat.name} recorded the largest shift of $${worstCat.deltaAmount.toLocaleString('en-US')} (${worstCat.deltaPct >= 0 ? '+' : ''}${worstCat.deltaPct}%).`
        : '',
      worstProd
        ? `SKU Driver: ${worstProd.name} changed by $${worstProd.deltaAmount.toLocaleString('en-US')} between ${baselineLabel} and ${currentLabel}.`
        : '',
      `Cancellation/Return Footprint: ${Number(cancelRow.curr_cancel ?? 0)} cancelled and ${Number(cancelRow.curr_return ?? 0)} returned orders in ${currentLabel} ($${Number(cancelRow.lost_rev_curr ?? 0).toLocaleString('en-US')} affected gross value).`,
    ].filter(Boolean);

    const uncertaintyNotice =
      'Important Statistical Caveat: Observed regional, category, and product shifts describe numerical contribution to the period variance. Relational sales records alone do not include marketing spend, competitor pricing, or external macro events and therefore cannot prove causal drivers.';

    let recommendedNextInvestigations = [
      worstRegion ? `Drill into city-level orders within ${worstRegion.name} for ${currentLabel}.` : 'Compare all 5 regions monthly.',
      worstCat ? `Inspect inventory stockouts and return rates in ${worstCat.name}.` : 'Check category gross margins.',
      'Compare customer repeat purchase rates across segments.',
    ];

    let modeUsed: RootCauseReport['modeUsed'] = 'statistical';

    if (params.useAi && isGeminiConfigured()) {
      try {
        const aiRes = await generateGeminiJson<{
          hypotheses: string[];
          recommendedNextInvestigations: string[];
        }>({
          systemInstruction: [
            'You are QueryPilot AI Data Detective.',
            'Summarize numerical variance findings strictly from the provided database numbers.',
            'NEVER claim causation where data only shows correlation or arithmetic decomposition.',
            'Clearly separate observed arithmetic contributions from testable hypotheses.',
          ].join('\n'),
          prompt: JSON.stringify({
            question: params.question,
            metric,
            baselineLabel,
            currentLabel,
            baselineValue,
            currentValue,
            percentDelta,
            topVarianceSegments: sortedByWorst.slice(0, 8),
            cancellationImpact: cancelRow,
          }),
          schema: {
            type: Type.OBJECT,
            properties: {
              hypotheses: { type: Type.ARRAY, items: { type: Type.STRING } },
              recommendedNextInvestigations: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: ['hypotheses', 'recommendedNextInvestigations'],
          },
        });
        if (aiRes.data.hypotheses?.length) hypotheses = aiRes.data.hypotheses;
        if (aiRes.data.recommendedNextInvestigations?.length) {
          recommendedNextInvestigations = aiRes.data.recommendedNextInvestigations;
        }
        modeUsed = 'ai_synthesized';
      } catch {
        // Keep deterministic grounded hypotheses
      }
    }

    const supportingQueries: SupportingQueryEvidence[] = [
      { title: `Period Comparison (${baselineLabel} vs ${currentLabel})`, sql: summarySql, rows: [summaryRow as unknown as Record<string, unknown>] },
      { title: 'Regional Variance Breakdown', sql: regionSql, rows: regionRows as unknown as Array<Record<string, unknown>> },
      { title: 'Product Category Breakdown', sql: categorySql, rows: categoryRows as unknown as Array<Record<string, unknown>> },
      { title: 'Customer Segment Breakdown', sql: customerSegSql, rows: customerSegRows as unknown as Array<Record<string, unknown>> },
    ];

    return {
      dbId: params.dbId,
      question: params.question,
      metric,
      baselineLabel,
      currentLabel,
      baselineValue,
      currentValue,
      absoluteDelta,
      percentDelta,
      contributingSegments,
      cancellationImpact: {
        baselineCancelledOrders: Number(cancelRow.base_cancel ?? 0),
        currentCancelledOrders: Number(cancelRow.curr_cancel ?? 0),
        baselineReturnedOrders: Number(cancelRow.base_return ?? 0),
        currentReturnedOrders: Number(cancelRow.curr_return ?? 0),
        lostRevenueCurrent: Number(cancelRow.lost_rev_curr ?? 0),
      },
      supportingQueries,
      hypotheses,
      uncertaintyNotice,
      recommendedNextInvestigations,
      modeUsed,
    };
  } finally {
    db.close();
  }
}
