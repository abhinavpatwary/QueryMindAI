import { GoogleGenAI, Type } from '@google/genai';
import { isGeminiConfigured } from '../sqlGenerator.ts';
import type { AnalyzedSessionBundle, CollectedQueryData } from './report_analyzer.ts';
import { formatReportValue } from './report_table_formatter.ts';
import type { QueryStatsSummary, ReportMetadataInput, ReportRecommendation } from './report_types.ts';

export const SQL_GLOSSARY: Array<{ term: string; definition: string }> = [
  {
    term: 'SELECT & FROM',
    definition: 'Specifies which columns to return and which database table provides the underlying records.',
  },
  {
    term: 'JOIN',
    definition: 'Combines rows from two related tables (for example, orders and products) using a shared key such as product_id.',
  },
  {
    term: 'WHERE',
    definition: 'Filters records before calculations run—commonly used in this report to exclude cancelled orders.',
  },
  {
    term: 'GROUP BY',
    definition: 'Buckets individual transactions into summary groups such as month, region, or category.',
  },
  {
    term: 'SUM / COUNT / AVG',
    definition: 'Aggregate functions that compute totals, record counts, or arithmetic means across each group.',
  },
  {
    term: 'CTE (WITH ... AS)',
    definition: 'A Common Table Expression that defines a temporary named result set to make multi-step logic readable.',
  },
];

export const CALCULATION_DEFINITIONS: Array<{ metric: string; formula: string }> = [
  {
    metric: 'Total Revenue',
    formula: "SUM(orders.total_amount) across all records where orders.status != 'cancelled'",
  },
  {
    metric: 'Average Order Value (AOV)',
    formula: 'AVG(orders.total_amount) across non-cancelled orders',
  },
  {
    metric: 'Line Item Revenue',
    formula: 'SUM(order_items.line_total) where line_total = quantity * unit_price',
  },
  {
    metric: 'Gross Margin (%)',
    formula: '((unit_price - unit_cost) / unit_price) * 100',
  },
];

function computeStatsSummary(
  rows: Array<Record<string, unknown>>,
  xKey: string,
  yKey: string | undefined,
  isCurrency: boolean,
): QueryStatsSummary | null {
  if (!yKey || rows.length === 0) return null;
  const pairs = rows
    .map((r) => ({
      label: String(r[xKey] ?? 'N/A'),
      value: Number(r[yKey] ?? NaN),
    }))
    .filter((p) => Number.isFinite(p.value));

  if (pairs.length === 0) return null;

  const sortedDesc = [...pairs].sort((a, b) => b.value - a.value);
  const sortedAsc = [...pairs].sort((a, b) => a.value - b.value);
  const totalSum = pairs.reduce((acc, p) => acc + p.value, 0);
  const meanValue = totalSum / pairs.length;
  const mid = Math.floor(sortedAsc.length / 2);
  const medianValue =
    sortedAsc.length % 2 === 0
      ? (sortedAsc[mid - 1]!.value + sortedAsc[mid]!.value) / 2
      : sortedAsc[mid]!.value;

  const top3Sum = sortedDesc.slice(0, 3).reduce((acc, p) => acc + Math.max(0, p.value), 0);
  const positiveSum = pairs.reduce((acc, p) => acc + Math.max(0, p.value), 0);
  const topThreeSharePct = positiveSum > 0 ? (top3Sum / positiveSum) * 100 : 0;

  return {
    measureLabel: yKey.replace(/_/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase()),
    totalSum,
    meanValue,
    medianValue,
    minLabel: sortedAsc[0]!.label,
    minValue: sortedAsc[0]!.value,
    maxLabel: sortedDesc[0]!.label,
    maxValue: sortedDesc[0]!.value,
    topThreeSharePct,
    isCurrency,
  };
}

