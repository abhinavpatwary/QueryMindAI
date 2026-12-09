import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Bookmark,
  Check,
  Database,
  Download,
  FileText,
  HelpCircle,
  Layers,
  MessageSquare,
  Play,
  RotateCcw,
  Sparkles,
  Zap,
} from 'lucide-react';
import type {
  AnalystMode,
  ClarificationResult,
  ExecuteSqlResponse,
  GenerateSqlResponse,
  HealthResponse,
  SampleDbId,
} from '../types';
import { ResultChart } from './ResultChart';
import { SqlEditor } from './SqlEditor';

export const SAMPLE_QUESTIONS = [
  'What are the top 5 products by revenue?',
  'Show monthly revenue for 2025.',
  'Which region has the highest sales?',
  'Who are our most valuable customers?',
  'Which products have declining sales?',
  "Compare this year's revenue with last year's revenue.",
] as const;

export interface ReopenQueryPayload {
  id: number;
  question: string;
  sqlQuery: string;
  dbId: SampleDbId;
  mode: AnalystMode;
  autoRun?: boolean;
}

export interface ExploreViewProps {
  health: HealthResponse | null;
  selectedDbId: SampleDbId;
  onSelectDbId: (dbId: SampleDbId) => void;
  activeWorkspaceId?: string;
  defaultMode: AnalystMode;
  resetNonce: number;
  reopenPayload: ReopenQueryPayload | null;
  onQueryExecuted?: () => void;
  onGenerateReport: () => void;
}

type ResultTab = 'Results' | 'Chart' | 'Explanation' | 'Execution Plan';
type ChartChoice = 'auto' | 'bar' | 'line' | 'pie' | 'histogram' | 'scatter';

function formatCellValue(col: string, val: unknown): string {
  if (val === null || val === undefined) return '—';
  if (typeof val === 'number') {
    if (
      /revenue|sales|amount|spent|price|cost|value|gross|aov|change/i.test(col) &&
      !/pct|percent|count|orders|units|qty/i.test(col)
    ) {
      return `$${val.toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`;
    }
    if (/pct|percent|margin/i.test(col)) {
      return `${val.toFixed(1)}%`;
    }
    return val.toLocaleString('en-US');
  }
  return String(val);
}

