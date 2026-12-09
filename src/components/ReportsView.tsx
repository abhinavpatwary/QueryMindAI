import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  FileText,
  History,
  Presentation,
  RefreshCw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  GeneratedPresentation,
  GeneratedReportDocument,
  HealthResponse,
  HistoryItem,
  PptTemplateId,
  ReportHistoryItem,
  ReportTemplateId,
  SampleDbId,
} from '../types';

export interface ReportsViewProps {
  health: HealthResponse | null;
  selectedDbId: SampleDbId;
  activeWorkspaceId?: string;
  defaultAuthorName: string;
  defaultOrganizationName: string;
  refreshNonce: number;
  preselectedQueryIds?: number[];
  onOpenDeckInStudio?: (deck: GeneratedPresentation) => void;
}

type ReportSubTab = 'builder' | 'history';

const REPORT_STYLE_OPTIONS: Array<{ id: ReportTemplateId; label: string; desc: string }> = [
  { id: 'executive_navy', label: 'Executive Navy Corporate', desc: 'Crisp Noto Sans · Deep navy & royal blue' },
  { id: 'boardroom_slate', label: 'Boardroom Slate & Amber', desc: 'Charcoal headers · Warm amber callouts' },
  { id: 'editorial_serif', label: 'Editorial Publication Serif', desc: 'Noto Serif headings · Crimson editorial rules' },
];

const PPT_TEMPLATE_OPTIONS: Array<{ id: PptTemplateId; label: string; swatch: string }> = [
  { id: 'executive_navy', label: 'Executive Boardroom (Light)', swatch: '#1D4ED8' },
  { id: 'midnight_saas', label: 'Midnight Tech SaaS (Dark)', swatch: '#38BDF8' },
  { id: 'mckinsey_editorial', label: 'Editorial Consulting (Ivory)', swatch: '#991B1B' },
  { id: 'emerald_growth', label: 'Emerald Growth & Ops', swatch: '#059669' },
];

const SECTION_LABELS: Record<string, string> = {
  executiveSummary: 'Executive Summary',
  introduction: 'Introduction & Scope',
  datasetDescription: 'Dataset Description',
  methodology: 'Methodology & SQL Verification',
  detailedAnalysis: 'Detailed Query & Chart Analysis',
  analysis: 'Detailed Query & Chart Analysis',
  keyFindings: 'Key Findings',
  recommendations: 'Business Recommendations',
  conclusion: 'Conclusion',
  appendix: 'SQL Appendix & Glossary',
};

