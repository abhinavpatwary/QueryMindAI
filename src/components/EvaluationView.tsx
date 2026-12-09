import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, FlaskConical, Play, Search, XCircle } from 'lucide-react';
import type {
  AnalystMode,
  BenchmarkSummaryReport,
  HealthResponse,
  ObservabilityResponse,
  SampleDbId,
} from '../types';
import { ResultChart } from './ResultChart';

export interface EvaluationViewProps {
  health: HealthResponse | null;
  selectedDbId: SampleDbId;
  activeWorkspaceId: string;
}

interface DatasetPreview {
  total: number;
  preview: Array<{
    id: number;
    category: string;
    question: string;
    expectedTables: string[];
  }>;
}

export const EvaluationView: React.FC<EvaluationViewProps> = ({
  health,
  selectedDbId,
  activeWorkspaceId,
}) => {
  const [datasetInfo, setDatasetInfo] = useState<DatasetPreview | null>(null);
  const [observability, setObservability] = useState<ObservabilityResponse | null>(null);
  const [report, setReport] = useState<BenchmarkSummaryReport | null>(null);
  const [runningMode, setRunningMode] = useState<AnalystMode | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pass' | 'fail'>('all');
  const [searchTerm, setSearchTerm] = useState<string>('');

  useEffect(() => {
    fetch('/api/evaluation/dataset')
      .then((res) => res.json())
      .then((data: DatasetPreview) => setDatasetInfo(data))
      .catch(() => {
        // Non-fatal
      });

    fetch(
      `/api/observability?db=${encodeURIComponent(selectedDbId)}&workspaceId=${encodeURIComponent(activeWorkspaceId)}`,
      { headers: { 'x-workspace-id': activeWorkspaceId } },
    )
      .then((res) => res.json())
      .then((data: ObservabilityResponse) => {
        if (data?.observability) setObservability(data);
      })
      .catch(() => {
        // Non-fatal
      });
  }, [selectedDbId, activeWorkspaceId]);

  const runBenchmark = async (mode: AnalystMode, sampleLimit?: number) => {
    setRunningMode(mode);
    setError(null);
    try {
      const res = await fetch('/api/evaluation/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dbId: selectedDbId,
          mode,
          sampleLimit,
        }),
      });
      const data = (await res.json()) as BenchmarkSummaryReport & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Benchmark evaluation failed.');
      }
      setReport(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Benchmark evaluation failed.');
    } finally {
      setRunningMode(null);
    }
  };

  const categories = useMemo(() => {
    if (!report) return [];
    return ['all', ...report.categoryBreakdown.map((c) => c.category)];
  }, [report]);

  const filteredItems = useMemo(() => {
    if (!report) return [];
    const term = searchTerm.trim().toLowerCase();
    return report.items.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      if (statusFilter === 'pass' && !item.executionMatch) return false;
      if (statusFilter === 'fail' && item.executionMatch) return false;
      if (!term) return true;
      return (
        item.question.toLowerCase().includes(term) ||
        item.generatedSql.toLowerCase().includes(term)
      );
    });
  }, [report, categoryFilter, statusFilter, searchTerm]);

  return (
    <div className="space-y-6">
      <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 backdrop-blur-sm">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Text-to-SQL Benchmark Evaluation
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Verify execution equivalence, schema linking accuracy, self-correction rate, latency, and token cost across a{' '}
            {datasetInfo?.total ?? 100}-question analytical benchmark suite.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={runningMode !== null}
            onClick={() => void runBenchmark('demo')}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-500 hover:to-violet-500 rounded-lg disabled:opacity-50"
          >
            <Play className="w-3.5 h-3.5" aria-hidden="true" />
            {runningMode === 'demo' ? 'Running 100 Questions...' : 'Run 100-Question Demo Benchmark'}
          </button>

          <button
            type="button"
            disabled={runningMode !== null || !health?.geminiConfigured}
            onClick={() => void runBenchmark('ai', 10)}
            title={
              health?.geminiConfigured
                ? 'Evaluate 10 sample benchmark questions using live Gemini API'
                : 'Configure GEMINI_API_KEY in server environment to benchmark AI Mode'
            }
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-indigo-500/25 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg disabled:opacity-50"
          >
            <FlaskConical className="w-3.5 h-3.5 text-violet-500" aria-hidden="true" />
            {runningMode === 'ai' ? 'Evaluating Gemini...' : 'Run 10-Question AI Benchmark'}
          </button>
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-500/30 rounded-xl p-4 flex items-center gap-3 text-xs text-red-900 dark:text-red-200"
        >
          <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {!report ? (
        <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-6 space-y-4 backdrop-blur-sm">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Benchmark Dataset Preview (First 20 of {datasetInfo?.total ?? 100})
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Every question is executed against real SQLite data and compared row-for-row against validated reference SQL.
              </p>
            </div>
          </div>
          <div className="overflow-x-auto border border-slate-200 dark:border-indigo-500/20 rounded-lg">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                <tr>
                  <th className="py-2 px-3 font-semibold">#</th>
                  <th className="py-2 px-3 font-semibold">Category</th>
                  <th className="py-2 px-3 font-semibold">Natural Language Question</th>
                  <th className="py-2 px-3 font-semibold">Expected Tables</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-indigo-500/15">
                {(datasetInfo?.preview ?? []).map((q) => (
                  <tr key={q.id} className="text-slate-700 dark:text-slate-300">
                    <td className="py-2 px-3 font-mono tabular-nums">{q.id}</td>
                    <td className="py-2 px-3">{q.category}</td>
                    <td className="py-2 px-3 text-slate-900 dark:text-white">{q.question}</td>
                    <td className="py-2 px-3 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      {q.expectedTables.join(', ')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        <>
          {/* Evaluation KPI Grid */}
          <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5 backdrop-blur-sm">
              <div className="text-xs text-slate-500 dark:text-slate-400">Execution Accuracy</div>
              <div className="mt-1.5 font-display text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                {report.executionAccuracyPct.toFixed(1)}%
              </div>
              <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                {report.totalQuestions} evaluated · {report.mode.toUpperCase()} mode
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5 backdrop-blur-sm">
              <div className="text-xs text-slate-500 dark:text-slate-400">Query Success Rate</div>
              <div className="mt-1.5 font-display text-2xl font-bold tabular-nums text-blue-600 dark:text-blue-400">
                {report.querySuccessRatePct.toFixed(1)}%
              </div>
              <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Self-correction: {report.selfCorrectionRatePct.toFixed(1)}%
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5 backdrop-blur-sm">
              <div className="text-xs text-slate-500 dark:text-slate-400">Schema Linking Accuracy</div>
              <div className="mt-1.5 font-display text-2xl font-bold tabular-nums text-violet-600 dark:text-violet-400">
                {report.schemaLinkingAccuracyPct.toFixed(1)}%
              </div>
              <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                RAG schema table match
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5 backdrop-blur-sm">
              <div className="text-xs text-slate-500 dark:text-slate-400">Avg Latency & Cost</div>
              <div className="mt-1.5 font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                {report.avgLatencyMs.toFixed(2)} ms
              </div>
              <div className="mt-1 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {report.totalTokensUsed.toLocaleString('en-US')} tokens · ${report.estimatedCostUsd.toFixed(4)}
              </div>
            </div>
          </section>

          {/* Category Accuracy Chart */}
          <ResultChart
            title="Execution Accuracy by Analytical Category (%)"
            type="bar"
            valueLabel="Accuracy %"
            data={report.categoryBreakdown.map((c) => ({
              label: c.category,
              value: c.accuracyPct,
              secondaryLabel: `${c.passed}/${c.total} passed`,
            }))}
          />

          {/* Detailed Benchmark Audit Table */}
          <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-6 space-y-4 backdrop-blur-sm">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Evaluation Audit Log ({filteredItems.length})
              </h2>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Filter questions or SQL..."
                    className="h-8 pl-8 pr-3 w-52 bg-slate-50 dark:bg-[#080d1e] border border-slate-300 dark:border-indigo-500/25 rounded-lg text-slate-800 dark:text-slate-100"
                  />
                </div>

                <select
                  aria-label="Filter category"
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="h-8 px-2.5 bg-slate-50 dark:bg-[#080d1e] border border-slate-300 dark:border-indigo-500/25 rounded-lg text-slate-800 dark:text-slate-100"
                >
                  {categories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat === 'all' ? 'All Categories' : cat}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Filter pass fail status"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as 'all' | 'pass' | 'fail')}
                  className="h-8 px-2.5 bg-slate-50 dark:bg-[#080d1e] border border-slate-300 dark:border-indigo-500/25 rounded-lg text-slate-800 dark:text-slate-100"
                >
                  <option value="all">All Status</option>
                  <option value="pass">Matched Reference</option>
                  <option value="fail">Mismatch / Error</option>
                </select>
              </div>
            </div>

            <div className="overflow-x-auto border border-slate-200 dark:border-indigo-500/20 rounded-lg max-h-[480px] overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                  <tr>
                    <th className="py-2 px-3 font-semibold">#</th>
                    <th className="py-2 px-3 font-semibold">Status</th>
                    <th className="py-2 px-3 font-semibold">Category</th>
                    <th className="py-2 px-3 font-semibold">Question</th>
                    <th className="py-2 px-3 font-semibold text-right">Rows</th>
                    <th className="py-2 px-3 font-semibold text-right">Latency</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-indigo-500/15">
                  {filteredItems.map((item) => (
                    <tr key={item.id} className="text-slate-700 dark:text-slate-300 align-top">
                      <td className="py-2 px-3 font-mono tabular-nums">{item.id}</td>
                      <td className="py-2 px-3 whitespace-nowrap">
                        {item.executionMatch ? (
                          <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Pass
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400 font-semibold">
                            <XCircle className="w-3.5 h-3.5" />
                            Fail
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-3 whitespace-nowrap">{item.category}</td>
                      <td className="py-2 px-3">
                        <div className="font-medium text-slate-900 dark:text-white">
                          {item.question}
                        </div>
                        <div className="mt-1 font-mono text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">
                          {item.generatedSql || item.error}
                        </div>
                      </td>
                      <td className="py-2 px-3 font-mono tabular-nums text-right">
                        {item.rowCount}
                      </td>
                      <td className="py-2 px-3 font-mono tabular-nums text-right">
                        {item.latencyMs.toFixed(1)} ms
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {/* Multi-Agent Observability & Walk-Forward Forecast Accuracy */}
      {observability && (
        <div className="space-y-6 pt-2">
          <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-6 space-y-4 backdrop-blur-sm">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                Multi-Agent Observability & Forecast Accuracy ({activeWorkspaceId})
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Live execution metrics from orchestrator runs, audited tools, Critical Review checks, and out-of-sample walk-forward holdout forecast errors.
              </p>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/20">
                <div className="text-xs text-slate-500">Agent Runs</div>
                <div className="mt-1 font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                  {observability.observability.totalRuns}
                </div>
                <div className="mt-1 text-[11px] font-mono tabular-nums text-slate-500">
                  Avg {observability.observability.avgRunDurationMs.toFixed(0)} ms
                </div>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/20">
                <div className="text-xs text-slate-500">Agent Completion Rate</div>
                <div className="mt-1 font-display text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                  {observability.observability.agentCompletionRatePct.toFixed(1)}%
                </div>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/20">
                <div className="text-xs text-slate-500">Tool Call Success</div>
                <div className="mt-1 font-display text-2xl font-bold tabular-nums text-blue-600 dark:text-blue-400">
                  {observability.observability.toolCallSuccessRatePct.toFixed(1)}%
                </div>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/20">
                <div className="text-xs text-slate-500">Verified Evidence Rate</div>
                <div className="mt-1 font-display text-2xl font-bold tabular-nums text-violet-600 dark:text-violet-400">
                  {observability.observability.verifiedEvidenceRatePct.toFixed(1)}%
                </div>
              </div>
            </div>

            {/* Walk-Forward Holdout Forecast Accuracy */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div className="p-4 rounded-lg bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/15 space-y-1">
                <div className="font-semibold text-slate-900 dark:text-white">
                  Revenue (Exponential Smoothing)
                </div>
                <div className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                  MAE: ${observability.forecastAccuracy.revenueExp.mae.toLocaleString('en-US')} · RMSE: $
                  {observability.forecastAccuracy.revenueExp.rmse.toLocaleString('en-US')}
                </div>
                <div className="font-mono tabular-nums text-blue-600 dark:text-blue-400">
                  MAPE: {observability.forecastAccuracy.revenueExp.mapePct.toFixed(1)}% (
                  {observability.forecastAccuracy.revenueExp.holdoutPeriodsEvaluated} holdouts)
                </div>
              </div>

              <div className="p-4 rounded-lg bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/15 space-y-1">
                <div className="font-semibold text-slate-900 dark:text-white">
                  Revenue (Moving Average)
                </div>
                <div className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                  MAE: ${observability.forecastAccuracy.revenueMa.mae.toLocaleString('en-US')} · RMSE: $
                  {observability.forecastAccuracy.revenueMa.rmse.toLocaleString('en-US')}
                </div>
                <div className="font-mono tabular-nums text-blue-600 dark:text-blue-400">
                  MAPE: {observability.forecastAccuracy.revenueMa.mapePct.toFixed(1)}% (
                  {observability.forecastAccuracy.revenueMa.holdoutPeriodsEvaluated} holdouts)
                </div>
              </div>

              <div className="p-4 rounded-lg bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/15 space-y-1">
                <div className="font-semibold text-slate-900 dark:text-white">
                  Orders (Exponential Smoothing)
                </div>
                <div className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                  MAE: {observability.forecastAccuracy.ordersExp.mae.toLocaleString('en-US')} · RMSE:{' '}
                  {observability.forecastAccuracy.ordersExp.rmse.toLocaleString('en-US')}
                </div>
                <div className="font-mono tabular-nums text-blue-600 dark:text-blue-400">
                  MAPE: {observability.forecastAccuracy.ordersExp.mapePct.toFixed(1)}% (
                  {observability.forecastAccuracy.ordersExp.holdoutPeriodsEvaluated} holdouts)
                </div>
              </div>
            </div>
          </section>

          {/* Recent Agent Runs & Tool Executions */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5 space-y-3">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Recent Orchestrator Runs ({observability.observability.recentRuns.length})
              </h3>
              {observability.observability.recentRuns.length === 0 ? (
                <p className="text-xs text-slate-500">Run queries in AI Analyst to log multi-agent traces.</p>
              ) : (
                <div className="space-y-2 max-h-72 overflow-y-auto text-xs">
                  {observability.observability.recentRuns.slice(0, 8).map((r) => (
                    <div
                      key={r.id}
                      className="p-3 rounded-lg bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/15 space-y-1"
                    >
                      <div className="flex justify-between font-mono text-[11px]">
                        <span className="text-blue-600 dark:text-blue-400">{r.intent}</span>
                        <span className="tabular-nums text-slate-400">{r.totalDurationMs.toFixed(0)} ms</span>
                      </div>
                      <div className="font-medium text-slate-900 dark:text-white truncate">{r.objective}</div>
                      <div className="text-[11px] text-slate-500">
                        Agents: {r.agentsUsed.join(', ')} ·{' '}
                        {r.criticalReviewPassed ? 'Critical Review Passed' : 'Flagged'}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5 space-y-3">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Recent Tool Calls & User Feedback
              </h3>
              {observability.observability.recentTools.length === 0 ? (
                <p className="text-xs text-slate-500">No audited tool calls recorded yet.</p>
              ) : (
                <div className="space-y-2 max-h-72 overflow-y-auto text-xs">
                  {observability.observability.recentTools.slice(0, 8).map((t) => (
                    <div
                      key={t.id}
                      className="p-2.5 rounded-lg bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/15 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="font-mono font-semibold text-slate-900 dark:text-white truncate">
                          {t.agentName} → {t.toolName}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">{t.outputSummary}</div>
                      </div>
                      <span
                        className={`font-mono text-[11px] shrink-0 ${
                          t.success ? 'text-emerald-500' : 'text-rose-500'
                        }`}
                      >
                        {t.durationMs.toFixed(1)} ms
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
};

export default EvaluationView;
