import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  LayoutGrid,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  AnalystMode,
  DashboardWidget,
  HealthResponse,
  SampleDbId,
  StudioDashboard,
} from '../types';
import { ResultChart } from './ResultChart';

export interface DashboardStudioViewProps {
  health: HealthResponse | null;
  selectedDbId: SampleDbId;
  activeWorkspaceId: string;
  defaultMode: AnalystMode;
  onInspectChart: (payload: {
    title: string;
    chartType: 'bar' | 'line' | 'pie';
    sql: string;
    rows: Array<Record<string, unknown>>;
    isCurrency: boolean;
  }) => void;
}

const DASHBOARD_PROMPTS = [
  'Executive Sales & Revenue Performance Dashboard with Regional Breakdown',
  'Customer Retention, VIP Segments & Order Status Operations Dashboard',
  'Product Category Margin, Units Sold & Monthly Growth Dashboard',
];

function extractChartData(widget: DashboardWidget) {
  if (widget.columns.length < 2) {
    return widget.rows.map((r, i) => ({
      label: String(r[widget.columns[0] ?? ''] ?? `Row ${i + 1}`),
      value: Number(r[widget.columns[0] ?? ''] ?? 0) || 0,
    }));
  }
  const labelKey = widget.columns[0]!;
  const valueKey = widget.columns[1]!;
  return widget.rows.slice(0, 14).map((r) => ({
    label: String(r[labelKey] ?? ''),
    value: Number(r[valueKey] ?? 0) || 0,
  }));
}

