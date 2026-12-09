import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  BookmarkPlus,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileSearch,
  Mic,
  MicOff,
  Send,
  ShieldCheck,
  Sparkles,
  Star,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  AnalystMode,
  HealthResponse,
  NavTab,
  OrchestratorRunResponse,
  OrchestratorStepEvent,
  SampleDbId,
} from '../types';
import { ResultChart, type ChartDatum } from './ResultChart';

export interface AiAnalystViewProps {
  health: HealthResponse | null;
  selectedDbId: SampleDbId;
  onSelectDbId: (dbId: SampleDbId) => void;
  activeWorkspaceId: string;
  defaultMode: AnalystMode;
  onNavigateTab: (tab: NavTab) => void;
  onInspectChart: (payload: {
    title: string;
    chartType: 'bar' | 'line' | 'pie';
    sql: string;
    rows: Array<Record<string, unknown>>;
    isCurrency: boolean;
  }) => void;
}

interface AnalystTurn {
  id: string;
  role: 'user' | 'assistant';
  prompt: string;
  response?: OrchestratorRunResponse;
  error?: string;
}

const STARTER_PROMPTS = [
  'What are the top 5 products by revenue?',
  'Why did revenue change in the latest month?',
  'Detect revenue anomalies across 2024 and 2025.',
  'Forecast monthly revenue for the next 3 months.',
  'Run a data quality audit across our retail tables.',
  'What happens to profit if we raise prices 5%?',
];

function buildChartDataFromRows(
  rows: Array<Record<string, unknown>>,
  xKey: string,
  yKey: string,
): ChartDatum[] {
  return rows.slice(0, 15).map((r) => ({
    label: String(r[xKey] ?? ''),
    value: Number(r[yKey] ?? 0) || 0,
  }));
}

