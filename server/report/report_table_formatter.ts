import type { FormattedReportTable } from './report_types.ts';

function isCurrencyCol(colName: string): boolean {
  return /revenue|sales|amount|spent|price|cost|value|gross|aov|change/i.test(colName) &&
    !/pct|percent|count|orders|units|qty/i.test(colName);
}

function isPercentCol(colName: string): boolean {
  return /pct|percent|rate|share|margin/i.test(colName);
}

export function formatReportValue(colName: string, raw: unknown): string {
  if (raw === null || raw === undefined) return '—';
  if (typeof raw === 'number') {
    if (isCurrencyCol(colName)) {
      return `$${raw.toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`;
    }
    if (isPercentCol(colName)) {
      return `${raw.toFixed(1)}%`;
    }
    return Number.isInteger(raw)
      ? raw.toLocaleString('en-US')
      : raw.toLocaleString('en-US', { maximumFractionDigits: 2 });
  }
  return String(raw);
}

export function formatReportTable(params: {
  queryIndex: number;
  queryTitle: string;
  columns: string[];
  rows: Array<Record<string, unknown>>;
}): FormattedReportTable {
  const { queryIndex, queryTitle, columns, rows } = params;
  const maxMainRows = 12;

  const formattedColumns = columns.map((col) => {
    const firstVal = rows[0]?.[col];
    const align: 'left' | 'right' = typeof firstVal === 'number' ? 'right' : 'left';
    return {
      key: col,
      label: col
        .replace(/_/g, ' ')
        .replace(/\b\w/g, (m) => m.toUpperCase()),
      align,
    };
  });

  const formatRow = (row: Record<string, unknown>): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const col of columns) {
      out[col] = formatReportValue(col, row[col]);
    }
    return out;
  };

  const fullRows = rows.map(formatRow);
  const summaryRows = fullRows.slice(0, maxMainRows);
  const wasTruncated = fullRows.length > maxMainRows;

  return {
    caption: `Table ${queryIndex}: ${queryTitle}`,
    sourceRef: `Source: Query ${queryIndex} — ${queryTitle}`,
    columns: formattedColumns,
    summaryRows,
    fullRows,
    wasTruncated,
    totalRowCount: fullRows.length,
  };
}