export const DashboardStudioView: React.FC<DashboardStudioViewProps> = ({
  selectedDbId,
  activeWorkspaceId,
  defaultMode,
  onInspectChart,
}) => {
  const [prompt, setPrompt] = useState(DASHBOARD_PROMPTS[0]!);
  const [dashboard, setDashboard] = useState<StudioDashboard | null>(null);
  const [savedList, setSavedList] = useState<StudioDashboard[]>([]);
  const [generating, setGenerating] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [copiedToken, setCopiedToken] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [filterYear, setFilterYear] = useState('');
  const [filterRegion, setFilterRegion] = useState('');
  const [filterCategory, setFilterCategory] = useState('');

  const loadSaved = async () => {
    try {
      const res = await fetch(`/api/dashboards?workspaceId=${encodeURIComponent(activeWorkspaceId)}`, {
        headers: { 'x-workspace-id': activeWorkspaceId },
      });
      const data = (await res.json()) as { items?: StudioDashboard[] };
      if (Array.isArray(data.items)) setSavedList(data.items);
    } catch {
      // non-fatal
    }
  };

  useEffect(() => {
    void loadSaved();
  }, [activeWorkspaceId]);

  const handleGenerate = async (customPrompt?: string) => {
    const p = (customPrompt ?? prompt).trim();
    if (!p) return;
    setGenerating(true);
    setError(null);
    try {
      const res = await fetch('/api/dashboards/generate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-workspace-id': activeWorkspaceId,
        },
        body: JSON.stringify({
          workspaceId: activeWorkspaceId,
          dbId: selectedDbId,
          prompt: p,
          mode: defaultMode,
          filters: {
            year: filterYear || undefined,
            region: filterRegion || undefined,
            category: filterCategory || undefined,
          },
        }),
      });
      const data = (await res.json()) as { dashboard?: StudioDashboard; error?: string };
      if (!res.ok || !data.dashboard) throw new Error(data.error || 'Dashboard generation failed.');
      setDashboard(data.dashboard);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Dashboard generation failed.');
    } finally {
      setGenerating(false);
    }
  };

  const handleRefresh = async () => {
    if (!dashboard) return;
    setRefreshing(true);
    setError(null);
    try {
      const updatedPayload: StudioDashboard = {
        ...dashboard,
        filters: {
          year: filterYear || undefined,
          region: filterRegion || undefined,
          category: filterCategory || undefined,
        },
      };
      const res = await fetch('/api/dashboards/refresh', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-workspace-id': activeWorkspaceId,
        },
        body: JSON.stringify({ dashboard: updatedPayload }),
      });
      const data = (await res.json()) as { dashboard?: StudioDashboard; error?: string };
      if (!res.ok || !data.dashboard) throw new Error(data.error || 'Refresh failed.');
      setDashboard(data.dashboard);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to refresh widgets.');
    } finally {
      setRefreshing(false);
    }
  };

  const handleSave = async () => {
    if (!dashboard) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch('/api/dashboards/save', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-workspace-id': activeWorkspaceId,
        },
        body: JSON.stringify({ workspaceId: activeWorkspaceId, dashboard }),
      });
      const data = (await res.json()) as { dashboard?: StudioDashboard; error?: string };
      if (!res.ok || !data.dashboard) throw new Error(data.error || 'Save failed.');
      setDashboard(data.dashboard);
      await loadSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save dashboard.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSaved = async (id: number) => {
    await fetch(`/api/dashboards/${id}`, {
      method: 'DELETE',
      headers: { 'x-workspace-id': activeWorkspaceId },
    });
    if (dashboard?.id === id) setDashboard(null);
    await loadSaved();
  };

  const moveWidget = (index: number, delta: -1 | 1) => {
    if (!dashboard) return;
    const target = index + delta;
    if (target < 0 || target >= dashboard.widgets.length) return;
    const next = [...dashboard.widgets];
    const [removed] = next.splice(index, 1);
    next.splice(target, 0, removed!);
    setDashboard({ ...dashboard, widgets: next });
  };

  const updateWidget = (id: string, patch: Partial<DashboardWidget>) => {
    if (!dashboard) return;
    setDashboard({
      ...dashboard,
      widgets: dashboard.widgets.map((w) => (w.id === id ? { ...w, ...patch } : w)),
    });
  };

  const removeWidget = (id: string) => {
    if (!dashboard) return;
    setDashboard({
      ...dashboard,
      widgets: dashboard.widgets.filter((w) => w.id !== id),
    });
  };

  const addCustomWidget = () => {
    if (!dashboard) return;
    const extra: DashboardWidget = {
      id: `w-custom-${Date.now()}`,
      kind: 'chart',
      title: 'Payment Method Revenue Share',
      description: 'Added SQL-backed payment breakdown widget',
      sql: "SELECT p.method, ROUND(SUM(p.amount), 2) AS total_amount FROM payments p GROUP BY p.method ORDER BY total_amount DESC",
      chartType: 'pie',
      isCurrency: true,
      colSpan: 2,
      columns: ['method', 'total_amount'],
      rows: [],
    };
    setDashboard({ ...dashboard, widgets: [...dashboard.widgets, extra] });
  };

  return (
    <div className="space-y-6">
      <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-6 space-y-4 backdrop-blur-sm">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <LayoutGrid className="w-5 h-5 text-blue-500" aria-hidden="true" />
              <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                Prompt-to-Dashboard Studio
              </h1>
            </div>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Generate interactive multi-widget SQL dashboards from plain English. Customize layout widths, reorder cards, switch chart types, apply period/region filters, and save shareable boards.
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Describe the dashboard you want to build..."
            className="flex-1 h-10 px-3.5 text-sm bg-slate-50 dark:bg-[#080d1e] border border-slate-300 dark:border-indigo-500/25 rounded-lg text-slate-900 dark:text-white focus:outline-2 focus:outline-blue-500"
          />
          <button
            type="button"
            disabled={generating || !prompt.trim()}
            onClick={() => void handleGenerate()}
            className="inline-flex items-center justify-center gap-1.5 h-10 px-4 text-xs font-semibold text-white bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-500 hover:to-violet-500 rounded-lg disabled:opacity-50 shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            {generating ? 'Generating...' : 'Generate Dashboard'}
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          {DASHBOARD_PROMPTS.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => {
                setPrompt(p);
                void handleGenerate(p);
              }}
              className="px-2.5 py-1.5 text-xs rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
            >
              {p}
            </button>
          ))}
        </div>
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

      {dashboard && (
        <section className="space-y-4">
          {/* Toolbar + Filters */}
          <div className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <input
                type="text"
                value={dashboard.title}
                onChange={(e) => setDashboard({ ...dashboard, title: e.target.value })}
                aria-label="Dashboard title"
                className="font-display text-lg font-bold bg-transparent text-slate-900 dark:text-white border-b border-transparent focus:border-blue-500 focus:outline-none"
              />
              <p className="text-xs text-slate-500 dark:text-slate-400">{dashboard.summary}</p>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                aria-label="Filter year"
                value={filterYear}
                onChange={(e) => setFilterYear(e.target.value)}
                className="h-8 px-2 bg-slate-50 dark:bg-[#080d1e] border border-slate-300 dark:border-indigo-500/25 rounded-lg text-slate-800 dark:text-slate-100"
              >
                <option value="">All Years</option>
                <option value="2024">2024</option>
                <option value="2025">2025</option>
              </select>

              <select
                aria-label="Filter region"
                value={filterRegion}
                onChange={(e) => setFilterRegion(e.target.value)}
                className="h-8 px-2 bg-slate-50 dark:bg-[#080d1e] border border-slate-300 dark:border-indigo-500/25 rounded-lg text-slate-800 dark:text-slate-100"
              >
                <option value="">All Regions</option>
                <option value="North America">North America</option>
                <option value="Europe">Europe</option>
                <option value="Asia Pacific">Asia Pacific</option>
                <option value="Latin America">Latin America</option>
                <option value="Middle East">Middle East</option>
              </select>

              <select
                aria-label="Filter category"
                value={filterCategory}
                onChange={(e) => setFilterCategory(e.target.value)}
                className="h-8 px-2 bg-slate-50 dark:bg-[#080d1e] border border-slate-300 dark:border-indigo-500/25 rounded-lg text-slate-800 dark:text-slate-100"
              >
                <option value="">All Categories</option>
                <option value="Electronics">Electronics</option>
                <option value="Home & Kitchen">Home & Kitchen</option>
                <option value="Apparel">Apparel</option>
                <option value="Sports & Outdoors">Sports & Outdoors</option>
                <option value="Office">Office</option>
              </select>

              <button
                type="button"
                onClick={() => void handleRefresh()}
                disabled={refreshing}
                className="inline-flex items-center gap-1 h-8 px-3 font-medium rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-indigo-500/25 text-slate-800 dark:text-slate-200"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                Refresh Data
              </button>

              <button
                type="button"
                onClick={addCustomWidget}
                className="inline-flex items-center gap-1 h-8 px-3 font-medium rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-indigo-500/25 text-slate-800 dark:text-slate-200"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Widget
              </button>

              <button
                type="button"
                onClick={() => void handleSave()}
                disabled={saving}
                className="inline-flex items-center gap-1 h-8 px-3 font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-lg"
              >
                <Save className="w-3.5 h-3.5" />
                {saving ? 'Saving...' : 'Save Board'}
              </button>

              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(dashboard.shareToken);
                  setCopiedToken(true);
                  setTimeout(() => setCopiedToken(false), 1800);
                }}
                className="inline-flex items-center gap-1 h-8 px-2.5 font-mono rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
              >
                {copiedToken ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                {dashboard.shareToken}
              </button>
            </div>
          </div>

          {/* 4-Column Responsive Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {dashboard.widgets.map((widget, idx) => {
              const spanClass =
                widget.colSpan === 4
                  ? 'lg:col-span-4 md:col-span-2'
                  : widget.colSpan === 3
                    ? 'lg:col-span-3 md:col-span-2'
                    : widget.colSpan === 2
                      ? 'lg:col-span-2 md:col-span-2'
                      : 'lg:col-span-1';

              if (widget.kind === 'kpi') {
                return (
                  <div
                    key={widget.id}
                    className={`${spanClass} bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5 flex flex-col justify-between gap-2 backdrop-blur-sm`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        {widget.title}
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => moveWidget(idx, -1)}
                          aria-label="Move widget up"
                          className="p-1 text-slate-400 hover:text-slate-200"
                        >
                          <ArrowUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeWidget(widget.id)}
                          aria-label="Remove widget"
                          className="p-1 text-slate-400 hover:text-rose-400"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                    <div className="font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                      {widget.kpiValue ?? '—'}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">{widget.description}</div>
                  </div>
                );
              }

              return (
                <div
                  key={widget.id}
                  className={`${spanClass} bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-4 space-y-3 backdrop-blur-sm`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <input
                      type="text"
                      value={widget.title}
                      onChange={(e) => updateWidget(widget.id, { title: e.target.value })}
                      className="font-display font-semibold text-sm bg-transparent text-slate-900 dark:text-white focus:outline-none border-b border-transparent focus:border-blue-500"
                    />
                    <div className="flex items-center gap-1.5">
                      <select
                        aria-label="Chart type"
                        value={widget.chartType}
                        onChange={(e) =>
                          updateWidget(widget.id, {
                            chartType: e.target.value as 'bar' | 'line' | 'pie',
                          })
                        }
                        className="h-7 px-1.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px] text-slate-700 dark:text-slate-200"
                      >
                        <option value="bar">Bar</option>
                        <option value="line">Line</option>
                        <option value="pie">Pie</option>
                      </select>

                      <select
                        aria-label="Widget width"
                        value={widget.colSpan}
                        onChange={(e) =>
                          updateWidget(widget.id, {
                            colSpan: Number(e.target.value) as 1 | 2 | 3 | 4,
                          })
                        }
                        className="h-7 px-1.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px] text-slate-700 dark:text-slate-200"
                      >
                        <option value={2}>Half Width</option>
                        <option value={4}>Full Width</option>
                      </select>

                      <button
                        type="button"
                        onClick={() => moveWidget(idx, -1)}
                        aria-label="Move up"
                        className="p-1 text-slate-400 hover:text-slate-200"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveWidget(idx, 1)}
                        aria-label="Move down"
                        className="p-1 text-slate-400 hover:text-slate-200"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeWidget(widget.id)}
                        aria-label="Delete widget"
                        className="p-1 text-slate-400 hover:text-rose-400"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {widget.rows.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                      Click Refresh Data to execute this widget query.
                    </div>
                  ) : (
                    <ResultChart
                      title={widget.title}
                      type={widget.chartType}
                      isCurrency={widget.isCurrency}
                      data={extractChartData(widget)}
                      onSelectPoint={() =>
                        onInspectChart({
                          title: widget.title,
                          chartType: widget.chartType,
                          sql: widget.sql,
                          rows: widget.rows,
                          isCurrency: widget.isCurrency,
                        })
                      }
                    />
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Saved Studio Dashboards */}
      <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5 space-y-3 backdrop-blur-sm">
        <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
          Saved Studio Dashboards ({savedList.length})
        </h2>
        {savedList.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Generate and save a custom dashboard above to pin it to this workspace.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {savedList.map((item) => (
              <div
                key={item.id ?? item.shareToken}
                className="p-4 rounded-lg bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/20 flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-white">{item.title}</div>
                  <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
                    {item.prompt}
                  </div>
                  <div className="mt-2 font-mono text-[11px] text-slate-400">
                    {item.widgets.length} widgets · {item.shareToken}
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-indigo-500/15">
                  <button
                    type="button"
                    onClick={() => setDashboard(item)}
                    className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    Load Board
                  </button>
                  {item.id && (
                    <button
                      type="button"
                      onClick={() => void handleDeleteSaved(item.id!)}
                      className="text-xs text-rose-500 hover:underline"
                    >
                      Delete
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};

export default DashboardStudioView;