export const AiAnalystView: React.FC<AiAnalystViewProps> = ({
  health,
  selectedDbId,
  onSelectDbId,
  activeWorkspaceId,
  defaultMode,
  onNavigateTab,
  onInspectChart,
}) => {
  const [mode, setMode] = useState<AnalystMode>(defaultMode);
  const [input, setInput] = useState('');
  const [turns, setTurns] = useState<AnalystTurn[]>([]);
  const [conversationId, setConversationId] = useState<string>(() => `conv-${Date.now()}`);
  const [running, setRunning] = useState(false);
  const [liveSteps, setLiveSteps] = useState<OrchestratorStepEvent[]>([]);
  const [expandedTimeline, setExpandedTimeline] = useState<Record<string, boolean>>({});
  const [expandedSql, setExpandedSql] = useState<Record<string, boolean>>({});
  const [listening, setListening] = useState(false);
  const [ttsEnabled, setTtsEnabled] = useState(false);
  const [memorySavedNote, setMemorySavedNote] = useState<string | null>(null);
  const [feedbackSent, setFeedbackSent] = useState<Record<string, number>>({});
  const [memoryFormTurn, setMemoryFormTurn] = useState<{
    runId: string;
    key: string;
    definition: string;
  } | null>(null);

  const bottomRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);

  useEffect(() => {
    setMode(defaultMode);
  }, [defaultMode]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [turns, liveSteps]);

  const speakText = (text: string) => {
    if (!ttsEnabled || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text.slice(0, 500));
      utter.rate = 1.02;
      window.speechSynthesis.speak(utter);
    } catch {
      // Ignore speech synthesis restrictions
    }
  };

  const toggleVoiceMic = () => {
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
        stop: () => void;
      };
    };

    const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Ctor) {
      setMemorySavedNote('Speech recognition is unavailable in this browser; type your question below.');
      return;
    }

    const rec = new Ctor();
    rec.lang = 'en-US';
    rec.interimResults = false;
    rec.onresult = (e) => {
      const transcript = e.results[0]?.[0]?.transcript ?? '';
      if (transcript.trim()) {
        setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const runPrompt = async (promptText: string, skipClarification = false) => {
    const clean = promptText.trim();
    if (!clean || running) return;

    const turnId = `turn-${Date.now()}`;
    setTurns((prev) => [...prev, { id: turnId, role: 'user', prompt: clean }]);
    setInput('');
    setRunning(true);
    setLiveSteps([]);

    const lastSqlTurn = [...turns]
      .reverse()
      .find((t) => t.response?.evidence.safeSql || t.response?.evidence.sql);

    const conversationContext = lastSqlTurn?.response
      ? {
          previousQuestion: lastSqlTurn.prompt,
          previousSql: lastSqlTurn.response.evidence.safeSql || lastSqlTurn.response.evidence.sql || '',
        }
      : undefined;

    try {
      let result: OrchestratorRunResponse | null = null;

      if (!conversationContext && typeof EventSource !== 'undefined') {
        result = await new Promise<OrchestratorRunResponse>((resolve, reject) => {
          const params = new URLSearchParams({
            workspaceId: activeWorkspaceId,
            dbId: selectedDbId,
            mode,
            conversationId,
            message: clean,
            skipClarification: skipClarification ? 'true' : 'false',
          });
          const es = new EventSource(`/api/orchestrator/stream?${params.toString()}`);

          es.addEventListener('step', (ev) => {
            try {
              const step = JSON.parse((ev as MessageEvent).data) as OrchestratorStepEvent;
              setLiveSteps((prev) => [...prev, step]);
            } catch {
              // ignore parse error
            }
          });

          es.addEventListener('result', (ev) => {
            try {
              const data = JSON.parse((ev as MessageEvent).data) as OrchestratorRunResponse;
              es.close();
              resolve(data);
            } catch (err) {
              es.close();
              reject(err);
            }
          });

          es.addEventListener('error', (ev) => {
            es.close();
            const raw = (ev as MessageEvent).data;
            if (typeof raw === 'string' && raw) {
              try {
                const parsed = JSON.parse(raw) as { error?: string };
                reject(new Error(parsed.error || 'Orchestrator stream failed.'));
                return;
              } catch {
                // fall through
              }
            }
            reject(new Error('Stream connection interrupted.'));
          });
        });
      } else {
        const res = await fetch('/api/orchestrator/run', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-workspace-id': activeWorkspaceId,
          },
          body: JSON.stringify({
            workspaceId: activeWorkspaceId,
            dbId: selectedDbId,
            mode,
            conversationId,
            message: clean,
            conversationContext,
            skipClarification,
          }),
        });
        const data = (await res.json()) as OrchestratorRunResponse & { error?: string };
        if (!res.ok) throw new Error(data.error || 'Orchestrator failed.');
        result = data;
      }

      if (result) {
        setTurns((prev) => [
          ...prev,
          { id: `${turnId}-res`, role: 'assistant', prompt: clean, response: result },
        ]);
        speakText(result.answer);
      }
    } catch (err) {
      setTurns((prev) => [
        ...prev,
        {
          id: `${turnId}-err`,
          role: 'assistant',
          prompt: clean,
          error: err instanceof Error ? err.message : 'Orchestrator request failed.',
        },
      ]);
    } finally {
      setRunning(false);
      setLiveSteps([]);
    }
  };

  const handleSubmitFeedback = async (runId: string, rating: number) => {
    setFeedbackSent((prev) => ({ ...prev, [runId]: rating }));
    await fetch('/api/feedback', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-workspace-id': activeWorkspaceId,
      },
      body: JSON.stringify({
        workspaceId: activeWorkspaceId,
        runId,
        rating,
        comment: rating >= 4 ? 'Helpful verified analysis' : 'Needs refinement',
      }),
    }).catch(() => {});
  };

  const handleSaveMemory = async () => {
    if (!memoryFormTurn || !memoryFormTurn.key.trim() || !memoryFormTurn.definition.trim()) return;
    try {
      const res = await fetch('/api/memories', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-workspace-id': activeWorkspaceId,
        },
        body: JSON.stringify({
          workspaceId: activeWorkspaceId,
          category: 'metric',
          memoryKey: memoryFormTurn.key.trim(),
          definition: memoryFormTurn.definition.trim(),
        }),
      });
      if (!res.ok) throw new Error('Could not save workspace memory.');
      setMemorySavedNote(`Saved "${memoryFormTurn.key.trim()}" to Workspace Memory.`);
      setMemoryFormTurn(null);
    } catch (err) {
      setMemorySavedNote(err instanceof Error ? err.message : 'Failed to save memory.');
    }
  };

  return (
    <div className="space-y-5">
      {/* Header Controls */}
      <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 backdrop-blur-sm">
        <div>
          <div className="flex items-center gap-2">
            <Bot className="w-5 h-5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              Multi-Agent AI Analyst
            </h1>
          </div>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Central Orchestrator coordinates SQL Intelligence, Data Detective, Forecasting, Data Quality, Document RAG, and Critical Review agents against verified SQLite data.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <select
            aria-label="Sample Database"
            value={selectedDbId}
            onChange={(e) => onSelectDbId(e.target.value as SampleDbId)}
            className="h-9 px-3 text-xs font-medium bg-slate-50 dark:bg-[#080d1e] border border-slate-300 dark:border-indigo-500/25 rounded-lg text-slate-900 dark:text-white"
          >
            {(health?.databases ?? []).map((db) => (
              <option key={db.id} value={db.id}>
                {db.label}
              </option>
            ))}
          </select>

          <div className="inline-flex rounded-lg border border-slate-200 dark:border-indigo-500/25 overflow-hidden text-xs">
            <button
              type="button"
              onClick={() => setMode('demo')}
              className={`px-3 h-9 font-semibold transition-colors ${
                mode === 'demo'
                  ? 'bg-blue-600 text-white'
                  : 'bg-slate-50 dark:bg-[#080d1e] text-slate-600 dark:text-slate-300'
              }`}
            >
              Demo Mode
            </button>
            <button
              type="button"
              onClick={() => setMode('ai')}
              className={`px-3 h-9 font-semibold transition-colors ${
                mode === 'ai'
                  ? 'bg-violet-600 text-white'
                  : 'bg-slate-50 dark:bg-[#080d1e] text-slate-600 dark:text-slate-300'
              }`}
            >
              Gemini AI
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              if (ttsEnabled && 'speechSynthesis' in window) window.speechSynthesis.cancel();
              setTtsEnabled((prev) => !prev);
            }}
            className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-indigo-500/25 rounded-lg text-slate-800 dark:text-slate-200"
          >
            {ttsEnabled ? <Volume2 className="w-3.5 h-3.5 text-emerald-500" /> : <VolumeX className="w-3.5 h-3.5" />}
            {ttsEnabled ? 'Voice On' : 'Voice Off'}
          </button>

          <button
            type="button"
            onClick={() => {
              setTurns([]);
              setConversationId(`conv-${Date.now()}`);
              setMemorySavedNote(null);
            }}
            className="h-9 px-3 text-xs font-medium bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-indigo-500/25 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700"
          >
            New Thread
          </button>
        </div>
      </section>

      {memorySavedNote && (
        <div className="bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-500/30 rounded-xl px-4 py-2.5 text-xs text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-2">
          <span>{memorySavedNote}</span>
          <button type="button" onClick={() => setMemorySavedNote(null)} className="underline">
            Dismiss
          </button>
        </div>
      )}

      {/* Starter Prompts */}
      {turns.length === 0 && (
        <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5 space-y-3 backdrop-blur-sm">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Suggested Orchestrated Investigations
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {STARTER_PROMPTS.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => void runPrompt(p)}
                className="text-left p-3 rounded-lg bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/20 hover:border-blue-500/50 text-xs font-medium text-slate-800 dark:text-slate-200 transition-colors"
              >
                <Sparkles className="w-3.5 h-3.5 text-blue-500 inline mr-1.5" aria-hidden="true" />
                {p}
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Conversation Thread */}
      <div className="space-y-4">
        {turns.map((turn) => {
          if (turn.role === 'user') {
            return (
              <div key={turn.id} className="flex justify-end">
                <div className="max-w-2xl rounded-xl px-4 py-3 bg-gradient-to-r from-blue-600 to-violet-600 text-white text-sm font-medium">
                  {turn.prompt}
                </div>
              </div>
            );
          }

          if (turn.error) {
            return (
              <div
                key={turn.id}
                role="alert"
                className="bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-500/30 rounded-xl p-4 flex items-center gap-3 text-xs text-red-900 dark:text-red-200"
              >
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{turn.error}</span>
              </div>
            );
          }

          const res = turn.response;
          if (!res) return null;

          const showTimeline = expandedTimeline[turn.id] ?? false;
          const showSql = expandedSql[turn.id] ?? false;
          const hasTable = (res.evidence.rows?.length ?? 0) > 0 && (res.evidence.columns?.length ?? 0) > 0;
          const chartCfg = res.evidence.chartConfig;
          const canChart =
            hasTable &&
            chartCfg &&
            chartCfg.type !== 'none' &&
            chartCfg.xKey &&
            chartCfg.yKey;

          return (
            <article
              key={turn.id}
              className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5 space-y-4 backdrop-blur-sm"
            >
              {/* Top Meta Row */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-indigo-500/15 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">
                    Intent: {res.intent}
                  </span>
                  <span className="text-slate-400">·</span>
                  <span className="text-slate-600 dark:text-slate-300">
                    Agents: {res.agentsExecuted.join(' → ')}
                  </span>
                </div>
                <div className="flex items-center gap-3 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                    <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                    {res.criticalReviewPassed ? 'Verified' : 'Flagged'}
                  </span>
                  <span>{res.totalDurationMs.toFixed(0)} ms</span>
                </div>
              </div>

              {/* Answer */}
              <p className="text-sm text-slate-900 dark:text-slate-100 leading-relaxed">{res.answer}</p>

              {/* Clarification Prompt */}
              {res.clarification?.needsClarification && (
                <div className="p-4 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-500/30 space-y-2.5">
                  <div className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                    {res.clarification.message}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {res.clarification.suggestions.map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => void runPrompt(s, true)}
                        className="px-3 py-1.5 text-xs font-medium rounded-lg bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-500/40 text-slate-800 dark:text-slate-100 hover:border-blue-500"
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Applied Workspace Memories */}
              {res.evidence.appliedMemories && res.evidence.appliedMemories.length > 0 && (
                <div className="text-xs text-slate-600 dark:text-slate-400">
                  <strong className="text-slate-800 dark:text-slate-200">Applied Workspace Memory:</strong>{' '}
                  {res.evidence.appliedMemories.map((m) => `${m.key} (${m.category})`).join(', ')}
                </div>
              )}

              {/* Takeaways & Recommendations */}
              {(res.takeaways.length > 0 || res.recommendations.length > 0) && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
                  {res.takeaways.length > 0 && (
                    <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/15 space-y-1.5">
                      <div className="font-semibold text-slate-900 dark:text-white">Key Findings</div>
                      <ul className="space-y-1 text-slate-600 dark:text-slate-300 list-disc pl-4">
                        {res.takeaways.map((t, i) => (
                          <li key={i}>{t}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {res.recommendations.length > 0 && (
                    <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/15 space-y-1.5">
                      <div className="font-semibold text-slate-900 dark:text-white">Recommendations</div>
                      <ul className="space-y-1 text-slate-600 dark:text-slate-300 list-disc pl-4">
                        {res.recommendations.map((r, i) => (
                          <li key={i}>{r}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {/* Evidence Chart */}
              {canChart && chartCfg && res.evidence.rows && (
                <div className="space-y-2">
                  <ResultChart
                    title={turn.prompt}
                    type={chartCfg.type === 'none' ? 'bar' : chartCfg.type}
                    isCurrency={chartCfg.isCurrency}
                    valueLabel={chartCfg.yLabel}
                    data={buildChartDataFromRows(res.evidence.rows, chartCfg.xKey, chartCfg.yKey)}
                    onSelectPoint={(datum) => {
                      onInspectChart({
                        title: `${turn.prompt} (${datum.label})`,
                        chartType: chartCfg.type === 'line' ? 'line' : chartCfg.type === 'pie' ? 'pie' : 'bar',
                        sql: res.evidence.safeSql || res.evidence.sql || '',
                        rows: res.evidence.rows ?? [],
                        isCurrency: chartCfg.isCurrency,
                      });
                    }}
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() =>
                        onInspectChart({
                          title: turn.prompt,
                          chartType:
                            chartCfg.type === 'line' ? 'line' : chartCfg.type === 'pie' ? 'pie' : 'bar',
                          sql: res.evidence.safeSql || res.evidence.sql || '',
                          rows: res.evidence.rows ?? [],
                          isCurrency: chartCfg.isCurrency,
                        })
                      }
                      className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      Open in Chat with Charts →
                    </button>
                  </div>
                </div>
              )}

              {/* Evidence Table */}
              {hasTable && res.evidence.columns && res.evidence.rows && (
                <div className="overflow-x-auto border border-slate-200 dark:border-indigo-500/20 rounded-lg max-h-64 overflow-y-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                      <tr>
                        {res.evidence.columns.map((c) => (
                          <th key={c} className="py-2 px-3 font-semibold font-mono whitespace-nowrap">
                            {c}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-indigo-500/15">
                      {res.evidence.rows.slice(0, 15).map((row, idx) => (
                        <tr key={idx} className="text-slate-700 dark:text-slate-300">
                          {res.evidence.columns!.map((c) => (
                            <td key={c} className="py-2 px-3 font-mono tabular-nums whitespace-nowrap">
                              {row[c] === null || row[c] === undefined ? '—' : String(row[c])}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Document Citations */}
              {res.evidence.documentCitations && res.evidence.documentCitations.length > 0 && (
                <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/20 space-y-2 text-xs">
                  <div className="font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <FileSearch className="w-3.5 h-3.5 text-violet-500" />
                    Document Citations
                  </div>
                  {res.evidence.documentCitations.map((cit, idx) => (
                    <div key={idx} className="text-slate-600 dark:text-slate-300">
                      <span className="font-mono text-blue-600 dark:text-blue-400">
                        [{cit.filename} · {cit.sourceRef}]
                      </span>{' '}
                      {cit.excerpt}
                    </div>
                  ))}
                </div>
              )}

              {/* Critical Review Notes */}
              {res.evidence.criticalReviewNotes.length > 0 && (
                <div className="text-[11px] text-slate-500 dark:text-slate-400 space-y-0.5">
                  {res.evidence.criticalReviewNotes.map((n, i) => (
                    <div key={i} className="flex items-start gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                      <span>{n}</span>
                    </div>
                  ))}
                </div>
              )}

              {/* Controls: Agent Timeline, SQL Disclosure, Save Memory, Feedback */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-indigo-500/15 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedTimeline((prev) => ({ ...prev, [turn.id]: !showTimeline }))
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                  >
                    {showTimeline ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                    Agent Steps ({res.steps.length})
                  </button>

                  {(res.evidence.safeSql || res.evidence.sql) && (
                    <button
                      type="button"
                      onClick={() => setExpandedSql((prev) => ({ ...prev, [turn.id]: !showSql }))}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-mono"
                    >
                      {showSql ? 'Hide SQL' : 'Inspect SQL'}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() =>
                      setMemoryFormTurn({
                        runId: res.runId,
                        key: turn.prompt.slice(0, 42),
                        definition: res.answer.slice(0, 220),
                      })
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                  >
                    <BookmarkPlus className="w-3 h-3 text-violet-500" />
                    Save to Memory
                  </button>
                </div>

                {/* Rating Feedback */}
                <div className="flex items-center gap-1">
                  <span className="text-[11px] text-slate-400 mr-1">Rate:</span>
                  {[1, 2, 3, 4, 5].map((star) => {
                    const active = (feedbackSent[res.runId] ?? 0) >= star;
                    return (
                      <button
                        key={star}
                        type="button"
                        aria-label={`Rate ${star} out of 5`}
                        onClick={() => void handleSubmitFeedback(res.runId, star)}
                        className={`p-0.5 ${active ? 'text-amber-400' : 'text-slate-400 hover:text-amber-300'}`}
                      >
                        <Star className="w-3.5 h-3.5 fill-current" />
                      </button>
                    );
                  })}
                </div>
              </div>

              {showTimeline && (
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/20 space-y-2 text-xs">
                  {res.steps.map((st, idx) => (
                    <div key={idx} className="flex items-start justify-between gap-3">
                      <div>
                        <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">
                          {st.agentName}
                        </span>{' '}
                        <span className="font-medium text-slate-800 dark:text-slate-200">
                          · {st.stepTitle}
                        </span>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">{st.detail}</div>
                      </div>
                      <span className="font-mono text-[11px] text-slate-500 tabular-nums shrink-0">
                        {st.durationMs !== undefined ? `${st.durationMs} ms` : st.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {showSql && (res.evidence.safeSql || res.evidence.sql) && (
                <pre className="p-3 rounded-lg bg-slate-950 text-blue-200 font-mono text-xs overflow-x-auto border border-indigo-500/25">
                  {res.evidence.safeSql || res.evidence.sql}
                </pre>
              )}

              {/* Follow-up Chips */}
              {res.followUpSuggestions.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {res.followUpSuggestions.map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => void runPrompt(f)}
                      className="px-2.5 py-1 text-[11px] font-medium rounded-md bg-blue-50 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-500/30 hover:border-blue-500"
                    >
                      {f}
                    </button>
                  ))}
                </div>
              )}
            </article>
          );
        })}

        {/* Live SSE Agent Progress Card */}
        {running && (
          <div className="bg-white dark:bg-slate-900/75 border border-blue-500/30 rounded-xl p-5 space-y-2.5 backdrop-blur-sm">
            <div className="text-xs font-semibold text-blue-600 dark:text-blue-400">
              Orchestrator Running Multi-Agent Workflow...
            </div>
            {liveSteps.map((s, idx) => (
              <div key={idx} className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
                <span>
                  <strong className="font-mono text-slate-900 dark:text-white">{s.agentName}</strong> — {s.stepTitle}
                </span>
                <span className="font-mono text-[11px] text-emerald-500">{s.status}</span>
              </div>
            ))}
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      {/* Save Workspace Memory Modal */}
      {memoryFormTurn && (
        <div className="bg-white dark:bg-slate-900/95 border border-violet-500/40 rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-900 dark:text-white">
              Save Business Definition to Workspace Memory
            </span>
            <button
              type="button"
              onClick={() => setMemoryFormTurn(null)}
              className="text-xs text-slate-400 hover:text-slate-200"
            >
              Cancel
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <input
              type="text"
              value={memoryFormTurn.key}
              onChange={(e) => setMemoryFormTurn({ ...memoryFormTurn, key: e.target.value })}
              placeholder="Metric or rule name..."
              className="h-9 px-3 rounded-lg bg-slate-50 dark:bg-[#080d1e] border border-slate-300 dark:border-indigo-500/25 text-slate-900 dark:text-white"
            />
            <input
              type="text"
              value={memoryFormTurn.definition}
              onChange={(e) => setMemoryFormTurn({ ...memoryFormTurn, definition: e.target.value })}
              placeholder="Business definition or SQL convention..."
              className="h-9 px-3 rounded-lg bg-slate-50 dark:bg-[#080d1e] border border-slate-300 dark:border-indigo-500/25 text-slate-900 dark:text-white"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => void handleSaveMemory()}
              className="px-3 py-1.5 text-xs font-semibold text-white bg-violet-600 rounded-lg hover:bg-violet-500"
            >
              Save Memory
            </button>
          </div>
        </div>
      )}

      {/* Prompt Input Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void runPrompt(input);
        }}
        className="sticky bottom-4 bg-white dark:bg-[#0c1328] border border-slate-200 dark:border-indigo-500/30 rounded-xl p-3 shadow-lg flex items-center gap-2.5"
      >
        <button
          type="button"
          onClick={toggleVoiceMic}
          aria-label={listening ? 'Stop voice dictation' : 'Start voice dictation'}
          className={`inline-flex items-center justify-center w-9 h-9 rounded-lg border transition-colors shrink-0 ${
            listening
              ? 'bg-rose-600 text-white border-rose-500'
              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-indigo-500/25'
          }`}
        >
          {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('Document Intelligence')}
          title="Upload PDF, DOCX, XLSX, CSV or Chart Image"
          className="hidden sm:inline-flex items-center justify-center px-2.5 h-9 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-medium text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-indigo-500/25 shrink-0"
        >
          Attach Docs
        </button>

        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask any analytical question, root cause query, forecast, or data check..."
          className="flex-1 h-9 px-3 bg-transparent text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
        />

        <button
          type="submit"
          disabled={running || !input.trim()}
          className="inline-flex items-center gap-1.5 h-9 px-4 text-xs font-semibold text-white bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-500 hover:to-violet-500 rounded-lg disabled:opacity-50 shrink-0"
        >
          <Send className="w-3.5 h-3.5" aria-hidden="true" />
          {running ? 'Analyzing...' : 'Ask Analyst'}
        </button>
      </form>
    </div>
  );
};

export default AiAnalystView;
