import {
  getDashboardMetrics,
  getHistoryItemsByIds,
  inspectSchema,
  openReadOnlyDb,
  SAMPLE_DATABASES,
  type HistoryItem,
  type SampleDbId,
  type TableSchema,
} from '../db.ts';
import { inferChartConfig, type ChartConfig } from '../sqlGenerator.ts';
import { validateAndSanitizeSql } from '../sqlValidator.ts';
import type { ReportExecutiveKpis } from './report_types.ts';

export interface CollectedQueryData {
  history: HistoryItem;
  safeSql: string;
  tablesUsed: string[];
  filtersDetected: string[];
  operationsDetected: string[];
  columns: string[];
  rows: Array<Record<string, unknown>>;
  chartConfig: ChartConfig;
}

export interface AnalyzedSessionBundle {
  dbId: SampleDbId;
  dbLabel: string;
  schemaTables: TableSchema[];
  executiveKpis: ReportExecutiveKpis;
  collectedQueries: CollectedQueryData[];
  skippedFailedCount: number;
  allTablesUsed: string[];
  totalRowsAnalyzed: number;
}

function extractSqlOperations(sql: string): { filters: string[]; ops: string[] } {
  const filters: string[] = [];
  const ops: string[] = [];

  const whereMatch = sql.match(/\bWHERE\b([\s\S]*?)(?:\bGROUP BY\b|\bORDER BY\b|\bLIMIT\b|$)/i);
  if (whereMatch && whereMatch[1]) {
    const cleanedWhere = whereMatch[1].replace(/\s+/g, ' ').trim();
    if (cleanedWhere) filters.push(cleanedWhere);
  }

  if (/\bJOIN\b/i.test(sql)) ops.push('Relational JOIN');
  if (/\bGROUP BY\b/i.test(sql)) ops.push('GROUP BY Aggregation');
  if (/\b(SUM|AVG|COUNT|MIN|MAX)\s*\(/i.test(sql)) ops.push('Aggregate Functions (SUM/AVG/COUNT)');
  if (/\bORDER BY\b/i.test(sql)) ops.push('Sorted Ranking');
  if (/\bWITH\b/i.test(sql)) ops.push('Common Table Expression (CTE)');
  if (/\bOVER\s*\(/i.test(sql)) ops.push('Window Function');
  if (/\bstrftime\b/i.test(sql)) ops.push('Time-Series Date Grouping');

  return { filters, ops };
}

export function analyzeSelectedQueries(params: {
  dbId: SampleDbId;
  queryIds: number[];
}): AnalyzedSessionBundle {
  const historyItems = getHistoryItemsByIds(params.queryIds);
  const schemaTables = inspectSchema(params.dbId);
  const dash = getDashboardMetrics(params.dbId);
  const db = openReadOnlyDb(params.dbId);

  const collectedQueries: CollectedQueryData[] = [];
  let skippedFailedCount = 0;

  try {
    for (const item of historyItems) {
      // Strictly exclude failed queries from successful report findings
      if (item.status !== 'success') {
        skippedFailedCount++;
        continue;
      }

      try {
        const validated = validateAndSanitizeSql(item.sqlQuery);
        const queryDb = item.dbId === params.dbId ? db : openReadOnlyDb(item.dbId);
        let rows: Array<Record<string, unknown>> = [];
        let columns: string[] = [];

        try {
          const stmt = queryDb.prepare(validated.safeSql);
          rows = stmt.all() as Array<Record<string, unknown>>;
          columns =
            rows.length > 0
              ? Object.keys(rows[0]!)
              : (stmt.columns?.() ?? []).map((c) => c.name);
        } finally {
          if (queryDb !== db) {
            queryDb.close();
          }
        }

        const chartConfig = inferChartConfig(columns, rows);
        const { filters, ops } = extractSqlOperations(validated.safeSql);

        collectedQueries.push({
          history: item,
          safeSql: validated.safeSql,
          tablesUsed: validated.tablesUsed,
          filtersDetected: filters,
          operationsDetected: ops,
          columns,
          rows,
          chartConfig,
        });
      } catch {
        skippedFailedCount++;
      }
    }
  } finally {
    db.close();
  }

  if (collectedQueries.length === 0) {
    throw new Error(
      'No successfully executed queries were available for report generation. Run at least one query in Explore and select it.',
    );
  }

  const allTablesSet = new Set<string>();
  let totalRowsAnalyzed = 0;
  for (const q of collectedQueries) {
    for (const t of q.tablesUsed) allTablesSet.add(t);
    totalRowsAnalyzed += q.rows.length;
  }

  return {
    dbId: params.dbId,
    dbLabel: SAMPLE_DATABASES[params.dbId].label,
    schemaTables,
    executiveKpis: {
      totalRevenue: dash.kpis.totalRevenue,
      totalOrders: dash.kpis.totalOrders,
      totalCustomers: dash.kpis.totalCustomers,
      averageOrderValue: dash.kpis.averageOrderValue,
      topRegion: dash.revenueByRegion[0]?.region,
      topCategory: dash.revenueByCategory[0]?.category,
    },
    collectedQueries,
    skippedFailedCount,
    allTablesUsed: Array.from(allTablesSet),
    totalRowsAnalyzed,
  };
}