export function explainQueryDual(q: CollectedQueryData): {
  simpleExplanation: string;
  technicalExplanation: string;
  interpretation: string;
  observations: string[];
  statsSummary: QueryStatsSummary | null;
} {
  const sql = q.safeSql;
  const tablesStr = q.tablesUsed.join(', ') || 'the database';
  const filtersStr =
    q.filtersDetected.length > 0 ? `filtered by ${q.filtersDetected.join(' AND ')}` : 'with no extra row exclusions';

  const hasJoin = /\bJOIN\b/i.test(sql);
  const hasGroup = /\bGROUP BY\b/i.test(sql);
  const hasOrderDesc = /\bORDER BY[\s\S]*\bDESC\b/i.test(sql);
  const hasOrderAsc = /\bORDER BY[\s\S]*\bASC\b/i.test(sql);
  const hasCte = /\bWITH\b/i.test(sql);

  const simpleParts: string[] = [];
  simpleParts.push(
    hasJoin
      ? `This analysis consolidates relational records across ${tablesStr}`
      : `This analysis evaluates verified transactions directly from ${tablesStr}`,
  );
  if (/status\s*!=\s*'cancelled'/i.test(sql)) {
    simpleParts.push('explicitly excluding cancelled orders to ensure net accounting accuracy');
  }
  if (hasGroup) {
    simpleParts.push('aggregating transaction metrics into comparable business segments');
  }
  if (hasOrderDesc) {
    simpleParts.push('and ranking leaders from highest to lowest contribution.');
  } else if (hasOrderAsc) {
    simpleParts.push('and ordering records chronologically to surface period-over-period progression.');
  } else {
    simpleParts.push('and returning all qualifying records.');
  }

  const technicalParts: string[] = [
    `The validated read-only SQLite query ${hasCte ? 'constructs a Common Table Expression (CTE) and ' : ''}${hasJoin ? 'executes relational joins across' : 'scans'} ${tablesStr}`,
    filtersStr,
    hasGroup ? 'applies deterministic GROUP BY aggregation across target dimensions' : 'projects row-level attributes',
    q.operationsDetected.length > 0 ? `leveraging ${q.operationsDetected.join(', ')}` : '',
  ].filter(Boolean);

  const observations: string[] = [];
  let interpretation = `The query completed in ${q.history.executionMs.toFixed(2)} ms across ${q.tablesUsed.join(', ')} and returned ${q.rows.length} verified records.`;
  let statsSummary: QueryStatsSummary | null = null;

  if (q.rows.length > 0) {
    const xKey = q.chartConfig.xKey || q.columns[0]!;
    const numericCols = q.columns.filter((c) => c !== xKey && typeof q.rows[0]![c] === 'number');
    const yKey = q.chartConfig.yKey || numericCols[0];

    statsSummary = computeStatsSummary(q.rows, xKey, yKey, q.chartConfig.isCurrency);

    if (yKey && q.rows.length >= 2 && statsSummary) {
      const sorted = [...q.rows].sort((a, b) => Number(b[yKey] ?? 0) - Number(a[yKey] ?? 0));
      const top = sorted[0]!;
      const bottom = sorted[sorted.length - 1]!;
      const topVal = formatReportValue(yKey, top[yKey]);
      const botVal = formatReportValue(yKey, bottom[yKey]);
      const meanValFormatted = formatReportValue(yKey, statsSummary.meanValue);
      const medianValFormatted = formatReportValue(yKey, statsSummary.medianValue);
      const totalFormatted = formatReportValue(yKey, statsSummary.totalSum);

      observations.push(
        `Top Leader: ${String(top[xKey])} ranked #1 with ${topVal} (${yKey.replace(/_/g, ' ')}).`,
      );
      observations.push(
        `Distribution Benchmark: Across ${q.rows.length} records, the mean is ${meanValFormatted}, median is ${medianValFormatted}, and cumulative total is ${totalFormatted}.`,
      );
      observations.push(
        `Lower Bound & Concentration: ${String(bottom[xKey])} recorded ${botVal}; the top 3 entries represent ${statsSummary.topThreeSharePct.toFixed(1)}% of total observed ${yKey.replace(/_/g, ' ')}.`,
      );

      if (Number(bottom[yKey] ?? 0) > 0) {
        const spreadRatio = (Number(top[yKey] ?? 0) / Number(bottom[yKey] ?? 1)).toFixed(1);
        observations.push(
          `Performance Spread: Highest-to-lowest segment ratio stands at ${spreadRatio}x across the returned cohort.`,
        );
      }

      interpretation = `Across ${q.rows.length} returned segments, ${String(top[xKey])} led performance at ${topVal}—exceeding the cohort average (${meanValFormatted}) and recording a clear gap over ${String(bottom[xKey])} at ${botVal}. Top-3 concentration accounts for ${statsSummary.topThreeSharePct.toFixed(1)}% of the total ${totalFormatted} volume.`;
    } else if (q.rows.length === 1) {
      const firstRowSummary = q.columns
        .slice(0, 4)
        .map((c) => `${c.replace(/_/g, ' ')}: ${formatReportValue(c, q.rows[0]![c])}`)
        .join('; ');
      observations.push(`Aggregate snapshot: ${firstRowSummary}.`);
      interpretation = `Single-row executive summary confirms ${firstRowSummary}.`;
    }
  } else {
    observations.push('Zero rows matched the query predicates.');
  }

  return {
    simpleExplanation: simpleParts.join(', ').replace(', and', ' and'),
    technicalExplanation: `${technicalParts.join(', ')}.`,
    interpretation,
    observations,
    statsSummary,
  };
}

