import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, ArrowUpRight, FileText, Search, Trash2 } from 'lucide-react';
import type { HistoryItem } from '../types';

export interface HistoryViewProps {
  refreshNonce: number;
  onReopenQuery: (item: HistoryItem) => void;
  onUseInReport: (queryIds: number[]) => void;
  onNewQuery: () => void;
}

export const HistoryView: React.FC<HistoryViewProps> = ({
  refreshNonce,
  onReopenQuery,
  onUseInReport,
  onNewQuery,
}) => {
  const [items, setItems] = useState<HistoryItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'success' | 'error'>('all');

  const loadHistory = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/history?limit=100');
      const data = (await res.json()) as { items?: HistoryItem[]; error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to load query history.');
      }
      setItems(Array.isArray(data.items) ? data.items : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load query history.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadHistory();
  }, [refreshNonce]);

  const handleDelete = async (id: number) => {
    try {
      const res = await fetch(`/api/history/${id}`, { method: 'DELETE' });
      if (res.ok) {
        setItems((prev) => prev.filter((item) => item.id !== id));
      }
    } catch {
      // Ignore network error on delete
    }
  };

  const filteredItems = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    return items.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (!term) return true;
      return (
        item.question.toLowerCase().includes(term) ||
        item.sqlQuery.toLowerCase().includes(term)
      );
    });
  }, [items, searchTerm, statusFilter]);

  return (
    <div className="space-y-6">
      <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 backdrop-blur-sm">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Query History
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Previously executed queries persisted in SQLite. Reopen in Explore or compile directly into a PDF/DOCX report.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search
              className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Filter questions or SQL..."
              aria-label="Filter query history"
              className="h-9 pl-8 pr-3 w-56 text-xs text-slate-800 dark:text-slate-100 bg-slate-50 dark:bg-[#080d1e] border border-slate-300 dark:border-indigo-500/25 rounded-lg focus:outline-2 focus:outline-blue-600"
            />
          </div>

          <div
            role="group"
            aria-label="Filter by execution status"
            className="inline-flex h-9 p-0.5 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-indigo-500/20 rounded-lg"
          >
            {(['all', 'success', 'error'] as const).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setStatusFilter(status)}
                className={`px-3 text-xs font-medium rounded-md capitalize whitespace-nowrap transition-colors ${
                  statusFilter === status
                    ? 'bg-gradient-to-r from-blue-600 to-violet-600 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {status}
              </button>
            ))}
          </div>
        </div>
      </section>

      {error && (
        <div className="bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-500/30 rounded-xl p-4 flex items-center gap-3 text-xs text-red-900 dark:text-red-200">
          <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-8 text-sm text-slate-500 dark:text-slate-400">
          Loading query history...
        </div>
      ) : filteredItems.length === 0 ? (
        <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-10 text-center backdrop-blur-sm">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            {items.length === 0 ? 'No queries executed yet' : 'No matching history entries'}
          </h2>
          <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
            {items.length === 0
              ? 'Run a question in Explore to see your SQL, execution status, and timestamps recorded here.'
              : 'Try clearing your search or status filter.'}
          </p>
          {items.length === 0 && (
            <button
              type="button"
              onClick={onNewQuery}
              className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-gradient-to-r from-blue-600 to-violet-600 rounded-lg hover:from-blue-500 hover:to-violet-500"
            >
              Start a New Query
            </button>
          )}
        </section>
      ) : (
        <section className="space-y-3">
          {filteredItems.map((item) => (
            <article
              key={item.id}
              className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5 flex flex-col gap-3 backdrop-blur-sm"
            >
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                    {item.question}
                  </h2>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                    <span
                      className={`font-semibold ${
                        item.status === 'success'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {item.status === 'success' ? 'Success' : 'Error'}
                    </span>
                    <span className="text-slate-300 dark:text-slate-700">·</span>
                    <span className="font-mono tabular-nums">{item.createdAt}</span>
                    <span className="text-slate-300 dark:text-slate-700">·</span>
                    <span className="font-mono tabular-nums">
                      {item.rowCount} rows / {item.executionMs.toFixed(1)} ms
                    </span>
                    <span className="text-slate-300 dark:text-slate-700">·</span>
                    <span className="uppercase">{item.mode}</span>
                    <span className="text-slate-300 dark:text-slate-700">·</span>
                    <span className="font-mono">{item.dbId}</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {item.status === 'success' && (
                    <button
                      type="button"
                      onClick={() => onUseInReport([item.id])}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-violet-700 dark:text-violet-300 bg-violet-50 dark:bg-violet-500/15 border border-violet-200 dark:border-violet-500/30 rounded-lg hover:bg-violet-100 dark:hover:bg-violet-500/25 whitespace-nowrap"
                    >
                      <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                      Add to Report
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onReopenQuery(item)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-500/15 border border-blue-200 dark:border-blue-500/30 rounded-lg hover:bg-blue-100 dark:hover:bg-blue-500/25 whitespace-nowrap"
                  >
                    Open in Explore
                    <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(item.id)}
                    aria-label={`Delete history entry ${item.id}`}
                    className="p-1.5 text-slate-400 hover:text-rose-500 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <pre className="p-3 font-mono text-xs text-slate-200 bg-slate-950 rounded-lg overflow-x-auto leading-relaxed border border-slate-800">
                {item.sqlQuery}
              </pre>

              {item.errorMessage && (
                <p className="text-xs text-rose-600 dark:text-rose-400">{item.errorMessage}</p>
              )}
            </article>
          ))}
        </section>
      )}
    </div>
  );
};

export default HistoryView;
