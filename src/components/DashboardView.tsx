import React, { useEffect, useState } from 'react';
import { AlertCircle, ArrowUpRight, Sparkles } from 'lucide-react';
import type { DashboardMetrics, HealthResponse, HistoryItem, SampleDbId } from '../types';
import { ResultChart } from './ResultChart';

export interface DashboardViewProps {
  health: HealthResponse | null;
  selectedDbId: SampleDbId;
  onSelectDbId: (dbId: SampleDbId) => void;
  onAskExplore: (presetQuestion: string) => void;
  onReopenHistoryItem: (item: HistoryItem) => void;
}

function formatCurrency(val: number): string {
  return `$${val.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  health,
  selectedDbId,
  onSelectDbId,
  onAskExplore,
  onReopenHistoryItem,
}) => {
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    fetch(`/api/dashboard?db=${encodeURIComponent(selectedDbId)}`)
      .then(async (res) => {
        const data = (await res.json()) as DashboardMetrics & { error?: string };
        if (!res.ok) throw new Error(data.error || 'Failed to load dashboard metrics.');
        if (!cancelled) setMetrics(data);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Failed to load dashboard.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedDbId]);

  const totalRegionRevenue = metrics?.revenueByRegion.reduce((s, r) => s + r.revenue, 0) ?? 0;

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 backdrop-blur-sm">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Executive Sales Overview
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Live SQL metrics from {metrics?.dbLabel ?? 'Retail Sales 2024–2025'} across orders, customers, products, and payments.
          </p>
        </div>

        <select
          aria-label="Dashboard sample database"
          value={selectedDbId}
          onChange={(e) => onSelectDbId(e.target.value as SampleDbId)}
          className="h-9 px-3 text-xs font-medium text-slate-800 dark:text-slate-100 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-indigo-500/25 rounded-lg"
        >
          {(health?.databases ?? [
            { id: 'retail_2025', label: 'Retail Sales 2024–2025 (Default)' },
            { id: 'holiday_q4', label: 'Holiday Peak Q4 2025' },
          ]).map((db) => (
            <option key={db.id} value={db.id}>
              {db.label}
            </option>
          ))}
        </select>
      </section>

      {error && (
        <div className="bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-500/40 rounded-xl p-4 flex items-center gap-3 text-xs text-rose-900 dark:text-rose-100">
          <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {/* KPI Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {loading && !metrics ? (
          Array.from({ length: 4 }).map((_, idx) => (
            <div
              key={idx}
              className="bg-slate-100 dark:bg-slate-900/50 border border-slate-200 dark:border-indigo-500/15 rounded-xl p-5 h-28"
            />
          ))
        ) : metrics ? (
          <>
            <div className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5 backdrop-blur-sm">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Total Revenue
              </div>
              <div className="mt-2 font-display text-2xl font-bold text-slate-900 dark:text-white font-mono tabular-nums">
                {formatCurrency(metrics.kpis.totalRevenue)}
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Non-cancelled orders</p>
            </div>

            <div className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5 backdrop-blur-sm">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Total Orders
              </div>
              <div className="mt-2 font-display text-2xl font-bold text-slate-900 dark:text-white font-mono tabular-nums">
                {metrics.kpis.totalOrders.toLocaleString('en-US')}
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Fulfilled &amp; active pipeline</p>
            </div>

            <div className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5 backdrop-blur-sm">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Total Customers
              </div>
              <div className="mt-2 font-display text-2xl font-bold text-slate-900 dark:text-white font-mono tabular-nums">
                {metrics.kpis.totalCustomers.toLocaleString('en-US')}
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Registered customer accounts</p>
            </div>

            <div className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5 backdrop-blur-sm">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Average Order Value
              </div>
              <div className="mt-2 font-display text-2xl font-bold text-slate-900 dark:text-white font-mono tabular-nums">
                {formatCurrency(metrics.kpis.averageOrderValue)}
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Mean revenue per order</p>
            </div>
          </>
        ) : null}
      </section>

      {metrics && (
        <>
          {/* Revenue Trend & Category Revenue */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <ResultChart
              title="Revenue Trend"
              type="line"
              isCurrency
              valueLabel="Monthly Revenue"
              data={metrics.monthlyRevenue.map((m) => ({
                label: m.month,
                value: m.revenue,
                secondaryLabel: `${m.orders} orders`,
              }))}
            />

            <ResultChart
              title="Revenue by Category"
              type="bar"
              isCurrency
              valueLabel="Category Revenue"
              data={metrics.revenueByCategory.map((c) => ({
                label: c.category,
                value: c.revenue,
                secondaryLabel: `${c.units.toLocaleString('en-US')} units`,
              }))}
            />
          </div>

          {/* Top Products & AI Business Insights */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <ResultChart
              title="Top Products by Revenue"
              type="bar"
              isCurrency
              valueLabel="Product Revenue"
              data={metrics.topProducts.map((p) => ({
                label: p.product,
                value: p.revenue,
                secondaryLabel: `${p.unitsSold} units`,
              }))}
            />

            <div className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5 backdrop-blur-sm space-y-5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-violet-500" aria-hidden="true" />
                  Evidence-Grounded Business Insights
                </h3>
                <button
                  type="button"
                  onClick={() => onAskExplore('Which region has the highest sales?')}
                  className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                >
                  Explore Deeper
                </button>
              </div>
              <ul className="space-y-2.5 text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                {(metrics.aiInsights ?? []).map((ins, i) => (
                  <li key={i}>• {ins}</li>
                ))}
              </ul>

              <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
                <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2.5">
                  Regional Share
                </h4>
                <div className="space-y-2 text-xs">
                  {metrics.revenueByRegion.map((r) => {
                    const share = totalRegionRevenue > 0 ? ((r.revenue / totalRegionRevenue) * 100).toFixed(1) : '0.0';
                    return (
                      <div key={r.region} className="flex items-center justify-between gap-3">
                        <span className="text-slate-700 dark:text-slate-200">{r.region}</span>
                        <span className="font-mono tabular-nums text-slate-900 dark:text-white">
                          {formatCurrency(r.revenue)} · {share}%
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {/* Recent Queries Card */}
          <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl overflow-hidden backdrop-blur-sm">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-indigo-500/15 flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Recent Queries
              </h3>
              <button
                type="button"
                onClick={() => onAskExplore('What are the top 5 products by revenue?')}
                className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
              >
                Ask New Question
              </button>
            </div>
            {!metrics.recentQueries || metrics.recentQueries.length === 0 ? (
              <div className="p-6 text-xs text-slate-500 dark:text-slate-400">
                No queries executed yet in this workspace. Open Explore to run your first query.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {metrics.recentQueries.map((item) => (
                  <div
                    key={item.id}
                    className="px-5 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 hover:bg-slate-50 dark:hover:bg-slate-800/40"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                        {item.question}
                      </p>
                      <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        {item.status === 'success' ? 'Success' : 'Error'} · {item.rowCount} rows · {item.executionMs.toFixed(1)} ms · {item.createdAt}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onReopenHistoryItem(item)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline shrink-0"
                    >
                      Open in Explore
                      <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
};

export default DashboardView;
