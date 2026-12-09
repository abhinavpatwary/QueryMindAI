import React, { useEffect, useState } from 'react';
import { AlertCircle, BellRing, Check, GitBranch, Play, Plus, Trash2 } from 'lucide-react';
import type { AlertRecord, MonitoringRuleRecord, SampleDbId } from '../types';

export interface MonitoringViewProps {
  selectedDbId: SampleDbId;
  activeWorkspaceId: string;
  onAlertsChanged: () => void;
  onInvestigateAlert: (question: string) => void;
}

export const MonitoringView: React.FC<MonitoringViewProps> = ({
  selectedDbId,
  activeWorkspaceId,
  onAlertsChanged,
  onInvestigateAlert,
}) => {
  const [rules, setRules] = useState<MonitoringRuleRecord[]>([]);
  const [alerts, setAlerts] = useState<AlertRecord[]>([]);
  const [evaluating, setEvaluating] = useState(false);
  const [name, setName] = useState('Monthly Revenue Anomaly Guard');
  const [metric, setMetric] = useState<'revenue' | 'orders' | 'aov' | 'cancelled_rate'>('revenue');
  const [operator, setOperator] = useState<'drop_pct_gt' | 'below_target' | 'above_target' | 'zscore_anomaly'>('zscore_anomaly');
  const [threshold, setThreshold] = useState(1.5);
  const [error, setError] = useState<string | null>(null);

  const loadMonitoring = async () => {
    try {
      const [rRes, aRes] = await Promise.all([
        fetch(`/api/monitoring/rules?workspaceId=${encodeURIComponent(activeWorkspaceId)}`, {
          headers: { 'x-workspace-id': activeWorkspaceId },
        }),
        fetch(`/api/monitoring/alerts?workspaceId=${encodeURIComponent(activeWorkspaceId)}`, {
          headers: { 'x-workspace-id': activeWorkspaceId },
        }),
      ]);
      const rData = (await rRes.json()) as { items?: MonitoringRuleRecord[] };
      const aData = (await aRes.json()) as { items?: AlertRecord[] };
      if (Array.isArray(rData.items)) setRules(rData.items);
      if (Array.isArray(aData.items)) setAlerts(aData.items);
    } catch {
      // non-fatal
    }
  };

  useEffect(() => {
    void loadMonitoring();
  }, [activeWorkspaceId]);

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setError(null);
    try {
      const res = await fetch('/api/monitoring/rules', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-workspace-id': activeWorkspaceId,
        },
        body: JSON.stringify({
          workspaceId: activeWorkspaceId,
          name: name.trim(),
          metric,
          dimension: 'overall',
          operator,
          threshold,
        }),
      });
      if (!res.ok) throw new Error('Failed to create monitoring rule.');
      await loadMonitoring();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save rule.');
    }
  };

  const handleEvaluate = async () => {
    setEvaluating(true);
    setError(null);
    try {
      const res = await fetch('/api/monitoring/evaluate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-workspace-id': activeWorkspaceId,
        },
        body: JSON.stringify({ workspaceId: activeWorkspaceId, dbId: selectedDbId }),
      });
      if (!res.ok) throw new Error('Evaluation failed.');
      await loadMonitoring();
      onAlertsChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Rule evaluation failed.');
    } finally {
      setEvaluating(false);
    }
  };

  const handleAck = async (id: number) => {
    await fetch(`/api/monitoring/alerts/${id}/ack`, {
      method: 'POST',
      headers: { 'x-workspace-id': activeWorkspaceId },
    });
    await loadMonitoring();
    onAlertsChanged();
  };

  const handleDeleteRule = async (id: number) => {
    await fetch(`/api/monitoring/rules/${id}`, {
      method: 'DELETE',
      headers: { 'x-workspace-id': activeWorkspaceId },
    });
    await loadMonitoring();
  };

  return (
    <div className="space-y-6">
      <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 backdrop-blur-sm">
        <div>
          <div className="flex items-center gap-2">
            <BellRing className="w-5 h-5 text-blue-500" aria-hidden="true" />
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              Proactive Business Monitoring & Alerts
            </h1>
          </div>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Configure metric threshold and statistical Z-score guards evaluated directly against SQLite orders. Trigger root cause diagnostics in one click.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleEvaluate()}
          disabled={evaluating}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-gradient-to-r from-blue-600 to-violet-600 rounded-lg shrink-0"
        >
          <Play className="w-3.5 h-3.5" />
          {evaluating ? 'Evaluating Rules...' : 'Evaluate Rules Now'}
        </button>
      </section>

      {error && (
        <div className="bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-500/30 rounded-xl p-4 flex items-center gap-3 text-xs text-red-900 dark:text-red-200">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Create Rule Form */}
      <form
        onSubmit={(e) => void handleCreateRule(e)}
        className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5 grid grid-cols-1 md:grid-cols-5 gap-3 text-xs items-end"
      >
        <div className="md:col-span-2">
          <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">Rule Name</label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full h-9 px-3 bg-slate-50 dark:bg-[#080d1e] border border-slate-300 dark:border-indigo-500/25 rounded-lg"
          />
        </div>
        <div>
          <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">Metric</label>
          <select
            value={metric}
            onChange={(e) => setMetric(e.target.value as typeof metric)}
            className="w-full h-9 px-2.5 bg-slate-50 dark:bg-[#080d1e] border border-slate-300 dark:border-indigo-500/25 rounded-lg"
          >
            <option value="revenue">Revenue ($)</option>
            <option value="orders">Orders</option>
            <option value="aov">AOV ($)</option>
            <option value="cancelled_rate">Cancelled Rate (%)</option>
          </select>
        </div>
        <div>
          <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">Operator & Threshold</label>
          <div className="flex gap-1.5">
            <select
              value={operator}
              onChange={(e) => setOperator(e.target.value as typeof operator)}
              className="flex-1 h-9 px-2 bg-slate-50 dark:bg-[#080d1e] border border-slate-300 dark:border-indigo-500/25 rounded-lg"
            >
              <option value="drop_pct_gt">Drop % &gt;</option>
              <option value="below_target">Below Target</option>
              <option value="above_target">Above Target</option>
              <option value="zscore_anomaly">Z-Score &gt;=</option>
            </select>
            <input
              type="number"
              step="0.1"
              value={threshold}
              onChange={(e) => setThreshold(Number(e.target.value))}
              className="w-20 h-9 px-2 font-mono bg-slate-50 dark:bg-[#080d1e] border border-slate-300 dark:border-indigo-500/25 rounded-lg"
            />
          </div>
        </div>
        <button
          type="submit"
          className="inline-flex items-center justify-center gap-1.5 h-9 px-4 font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-lg"
        >
          <Plus className="w-3.5 h-3.5" />
          Add Rule
        </button>
      </form>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Rules List */}
        <section className="lg:col-span-5 bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5 space-y-3">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            Active Monitoring Rules ({rules.length})
          </h2>
          {rules.length === 0 ? (
            <p className="text-xs text-slate-500">No monitoring rules configured yet.</p>
          ) : (
            rules.map((r) => (
              <div
                key={r.id}
                className="p-3 rounded-lg bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/15 flex items-start justify-between gap-2 text-xs"
              >
                <div>
                  <div className="font-semibold text-slate-900 dark:text-white">{r.name}</div>
                  <div className="font-mono text-[11px] text-slate-500 mt-0.5">
                    {r.metric} · {r.operator} {r.threshold}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDeleteRule(r.id)}
                  aria-label="Delete rule"
                  className="text-slate-400 hover:text-rose-500"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )}
        </section>

        {/* Alerts Feed */}
        <section className="lg:col-span-7 bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5 space-y-3">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            Triggered Alerts Feed ({alerts.length})
          </h2>
          {alerts.length === 0 ? (
            <p className="text-xs text-slate-500">
              No triggered alerts yet. Click "Evaluate Rules Now" to inspect SQLite trends.
            </p>
          ) : (
            alerts.map((a) => (
              <div
                key={a.id}
                className="p-4 rounded-lg bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/20 space-y-2 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900 dark:text-white">{a.title}</span>
                  <span className="font-mono text-[11px] uppercase text-rose-500">{a.severity}</span>
                </div>
                <p className="text-slate-600 dark:text-slate-300">{a.explanation}</p>
                <div className="font-mono text-[11px] tabular-nums text-slate-500">
                  Method: {a.baselineMethod} · Metric {a.metricValue.toLocaleString('en-US')} vs. Baseline{' '}
                  {a.baselineValue.toLocaleString('en-US')} ({a.deltaPct >= 0 ? '+' : ''}
                  {a.deltaPct}%)
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => onInvestigateAlert(`Why did ${a.ruleName} trigger (${a.title})?`)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-blue-600 text-white font-medium"
                  >
                    <GitBranch className="w-3 h-3" />
                    Investigate Root Cause
                  </button>
                  {!a.acknowledged && (
                    <button
                      type="button"
                      onClick={() => void handleAck(a.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200"
                    >
                      <Check className="w-3 h-3 text-emerald-500" />
                      Acknowledge
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </section>
      </div>
    </div>
  );
};

export default MonitoringView;
