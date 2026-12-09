import React, { useEffect, useState } from 'react';
import { AlertCircle, MessageSquareCode, Send, Sparkles } from 'lucide-react';
import type { ChartChatResponse, DashboardMetrics, SampleDbId } from '../types';
import { ResultChart, type ChartDatum } from './ResultChart';

export interface ChartChatPreset {
  title: string;
  chartType: 'bar' | 'line' | 'pie';
  sql: string;
  rows: Array<Record<string, unknown>>;
  isCurrency: boolean;
}

export interface ChartChatViewProps {
  selectedDbId: SampleDbId;
  activeWorkspaceId: string;
  initialChart?: ChartChatPreset | null;
}

export const ChartChatView: React.FC<ChartChatViewProps> = ({
  selectedDbId,
  activeWorkspaceId,
  initialChart,
}) => {
  const [presets, setPresets] = useState<ChartChatPreset[]>([]);
  const [activeChart, setActiveChart] = useState<ChartChatPreset | null>(initialChart ?? null);
  const [selectedPoint, setSelectedPoint] = useState<ChartDatum | null>(null);
  const [question, setQuestion] = useState('Why did this segment peak or stand out?');
  const [history, setHistory] = useState<Array<{ q: string; res: ChartChatResponse }>>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (initialChart) setActiveChart(initialChart);
  }, [initialChart]);

  useEffect(() => {
    fetch(`/api/dashboard?db=${encodeURIComponent(selectedDbId)}`, {
      headers: { 'x-workspace-id': activeWorkspaceId },
    })
      .then((r) => r.json())
      .then((d: DashboardMetrics) => {
        const list: ChartChatPreset[] = [
          {
            title: 'Monthly Revenue Trend',
            chartType: 'line',
            sql: "SELECT strftime('%Y-%m', order_date) AS month, ROUND(SUM(total_amount), 2) AS revenue, COUNT(*) AS orders FROM orders WHERE status != 'cancelled' GROUP BY month ORDER BY month",
            rows: d.monthlyRevenue ?? [],
            isCurrency: true,
          },
          {
            title: 'Revenue by Product Category',
            chartType: 'pie',
            sql: "SELECT p.category, ROUND(SUM(oi.line_total), 2) AS revenue, SUM(oi.quantity) AS units FROM order_items oi JOIN products p ON p.id = oi.product_id JOIN orders o ON o.id = oi.order_id WHERE o.status != 'cancelled' GROUP BY p.category ORDER BY revenue DESC",
            rows: d.revenueByCategory ?? [],
            isCurrency: true,
          },
          {
            title: 'Revenue by Region',
            chartType: 'bar',
            sql: "SELECT r.name AS region, ROUND(SUM(o.total_amount), 2) AS revenue, COUNT(*) AS orders FROM orders o JOIN regions r ON r.id = o.region_id WHERE o.status != 'cancelled' GROUP BY r.name ORDER BY revenue DESC",
            rows: d.revenueByRegion ?? [],
            isCurrency: true,
          },
          {
            title: 'Top Products by Revenue',
            chartType: 'bar',
            sql: "SELECT p.name AS product, ROUND(SUM(oi.line_total), 2) AS revenue, SUM(oi.quantity) AS unitsSold FROM order_items oi JOIN products p ON p.id = oi.product_id JOIN orders o ON o.id = oi.order_id WHERE o.status != 'cancelled' GROUP BY p.id, p.name ORDER BY revenue DESC LIMIT 10",
            rows: d.topProducts ?? [],
            isCurrency: true,
          },
        ];
        setPresets(list);
        if (!initialChart) {
          setActiveChart(list[0]!);
        }
      })
      .catch(() => {});
  }, [selectedDbId, activeWorkspaceId, initialChart]);

  const askChart = async (customQ?: string) => {
    if (!activeChart) return;
    const qText = (customQ ?? question).trim();
    if (!qText) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/charts/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-workspace-id': activeWorkspaceId,
        },
        body: JSON.stringify({
          dbId: selectedDbId,
          question: qText,
          chartTitle: activeChart.title,
          chartType: activeChart.chartType,
          sql: activeChart.sql,
          selectedLabel: selectedPoint?.label,
          selectedValue: selectedPoint?.value,
          rows: activeChart.rows,
        }),
      });
      const data = (await res.json()) as ChartChatResponse & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Chart Q&A failed.');
      setHistory((prev) => [...prev, { q: qText, res: data }]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Chart Q&A failed.');
    } finally {
      setLoading(false);
    }
  };

  const chartData: ChartDatum[] = activeChart
    ? activeChart.rows.slice(0, 18).map((r) => {
        const keys = Object.keys(r);
        return {
          label: String(r[keys[0] ?? ''] ?? ''),
          value: Number(r[keys[1] ?? ''] ?? 0) || 0,
        };
      })
    : [];

  return (
    <div className="space-y-6">
      <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 backdrop-blur-sm">
        <div>
          <div className="flex items-center gap-2">
            <MessageSquareCode className="w-5 h-5 text-blue-500" aria-hidden="true" />
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              Chat with Charts
            </h1>
          </div>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Click any bar, slice, or line point on a chart to select it, then ask follow-up questions backed by live SQL drill-downs.
          </p>
        </div>

        <select
          aria-label="Select chart"
          value={activeChart?.title ?? ''}
          onChange={(e) => {
            const found = presets.find((p) => p.title === e.target.value);
            if (found) {
              setActiveChart(found);
              setSelectedPoint(null);
            }
          }}
          className="h-9 px-3 text-xs font-medium bg-slate-50 dark:bg-[#080d1e] border border-slate-300 dark:border-indigo-500/25 rounded-lg text-slate-900 dark:text-white"
        >
          {presets.map((p) => (
            <option key={p.title} value={p.title}>
              {p.title}
            </option>
          ))}
        </select>
      </section>

      {error && (
        <div
          role="alert"
          className="bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-500/30 rounded-xl p-4 flex items-center gap-3 text-xs text-red-900 dark:text-red-200"
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 space-y-4">
          {activeChart && (
            <ResultChart
              title={activeChart.title}
              type={activeChart.chartType}
              data={chartData}
              isCurrency={activeChart.isCurrency}
              onSelectPoint={(datum) => {
                setSelectedPoint(datum);
                setQuestion(`Drill down into "${datum.label}" — top products and drivers?`);
              }}
            />
          )}

          {selectedPoint && (
            <div className="p-3.5 rounded-xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-500/30 text-xs flex items-center justify-between gap-3">
              <span className="text-blue-900 dark:text-blue-200">
                Selected Data Point: <strong className="font-mono">{selectedPoint.label}</strong> (
                <span className="font-mono tabular-nums">{selectedPoint.value.toLocaleString('en-US')}</span>)
              </span>
              <button
                type="button"
                onClick={() => setSelectedPoint(null)}
                className="text-blue-600 dark:text-blue-300 underline"
              >
                Clear selection
              </button>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5 flex flex-col gap-4 backdrop-blur-sm">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-violet-500" />
            Chart Drill-Down Assistant
          </h2>

          <div className="flex-1 space-y-3 max-h-[420px] overflow-y-auto pr-1">
            {history.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Click any segment on the left chart or ask a question below to execute a SQL drill-down.
              </p>
            ) : (
              history.map((item, idx) => (
                <div
                  key={idx}
                  className="p-3.5 rounded-lg bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/15 space-y-2 text-xs"
                >
                  <div className="font-semibold text-blue-600 dark:text-blue-400">{item.q}</div>
                  <p className="text-slate-800 dark:text-slate-200 leading-relaxed">{item.res.answer}</p>

                  {item.res.drilldownSql && (
                    <pre className="p-2 rounded bg-slate-950 text-blue-200 font-mono text-[11px] overflow-x-auto">
                      {item.res.drilldownSql}
                    </pre>
                  )}

                  {item.res.drilldownRows && item.res.drilldownRows.length > 0 && item.res.drilldownColumns && (
                    <div className="overflow-x-auto border border-slate-200 dark:border-indigo-500/20 rounded">
                      <table className="w-full text-left text-[11px]">
                        <thead className="bg-slate-100 dark:bg-slate-800">
                          <tr>
                            {item.res.drilldownColumns.map((col) => (
                              <th key={col} className="py-1.5 px-2 font-mono font-semibold">
                                {col}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-indigo-500/15">
                          {item.res.drilldownRows.slice(0, 6).map((row, rIdx) => (
                            <tr key={rIdx}>
                              {item.res.drilldownColumns!.map((col) => (
                                <td key={col} className="py-1.5 px-2 font-mono tabular-nums">
                                  {String(row[col] ?? '—')}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {item.res.suggestedFollowUps.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {item.res.suggestedFollowUps.map((f) => (
                        <button
                          key={f}
                          type="button"
                          onClick={() => void askChart(f)}
                          className="px-2 py-1 rounded bg-blue-500/10 text-blue-600 dark:text-blue-300 text-[11px]"
                        >
                          {f}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void askChart();
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask about this chart or selected point..."
              className="flex-1 h-9 px-3 text-xs bg-slate-50 dark:bg-[#080d1e] border border-slate-300 dark:border-indigo-500/25 rounded-lg text-slate-900 dark:text-white"
            />
            <button
              type="submit"
              disabled={loading || !question.trim()}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-lg disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              {loading ? '...' : 'Ask'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};

export default ChartChatView;
