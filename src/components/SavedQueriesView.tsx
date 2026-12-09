import React, { useEffect, useState } from 'react';
import { AlertCircle, ArrowUpRight, Bookmark, Trash2 } from 'lucide-react';
import type { SavedQueryItem } from '../types';

export interface SavedQueriesViewProps {
  refreshNonce: number;
  onOpenSavedQuery: (item: SavedQueryItem, autoRun?: boolean) => void;
  onNewQuery: () => void;
}

export const SavedQueriesView: React.FC<SavedQueriesViewProps> = ({
  refreshNonce,
  onOpenSavedQuery,
  onNewQuery,
}) => {
  const [items, setItems] = useState<SavedQueryItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    fetch('/api/saved-queries')
      .then(async (res) => {
        const data = (await res.json()) as { items?: SavedQueryItem[]; error?: string };
        if (!res.ok) throw new Error(data.error || 'Failed to load saved queries.');
        if (!cancelled) setItems(Array.isArray(data.items) ? data.items : []);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Failed to load saved queries.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [refreshNonce]);

  const handleDelete = async (id: number) => {
    try {
      const res = await fetch(`/api/saved-queries/${id}`, { method: 'DELETE' });
      if (res.ok) {
        setItems((prev) => prev.filter((item) => item.id !== id));
      }
    } catch {
      // Ignore
    }
  };

  return (
    <div className="space-y-6">
      <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 backdrop-blur-sm">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Saved Queries
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Bookmarked SQL queries persisted in SQLite. Reopen or execute any saved query in Explore.
          </p>
        </div>
        <button
          type="button"
          onClick={onNewQuery}
          className="px-4 py-2 text-xs font-semibold text-white bg-gradient-to-r from-blue-600 to-violet-600 rounded-lg hover:from-blue-500 hover:to-violet-500 self-start sm:self-auto"
        >
          Create New Query
        </button>
      </section>

      {error && (
        <div className="bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-500/30 rounded-xl p-4 flex items-center gap-3 text-xs text-red-900 dark:text-red-200">
          <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-8 text-sm text-slate-500 dark:text-slate-400">
          Loading saved queries...
        </div>
      ) : items.length === 0 ? (
        <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-10 text-center space-y-3 backdrop-blur-sm">
          <Bookmark className="w-8 h-8 text-blue-500 mx-auto" aria-hidden="true" />
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            No saved queries yet
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
            Generate or run a query in Explore and click Save Query to bookmark reusable SQL analyses here.
          </p>
        </section>
      ) : (
        <section className="grid grid-cols-1 gap-4">
          {items.map((item) => (
            <article
              key={item.id}
              className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5 space-y-3 backdrop-blur-sm"
            >
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                <div>
                  <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                    {item.title}
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                    {item.question}
                  </p>
                  <div className="mt-1 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    {item.dbId} · Saved {item.createdAt}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onOpenSavedQuery(item, true)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-gradient-to-r from-blue-600 to-violet-600 rounded-lg hover:from-blue-500 hover:to-violet-500"
                  >
                    Run in Explore
                    <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenSavedQuery(item, false)}
                    className="px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-indigo-500/20 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700"
                  >
                    Edit SQL
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(item.id)}
                    aria-label={`Delete saved query ${item.title}`}
                    className="p-1.5 text-slate-400 hover:text-red-500 rounded-lg"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <pre className="p-3 rounded-lg bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto leading-relaxed border border-slate-800">
                {item.sqlQuery}
              </pre>
            </article>
          ))}
        </section>
      )}
    </div>
  );
};

export default SavedQueriesView;