export const ReportsView: React.FC<ReportsViewProps> = ({
  health,
  selectedDbId,
  activeWorkspaceId = 'default-workspace',
  defaultAuthorName,
  defaultOrganizationName,
  refreshNonce,
  preselectedQueryIds,
  onOpenDeckInStudio,
}) => {
  const [subTab, setSubTab] = useState<ReportSubTab>('builder');

  // Query selection state
  const [historyItems, setHistoryItems] = useState<HistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState<boolean>(true);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);

  // Report configuration metadata
  const [title, setTitle] = useState<string>('Sales Analytics & Revenue Report');
  const [projectName, setProjectName] = useState<string>('QueryCart AI Analytics Session');
  const [authorName, setAuthorName] = useState<string>(defaultAuthorName || 'Analytics Lead');
  const [organizationName, setOrganizationName] = useState<string>(
    defaultOrganizationName || 'QueryCart Workspace',
  );
  const [description, setDescription] = useState<string>(
    'Automated executive report synthesized from verified read-only SQL queries against the retail analytics database.',
  );
  const [templateId, setTemplateId] = useState<ReportTemplateId>('executive_navy');
  const [pptTemplateId, setPptTemplateId] = useState<PptTemplateId>('executive_navy');
  const [includeSqlAppendix, setIncludeSqlAppendix] = useState<boolean>(true);
  const [includeCharts, setIncludeCharts] = useState<boolean>(true);
  const [includeDetailedTables, setIncludeDetailedTables] = useState<boolean>(true);
  const [useAiNarrative, setUseAiNarrative] = useState<boolean>(false);

  // Active generated report & editing state
  const [report, setReport] = useState<GeneratedReportDocument | null>(null);
  const [generating, setGenerating] = useState<boolean>(false);
  const [convertingPpt, setConvertingPpt] = useState<boolean>(false);
  const [regeneratingKey, setRegeneratingKey] = useState<string | null>(null);
  const [exportingFormat, setExportingFormat] = useState<'pdf' | 'docx' | 'pptx' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  // Saved Report History
  const [reportHistory, setReportHistory] = useState<ReportHistoryItem[]>([]);
  const [reportHistoryLoading, setReportHistoryLoading] = useState<boolean>(false);

  useEffect(() => {
    setAuthorName(defaultAuthorName || 'Analytics Lead');
  }, [defaultAuthorName]);

  useEffect(() => {
    setOrganizationName(defaultOrganizationName || 'QueryCart Workspace');
  }, [defaultOrganizationName]);

  const loadQueryHistory = async () => {
    setHistoryLoading(true);
    try {
      const res = await fetch('/api/history?limit=100');
      const data = (await res.json()) as { items?: HistoryItem[] };
      const items = Array.isArray(data.items) ? data.items : [];
      setHistoryItems(items);

      const successfulIds = items.filter((item) => item.status === 'success').map((item) => item.id);
      if (preselectedQueryIds && preselectedQueryIds.length > 0) {
        const validPre = preselectedQueryIds.filter((id) => successfulIds.includes(id));
        if (validPre.length > 0) {
          setSelectedIds(validPre);
          return;
        }
      }
      setSelectedIds((prev) => {
        if (prev.length > 0) {
          const valid = prev.filter((id) => successfulIds.includes(id));
          return valid.length > 0 ? valid : successfulIds.slice(0, 6);
        }
        return successfulIds.slice(0, 6);
      });
    } catch {
      // Non-fatal; user sees empty state if fetch failed
    } finally {
      setHistoryLoading(false);
    }
  };

  const loadReportHistory = async () => {
    setReportHistoryLoading(true);
    try {
      const res = await fetch('/api/reports/history');
      const data = (await res.json()) as { items?: ReportHistoryItem[] };
      setReportHistory(Array.isArray(data.items) ? data.items : []);
    } catch {
      // Ignore
    } finally {
      setReportHistoryLoading(false);
    }
  };

  useEffect(() => {
    void loadQueryHistory();
    void loadReportHistory();
  }, [refreshNonce]);

  const successfulQueries = useMemo(
    () => historyItems.filter((item) => item.status === 'success'),
    [historyItems],
  );
  const failedQueries = useMemo(
    () => historyItems.filter((item) => item.status !== 'success'),
    [historyItems],
  );

  const toggleQueryId = (id: number) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const handleGenerateReport = async () => {
    if (selectedIds.length === 0) {
      setError('Select at least one successfully executed query before generating a report.');
      return;
    }
    setGenerating(true);
    setError(null);
    setStatusNotice(null);

    try {
      const res = await fetch('/api/reports/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          projectName,
          authorName,
          organizationName,
          description,
          includeSqlAppendix,
          includeCharts,
          includeDetailedTables,
          dbId: selectedDbId,
          queryIds: selectedIds,
          useAiNarrative,
          templateId,
        }),
      });
      const data = (await res.json()) as {
        report?: GeneratedReportDocument;
        error?: string;
      };
      if (!res.ok || !data.report) {
        throw new Error(data.error || 'Report generation failed.');
      }
      setReport(data.report);
      setStatusNotice(
        `Generated structured official report covering ${data.report.querySections.length} verified queries.`,
      );
      void loadReportHistory();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Report generation failed.');
    } finally {
      setGenerating(false);
    }
  };

  const handleRegenerateSection = async (
    sectionKey: 'executiveSummary' | 'introduction' | 'conclusion' | 'recommendations',
  ) => {
    if (!report) return;
    setRegeneratingKey(sectionKey);
    setError(null);
    setStatusNotice(null);

    try {
      const res = await fetch('/api/reports/regenerate-section', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          report,
          sectionKey,
          useAiNarrative,
        }),
      });
      const data = (await res.json()) as {
        updated?: Partial<GeneratedReportDocument>;
        error?: string;
      };
      if (!res.ok || !data.updated) {
        throw new Error(data.error || 'Could not regenerate section.');
      }
      setReport((prev) => (prev ? { ...prev, ...data.updated } : prev));
      setStatusNotice(`Regenerated ${SECTION_LABELS[sectionKey] || sectionKey}. Other edits preserved.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not regenerate section.');
    } finally {
      setRegeneratingKey(null);
    }
  };

  const handleExport = async (
    format: 'pdf' | 'docx' | 'pptx',
    targetReport: GeneratedReportDocument | null = report,
  ) => {
    if (!targetReport) return;
    setExportingFormat(format);
    setError(null);

    try {
      const payload =
        format === 'pptx'
          ? { report: targetReport, templateId: pptTemplateId }
          : { report: { ...targetReport, templateId: targetReport.templateId || templateId } };

      const res = await fetch(`/api/reports/export/${format}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-workspace-id': activeWorkspaceId,
        },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || `Failed to export ${format.toUpperCase()} file.`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const safeName = (targetReport.title || 'querycart_report')
        .replace(/[^a-z0-9_-]+/gi, '_')
        .slice(0, 60);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `${safeName}.${format}`;
      anchor.click();
      URL.revokeObjectURL(url);
      setStatusNotice(`Downloaded ${safeName}.${format}`);
      void loadReportHistory();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setExportingFormat(null);
    }
  };

  const handleConvertAndOpenPptStudio = async () => {
    if (!report) return;
    setConvertingPpt(true);
    setError(null);
    try {
      const res = await fetch('/api/reports/generate-pptx', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-workspace-id': activeWorkspaceId,
        },
        body: JSON.stringify({ report, templateId: pptTemplateId }),
      });
      const data = (await res.json()) as { deck?: GeneratedPresentation; error?: string };
      if (!res.ok || !data.deck) throw new Error(data.error || 'Could not generate PPTX deck.');
      if (onOpenDeckInStudio) {
        onOpenDeckInStudio(data.deck);
      } else {
        setStatusNotice(`Created ${data.deck.slides.length}-slide deck "${data.deck.title}".`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Presentation generation failed.');
    } finally {
      setConvertingPpt(false);
    }
  };

  const moveSection = (index: number, delta: -1 | 1) => {
    if (!report) return;
    const nextOrder = [...report.sectionOrder];
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= nextOrder.length) return;
    const [moved] = nextOrder.splice(index, 1);
    nextOrder.splice(targetIdx, 0, moved!);
    setReport({ ...report, sectionOrder: nextOrder });
  };

  const toggleSectionVisibility = (sectionKey: string) => {
    if (!report) return;
    const isRemoved = report.removedSections.includes(sectionKey);
    const nextRemoved = isRemoved
      ? report.removedSections.filter((s) => s !== sectionKey)
      : [...report.removedSections, sectionKey];
    setReport({ ...report, removedSections: nextRemoved });
  };

  const toggleQueryOption = (
    queryIndex: number,
    field: 'includeSql' | 'includeChart' | 'includeTable',
  ) => {
    if (!report) return;
    const updatedSections = report.querySections.map((qs, idx) =>
      idx === queryIndex ? { ...qs, [field]: !qs[field] } : qs,
    );
    setReport({ ...report, querySections: updatedSections });
  };

  const handleOpenSavedReport = (item: ReportHistoryItem) => {
    try {
      const parsed = JSON.parse(item.reportJson) as GeneratedReportDocument;
      setReport(parsed);
      setTitle(parsed.title);
      setProjectName(parsed.projectName);
      setAuthorName(parsed.authorName);
      setOrganizationName(parsed.organizationName);
      setDescription(parsed.description);
      setSubTab('builder');
      setStatusNotice(`Loaded saved report "${item.title}" for editing and export.`);
    } catch {
      setError('Saved report JSON could not be parsed.');
    }
  };

  const handleDeleteSavedReport = async (id: number) => {
    try {
      const res = await fetch(`/api/reports/history/${id}`, { method: 'DELETE' });
      if (res.ok) {
        setReportHistory((prev) => prev.filter((r) => r.id !== id));
      }
    } catch {
      // Ignore
    }
  };

  const renderSectionContent = (sectionKey: string) => {
    if (!report) return null;

    if (sectionKey === 'executiveSummary') {
      return (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Executive Summary
            </h3>
            <button
              type="button"
              onClick={() => void handleRegenerateSection('executiveSummary')}
              disabled={regeneratingKey === 'executiveSummary'}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-500/15 border border-indigo-200 dark:border-indigo-500/30 rounded-lg hover:bg-indigo-100 dark:hover:bg-indigo-500/25 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${regeneratingKey === 'executiveSummary' ? 'animate-spin' : ''}`} />
              Regenerate Section
            </button>
          </div>
          <textarea
            value={report.executiveSummary}
            onChange={(e) => setReport({ ...report, executiveSummary: e.target.value })}
            rows={4}
            className="w-full p-3 text-sm leading-relaxed text-slate-800 dark:text-slate-200 bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/20 rounded-lg focus:outline-2 focus:outline-blue-600"
          />
        </div>
      );
    }

    if (sectionKey === 'introduction') {
      return (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Introduction & Scope
            </h3>
            <button
              type="button"
              onClick={() => void handleRegenerateSection('introduction')}
              disabled={regeneratingKey === 'introduction'}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-500/15 border border-indigo-200 dark:border-indigo-500/30 rounded-lg hover:bg-indigo-100 dark:hover:bg-indigo-500/25 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${regeneratingKey === 'introduction' ? 'animate-spin' : ''}`} />
              Regenerate Section
            </button>
          </div>
          <textarea
            value={report.introduction}
            onChange={(e) => setReport({ ...report, introduction: e.target.value })}
            rows={4}
            className="w-full p-3 text-sm leading-relaxed text-slate-800 dark:text-slate-200 bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/20 rounded-lg focus:outline-2 focus:outline-blue-600"
          />
        </div>
      );
    }

    if (sectionKey === 'datasetDescription') {
      return (
        <div className="space-y-3">
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Dataset Description
          </h3>
          <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">
            {report.datasetDescription}
          </p>
          <div className="overflow-x-auto border border-slate-200 dark:border-indigo-500/20 rounded-lg">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="py-2 px-3 font-semibold">Table</th>
                  <th className="py-2 px-3 font-semibold text-right">Rows</th>
                  <th className="py-2 px-3 font-semibold">Columns</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-indigo-500/15">
                {report.schemaTables.map((tbl) => (
                  <tr key={tbl.name} className="text-slate-700 dark:text-slate-300">
                    <td className="py-2 px-3 font-mono font-medium text-slate-900 dark:text-white">
                      {tbl.name}
                    </td>
                    <td className="py-2 px-3 font-mono tabular-nums text-right">
                      {tbl.rowCount.toLocaleString('en-US')}
                    </td>
                    <td className="py-2 px-3 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      {tbl.columns.map((c) => c.name).join(', ')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      );
    }

    if (sectionKey === 'methodology') {
      return (
        <div className="space-y-2">
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Methodology & SQL Verification
          </h3>
          <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">
            {report.methodology}
          </p>
        </div>
      );
    }

    if (sectionKey === 'detailedAnalysis' || sectionKey === 'analysis') {
      return (
        <div className="space-y-6">
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Detailed Query & Chart Analysis ({report.querySections.length} Queries)
          </h3>
          {report.querySections.map((qs, idx) => (
            <div
              key={`${qs.queryId}-${idx}`}
              className="border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5 bg-slate-50/70 dark:bg-[#080d1e]/80 space-y-4"
            >
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                <div>
                  <div className="text-[11px] font-mono uppercase tracking-wider text-blue-600 dark:text-blue-400">
                    Analysis {idx + 1} · {qs.rowCount} rows · {qs.executionMs.toFixed(1)} ms
                  </div>
                  <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-white mt-0.5">
                    {qs.title}
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Business Question: {qs.question}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs shrink-0">
                  <button
                    type="button"
                    onClick={() => toggleQueryOption(idx, 'includeSql')}
                    className={`px-2.5 py-1 rounded-md border font-medium transition-colors ${
                      qs.includeSql
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                    }`}
                  >
                    SQL {qs.includeSql ? 'On' : 'Off'}
                  </button>
                  {qs.chart && (
                    <button
                      type="button"
                      onClick={() => toggleQueryOption(idx, 'includeChart')}
                      className={`px-2.5 py-1 rounded-md border font-medium transition-colors ${
                        qs.includeChart
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                      }`}
                    >
                      Chart {qs.includeChart ? 'On' : 'Off'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => toggleQueryOption(idx, 'includeTable')}
                    className={`px-2.5 py-1 rounded-md border font-medium transition-colors ${
                      qs.includeTable
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                    }`}
                  >
                    Table {qs.includeTable ? 'On' : 'Off'}
                  </button>
                </div>
              </div>

              {qs.statsSummary && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                  <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-indigo-500/20">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Cohort Total</div>
                    <div className="mt-0.5 font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                      {qs.statsSummary.isCurrency
                        ? `$${qs.statsSummary.totalSum.toLocaleString('en-US', { maximumFractionDigits: 0 })}`
                        : qs.statsSummary.totalSum.toLocaleString('en-US')}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-indigo-500/20">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Cohort Mean</div>
                    <div className="mt-0.5 font-mono font-bold tabular-nums text-blue-600 dark:text-blue-400">
                      {qs.statsSummary.isCurrency
                        ? `$${qs.statsSummary.meanValue.toLocaleString('en-US', { maximumFractionDigits: 0 })}`
                        : qs.statsSummary.meanValue.toLocaleString('en-US', { maximumFractionDigits: 1 })}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-indigo-500/20">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Cohort Median</div>
                    <div className="mt-0.5 font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                      {qs.statsSummary.isCurrency
                        ? `$${qs.statsSummary.medianValue.toLocaleString('en-US', { maximumFractionDigits: 0 })}`
                        : qs.statsSummary.medianValue.toLocaleString('en-US', { maximumFractionDigits: 1 })}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-indigo-500/20">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Top-3 Share</div>
                    <div className="mt-0.5 font-mono font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                      {qs.statsSummary.topThreeSharePct.toFixed(1)}%
                    </div>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <div className="p-3 rounded-lg bg-white dark:bg-slate-900/70 border border-slate-200 dark:border-indigo-500/15">
                  <div className="font-semibold text-slate-900 dark:text-slate-100 mb-1">
                    Analytical Overview
                  </div>
                  <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                    {qs.simpleExplanation}
                  </p>
                </div>
                <div className="p-3 rounded-lg bg-white dark:bg-slate-900/70 border border-slate-200 dark:border-indigo-500/15">
                  <div className="font-semibold text-slate-900 dark:text-slate-100 mb-1">
                    Technical SQL Breakdown
                  </div>
                  <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                    {qs.technicalExplanation}
                  </p>
                </div>
              </div>

              {qs.includeSql && (
                <pre className="p-3 rounded-lg bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto leading-relaxed border border-slate-800">
                  {qs.sqlQuery}
                </pre>
              )}

              {qs.includeChart && qs.chart && (
                <div className="rounded-lg bg-white border border-slate-200 p-4">
                  <img
                    src={`data:image/png;base64,${qs.chart.pngBase64}`}
                    alt={qs.chart.caption}
                    className="w-full max-w-2xl mx-auto h-auto rounded"
                  />
                  <p className="mt-2 text-center text-xs text-slate-600 font-medium">
                    {qs.chart.caption}
                  </p>
                </div>
              )}

              {qs.includeTable && qs.table.summaryRows.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    {qs.table.caption}{' '}
                    <span className="text-slate-500 dark:text-slate-400">
                      ({qs.table.sourceRef})
                    </span>
                  </div>
                  <div className="overflow-x-auto border border-slate-200 dark:border-indigo-500/20 rounded-lg bg-white dark:bg-slate-900">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                        <tr>
                          {qs.table.columns.map((col) => (
                            <th
                              key={col.key}
                              className={`py-2 px-3 font-semibold ${col.align === 'right' ? 'text-right' : 'text-left'}`}
                            >
                              {col.label}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-indigo-500/15">
                        {qs.table.summaryRows.map((row, rIdx) => (
                          <tr key={rIdx} className="text-slate-700 dark:text-slate-300">
                            {qs.table.columns.map((col) => (
                              <td
                                key={col.key}
                                className={`py-1.5 px-3 ${col.align === 'right' ? 'text-right font-mono tabular-nums' : ''}`}
                              >
                                {row[col.key] ?? '—'}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {qs.table.wasTruncated && (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Showing top {qs.table.summaryRows.length} rows in summary preview; {qs.table.totalRowCount} total rows verified.
                    </p>
                  )}
                </div>
              )}

              <div className="text-xs text-slate-700 dark:text-slate-300 space-y-1.5">
                <p>
                  <strong className="text-slate-900 dark:text-white">Result Interpretation: </strong>
                  {qs.interpretation}
                </p>
                {qs.observations.length > 0 && (
                  <ul className="list-disc pl-5 space-y-0.5 text-slate-600 dark:text-slate-400">
                    {qs.observations.map((obs, oIdx) => (
                      <li key={oIdx}>{obs}</li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          ))}
        </div>
      );
    }

    if (sectionKey === 'keyFindings') {
      return (
        <div className="space-y-3">
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Key Findings
          </h3>
          <ul className="space-y-2 text-sm text-slate-700 dark:text-slate-300 list-disc pl-5">
            {report.keyFindings.map((finding, idx) => (
              <li key={idx}>{finding}</li>
            ))}
          </ul>
        </div>
      );
    }

    if (sectionKey === 'recommendations') {
      return (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Business Recommendations
            </h3>
            <button
              type="button"
              onClick={() => void handleRegenerateSection('recommendations')}
              disabled={regeneratingKey === 'recommendations'}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-500/15 border border-indigo-200 dark:border-indigo-500/30 rounded-lg hover:bg-indigo-100 dark:hover:bg-indigo-500/25 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${regeneratingKey === 'recommendations' ? 'animate-spin' : ''}`} />
              Regenerate Section
            </button>
          </div>
          <div className="space-y-3">
            {report.recommendations.map((rec, idx) => (
              <div
                key={rec.id}
                className="p-4 rounded-xl bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/20 space-y-2"
              >
                <div className="text-xs font-semibold text-blue-600 dark:text-blue-400">
                  Recommendation {idx + 1}
                </div>
                <input
                  type="text"
                  value={rec.recommendation}
                  onChange={(e) => {
                    const nextRecs = report.recommendations.map((item, rIdx) =>
                      rIdx === idx ? { ...item, recommendation: e.target.value } : item,
                    );
                    setReport({ ...report, recommendations: nextRecs });
                  }}
                  className="w-full px-3 py-1.5 text-sm font-medium text-slate-900 dark:text-white bg-white dark:bg-slate-900 border border-slate-200 dark:border-indigo-500/20 rounded-lg"
                />
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs text-slate-600 dark:text-slate-300">
                  <p><strong>Evidence:</strong> {rec.evidence}</p>
                  <p><strong>Expected Benefit:</strong> {rec.benefit}</p>
                  <p><strong>Reason:</strong> {rec.reason}</p>
                  <p><strong>Limitations:</strong> {rec.limitations}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      );
    }

    if (sectionKey === 'conclusion') {
      return (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Conclusion
            </h3>
            <button
              type="button"
              onClick={() => void handleRegenerateSection('conclusion')}
              disabled={regeneratingKey === 'conclusion'}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-500/15 border border-indigo-200 dark:border-indigo-500/30 rounded-lg hover:bg-indigo-100 dark:hover:bg-indigo-500/25 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${regeneratingKey === 'conclusion' ? 'animate-spin' : ''}`} />
              Regenerate Section
            </button>
          </div>
          <textarea
            value={report.conclusion}
            onChange={(e) => setReport({ ...report, conclusion: e.target.value })}
            rows={4}
            className="w-full p-3 text-sm leading-relaxed text-slate-800 dark:text-slate-200 bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/20 rounded-lg focus:outline-2 focus:outline-blue-600"
          />
        </div>
      );
    }

    if (sectionKey === 'appendix') {
      return (
        <div className="space-y-4">
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Appendix · Metric Formulas & SQL Glossary
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="p-4 rounded-lg bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/20 space-y-2">
              <div className="font-semibold text-slate-900 dark:text-white">
                Calculation Definitions
              </div>
              {report.calculationDefinitions.map((item) => (
                <div key={item.metric}>
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    {item.metric}:{' '}
                  </span>
                  <span className="text-slate-600 dark:text-slate-400">{item.formula}</span>
                </div>
              ))}
            </div>
            <div className="p-4 rounded-lg bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/20 space-y-2">
              <div className="font-semibold text-slate-900 dark:text-white">SQL Glossary</div>
              {report.sqlGlossary.map((item) => (
                <div key={item.term}>
                  <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">
                    {item.term}:{' '}
                  </span>
                  <span className="text-slate-600 dark:text-slate-400">{item.definition}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      );
    }

    return null;
  };

  return (
    <div className="space-y-6">
      {/* Header & Sub-tab Switcher */}
      <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 backdrop-blur-sm">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Automatic Analytics Report Generator
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Compile verified SQL queries, interactive charts, and formatted result tables into an editable PDF or DOCX submission report.
          </p>
        </div>

        <div className="inline-flex p-1 bg-slate-100 dark:bg-slate-950/70 border border-slate-200 dark:border-indigo-500/20 rounded-lg self-start lg:self-auto">
          <button
            type="button"
            onClick={() => setSubTab('builder')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors ${
              subTab === 'builder'
                ? 'bg-gradient-to-r from-blue-600 to-violet-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <FileText className="w-3.5 h-3.5" aria-hidden="true" />
            Report Builder & Preview
          </button>
          <button
            type="button"
            onClick={() => setSubTab('history')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors ${
              subTab === 'history'
                ? 'bg-gradient-to-r from-blue-600 to-violet-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <History className="w-3.5 h-3.5" aria-hidden="true" />
            Report History ({reportHistory.length})
          </button>
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-500/30 rounded-xl p-4 flex items-center gap-3 text-xs text-red-900 dark:text-red-200"
        >
          <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {statusNotice && (
        <div className="bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-500/30 rounded-xl p-3.5 flex items-center gap-3 text-xs text-emerald-900 dark:text-emerald-200">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
          <span>{statusNotice}</span>
        </div>
      )}

      {subTab === 'history' ? (
        <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-6 space-y-4 backdrop-blur-sm">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Generated Reports Archive
          </h2>
          {reportHistoryLoading ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">Loading report archive...</p>
          ) : reportHistory.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              No reports generated yet. Select executed queries in the Report Builder tab and click Generate Report.
            </p>
          ) : (
            <div className="space-y-3">
              {reportHistory.map((item) => (
                <article
                  key={item.id}
                  className="p-4 rounded-xl bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/20 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                >
                  <div>
                    <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                      {item.title}
                    </h3>
                    <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2">
                      <span>{item.projectName}</span>
                      <span>·</span>
                      <span>{item.authorName}</span>
                      <span>·</span>
                      <span className="font-mono tabular-nums">{item.queryCount} queries</span>
                      <span>·</span>
                      <span className="uppercase">{item.exportFormat}</span>
                      <span>·</span>
                      <span className="font-mono tabular-nums">{item.createdAt}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleOpenSavedReport(item)}
                      className="px-3 py-1.5 text-xs font-semibold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-500/15 border border-blue-200 dark:border-blue-500/30 rounded-lg hover:bg-blue-100 dark:hover:bg-blue-500/25"
                    >
                      Open & Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        try {
                          const parsed = JSON.parse(item.reportJson) as GeneratedReportDocument;
                          void handleExport('pdf', parsed);
                        } catch {
                          setError('Could not parse saved report.');
                        }
                      }}
                      className="px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700"
                    >
                      PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        try {
                          const parsed = JSON.parse(item.reportJson) as GeneratedReportDocument;
                          void handleExport('docx', parsed);
                        } catch {
                          setError('Could not parse saved report.');
                        }
                      }}
                      className="px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700"
                    >
                      DOCX
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        try {
                          const parsed = JSON.parse(item.reportJson) as GeneratedReportDocument;
                          void handleExport('pptx', parsed);
                        } catch {
                          setError('Could not parse saved report.');
                        }
                      }}
                      className="px-2.5 py-1.5 text-xs font-semibold text-violet-700 dark:text-violet-300 bg-violet-50 dark:bg-violet-500/15 border border-violet-200 dark:border-violet-500/30 rounded-lg hover:bg-violet-100 dark:hover:bg-violet-500/25"
                    >
                      PPTX
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteSavedReport(item.id)}
                      aria-label={`Delete report ${item.title}`}
                      className="p-1.5 text-slate-400 hover:text-red-500 rounded-lg"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Left Builder Config & Query Checklist */}
          <section className="xl:col-span-4 space-y-5">
            <div className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5 space-y-4 backdrop-blur-sm">
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Report Configuration
              </h2>

              <div className="space-y-3 text-xs">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Report Title
                  </label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="w-full h-9 px-3 bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/25 rounded-lg text-slate-900 dark:text-white focus:outline-2 focus:outline-blue-600"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Project Name
                  </label>
                  <input
                    type="text"
                    value={projectName}
                    onChange={(e) => setProjectName(e.target.value)}
                    className="w-full h-9 px-3 bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/25 rounded-lg text-slate-900 dark:text-white focus:outline-2 focus:outline-blue-600"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Author Name
                    </label>
                    <input
                      type="text"
                      value={authorName}
                      onChange={(e) => setAuthorName(e.target.value)}
                      className="w-full h-9 px-3 bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/25 rounded-lg text-slate-900 dark:text-white focus:outline-2 focus:outline-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Organization / College
                    </label>
                    <input
                      type="text"
                      value={organizationName}
                      onChange={(e) => setOrganizationName(e.target.value)}
                      className="w-full h-9 px-3 bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/25 rounded-lg text-slate-900 dark:text-white focus:outline-2 focus:outline-blue-600"
                    />
                  </div>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Brief Description
                  </label>
                  <textarea
                    rows={2}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    className="w-full p-2.5 bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/25 rounded-lg text-slate-900 dark:text-white focus:outline-2 focus:outline-blue-600"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Official Document Template
                  </label>
                  <select
                    value={templateId}
                    onChange={(e) => {
                      const nextTpl = e.target.value as ReportTemplateId;
                      setTemplateId(nextTpl);
                      if (report) setReport({ ...report, templateId: nextTpl });
                    }}
                    className="w-full h-9 px-2.5 bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/25 rounded-lg text-slate-900 dark:text-white focus:outline-2 focus:outline-blue-600"
                  >
                    {REPORT_STYLE_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    PowerPoint Deck Template
                  </label>
                  <select
                    value={pptTemplateId}
                    onChange={(e) => setPptTemplateId(e.target.value as PptTemplateId)}
                    className="w-full h-9 px-2.5 bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/25 rounded-lg text-slate-900 dark:text-white focus:outline-2 focus:outline-blue-600"
                  >
                    {PPT_TEMPLATE_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="pt-2 border-t border-slate-200 dark:border-indigo-500/15 space-y-2 text-xs text-slate-700 dark:text-slate-300">
                <label className="flex items-center justify-between cursor-pointer">
                  <span>Include SQL Appendix & Glossary</span>
                  <input
                    type="checkbox"
                    checked={includeSqlAppendix}
                    onChange={(e) => setIncludeSqlAppendix(e.target.checked)}
                    className="rounded accent-blue-600"
                  />
                </label>
                <label className="flex items-center justify-between cursor-pointer">
                  <span>Generate High-DPI Report Charts</span>
                  <input
                    type="checkbox"
                    checked={includeCharts}
                    onChange={(e) => setIncludeCharts(e.target.checked)}
                    className="rounded accent-blue-600"
                  />
                </label>
                <label className="flex items-center justify-between cursor-pointer">
                  <span>Include Formatted Result Tables</span>
                  <input
                    type="checkbox"
                    checked={includeDetailedTables}
                    onChange={(e) => setIncludeDetailedTables(e.target.checked)}
                    className="rounded accent-blue-600"
                  />
                </label>
                <label className="flex items-center justify-between cursor-pointer">
                  <span className="flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-violet-500" aria-hidden="true" />
                    Enhance Narrative with Gemini AI
                  </span>
                  <input
                    type="checkbox"
                    checked={useAiNarrative}
                    disabled={!health?.geminiConfigured}
                    onChange={(e) => setUseAiNarrative(e.target.checked)}
                    className="rounded accent-violet-600 disabled:opacity-40"
                  />
                </label>
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5 space-y-3 backdrop-blur-sm">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  Executed Queries ({selectedIds.length}/{successfulQueries.length})
                </h2>
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setSelectedIds(successfulQueries.map((q) => q.id))}
                    className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
                  >
                    Select All
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedIds([])}
                    className="text-slate-500 dark:text-slate-400 hover:underline"
                  >
                    Clear
                  </button>
                </div>
              </div>

              {historyLoading ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">Loading executed queries...</p>
              ) : successfulQueries.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  No successful queries recorded yet. Run at least one query in Explore first.
                </p>
              ) : (
                <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
                  {successfulQueries.map((q) => {
                    const checked = selectedIds.includes(q.id);
                    return (
                      <label
                        key={q.id}
                        className={`flex items-start gap-2.5 p-2.5 rounded-lg border cursor-pointer text-xs transition-colors ${
                          checked
                            ? 'bg-blue-50/70 dark:bg-blue-500/10 border-blue-200 dark:border-blue-500/35'
                            : 'bg-slate-50 dark:bg-[#080d1e] border-slate-200 dark:border-indigo-500/15'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleQueryId(q.id)}
                          className="mt-0.5 rounded accent-blue-600"
                        />
                        <div className="min-w-0">
                          <div className="font-medium text-slate-900 dark:text-slate-100 line-clamp-2">
                            {q.question}
                          </div>
                          <div className="mt-0.5 text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                            {q.rowCount} rows · {q.executionMs.toFixed(1)} ms · {q.dbId}
                          </div>
                        </div>
                      </label>
                    );
                  })}

                  {failedQueries.length > 0 && (
                    <div className="pt-2 border-t border-slate-200 dark:border-indigo-500/15 text-[11px] text-slate-500 dark:text-slate-400">
                      {failedQueries.length} failed queries excluded automatically from reporting.
                    </div>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={() => void handleGenerateReport()}
                disabled={generating || selectedIds.length === 0}
                className="w-full h-10 inline-flex items-center justify-center gap-2 text-xs font-semibold text-white bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-500 hover:to-violet-500 rounded-lg shadow-sm disabled:opacity-50"
              >
                <Sparkles className="w-4 h-4" aria-hidden="true" />
                {generating ? 'Synthesizing Report...' : 'Generate Report'}
              </button>
            </div>
          </section>

          {/* Right Live Report Preview, Editor & Export */}
          <section className="xl:col-span-8 space-y-5">
            {!report ? (
              <div className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-10 text-center space-y-3 backdrop-blur-sm">
                <FileText className="w-8 h-8 text-blue-500 mx-auto" aria-hidden="true" />
                <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                  Ready to Build Your Submission Report
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-400 max-w-lg mx-auto">
                  Select your verified analytical queries on the left, customize cover page metadata, and click Generate Report to preview every section, reorder or edit text, and export clean PDF and DOCX deliverables.
                </p>
              </div>
            ) : (
              <div className="space-y-5">
                {/* Export, PPT Generation & Cover Action Bar */}
                <div className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5 space-y-4 backdrop-blur-sm">
                  <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                    <div className="min-w-0">
                      <div className="text-[11px] font-mono uppercase tracking-wider text-blue-600 dark:text-blue-400">
                        Official Publication Preview · {report.generatedDate}
                      </div>
                      <input
                        type="text"
                        value={report.title}
                        onChange={(e) => setReport({ ...report, title: e.target.value })}
                        className="mt-1 font-display text-lg font-bold text-slate-900 dark:text-white bg-transparent border-b border-transparent hover:border-slate-300 dark:hover:border-slate-700 focus:border-blue-500 focus:outline-none w-full"
                      />
                      <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {report.projectName} · Prepared by {report.authorName} ({report.organizationName}) · {report.dbLabel}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleExport('pdf')}
                        disabled={exportingFormat !== null}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 rounded-lg disabled:opacity-50"
                      >
                        <Download className="w-3.5 h-3.5" aria-hidden="true" />
                        {exportingFormat === 'pdf' ? 'Exporting PDF...' : 'Download PDF'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleExport('docx')}
                        disabled={exportingFormat !== null}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-indigo-500/25 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg disabled:opacity-50"
                      >
                        <Download className="w-3.5 h-3.5" aria-hidden="true" />
                        {exportingFormat === 'docx' ? 'Exporting DOCX...' : 'Download DOCX'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleExport('pptx')}
                        disabled={exportingFormat !== null}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-violet-600 hover:bg-violet-500 rounded-lg disabled:opacity-50"
                      >
                        <Presentation className="w-3.5 h-3.5" aria-hidden="true" />
                        {exportingFormat === 'pptx' ? 'Building PPTX...' : 'Download PPTX Deck'}
                      </button>
                      {onOpenDeckInStudio && (
                        <button
                          type="button"
                          onClick={() => void handleConvertAndOpenPptStudio()}
                          disabled={convertingPpt}
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-violet-700 dark:text-violet-300 bg-violet-50 dark:bg-violet-500/15 border border-violet-200 dark:border-violet-500/30 hover:bg-violet-100 dark:hover:bg-violet-500/25 rounded-lg disabled:opacity-50"
                        >
                          {convertingPpt ? 'Opening Slides...' : 'Edit Slides in Studio'}
                        </button>
                      )}
                    </div>
                  </div>

                  {report.executiveKpis && (
                    <div className="pt-3 border-t border-slate-100 dark:border-indigo-500/15 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                      <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/20">
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">Total Revenue</div>
                        <div className="mt-1 font-mono font-bold tabular-nums text-base text-blue-600 dark:text-blue-400">
                          ${report.executiveKpis.totalRevenue.toLocaleString('en-US', { maximumFractionDigits: 0 })}
                        </div>
                      </div>
                      <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/20">
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">Active Orders</div>
                        <div className="mt-1 font-mono font-bold tabular-nums text-base text-slate-900 dark:text-white">
                          {report.executiveKpis.totalOrders.toLocaleString('en-US')}
                        </div>
                      </div>
                      <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/20">
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">Customer Accounts</div>
                        <div className="mt-1 font-mono font-bold tabular-nums text-base text-slate-900 dark:text-white">
                          {report.executiveKpis.totalCustomers.toLocaleString('en-US')}
                        </div>
                      </div>
                      <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/20">
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">Avg Order Value</div>
                        <div className="mt-1 font-mono font-bold tabular-nums text-base text-emerald-600 dark:text-emerald-400">
                          ${report.executiveKpis.averageOrderValue.toFixed(2)}
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Numbered Table of Contents */}
                <div className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5 backdrop-blur-sm">
                  <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-3">
                    Table of Contents
                  </h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
                    {report.outline.map((entry) => (
                      <div
                        key={`${entry.number}-${entry.sectionKey}`}
                        className={`flex items-baseline gap-2 ${
                          entry.level === 2 ? 'pl-4 text-slate-500 dark:text-slate-400' : 'font-medium text-slate-800 dark:text-slate-200'
                        }`}
                      >
                        <span className="font-mono text-blue-600 dark:text-blue-400 shrink-0">
                          {entry.number}
                        </span>
                        <span className="truncate">{entry.title}</span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Ordered Editable Report Sections */}
                {report.sectionOrder.map((sectionKey, index) => {
                  const isHidden = report.removedSections.includes(sectionKey);
                  return (
                    <div
                      key={sectionKey}
                      className={`bg-white dark:bg-slate-900/75 border rounded-xl p-5 transition-opacity backdrop-blur-sm ${
                        isHidden
                          ? 'border-slate-200/60 dark:border-slate-800 opacity-60'
                          : 'border-slate-200 dark:border-indigo-500/20'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3 pb-3 mb-4 border-b border-slate-100 dark:border-indigo-500/15">
                        <span className="text-[11px] font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          Section {index + 1} · {SECTION_LABELS[sectionKey] || sectionKey}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => moveSection(index, -1)}
                            disabled={index === 0}
                            aria-label={`Move ${sectionKey} up`}
                            className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white disabled:opacity-30"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveSection(index, 1)}
                            disabled={index === report.sectionOrder.length - 1}
                            aria-label={`Move ${sectionKey} down`}
                            className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white disabled:opacity-30"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleSectionVisibility(sectionKey)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 rounded hover:bg-slate-200 dark:hover:bg-slate-700"
                          >
                            {isHidden ? (
                              <>
                                <Eye className="w-3 h-3" />
                                Restore
                              </>
                            ) : (
                              <>
                                <EyeOff className="w-3 h-3" />
                                Exclude
                              </>
                            )}
                          </button>
                        </div>
                      </div>

                      {!isHidden && renderSectionContent(sectionKey)}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
};

export default ReportsView;