function escapeCsvCell(val: unknown): string {
  const str = val === null || val === undefined ? '' : String(val);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export const ExploreView: React.FC<ExploreViewProps> = ({
  health,
  selectedDbId,
  onSelectDbId,
  activeWorkspaceId = 'default-workspace',
  defaultMode,
  resetNonce,
  reopenPayload,
  onQueryExecuted,
  onGenerateReport,
}) => {
  const questionInputRef = useRef<HTMLTextAreaElement | null>(null);

  const [mode, setMode] = useState<AnalystMode>(defaultMode);
  const [question, setQuestion] = useState<string>('');
  const [generatedForQuestion, setGeneratedForQuestion] = useState<string>('');
  const [sqlQuery, setSqlQuery] = useState<string>('');
  const [simpleExplanation, setSimpleExplanation] = useState<string>('');
  const [technicalExplanation, setTechnicalExplanation] = useState<string>('');
  const [tablesUsed, setTablesUsed] = useState<string[]>([]);
  const [joinPaths, setJoinPaths] = useState<string[]>([]);
  const [correctionTrace, setCorrectionTrace] = useState<string[]>([]);
  const [genStats, setGenStats] = useState<{ cacheHit: boolean; tokensUsed: number; llmLatencyMs: number } | null>(null);

  // Conversational analytics context (compact previous question + SQL)
  const [conversationContext, setConversationContext] = useState<{
    previousQuestion: string;
    previousSql: string;
  } | null>(null);
  const [useFollowUp, setUseFollowUp] = useState<boolean>(false);

  // Query Assistant ambiguity clarification
  const [clarification, setClarification] = useState<ClarificationResult | null>(null);

  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [isExecuting, setIsExecuting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [result, setResult] = useState<ExecuteSqlResponse | null>(null);

  // Results tab, sorting, pagination, chart override
  const [resultTab, setResultTab] = useState<ResultTab>('Results');
  const [chartChoice, setChartChoice] = useState<ChartChoice>('auto');
  const [sortCol, setSortCol] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState<number>(1);
  const pageSize = 10;

  // Save Query inline prompt
  const [saveTitleOpen, setSaveTitleOpen] = useState<boolean>(false);
  const [saveTitle, setSaveTitle] = useState<string>('');
  const [savedFeedback, setSavedFeedback] = useState<boolean>(false);

  useEffect(() => {
    setMode(defaultMode);
  }, [defaultMode]);

  useEffect(() => {
    if (resetNonce === 0) return;
    setQuestion('');
    setGeneratedForQuestion('');
    setSqlQuery('');
    setSimpleExplanation('');
    setTechnicalExplanation('');
    setTablesUsed([]);
    setJoinPaths([]);
    setCorrectionTrace([]);
    setGenStats(null);
    setClarification(null);
    setConversationContext(null);
    setUseFollowUp(false);
    setResult(null);
    setErrorMsg(null);
    setErrorCode(null);
    setTimeout(() => questionInputRef.current?.focus(), 0);
  }, [resetNonce]);

  useEffect(() => {
    if (!reopenPayload) return;
    setQuestion(reopenPayload.question);
    setGeneratedForQuestion(reopenPayload.sqlQuery ? reopenPayload.question : '');
    setSqlQuery(reopenPayload.sqlQuery);
    setSimpleExplanation(reopenPayload.sqlQuery ? 'Loaded saved or historical SQL query.' : '');
    setTechnicalExplanation('');
    setTablesUsed([]);
    setCorrectionTrace([]);
    setClarification(null);
    setMode(reopenPayload.mode);
    setResult(null);
    setErrorMsg(null);
    setErrorCode(null);

    if (reopenPayload.autoRun && reopenPayload.sqlQuery.trim()) {
      let cancelled = false;
      setIsExecuting(true);
      fetch('/api/execute-sql', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-workspace-id': activeWorkspaceId,
        },
        body: JSON.stringify({
          workspaceId: activeWorkspaceId,
          sql: reopenPayload.sqlQuery,
          question: reopenPayload.question || 'Saved SQL query',
          dbId: reopenPayload.dbId,
          mode: reopenPayload.mode,
          allowSelfCorrection: false,
          correctionTrace: [],
        }),
      })
        .then(async (res) => {
          const data = (await res.json()) as ExecuteSqlResponse & { error?: string };
          if (!res.ok) throw new Error(data.error || 'Failed to execute query.');
          if (!cancelled) {
            setSqlQuery(data.safeSql);
            setTablesUsed(data.tablesUsed);
            setResult(data);
            setSortCol(null);
            setPage(1);
            setChartChoice('auto');
            setResultTab('Results');
            onQueryExecuted?.();
          }
        })
        .catch((err) => {
          if (!cancelled) {
            setErrorMsg(err instanceof Error ? err.message : 'Query execution failed.');
          }
        })
        .finally(() => {
          if (!cancelled) setIsExecuting(false);
        });
      return () => {
        cancelled = true;
      };
    }

    setTimeout(() => questionInputRef.current?.focus(), 0);
  }, [reopenPayload]);

  const activeDbSummary = health?.databases.find((d) => d.id === selectedDbId);

  const handleSelectSample = (sample: string) => {
    setQuestion(sample);
    setGeneratedForQuestion('');
    setSqlQuery('');
    setSimpleExplanation('');
    setTechnicalExplanation('');
    setCorrectionTrace([]);
    setClarification(null);
    setUseFollowUp(false);
    setResult(null);
    setErrorMsg(null);
    setErrorCode(null);
    questionInputRef.current?.focus();
  };

  const handleClear = () => {
    setQuestion('');
    setGeneratedForQuestion('');
    setSqlQuery('');
    setSimpleExplanation('');
    setTechnicalExplanation('');
    setTablesUsed([]);
    setJoinPaths([]);
    setCorrectionTrace([]);
    setGenStats(null);
    setClarification(null);
    setConversationContext(null);
    setUseFollowUp(false);
    setResult(null);
    setErrorMsg(null);
    setErrorCode(null);
    questionInputRef.current?.focus();
  };

  const requestSqlGeneration = async (qText: string, skipClarification = false): Promise<GenerateSqlResponse> => {
    const res = await fetch('/api/generate-sql', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-workspace-id': activeWorkspaceId,
      },
      body: JSON.stringify({
        workspaceId: activeWorkspaceId,
        question: qText,
        dbId: selectedDbId,
        mode,
        skipClarification,
        conversationContext: useFollowUp && conversationContext ? conversationContext : null,
      }),
    });
    const data = (await res.json()) as GenerateSqlResponse & { error?: string; code?: string };
    if (!res.ok) {
      const err = new Error(data.error || 'Failed to generate SQL.') as Error & { code?: string };
      err.code = data.code ?? 'GENERATION_ERROR';
      throw err;
    }
    return data;
  };

  const requestSqlExecution = async (
    sqlText: string,
    qText: string,
    traceSoFar: string[],
  ): Promise<ExecuteSqlResponse> => {
    const res = await fetch('/api/execute-sql', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-workspace-id': activeWorkspaceId,
      },
      body: JSON.stringify({
        workspaceId: activeWorkspaceId,
        sql: sqlText,
        question: qText || 'Custom SQL query',
        dbId: selectedDbId,
        mode,
        allowSelfCorrection: mode === 'ai',
        correctionTrace: traceSoFar,
      }),
    });
    const data = (await res.json()) as ExecuteSqlResponse & {
      error?: string;
      code?: string;
      correctionTrace?: string[];
    };
    if (!res.ok) {
      if (Array.isArray(data.correctionTrace)) {
        setCorrectionTrace(data.correctionTrace);
      }
      const err = new Error(data.error || 'Failed to execute query.') as Error & { code?: string };
      err.code = data.code ?? 'EXECUTION_ERROR';
      throw err;
    }
    return data;
  };

  const handleGenerateSql = async (skipClarification = false, overrideQuestion?: string) => {
    const trimmed = (overrideQuestion ?? question).trim();
    if (!trimmed) {
      setErrorMsg('Please enter a question about your sales data first.');
      setErrorCode('EMPTY_QUESTION');
      questionInputRef.current?.focus();
      return;
    }
    if (overrideQuestion) setQuestion(overrideQuestion);

    setErrorMsg(null);
    setErrorCode(null);
    setClarification(null);
    setIsGenerating(true);

    try {
      const generated = await requestSqlGeneration(trimmed, skipClarification);
      if (generated.clarification?.needsClarification) {
        setClarification(generated.clarification);
        setCorrectionTrace(generated.correctionTrace);
        return;
      }

      setSqlQuery(generated.sql);
      setSimpleExplanation(generated.simpleExplanation);
      setTechnicalExplanation(generated.technicalExplanation);
      setTablesUsed(generated.tablesUsed);
      setJoinPaths(generated.joinPaths);
      setCorrectionTrace(generated.correctionTrace);
      setGenStats({
        cacheHit: generated.cacheHit,
        tokensUsed: generated.tokensUsed,
        llmLatencyMs: generated.llmLatencyMs,
      });
      setGeneratedForQuestion(trimmed);
      setResult(null);
    } catch (err) {
      const typed = err as Error & { code?: string };
      setErrorMsg(typed.message || 'SQL generation failed.');
      setErrorCode(typed.code ?? null);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleRunQuery = async (skipClarification = false) => {
    const trimmedQuestion = question.trim();
    const trimmedSql = sqlQuery.trim();
    setErrorMsg(null);
    setErrorCode(null);
    setClarification(null);

    const needsGeneration =
      !trimmedSql ||
      (trimmedQuestion.length > 0 && generatedForQuestion !== trimmedQuestion);

    let sqlToExecute = trimmedSql;
    let trace = correctionTrace;

    if (needsGeneration) {
      if (!trimmedQuestion) {
        setErrorMsg('Enter a question or provide a SQL SELECT query to execute.');
        setErrorCode('EMPTY_INPUT');
        return;
      }

      setIsGenerating(true);
      try {
        const generated = await requestSqlGeneration(trimmedQuestion, skipClarification);
        if (generated.clarification?.needsClarification) {
          setClarification(generated.clarification);
          setCorrectionTrace(generated.correctionTrace);
          setIsGenerating(false);
          return;
        }
        sqlToExecute = generated.sql;
        trace = generated.correctionTrace;
        setSqlQuery(generated.sql);
        setSimpleExplanation(generated.simpleExplanation);
        setTechnicalExplanation(generated.technicalExplanation);
        setTablesUsed(generated.tablesUsed);
        setJoinPaths(generated.joinPaths);
        setCorrectionTrace(generated.correctionTrace);
        setGenStats({
          cacheHit: generated.cacheHit,
          tokensUsed: generated.tokensUsed,
          llmLatencyMs: generated.llmLatencyMs,
        });
        setGeneratedForQuestion(trimmedQuestion);
      } catch (err) {
        const typed = err as Error & { code?: string };
        setErrorMsg(typed.message || 'SQL generation failed.');
        setErrorCode(typed.code ?? null);
        setIsGenerating(false);
        return;
      } finally {
        setIsGenerating(false);
      }
    }

    setIsExecuting(true);
    try {
      const execResult = await requestSqlExecution(sqlToExecute, trimmedQuestion, trace);
      setSqlQuery(execResult.safeSql);
      setTablesUsed(execResult.tablesUsed);
      if (execResult.correctionTrace) setCorrectionTrace(execResult.correctionTrace);
      setResult(execResult);
      setSortCol(null);
      setPage(1);
      setChartChoice('auto');
      setResultTab('Results');
      setConversationContext({
        previousQuestion: trimmedQuestion || 'Custom SQL query',
        previousSql: execResult.safeSql,
      });
      onQueryExecuted?.();
    } catch (err) {
      const typed = err as Error & { code?: string };
      setErrorMsg(typed.message || 'Query execution failed.');
      setErrorCode(typed.code ?? null);
      setResult(null);
    } finally {
      setIsExecuting(false);
    }
  };

  const handleSaveQuery = async () => {
    if (!sqlQuery.trim()) return;
    const titleToSave = saveTitle.trim() || question.trim() || 'Saved SQL Analysis';
    try {
      const res = await fetch('/api/saved-queries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: titleToSave,
          question: question.trim() || titleToSave,
          sqlQuery,
          dbId: selectedDbId,
        }),
      });
      if (res.ok) {
        setSavedFeedback(true);
        setSaveTitleOpen(false);
        setSaveTitle('');
        setTimeout(() => setSavedFeedback(false), 2000);
      }
    } catch {
      // Ignore transient failure
    }
  };

  const sortedRows = useMemo(() => {
    if (!result) return [];
    if (!sortCol) return result.rows;
    return [...result.rows].sort((a, b) => {
      const av = a[sortCol];
      const bv = b[sortCol];
      if (typeof av === 'number' && typeof bv === 'number') {
        return sortDir === 'asc' ? av - bv : bv - av;
      }
      return sortDir === 'asc'
        ? String(av ?? '').localeCompare(String(bv ?? ''))
        : String(bv ?? '').localeCompare(String(av ?? ''));
    });
  }, [result, sortCol, sortDir]);

  const totalPages = Math.max(1, Math.ceil(sortedRows.length / pageSize));
  const pagedRows = sortedRows.slice((page - 1) * pageSize, page * pageSize);

  const handleSort = (col: string) => {
    if (sortCol === col) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortCol(col);
      setSortDir('desc');
    }
    setPage(1);
  };

  const handleExportCsv = () => {
    if (!result || result.rows.length === 0) return;
    const header = result.columns.map(escapeCsvCell).join(',');
    const lines = result.rows.map((r) => result.columns.map((c) => escapeCsvCell(r[c])).join(','));
    const blob = new Blob([[header, ...lines].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'querycart_results.csv';
    link.click();
    URL.revokeObjectURL(url);
  };

  const effectiveChartType = useMemo(() => {
    if (!result || result.rows.length === 0) return 'bar';
    if (chartChoice !== 'auto') return chartChoice;
    return result.chartConfig.type === 'none' ? 'bar' : result.chartConfig.type;
  }, [result, chartChoice]);

  const chartData = useMemo(() => {
    if (!result || result.rows.length === 0) return [];
    const xKey = result.chartConfig.xKey || result.columns[0]!;
    const numericCols = result.columns.filter((c) => c !== xKey && typeof result.rows[0]![c] === 'number');
    const yKey = result.chartConfig.yKey || numericCols[0] || result.columns[1] || xKey;
    const secondaryNumeric = numericCols.find((c) => c !== yKey);

    return result.rows.slice(0, 24).map((row, idx) => ({
      label: String(row[xKey] ?? `Row ${idx + 1}`),
      value: Number(row[yKey] ?? 0),
      secondaryValue: secondaryNumeric ? Number(row[secondaryNumeric] ?? idx + 1) : idx + 1,
    }));
  }, [result]);

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      {/* Main Text-to-SQL Workspace */}
      <div className="xl:col-span-8 space-y-5 min-w-0">
        {/* Prompt Input Card */}
        <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5 sm:p-6 backdrop-blur-sm">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-4">
            <div>
              <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                Ask QueryCart
              </h1>
              <p className="mt-1 text-xs sm:text-sm text-slate-600 dark:text-slate-400">
                Schema-aware Text-to-SQL workspace · {activeDbSummary?.label ?? 'Retail Sales 2024–2025'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <select
                aria-label="Select Sample Database"
                value={selectedDbId}
                onChange={(e) => {
                  onSelectDbId(e.target.value as SampleDbId);
                  setResult(null);
                  setErrorMsg(null);
                }}
                className="h-9 px-3 text-xs font-medium text-slate-800 dark:text-slate-100 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-indigo-500/25 rounded-lg focus:outline-2 focus:outline-blue-500"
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

              <div
                role="group"
                aria-label="SQL Mode"
                className="inline-flex h-9 p-0.5 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-indigo-500/20 rounded-lg"
              >
                <button
                  type="button"
                  onClick={() => setMode('demo')}
                  className={`px-3 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                    mode === 'demo'
                      ? 'bg-white dark:bg-blue-600 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Demo Mode
                </button>
                <button
                  type="button"
                  onClick={() => setMode('ai')}
                  className={`px-3 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                    mode === 'ai'
                      ? 'bg-white dark:bg-violet-600 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  AI Mode
                </button>
              </div>
            </div>
          </div>

          {/* Conversational Follow-up Context Toggle */}
          {conversationContext && (
            <div className="mb-3 px-3.5 py-2 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-500/30 flex flex-wrap items-center justify-between gap-2 text-xs">
              <label className="flex items-center gap-2 text-indigo-900 dark:text-indigo-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={useFollowUp}
                  onChange={(e) => setUseFollowUp(e.target.checked)}
                  className="rounded border-indigo-400 text-blue-600 focus:ring-blue-500"
                />
                <MessageSquare className="w-3.5 h-3.5 text-indigo-500" aria-hidden="true" />
                <span>
                  Conversational follow-up mode (builds on: <strong>{conversationContext.previousQuestion}</strong>)
                </span>
              </label>
              <button
                type="button"
                onClick={() => {
                  setConversationContext(null);
                  setUseFollowUp(false);
                }}
                className="text-[11px] font-medium text-indigo-700 dark:text-indigo-300 hover:underline"
              >
                Reset Context
              </button>
            </div>
          )}

          {/* Immediately Visible Question Textarea */}
          <label htmlFor="explore-question-input" className="sr-only">
            Ask a natural language sales analytics question
          </label>
          <textarea
            id="explore-question-input"
            ref={questionInputRef}
            rows={3}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                e.preventDefault();
                void handleRunQuery();
              } else if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void handleGenerateSql();
              }
            }}
            placeholder="Ask a question about your sales data... (e.g., What are the top 5 products by revenue?)"
            className="w-full min-h-[92px] px-4 py-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 bg-slate-50 dark:bg-[#060914] border border-slate-300 dark:border-indigo-500/25 rounded-xl focus:outline-2 focus:outline-blue-500 resize-y"
          />

          {/* Action Bar */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleGenerateSql()}
                disabled={isGenerating || isExecuting}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-900 dark:text-white bg-white dark:bg-slate-800 border border-slate-300 dark:border-indigo-500/35 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50 whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5 text-violet-500" aria-hidden="true" />
                {isGenerating ? 'Generating...' : 'Generate SQL'}
              </button>

              <button
                type="button"
                onClick={() => void handleRunQuery()}
                disabled={isGenerating || isExecuting}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-gradient-to-r from-blue-600 to-violet-600 rounded-lg hover:from-blue-500 hover:to-violet-500 disabled:opacity-50 whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5" aria-hidden="true" />
                {isExecuting ? 'Executing...' : 'Run Query'}
              </button>

              <button
                type="button"
                onClick={handleClear}
                disabled={isGenerating || isExecuting}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                Clear
              </button>

              <button
                type="button"
                onClick={() => setSaveTitleOpen((prev) => !prev)}
                disabled={!sqlQuery.trim()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap"
              >
                {savedFeedback ? (
                  <Check className="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" />
                ) : (
                  <Bookmark className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                {savedFeedback ? 'Saved' : 'Save Query'}
              </button>
            </div>

            <button
              type="button"
              onClick={onGenerateReport}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-500/35 rounded-lg hover:bg-blue-100 dark:hover:bg-blue-900/50 whitespace-nowrap"
            >
              <FileText className="w-3.5 h-3.5" aria-hidden="true" />
              Generate Final Report
            </button>
          </div>

          {/* Save Query Inline Input */}
          {saveTitleOpen && (
            <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={saveTitle}
                onChange={(e) => setSaveTitle(e.target.value)}
                placeholder="Name this saved query..."
                className="flex-1 min-w-[200px] h-8 px-3 text-xs text-slate-900 dark:text-slate-100 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
              <button
                type="button"
                onClick={() => void handleSaveQuery()}
                className="h-8 px-3 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-500"
              >
                Confirm Save
              </button>
            </div>
          )}

          {/* Sample Question Suggestions */}
          <div className="mt-4 pt-4 border-t border-slate-200/80 dark:border-slate-800/80">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-2">
              Sample questions (click to fill input · Enter generates SQL · Ctrl+Enter runs):
            </div>
            <div className="flex flex-wrap gap-2">
              {SAMPLE_QUESTIONS.map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => handleSelectSample(sample)}
                  className={`text-left px-3 py-1.5 text-xs rounded-lg border transition-colors ${
                    question.trim() === sample
                      ? 'bg-blue-600/15 border-blue-500/40 text-blue-700 dark:text-blue-300 font-medium'
                      : 'bg-slate-50 dark:bg-slate-950/70 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-blue-500/40'
                  }`}
                >
                  {sample}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* AI Query Assistant Clarification Card */}
        {clarification && clarification.needsClarification && (
          <section className="bg-amber-50 dark:bg-amber-950/35 border border-amber-300 dark:border-amber-500/35 rounded-xl p-4 space-y-3">
            <div className="flex items-start gap-2.5">
              <HelpCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="text-xs text-amber-950 dark:text-amber-100">
                <p className="font-semibold">AI Query Assistant — Clarification Needed</p>
                <p className="mt-0.5 text-amber-800 dark:text-amber-200">{clarification.message}</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 pl-6">
              {clarification.suggestions.map((sug) => (
                <button
                  key={sug}
                  type="button"
                  onClick={() => void handleGenerateSql(true, sug)}
                  className="px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-500/40 text-slate-800 dark:text-slate-100 rounded-lg hover:border-blue-500"
                >
                  {sug}
                </button>
              ))}
              <button
                type="button"
                onClick={() => void handleGenerateSql(true)}
                className="px-3 py-1.5 text-xs font-medium text-amber-900 dark:text-amber-200 underline"
              >
                Generate SQL anyway
              </button>
            </div>
          </section>
        )}

        {/* Error Banner */}
        {errorMsg && (
          <div
            role="alert"
            className="bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-500/40 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
          >
            <div className="flex items-start gap-2.5 text-xs text-rose-900 dark:text-rose-100">
              <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <p className="font-semibold">
                  {errorCode === 'MISSING_API_KEY' ? 'Gemini API Key Missing' : 'Query Error'}
                </p>
                <p className="mt-0.5 text-rose-800 dark:text-rose-200">{errorMsg}</p>
              </div>
            </div>
            {(errorCode === 'MISSING_API_KEY' || errorCode === 'GEMINI_UNAVAILABLE') && (
              <button
                type="button"
                onClick={() => {
                  setMode('demo');
                  setErrorMsg(null);
                  setErrorCode(null);
                }}
                className="px-3 py-1.5 text-xs font-semibold text-rose-900 dark:text-white bg-white dark:bg-slate-800 border border-rose-300 dark:border-rose-500/40 rounded-lg whitespace-nowrap shrink-0"
              >
                Switch to Demo Mode
              </button>
            )}
          </div>
        )}

        {/* Pipeline & Self-Correction Trace */}
        {correctionTrace.length > 0 && (
          <div className="px-4 py-2.5 bg-white dark:bg-slate-900/60 border border-slate-200 dark:border-indigo-500/20 rounded-xl text-xs text-slate-600 dark:text-slate-300 flex flex-wrap items-center gap-2">
            <Zap className="w-3.5 h-3.5 text-blue-500 shrink-0" aria-hidden="true" />
            <span className="font-medium text-slate-800 dark:text-slate-100">Pipeline:</span>
            <span className="font-mono text-[11px]">{correctionTrace.join(' → ')}</span>
          </div>
        )}

        {/* SQL Editor */}
        <SqlEditor
          sql={sqlQuery}
          onChangeSql={setSqlQuery}
          onRunQuery={() => void handleRunQuery()}
          onReset={() => {
            setSqlQuery('');
            setResult(null);
            setErrorMsg(null);
          }}
          isExecuting={isExecuting}
          explanation={simpleExplanation || technicalExplanation}
          tablesUsed={tablesUsed}
          validationError={errorCode === 'SQL_VALIDATION_FAILED' ? errorMsg : null}
        />

        {/* Results Workspace with 4 Tabs */}
        {result && (
          <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl overflow-hidden backdrop-blur-sm">
            {/* Tabs + CSV Export */}
            <div className="px-4 py-3 border-b border-slate-200 dark:border-indigo-500/15 flex flex-wrap items-center justify-between gap-3">
              <div role="tablist" aria-label="Query output tabs" className="flex flex-wrap gap-1 p-1 bg-slate-100 dark:bg-slate-950 rounded-lg">
                {(['Results', 'Chart', 'Explanation', 'Execution Plan'] as ResultTab[]).map((tab) => (
                  <button
                    key={tab}
                    role="tab"
                    type="button"
                    aria-selected={resultTab === tab}
                    onClick={() => setResultTab(tab)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                      resultTab === tab
                        ? 'bg-white dark:bg-blue-600 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {tab}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
                <span className="font-mono tabular-nums">
                  {result.rowCount} rows · {result.elapsedMs.toFixed(1)} ms
                </span>
                {result.rows.length > 0 && (
                  <button
                    type="button"
                    onClick={handleExportCsv}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    CSV
                  </button>
                )}
              </div>
            </div>

            {/* Tab 1: Results Table */}
            {resultTab === 'Results' && (
              <div>
                {result.rows.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                    Query executed cleanly and returned 0 matching rows.
                  </div>
                ) : (
                  <>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="bg-slate-50 dark:bg-[#080d1e] border-b border-slate-200 dark:border-indigo-500/15">
                            {result.columns.map((col) => {
                              const isNum = typeof result.rows[0]?.[col] === 'number';
                              const activeSort = sortCol === col;
                              return (
                                <th
                                  key={col}
                                  className={`px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 whitespace-nowrap ${
                                    isNum ? 'text-right' : 'text-left'
                                  }`}
                                >
                                  <button
                                    type="button"
                                    onClick={() => handleSort(col)}
                                    className="inline-flex items-center gap-1 hover:text-blue-600 dark:hover:text-blue-400"
                                  >
                                    <span>{col.replace(/_/g, ' ')}</span>
                                    {activeSort ? (
                                      sortDir === 'asc' ? (
                                        <ArrowUp className="w-3 h-3" />
                                      ) : (
                                        <ArrowDown className="w-3 h-3" />
                                      )
                                    ) : (
                                      <ArrowUpDown className="w-3 h-3 opacity-40" />
                                    )}
                                  </button>
                                </th>
                              );
                            })}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-xs">
                          {pagedRows.map((row, idx) => (
                            <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                              {result.columns.map((col) => {
                                const val = row[col];
                                const isNum = typeof val === 'number';
                                return (
                                  <td
                                    key={col}
                                    className={`px-4 py-2.5 whitespace-nowrap ${
                                      isNum
                                        ? 'text-right font-mono tabular-nums text-slate-900 dark:text-slate-100'
                                        : 'text-left text-slate-700 dark:text-slate-300'
                                    }`}
                                  >
                                    {formatCellValue(col, val)}
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {totalPages > 1 && (
                      <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
                        <span className="font-mono tabular-nums">
                          Page {page} of {totalPages}
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={page <= 1}
                            onClick={() => setPage((p) => Math.max(1, p - 1))}
                            className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-40"
                          >
                            Previous
                          </button>
                          <button
                            type="button"
                            disabled={page >= totalPages}
                            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                            className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-40"
                          >
                            Next
                          </button>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {/* Tab 2: Interactive Chart with Type Switcher */}
            {resultTab === 'Chart' && (
              <div className="p-5 space-y-4">
                {chartData.length < 2 ? (
                  <div className="text-sm text-slate-500 dark:text-slate-400 py-6 text-center">
                    Charts require at least 2 rows with a label and numeric value. View the Results tab for this table.
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        Recommended: <strong className="text-slate-800 dark:text-slate-200 capitalize">{result.chartConfig.type}</strong>
                      </span>
                      <div className="flex flex-wrap gap-1 p-1 bg-slate-100 dark:bg-slate-950 rounded-lg">
                        {(['auto', 'bar', 'line', 'pie', 'histogram', 'scatter'] as ChartChoice[]).map((c) => (
                          <button
                            key={c}
                            type="button"
                            onClick={() => setChartChoice(c)}
                            className={`px-2.5 py-1 text-xs font-medium rounded capitalize ${
                              chartChoice === c
                                ? 'bg-white dark:bg-blue-600 text-slate-900 dark:text-white'
                                : 'text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            {c}
                          </button>
                        ))}
                      </div>
                    </div>

                    <ResultChart
                      title={question.trim() || 'Query Visualization'}
                      type={effectiveChartType}
                      data={chartData}
                      isCurrency={result.chartConfig.isCurrency}
                      valueLabel={result.chartConfig.yLabel || 'Value'}
                    />
                  </>
                )}
              </div>
            )}

            {/* Tab 3: Dual Explanation */}
            {resultTab === 'Explanation' && (
              <div className="p-5 space-y-4 text-sm">
                <div>
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400 mb-1">
                    Simple English Explanation
                  </h4>
                  <p className="text-slate-700 dark:text-slate-200 leading-relaxed">
                    {simpleExplanation || result.insight}
                  </p>
                </div>
                <div>
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-violet-600 dark:text-violet-400 mb-1">
                    Technical SQL Breakdown
                  </h4>
                  <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                    {technicalExplanation || `Executed validated read-only SQLite query over ${result.tablesUsed.join(', ')}.`}
                  </p>
                </div>
                {joinPaths.length > 0 && (
                  <div>
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                      Schema Join Paths Used
                    </h4>
                    <ul className="space-y-1 font-mono text-xs text-slate-600 dark:text-slate-300">
                      {joinPaths.map((jp) => (
                        <li key={jp}>• {jp}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {/* Tab 4: EXPLAIN QUERY PLAN & Optimization Assistant */}
            {resultTab === 'Execution Plan' && (
              <div className="p-5 space-y-4">
                <div>
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
                    SQLite EXPLAIN QUERY PLAN
                  </h4>
                  <div className="bg-[#060914] border border-slate-800 rounded-lg p-3.5 font-mono text-xs text-slate-200 space-y-1">
                    {(result.optimization?.planSteps ?? []).map((step, i) => (
                      <div key={i}>
                        <span className="text-slate-500 mr-2">[{step.id}:{step.parent}]</span>
                        {step.detail}
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
                    Query Optimization Assistant (Read-Only Advisory)
                  </h4>
                  <div className="space-y-2">
                    {(result.optimization?.recommendations ?? []).map((rec, i) => (
                      <div
                        key={i}
                        className={`p-3 rounded-lg border text-xs ${
                          rec.severity === 'warning'
                            ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-500/30 text-amber-950 dark:text-amber-100'
                            : 'bg-slate-50 dark:bg-slate-950/60 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        <p className="font-semibold">{rec.title}</p>
                        <p className="mt-0.5 opacity-90">{rec.detail}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </section>
        )}
      </div>

      {/* Right-Side AI Insights Panel */}
      <aside className="xl:col-span-4 space-y-5">
        <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5 backdrop-blur-sm space-y-5">
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-indigo-500/15 pb-3">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <Layers className="w-4 h-4 text-violet-500" aria-hidden="true" />
              AI Insights &amp; Telemetry
            </h2>
            <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 uppercase">
              {mode}
            </span>
          </div>

          {!result ? (
            <div className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed space-y-2">
              <p>
                Run any business question to populate evidence-grounded <strong>Key Takeaways</strong>,{' '}
                <strong>Business Recommendations</strong>, and execution metadata.
              </p>
              <p>
                Every metric displayed here comes strictly from actual SQLite query results—never fabricated statistics.
              </p>
            </div>
          ) : (
            <>
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400 mb-2">
                  Key Takeaways
                </h3>
                <ul className="space-y-2 text-xs text-slate-700 dark:text-slate-200">
                  {(result.structuredInsights?.takeaways ?? [result.insight]).map((item, idx) => (
                    <li key={idx} className="leading-relaxed">
                      • {item}
                    </li>
                  ))}
                </ul>
              </div>

              <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-violet-600 dark:text-violet-400 mb-2">
                  Business Recommendations
                </h3>
                <ul className="space-y-2 text-xs text-slate-700 dark:text-slate-300">
                  {(result.structuredInsights?.recommendations ?? []).map((rec, idx) => (
                    <li key={idx} className="leading-relaxed">
                      • {rec}
                    </li>
                  ))}
                </ul>
              </div>

              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5 text-xs">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Query Details
                </h3>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">Tables Used</span>
                  <span className="font-mono text-slate-900 dark:text-slate-100 text-right">
                    {result.tablesUsed.join(', ') || '—'}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">Execution Time</span>
                  <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {result.elapsedMs.toFixed(2)} ms
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">Rows Returned</span>
                  <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {result.rowCount.toLocaleString('en-US')}
                  </span>
                </div>
                {genStats && (
                  <>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-500 dark:text-slate-400">Cache Status</span>
                      <span className="font-mono text-slate-900 dark:text-slate-100">
                        {genStats.cacheHit ? 'Cache Hit' : 'Fresh Execution'}
                      </span>
                    </div>
                    {genStats.tokensUsed > 0 && (
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-500 dark:text-slate-400">Tokens Used</span>
                        <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                          {genStats.tokensUsed.toLocaleString('en-US')}
                        </span>
                      </div>
                    )}
                  </>
                )}
              </div>
            </>
          )}
        </section>

        {/* Compact Schema Snapshot Card */}
        <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5 backdrop-blur-sm">
          <div className="flex items-center gap-2 mb-3">
            <Database className="w-4 h-4 text-blue-500" aria-hidden="true" />
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              Active Schema ({health?.activeSchema?.length ?? 6} Tables)
            </h2>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
            {(health?.activeSchema ?? []).map((t) => (
              <div key={t.name} className="py-2 flex items-center justify-between gap-2">
                <span className="font-mono font-medium text-slate-800 dark:text-slate-200">
                  {t.name}
                </span>
                <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {t.rowCount.toLocaleString('en-US')} rows
                </span>
              </div>
            ))}
          </div>
        </section>
      </aside>
    </div>
  );
};

export default ExploreView;
