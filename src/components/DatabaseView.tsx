import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Database, Key, Link2, Table2 } from 'lucide-react';
import type { HealthResponse, SampleDbId, TableSchema } from '../types';

export interface DatabaseViewProps {
  health: HealthResponse | null;
  selectedDbId: SampleDbId;
  onSelectDbId: (dbId: SampleDbId) => void;
  onOpenExploreWithQuestion: (question: string) => void;
}

interface SchemaResponse {
  dbId: SampleDbId;
  label: string;
  tables: TableSchema[];
  totalRows: number;
  preview?: {
    columns: string[];
    rows: Array<Record<string, unknown>>;
  };
}

const RELATIONSHIPS = [
  'orders.customer_id -> customers.customer_id',
  'customers.region_id -> regions.region_id',
  'order_items.order_id -> orders.order_id',
  'order_items.product_id -> products.product_id',
  'payments.order_id -> orders.order_id',
];

export const DatabaseView: React.FC<DatabaseViewProps> = ({
  health,
  selectedDbId,
  onSelectDbId,
  onOpenExploreWithQuestion,
}) => {
  const [schemaData, setSchemaData] = useState<SchemaResponse | null>(null);
  const [activeTable, setActiveTable] = useState<string>('orders');
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    fetch(
      `/api/schema?db=${encodeURIComponent(selectedDbId)}&table=${encodeURIComponent(activeTable)}`,
    )
      .then(async (res) => {
        const data = (await res.json()) as SchemaResponse & { error?: string };
        if (!res.ok) throw new Error(data.error || 'Failed to load database schema.');
        if (!cancelled) setSchemaData(data);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Schema lookup failed.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedDbId, activeTable]);

  const databases = health?.databases ?? [];

  return (
    <div className="space-y-6">
      <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-6 space-y-4 backdrop-blur-sm">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              Database Connection & Schema Explorer
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Built-in read-only SQLite analytical datasets automatically seeded at startup. Inspect tables, foreign keys, and live rows.
            </p>
          </div>
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/25 text-xs font-medium text-emerald-700 dark:text-emerald-300 shrink-0">
            <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
            Connected · SQLite Read-Only
          </div>
        </div>

        {/* Sample Database Switcher Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {databases.map((db) => {
            const isSelected = db.id === selectedDbId;
            return (
              <button
                key={db.id}
                type="button"
                onClick={() => onSelectDbId(db.id)}
                className={`text-left p-4 rounded-xl border transition-colors ${
                  isSelected
                    ? 'bg-gradient-to-br from-blue-600/10 to-violet-600/10 border-blue-500 dark:border-blue-400'
                    : 'bg-slate-50 dark:bg-[#080d1e] border-slate-200 dark:border-indigo-500/20 hover:border-blue-400'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Database
                      className={`w-4 h-4 ${isSelected ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400'}`}
                      aria-hidden="true"
                    />
                    <span className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                      {db.label}
                    </span>
                  </div>
                  <span className="text-[11px] font-mono text-blue-600 dark:text-blue-400">
                    {isSelected ? 'Active Dataset' : 'Switch'}
                  </span>
                </div>
                <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400">
                  {db.description}
                </p>
                <div className="mt-2 text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                  {db.tableCount} tables · {db.totalRows.toLocaleString('en-US')} total records
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {error && (
        <div className="bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-500/30 rounded-xl p-4 flex items-center gap-3 text-xs text-red-900 dark:text-red-200">
          <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Tables & Join Graph */}
        <section className="lg:col-span-5 space-y-5">
          <div className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5 space-y-3 backdrop-blur-sm">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              Tables ({schemaData?.tables.length ?? 0})
            </h2>
            <div className="space-y-2">
              {(schemaData?.tables ?? []).map((tbl) => {
                const isSelected = tbl.name === activeTable;
                return (
                  <button
                    key={tbl.name}
                    type="button"
                    onClick={() => setActiveTable(tbl.name)}
                    className={`w-full text-left p-3 rounded-lg border transition-colors ${
                      isSelected
                        ? 'bg-blue-50/80 dark:bg-blue-500/15 border-blue-300 dark:border-blue-500/40'
                        : 'bg-slate-50 dark:bg-[#080d1e] border-slate-200 dark:border-indigo-500/15 hover:border-blue-400'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-slate-900 dark:text-white">
                        <Table2 className="w-3.5 h-3.5 text-blue-500" aria-hidden="true" />
                        {tbl.name}
                      </span>
                      <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                        {tbl.rowCount.toLocaleString('en-US')} rows
                      </span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-x-2 gap-y-1 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      {tbl.columns.map((c) => (
                        <span key={c.name} className="inline-flex items-center gap-0.5">
                          {c.isPrimaryKey && <Key className="w-2.5 h-2.5 text-amber-500" />}
                          {c.name}
                        </span>
                      ))}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5 space-y-2.5 backdrop-blur-sm">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
              <Link2 className="w-4 h-4 text-violet-500" aria-hidden="true" />
              Schema Foreign-Key Relationships
            </h2>
            <ul className="space-y-1.5 font-mono text-xs text-slate-600 dark:text-slate-300">
              {RELATIONSHIPS.map((rel) => (
                <li key={rel}>{rel}</li>
              ))}
            </ul>
          </div>
        </section>

        {/* Table Column Details & Live Sample Rows */}
        <section className="lg:col-span-7 bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5 space-y-4 backdrop-blur-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white font-mono">
                {activeTable}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Sample preview (12 rows) from {schemaData?.label || selectedDbId}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onOpenExploreWithQuestion(`Show sample insights from ${activeTable}`)}
              className="px-3 py-1.5 text-xs font-semibold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-500/15 border border-blue-200 dark:border-blue-500/30 rounded-lg hover:bg-blue-100 dark:hover:bg-blue-500/25"
            >
              Query in Explore
            </button>
          </div>

          {loading ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">Loading sample rows...</p>
          ) : schemaData?.preview && schemaData.preview.rows.length > 0 ? (
            <div className="overflow-x-auto border border-slate-200 dark:border-indigo-500/20 rounded-lg">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200">
                  <tr>
                    {schemaData.preview.columns.map((col) => (
                      <th key={col} className="py-2 px-3 font-mono font-semibold whitespace-nowrap">
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-indigo-500/15">
                  {schemaData.preview.rows.map((row, rIdx) => (
                    <tr
                      key={rIdx}
                      className="text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/40"
                    >
                      {schemaData.preview!.columns.map((col) => {
                        const val = row[col];
                        const isNum = typeof val === 'number';
                        return (
                          <td
                            key={col}
                            className={`py-2 px-3 whitespace-nowrap ${
                              isNum ? 'font-mono tabular-nums' : ''
                            }`}
                          >
                            {val === null || val === undefined ? '—' : String(val)}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-xs text-slate-500 dark:text-slate-400">No preview rows available.</p>
          )}
        </section>
      </div>
    </div>
  );
};

export default DatabaseView;