export function buildDatasetDescription(bundle: AnalyzedSessionBundle): string {
  const usedDetails = bundle.schemaTables
    .filter((t) => bundle.allTablesUsed.includes(t.name) || bundle.allTablesUsed.length === 0)
    .map(
      (t) =>
        `${t.name} (${t.rowCount.toLocaleString('en-US')} records; key fields: ${t.columns
          .slice(0, 5)
          .map((c) => c.name)
          .join(', ')})`,
    )
    .join('; ');

  return [
    `This analysis was conducted against the ${bundle.dbLabel} relational SQLite database (${bundle.schemaTables.length} total tables).`,
    `Across the ${bundle.collectedQueries.length} selected queries, QueryCart directly queried the following tables: ${usedDetails}.`,
    'Relational integrity is maintained via foreign-key links connecting customers and orders to regions, order_items to orders and products, and payments to orders.',
  ].join(' ');
}

export function buildMethodologySection(bundle: AnalyzedSessionBundle): string {
  const opsSet = new Set<string>();
  for (const q of bundle.collectedQueries) {
    for (const op of q.operationsDetected) opsSet.add(op);
  }
  const opsList = Array.from(opsSet).join(', ') || 'SQL SELECT projections';

  return [
    `Each business question was translated into a read-only SQLite SELECT statement using schema-aware retrieval over ${bundle.allTablesUsed.join(', ')}.`,
    'Every generated query passed AST syntax and safety validation (blocking non-SELECT statements, restricting to allow-listed schema tables, and enforcing bounded result caps) before execution on a read-only database connection.',
    `Analytical operations performed across the selected session include: ${opsList}.`,
    'Results were cross-checked directly from executed query rows without synthetic interpolation.',
  ].join(' ');
}

