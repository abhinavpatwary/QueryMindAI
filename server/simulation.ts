import { openReadOnlyDb, type SampleDbId } from './db.ts';

export interface SimulationAssumptions {
  priceChangePct: number;
  priceElasticity: number;
  marketingSpendChangePct: number;
  marketingLiftFactor: number;
  churnReductionPct: number;
  demandShiftPct: number;
  newRegionExpansionPct: number;
}

export interface SimulationScenarioResult {
  dbId: SampleDbId;
  prompt: string;
  baseline: {
    annualizedRevenue: number;
    grossProfit: number;
    grossMarginPct: number;
    orderCount: number;
    averageOrderValue: number;
    repeatCustomerSharePct: number;
    historicalPeriodLabel: string;
  };
  assumptions: SimulationAssumptions;
  projected: {
    revenue: number;
    grossProfit: number;
    grossMarginPct: number;
    orderCount: number;
    averageOrderValue: number;
    revenueDelta: number;
    revenueDeltaPct: number;
    profitDelta: number;
    profitDeltaPct: number;
  };
  monthlyComparison: Array<{
    month: string;
    baselineRevenue: number;
    simulatedRevenue: number;
    baselineProfit: number;
    simulatedProfit: number;
  }>;
  formulaBreakdown: string[];
  limitations: string[];
  disclaimer: string;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function parseSimulationPrompt(prompt: string): Partial<SimulationAssumptions> {
  const q = prompt.toLowerCase();
  const patch: Partial<SimulationAssumptions> = {};

  const pctMatch = q.match(/(-?\d+(?:\.\d+)?)\s*%/);
  const mag = pctMatch ? Number(pctMatch[1]) : 10;

  if (/\bprice|pricing\b/.test(q)) {
    patch.priceChangePct = /\bdecrease|cut|drop|lower|discount\b/.test(q) ? -Math.abs(mag) : Math.abs(mag);
  }
  if (/\bmarketing|ad spend|advertising|campaign\b/.test(q)) {
    patch.marketingSpendChangePct = /\bdecrease|cut|reduce\b/.test(q) ? -Math.abs(mag) : Math.abs(mag);
  }
  if (/\bchurn|retention\b/.test(q)) {
    patch.churnReductionPct = /\bdecrease|reduce|drop|lower\b/.test(q) ? Math.abs(mag) : -Math.abs(mag);
  }
  if (/\bdemand|volume|traffic\b/.test(q)) {
    patch.demandShiftPct = /\bdecrease|drop|fall|decline\b/.test(q) ? -Math.abs(mag) : Math.abs(mag);
  }
  if (/\bregion|expand|expansion|market\b/.test(q)) {
    patch.newRegionExpansionPct = Math.min(40, Math.max(5, pctMatch ? Math.abs(mag) : 12));
  }

  return patch;
}

export function runBusinessSimulation(params: {
  dbId: SampleDbId;
  prompt?: string;
  assumptions?: Partial<SimulationAssumptions>;
}): SimulationScenarioResult {
  const parsed = params.prompt ? parseSimulationPrompt(params.prompt) : {};
  const assumptions: SimulationAssumptions = {
    priceChangePct: Number(params.assumptions?.priceChangePct ?? parsed.priceChangePct ?? 0),
    priceElasticity: Number(params.assumptions?.priceElasticity ?? -0.6),
    marketingSpendChangePct: Number(
      params.assumptions?.marketingSpendChangePct ?? parsed.marketingSpendChangePct ?? 0,
    ),
    marketingLiftFactor: Number(params.assumptions?.marketingLiftFactor ?? 0.35),
    churnReductionPct: Number(params.assumptions?.churnReductionPct ?? parsed.churnReductionPct ?? 0),
    demandShiftPct: Number(params.assumptions?.demandShiftPct ?? parsed.demandShiftPct ?? 0),
    newRegionExpansionPct: Number(
      params.assumptions?.newRegionExpansionPct ?? parsed.newRegionExpansionPct ?? 0,
    ),
  };

  const db = openReadOnlyDb(params.dbId);
  try {
    const revRow = db
      .prepare(
        `SELECT
          ROUND(COALESCE(SUM(oi.line_total), 0), 2) AS revenue,
          ROUND(COALESCE(SUM(oi.quantity * p.unit_cost), 0), 2) AS cogs,
          COUNT(DISTINCT o.id) AS orders
         FROM order_items oi
         JOIN orders o ON o.id = oi.order_id
         JOIN products p ON p.id = oi.product_id
         WHERE o.status != 'cancelled'`,
      )
      .get() as { revenue: number; cogs: number; orders: number };

    const repeatRow = db
      .prepare(
        `SELECT
          COUNT(*) AS total_buyers,
          SUM(CASE WHEN order_cnt >= 2 THEN 1 ELSE 0 END) AS repeat_buyers
         FROM (
           SELECT customer_id, COUNT(*) AS order_cnt
           FROM orders WHERE status != 'cancelled' GROUP BY customer_id
         )`,
      )
      .get() as { total_buyers: number; repeat_buyers: number };

    const monthlyRows = db
      .prepare(
        `SELECT
          strftime('%Y-%m', o.order_date) AS month,
          ROUND(SUM(oi.line_total), 2) AS revenue,
          ROUND(SUM(oi.line_total - (oi.quantity * p.unit_cost)), 2) AS profit
         FROM order_items oi
         JOIN orders o ON o.id = oi.order_id
         JOIN products p ON p.id = oi.product_id
         WHERE o.status != 'cancelled'
         GROUP BY month
         ORDER BY month ASC`,
      )
      .all() as Array<{ month: string; revenue: number; profit: number }>;

    const baseRev = Number(revRow.revenue ?? 0);
    const baseCogs = Number(revRow.cogs ?? 0);
    const baseProfit = round2(baseRev - baseCogs);
    const baseOrders = Number(revRow.orders ?? 0);
    const baseAov = baseOrders > 0 ? round2(baseRev / baseOrders) : 0;
    const baseMarginPct = baseRev > 0 ? Math.round((baseProfit / baseRev) * 1000) / 10 : 0;
    const repeatShare =
      Number(repeatRow.total_buyers) > 0
        ? Math.round((Number(repeatRow.repeat_buyers) / Number(repeatRow.total_buyers)) * 1000) / 10
        : 0;

    // Transparent Scenario Multiplier Model
    const priceMult = 1 + assumptions.priceChangePct / 100;
    const priceDemandMult = Math.max(0.2, 1 + (assumptions.priceChangePct / 100) * assumptions.priceElasticity);
    const marketingVolumeMult = Math.max(
      0.3,
      1 + (assumptions.marketingSpendChangePct / 100) * assumptions.marketingLiftFactor,
    );
    const churnRetentionMult = Math.max(0.5, 1 + (assumptions.churnReductionPct / 100) * 0.75);
    const demandShiftMult = Math.max(0.2, 1 + assumptions.demandShiftPct / 100);
    const expansionMult = Math.max(0.5, 1 + assumptions.newRegionExpansionPct / 100);

    const volumeMultiplier =
      priceDemandMult * marketingVolumeMult * churnRetentionMult * demandShiftMult * expansionMult;
    const revenueMultiplier = priceMult * volumeMultiplier;

    const projRev = round2(baseRev * revenueMultiplier);
    const projCogs = round2(baseCogs * volumeMultiplier);
    const projProfit = round2(projRev - projCogs);
    const projOrders = Math.max(0, Math.round(baseOrders * volumeMultiplier));
    const projAov = projOrders > 0 ? round2(projRev / projOrders) : 0;
    const projMarginPct = projRev > 0 ? Math.round((projProfit / projRev) * 1000) / 10 : 0;

    const recentMonths = monthlyRows.slice(-12);
    const monthlyComparison = recentMonths.map((m) => {
      const mRev = Number(m.revenue);
      const mProf = Number(m.profit);
      const mCogs = Math.max(0, mRev - mProf);
      const simRev = round2(mRev * revenueMultiplier);
      const simCogs = round2(mCogs * volumeMultiplier);
      return {
        month: m.month,
        baselineRevenue: mRev,
        simulatedRevenue: simRev,
        baselineProfit: mProf,
        simulatedProfit: round2(simRev - simCogs),
      };
    });

    const formulaBreakdown = [
      `Price Factor: (1 + ${assumptions.priceChangePct}%) = ${priceMult.toFixed(3)}x unit price; elasticity (${assumptions.priceElasticity}) yields ${priceDemandMult.toFixed(3)}x unit volume.`,
      `Marketing Spend Factor: ${assumptions.marketingSpendChangePct}% change * ${assumptions.marketingLiftFactor} lift coefficient = ${marketingVolumeMult.toFixed(3)}x volume.`,
      `Churn / Retention Factor: ${assumptions.churnReductionPct}% churn reduction * 0.75 active-buyer lift = ${churnRetentionMult.toFixed(3)}x volume.`,
      `Demand & Expansion Factor: ${assumptions.demandShiftPct}% organic demand * ${assumptions.newRegionExpansionPct}% new-region capture = ${(demandShiftMult * expansionMult).toFixed(3)}x volume.`,
      `Combined Multipliers: Volume ${volumeMultiplier.toFixed(3)}x · Gross Revenue ${revenueMultiplier.toFixed(3)}x (COGS scales linearly with unit volume, not price).`,
    ];

    const limitations = [
      'Price elasticity and marketing lift coefficients are modeled scenario parameters, not econometrically fitted from ad-impression logs (the database does not store ad spend or elasticity experiments).',
      'Fixed overhead, warehouse fulfillment capacity limits, and competitive retaliation are not modeled.',
    ];

    return {
      dbId: params.dbId,
      prompt: params.prompt || 'Custom Parameterized Scenario',
      baseline: {
        annualizedRevenue: baseRev,
        grossProfit: baseProfit,
        grossMarginPct: baseMarginPct,
        orderCount: baseOrders,
        averageOrderValue: baseAov,
        repeatCustomerSharePct: repeatShare,
        historicalPeriodLabel:
          recentMonths.length > 0
            ? `${recentMonths[0]!.month} to ${recentMonths[recentMonths.length - 1]!.month}`
            : 'All historical periods',
      },
      assumptions,
      projected: {
        revenue: projRev,
        grossProfit: projProfit,
        grossMarginPct: projMarginPct,
        orderCount: projOrders,
        averageOrderValue: projAov,
        revenueDelta: round2(projRev - baseRev),
        revenueDeltaPct: baseRev > 0 ? Math.round(((projRev - baseRev) / baseRev) * 1000) / 10 : 0,
        profitDelta: round2(projProfit - baseProfit),
        profitDeltaPct:
          baseProfit !== 0 ? Math.round(((projProfit - baseProfit) / Math.abs(baseProfit)) * 1000) / 10 : 0,
      },
      monthlyComparison,
      formulaBreakdown,
      limitations,
      disclaimer:
        'Hypothetical Simulation — Not an Actual Result or Guaranteed Outcome. Baseline figures come from live SQLite records; simulated figures apply your explicit adjustable assumptions.',
    };
  } finally {
    db.close();
  }
}
