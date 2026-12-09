import React, { useEffect, useState } from 'react';
import { AlertCircle, AlertTriangle, GitBranch, Search } from 'lucide-react';
import type { AnalystMode, RootCauseReport, SampleDbId } from '../types';

export interface RootCauseViewProps {
  selectedDbId: SampleDbId;
  activeWorkspaceId: string;
  defaultMode: AnalystMode;
  initialQuestion?: string;
}

const SAMPLE_RC_QUESTIONS = [
  'Why did revenue change in the latest month?',
  'Explain what drove order volume shifts across regions and categories.',
  'Investigate cancellations and top negative variance segments.',
];

export const RootCauseView: React.FC<RootCauseViewProps> = ({
  selectedDbId,
  activeWorkspaceId,
  defaultMode,
  initialQuestion,
}) => {
  const [question, setQuestion] = useState(initialQuestion || SAMPLE_RC_QUESTIONS[0]!);
  const [targetMonth, setTargetMonth] = useState('');
  const [report, setReport] = useState<RootCauseReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runInvestigation = async (qOverride?: string) => {
    const q = (qOverride ?? question).trim();
    if (!q) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/root-cause', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-workspace-id': activeWorkspaceId,
        },
        body: JSON.stringify({
          dbId: selectedDbId,
          question: q,
          targetMonth: targetMonth.trim() || undefined,
          mode: defaultMode,
        }),
      });
      const data = (await res.json()) as { report?: RootCauseReport; error?: string };
      if (!res.ok || !data.report) throw new Error(data.error || 'Root cause analysis failed.');
      setReport(data.report);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Root cause analysis failed.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialQuestion) {
      setQuestion(initialQuestion);
      void runInvestigation(initialQuestion);
    } else {
      void runInvestigation();
    }
  }, [selectedDbId, initialQuestion]);

  return (
    <div className="space-y-6">
      <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-6 space-y-4 backdrop-blur-sm">
        <div className="flex items-center gap-2">
          <GitBranch className="w-5 h-5 text-blue-500" aria-hidden="true" />
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Root Cause Investigation Engine
          </h1>
        </div>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Decompose period-over-period revenue and order variances across regions, categories, customer segments, products, and cancellations.
        </p>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask why a KPI changed..."
            className="flex-1 h-10 px-3.5 text-sm bg-slate-50 dark:bg-[#080d1e] border border-slate-300 dark:border-indigo-500/25 rounded-lg text-slate-900 dark:text-white"
          />
          <input
            type="text"
            value={targetMonth}
            onChange={(e) => setTargetMonth(e.target.value)}
            placeholder="Month YYYY-MM (optional)"
            className="w-full sm:w-44 h-10 px-3 text-xs font-mono bg-slate-50 dark:bg-[#080d1e] border border-slate-300 dark:border-indigo-500/25 rounded-lg text-slate-900 dark:text-white"
          />
          <button
            type="button"
            disabled={loading}
            onClick={() => void runInvestigation()}
            className="inline-flex items-center justify-center gap-1.5 h-10 px-4 text-xs font-semibold text-white bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-500 hover:to-violet-500 rounded-lg disabled:opacity-50 shrink-0"
          >
            <Search className="w-3.5 h-3.5" />
            {loading ? 'Investigating...' : 'Investigate'}
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          {SAMPLE_RC_QUESTIONS.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => {
                setQuestion(q);
                void runInvestigation(q);
              }}
              className="px-2.5 py-1.5 text-xs rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
            >
              {q}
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

      {report && (
        <>
          {/* Non-Causation Statistical Caveat */}
          <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-500/30 rounded-xl p-4 flex items-start gap-3 text-xs text-amber-900 dark:text-amber-200">
            <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
            <span>{report.uncertaintyNotice}</span>
          </div>

          {/* KPI Period Delta Cards */}
          <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5">
              <div className="text-xs text-slate-500 dark:text-slate-400">Baseline ({report.baselineLabel})</div>
              <div className="mt-1 font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                ${report.baselineValue.toLocaleString('en-US', { minimumFractionDigits: 2 })}
              </div>
            </div>
            <div className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5">
              <div className="text-xs text-slate-500 dark:text-slate-400">Current ({report.currentLabel})</div>
              <div className="mt-1 font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                ${report.currentValue.toLocaleString('en-US', { minimumFractionDigits: 2 })}
              </div>
            </div>
            <div className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5">
              <div className="text-xs text-slate-500 dark:text-slate-400">Period Variance</div>
              <div
                className={`mt-1 font-display text-2xl font-bold tabular-nums ${
                  report.absoluteDelta >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {report.absoluteDelta >= 0 ? '+' : ''}${report.absoluteDelta.toLocaleString('en-US', { minimumFractionDigits: 2 })} (
                {report.percentDelta >= 0 ? '+' : ''}{report.percentDelta.toFixed(1)}%)
              </div>
            </div>
            <div className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5">
              <div className="text-xs text-slate-500 dark:text-slate-400">Cancelled Revenue Impact</div>
              <div className="mt-1 font-display text-2xl font-bold tabular-nums text-amber-600 dark:text-amber-400">
                ${report.cancellationImpact.lostRevenueCurrent.toLocaleString('en-US', { minimumFractionDigits: 2 })}
              </div>
              <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                {report.cancellationImpact.currentCancelledOrders} cancelled · {report.cancellationImpact.currentReturnedOrders} returned
              </div>
            </div>
          </section>

          {/* Segment Variance Table */}
          <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-6 space-y-4">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Ranked Segment Contributions
            </h2>
            <div className="overflow-x-auto border border-slate-200 dark:border-indigo-500/20 rounded-lg">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                  <tr>
                    <th className="py-2 px-3 font-semibold">Dimension</th>
                    <th className="py-2 px-3 font-semibold">Segment</th>
                    <th className="py-2 px-3 font-semibold text-right">Baseline</th>
                    <th className="py-2 px-3 font-semibold text-right">Current</th>
                    <th className="py-2 px-3 font-semibold text-right">Delta ($)</th>
                    <th className="py-2 px-3 font-semibold text-right">Delta (%)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-indigo-500/15">
                  {report.contributingSegments.map((seg, idx) => (
                    <tr key={idx} className="text-slate-700 dark:text-slate-300">
                      <td className="py-2 px-3 font-medium">{seg.dimension}</td>
                      <td className="py-2 px-3 font-semibold text-slate-900 dark:text-white">{seg.name}</td>
                      <td className="py-2 px-3 font-mono tabular-nums text-right">
                        ${seg.baselineValue.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="py-2 px-3 font-mono tabular-nums text-right">
                        ${seg.currentValue.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </td>
                      <td
                        className={`py-2 px-3 font-mono tabular-nums text-right font-semibold ${
                          seg.deltaAmount >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {seg.deltaAmount >= 0 ? '+' : ''}${seg.deltaAmount.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="py-2 px-3 font-mono tabular-nums text-right">
                        {seg.deltaPct >= 0 ? '+' : ''}{seg.deltaPct.toFixed(1)}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Hypotheses & Next Steps */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5 space-y-2 text-xs">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Testable Drivers & Hypotheses
              </h3>
              <ul className="space-y-1.5 list-disc pl-4 text-slate-600 dark:text-slate-300">
                {report.hypotheses.map((h, i) => (
                  <li key={i}>{h}</li>
                ))}
              </ul>
            </section>
            <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5 space-y-2 text-xs">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Recommended Follow-Up Checks
              </h3>
              <ul className="space-y-1.5 list-disc pl-4 text-slate-600 dark:text-slate-300">
                {report.recommendedNextInvestigations.map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
            </section>
          </div>
        </>
      )}
    </div>
  );
};

export default RootCauseView;
