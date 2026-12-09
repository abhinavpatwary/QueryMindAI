import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Eye, RefreshCw, ShieldAlert } from 'lucide-react';
import type { DataQualityIssue, DataQualityReport, SampleDbId } from '../types';

export interface DataQualityViewProps {
  selectedDbId: SampleDbId;
  activeWorkspaceId: string;
}

export const DataQualityView: React.FC<DataQualityViewProps> = ({
  selectedDbId,
  activeWorkspaceId,
}) => {
  const [report, setReport] = useState<DataQualityReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [previewData, setPreviewData] = useState<{
    issue: DataQualityIssue;
    columns: string[];
    rows: Array<Record<string, unknown>>;
  } | null>(null);
  const [approvedIds, setApprovedIds] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  const runAudit = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/data-quality/audit?db=${encodeURIComponent(selectedDbId)}`, {
        headers: { 'x-workspace-id': activeWorkspaceId },
      });
      const data = (await res.json()) as { report?: DataQualityReport; error?: string };
      if (!res.ok || !data.report) throw new Error(data.error || 'Audit failed.');
      setReport(data.report);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Data quality audit failed.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void runAudit();
  }, [selectedDbId]);

  const handlePreview = async (issue: DataQualityIssue) => {
    setError(null);
    try {
      const res = await fetch('/api/data-quality/preview', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-workspace-id': activeWorkspaceId,
        },
        body: JSON.stringify({
          dbId: selectedDbId,
          previewSql: issue.proposedTransformationSql,
        }),
      });
      const data = (await res.json()) as {
        columns?: string[];
        rows?: Array<Record<string, unknown>>;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Preview failed.');
      setPreviewData({
        issue,
        columns: data.columns ?? [],
        rows: data.rows ?? [],
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not preview records.');
    }
  };

  const handleApprove = async (issue: DataQualityIssue) => {
    setError(null);
    try {
      const res = await fetch('/api/data-quality/approve', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-workspace-id': activeWorkspaceId,
        },
        body: JSON.stringify({
          workspaceId: activeWorkspaceId,
          issueId: issue.id,
          actionNote: issue.transformationNote,
        }),
      });
      const data = (await res.json()) as { message?: string; error?: string };
      if (!res.ok) throw new Error(data.error || 'Approval failed.');
      setApprovedIds((prev) => ({
        ...prev,
        [issue.id]: data.message ?? 'Approved and recorded in audit trail.',
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Approval failed.');
    }
  };

  return (
    <div className="space-y-6">
      <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 backdrop-blur-sm">
        <div>
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-5 h-5 text-blue-500" aria-hidden="true" />
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              Data Quality & Hygiene Agent
            </h1>
          </div>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Audits SQLite tables for NULL values, duplicates, line-total inconsistencies, and statistical outliers. Demo records remain read-only until explicit human review.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void runAudit()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-lg shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Re-Run Audit
        </button>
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
          <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5">
              <div className="text-xs text-slate-500 dark:text-slate-400">Data Health Score</div>
              <div className="mt-1 font-display text-3xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                {report.overallHealthScore} / 100
              </div>
              <div className="mt-1 text-[11px] text-slate-500">Checked {report.checkedAt}</div>
            </div>
            <div className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5">
              <div className="text-xs text-slate-500 dark:text-slate-400">Tables Audited</div>
              <div className="mt-1 font-display text-3xl font-bold tabular-nums text-slate-900 dark:text-white">
                {report.tablesAudited}
              </div>
            </div>
            <div className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5">
              <div className="text-xs text-slate-500 dark:text-slate-400">Findings Flagged</div>
              <div className="mt-1 font-display text-3xl font-bold tabular-nums text-amber-600 dark:text-amber-400">
                {report.issues.length}
              </div>
            </div>
          </section>

          {/* Table Health Matrix */}
          <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5 space-y-3">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              Per-Table Hygiene Summary
            </h2>
            <div className="overflow-x-auto border border-slate-200 dark:border-indigo-500/20 rounded-lg">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                  <tr>
                    <th className="py-2 px-3 font-semibold">Table</th>
                    <th className="py-2 px-3 font-semibold text-right">Rows</th>
                    <th className="py-2 px-3 font-semibold text-right">Null / Blank Fields</th>
                    <th className="py-2 px-3 font-semibold text-right">Soft Duplicates</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-indigo-500/15">
                  {report.tableStats.map((st) => (
                    <tr key={st.table} className="text-slate-700 dark:text-slate-300">
                      <td className="py-2 px-3 font-mono font-semibold text-slate-900 dark:text-white">
                        {st.table}
                      </td>
                      <td className="py-2 px-3 font-mono tabular-nums text-right">
                        {st.rowCount.toLocaleString('en-US')}
                      </td>
                      <td className="py-2 px-3 font-mono tabular-nums text-right">{st.nullFields}</td>
                      <td className="py-2 px-3 font-mono tabular-nums text-right">{st.duplicateCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Flagged Issues */}
          <section className="space-y-3">
            {report.issues.map((issue) => (
              <div
                key={issue.id}
                className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5 space-y-3 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-mono uppercase text-[11px] font-semibold text-amber-600 dark:text-amber-400 mr-2">
                      {issue.severity} · {issue.table}
                    </span>
                    <span className="text-sm font-semibold text-slate-900 dark:text-white">
                      {issue.title}
                    </span>
                  </div>
                  <span className="font-mono tabular-nums text-slate-500">
                    {issue.affectedRows} affected
                  </span>
                </div>
                <p className="text-slate-600 dark:text-slate-300">{issue.detail}</p>
                <p className="text-slate-500 dark:text-slate-400">
                  <strong>Proposed Action:</strong> {issue.transformationNote}
                </p>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void handlePreview(issue)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 font-medium rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-indigo-500/25 text-slate-800 dark:text-slate-200"
                  >
                    <Eye className="w-3.5 h-3.5 text-blue-500" />
                    Preview Affected Rows
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleApprove(issue)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Approve Remediation Plan
                  </button>
                </div>

                {approvedIds[issue.id] && (
                  <div className="text-emerald-600 dark:text-emerald-400 font-medium">
                    {approvedIds[issue.id]}
                  </div>
                )}
              </div>
            ))}
          </section>

          {previewData && (
            <section className="bg-white dark:bg-slate-900/75 border border-blue-500/30 rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  Read-Only Preview: {previewData.issue.title}
                </h3>
                <button
                  type="button"
                  onClick={() => setPreviewData(null)}
                  className="text-xs text-slate-400 hover:text-slate-200"
                >
                  Close Preview
                </button>
              </div>
              <div className="overflow-x-auto border border-slate-200 dark:border-indigo-500/20 rounded-lg max-h-64 overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-100 dark:bg-slate-800">
                    <tr>
                      {previewData.columns.map((c) => (
                        <th key={c} className="py-2 px-3 font-mono font-semibold">
                          {c}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-indigo-500/15">
                    {previewData.rows.map((r, i) => (
                      <tr key={i}>
                        {previewData.columns.map((c) => (
                          <td key={c} className="py-2 px-3 font-mono tabular-nums whitespace-nowrap">
                            {String(r[c] ?? '—')}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
};

export default DataQualityView;