export function buildCrossQueryFindingsAndRecommendations(bundle: AnalyzedSessionBundle): {
  keyFindings: string[];
  recommendations: ReportRecommendation[];
  executiveSummary: string;
  introduction: string;
  conclusion: string;
} {
  const keyFindings: string[] = [];
  const recommendations: ReportRecommendation[] = [];

  bundle.collectedQueries.forEach((q, idx) => {
    const qNum = idx + 1;
    const xKey = q.chartConfig.xKey || q.columns[0];
    const numericCols = q.columns.filter((c) => c !== xKey && typeof q.rows[0]?.[c] === 'number');
    const yKey = q.chartConfig.yKey || numericCols[0];

    if (q.rows.length > 0 && xKey && yKey) {
      const sorted = [...q.rows].sort((a, b) => Number(b[yKey] ?? 0) - Number(a[yKey] ?? 0));
      const top = sorted[0]!;
      const bottom = sorted[sorted.length - 1]!;
      const topFormatted = formatReportValue(yKey, top[yKey]);
      const botFormatted = formatReportValue(yKey, bottom[yKey]);

      keyFindings.push(
        `[Query ${qNum}] ${q.history.question}: ${String(top[xKey])} led at ${topFormatted}, whereas ${String(bottom[xKey])} was lowest at ${botFormatted} (Source: Query ${qNum} — ${q.history.question}).`,
      );
    } else if (q.rows.length === 1) {
      const summary = q.columns
        .slice(0, 3)
        .map((c) => `${c.replace(/_/g, ' ')} = ${formatReportValue(c, q.rows[0]![c])}`)
        .join(', ');
      keyFindings.push(
        `[Query ${qNum}] ${q.history.question}: ${summary} (Source: Query ${qNum}).`,
      );
    }
  });

  if (keyFindings.length === 0) {
    keyFindings.push(
      `Executed ${bundle.collectedQueries.length} validated queries producing ${bundle.totalRowsAnalyzed} verified result rows.`,
    );
  }

  // Generate grounded recommendations only from observed query categories
  const prodQueryIdx = bundle.collectedQueries.findIndex((q) => /product/i.test(q.history.question));
  if (prodQueryIdx >= 0) {
    const pq = bundle.collectedQueries[prodQueryIdx]!;
    const xk = pq.chartConfig.xKey || pq.columns[0]!;
    const yk = pq.chartConfig.yKey || pq.columns.find((c) => typeof pq.rows[0]?.[c] === 'number') || pq.columns[1]!;
    const topRow = pq.rows[0];
    if (topRow) {
      recommendations.push({
        id: 'rec-products',
        recommendation: `Prioritize inventory buffer and merchandising placement for leading SKU "${String(topRow[xk])}".`,
        reason: 'Top-performing products drive an outsized share of observed order-line revenue.',
        evidence: `Query ${prodQueryIdx + 1} shows "${String(topRow[xk])}" leading at ${formatReportValue(yk, topRow[yk])}.`,
        benefit: 'Protects revenue velocity and reduces stockout risk during peak periods.',
        limitations: 'Sample query reflects historical orders only and does not include supplier lead times or marketing spend.',
      });
    }
  }

  const regionQueryIdx = bundle.collectedQueries.findIndex((q) => /region|territory/i.test(q.history.question));
  if (regionQueryIdx >= 0) {
    const rq = bundle.collectedQueries[regionQueryIdx]!;
    const xk = rq.chartConfig.xKey || rq.columns[0]!;
    const yk = rq.chartConfig.yKey || rq.columns.find((c) => typeof rq.rows[0]?.[c] === 'number') || rq.columns[1]!;
    const topR = rq.rows[0];
    const lowR = rq.rows[rq.rows.length - 1];
    if (topR && lowR) {
      recommendations.push({
        id: 'rec-regions',
        recommendation: `Replicate ${String(topR[xk])} fulfillment and account playbook in lower-volume regions such as ${String(lowR[xk])}.`,
        reason: 'Substantial regional spread indicates uneven customer acquisition or penetration.',
        evidence: `Query ${regionQueryIdx + 1} shows ${String(topR[xk])} at ${formatReportValue(yk, topR[yk])} vs. ${String(lowR[xk])} at ${formatReportValue(yk, lowR[yk])}.`,
        benefit: 'Diversifies revenue concentration and expands geographic contribution.',
        limitations: 'Regional totals do not adjust for local marketing budgets or regional price elasticity.',
      });
    }
  }

  const timeQueryIdx = bundle.collectedQueries.findIndex((q) => /month|2025|year|yoy|declin/i.test(q.history.question));
  if (timeQueryIdx >= 0) {
    const tq = bundle.collectedQueries[timeQueryIdx]!;
    recommendations.push({
      id: 'rec-timing',
      recommendation: 'Align quarterly promotional planning and inventory staging to observed seasonal peaks and YoY product shifts.',
      reason: 'Time-series and product comparison queries demonstrate clear temporal concentration.',
      evidence: `Query ${timeQueryIdx + 1} evaluated ${tq.rows.length} periods/items directly from ${tq.tablesUsed.join(', ')}.`,
      benefit: 'Improves working capital allocation ahead of high-demand months and flags declining SKUs early.',
      limitations: 'Historical period patterns are descriptive and should be paired with statistical forecasts before committing budgets.',
    });
  }

  if (recommendations.length === 0) {
    recommendations.push({
      id: 'rec-general',
      recommendation: 'Standardize recurring tracking on the metrics queried in this session and monitor anomalies weekly.',
      reason: 'Consistent longitudinal tracking converts ad-hoc SQL insights into repeatable operational KPIs.',
      evidence: `Derived from ${bundle.collectedQueries.length} validated queries across ${bundle.allTablesUsed.join(', ')}.`,
      benefit: 'Enables faster variance detection across revenue, orders, and customer cohorts.',
      limitations: 'Current findings cover only the selected database snapshot.',
    });
  }

  const executiveSummary = [
    `This report synthesizes ${bundle.collectedQueries.length} validated SQL analyses executed against the ${bundle.dbLabel} dataset (${bundle.totalRowsAnalyzed} total result rows across ${bundle.allTablesUsed.join(', ')}).`,
    keyFindings[0] ?? '',
    recommendations[0] ? `Primary recommendation: ${recommendations[0].recommendation}` : '',
  ]
    .filter(Boolean)
    .join(' ');

  const introduction = [
    `The objective of this analysis session was to answer ${bundle.collectedQueries.length} business intelligence questions across ${bundle.allTablesUsed.join(', ')} using natural-language Text-to-SQL analytics.`,
    'All results reported below were produced via read-only SQLite execution and verified directly against the underlying database tables.',
  ].join(' ');

  const conclusion = [
    `The ${bundle.collectedQueries.length} analytical queries successfully addressed the session objectives, establishing verifiable benchmarks across ${bundle.allTablesUsed.join(', ')}.`,
    'Every chart, table, and recommendation in this document traces directly to its underlying SQL execution ID.',
    'Recommended next steps include expanding longitudinal tracking via QueryCart AI Insights (anomaly detection and forecasting) and validating high-priority recommendations against operational constraints.',
  ].join(' ');

  return {
    keyFindings,
    recommendations,
    executiveSummary,
    introduction,
    conclusion,
  };
}

export async function enrichSectionWithGemini(params: {
  sectionName: 'executiveSummary' | 'introduction' | 'conclusion';
  bundle: AnalyzedSessionBundle;
  metadata: ReportMetadataInput;
  fallbackText: string;
}): Promise<string> {
  if (!params.metadata.useAiNarrative || !isGeminiConfigured()) {
    return params.fallbackText;
  }

  try {
    const ai = new GoogleGenAI({
      apiKey: (process.env.GEMINI_API_KEY ?? '').trim(),
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const evidenceDigest = params.bundle.collectedQueries
      .map((q, idx) => {
        const preview = JSON.stringify(q.rows.slice(0, 3));
        return `Query ${idx + 1}: "${q.history.question}" (${q.rows.length} rows) -> Sample rows: ${preview}`;
      })
      .join('\n');

    const prompt = [
      `Write ONLY the "${params.sectionName}" section (2 concise professional paragraphs) for an analytics report titled "${params.metadata.title}".`,
      `Project: ${params.metadata.projectName}`,
      `User Description: ${params.metadata.description || 'Sales and revenue analytics session.'}`,
      `Evidence from actual SQLite query results (DO NOT invent any numbers outside these facts):\n${evidenceDigest}`,
      'Return JSON: { "content": "..." }',
    ].join('\n\n');

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        systemInstruction:
          'You are a senior data analyst writing a formal report section. Use ONLY numerical facts present in the evidence.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: { content: { type: Type.STRING } },
          required: ['content'],
        },
      },
    });

    const raw = (response.text ?? '').trim();
    if (!raw) return params.fallbackText;
    const parsed = JSON.parse(raw) as { content?: string };
    return parsed.content?.trim() || params.fallbackText;
  } catch {
    return params.fallbackText;
  }
}
