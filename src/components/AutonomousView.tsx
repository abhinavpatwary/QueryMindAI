import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  BrainCircuit,
  CheckCircle2,
  FileText,
  Pause,
  Play,
  Presentation,
  Square,
} from 'lucide-react';
import type {
  AnalystMode,
  AutonomousInvestigationState,
  HealthResponse,
  NavTab,
  SampleDbId,
} from '../types';

export interface AutonomousViewProps {
  health: HealthResponse | null;
  selectedDbId: SampleDbId;
  activeWorkspaceId: string;
  defaultMode: AnalystMode;
  onNavigateTab: (tab: NavTab) => void;
}

const SAMPLE_OBJECTIVES = [
  'Run a full quarterly business health investigation: revenue trajectory, category winners, anomalies, forecast, and data hygiene.',
  'Investigate why high-value orders declined or cancelled in recent months and synthesize regional action steps.',
  'Audit revenue growth drivers, customer VIP retention, and 3-month predictive outlook.',
];

export const AutonomousView: React.FC<AutonomousViewProps> = ({
  selectedDbId,
  activeWorkspaceId,
  defaultMode,
  onNavigateTab,
}) => {
  const [objective, setObjective] = useState(SAMPLE_OBJECTIVES[0]!);
  const [mode, setMode] = useState<AnalystMode>(defaultMode);
  const [state, setState] = useState<AutonomousInvestigationState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  const esRef = useRef<EventSource | null>(null);

  useEffect(() => {
    setMode(defaultMode);
  }, [defaultMode]);

  useEffect(() => {
    return () => {
      esRef.current?.close();
    };
  }, []);

  const connectStream = (runId: string) => {
    esRef.current?.close();
    const es = new EventSource(`/api/autonomous/${encodeURIComponent(runId)}/stream`);
    es.addEventListener('state', (ev) => {
      try {
        const next = JSON.parse((ev as MessageEvent).data) as AutonomousInvestigationState;
        setState(next);
        if (next.status === 'completed' || next.status === 'cancelled' || next.status === 'failed') {
          es.close();
        }
      } catch {
        // ignore parse glitch
      }
    });
    es.onerror = () => {
      es.close();
    };
    esRef.current = es;
  };

  const handleStart = async () => {
    if (!objective.trim()) return;
    setStarting(true);
    setError(null);
    try {
      const res = await fetch('/api/autonomous/start', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-workspace-id': activeWorkspaceId,
        },
        body: JSON.stringify({
          workspaceId: activeWorkspaceId,
          dbId: selectedDbId,
          objective: objective.trim(),
          mode,
        }),
      });
      const data = (await res.json()) as { state?: AutonomousInvestigationState; error?: string };
      if (!res.ok || !data.state) throw new Error(data.error || 'Could not start investigation.');
      setState(data.state);
      connectStream(data.state.runId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start investigation.');
    } finally {
      setStarting(false);
    }
  };

  const handleControl = async (action: 'pause' | 'resume' | 'cancel') => {
    if (!state) return;
    try {
      const res = await fetch(`/api/autonomous/${encodeURIComponent(state.runId)}/control`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-workspace-id': activeWorkspaceId,
        },
        body: JSON.stringify({ action }),
      });
      const data = (await res.json()) as { state?: AutonomousInvestigationState; error?: string };
      if (!res.ok || !data.state) throw new Error(data.error || 'Control failed.');
      setState(data.state);
      if (action === 'resume') {
        connectStream(data.state.runId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update investigation state.');
    }
  };

  return (
    <div className="space-y-6">
      <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-6 space-y-4 backdrop-blur-sm">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <BrainCircuit className="w-5 h-5 text-violet-500" aria-hidden="true" />
              <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                Autonomous AI Data Analyst
              </h1>
            </div>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Provide a high-level business objective. The analyst autonomously executes read-only profiling, driver analysis, anomaly scanning, forecasting, data quality auditing, and Critical Review verification with live Pause/Resume/Cancel controls.
            </p>
          </div>
          <select
            aria-label="Execution mode"
            value={mode}
            onChange={(e) => setMode(e.target.value as AnalystMode)}
            className="h-9 px-3 text-xs font-medium bg-slate-50 dark:bg-[#080d1e] border border-slate-300 dark:border-indigo-500/25 rounded-lg text-slate-900 dark:text-white shrink-0"
          >
            <option value="demo">Demo Mode (Deterministic SQLite)</option>
            <option value="ai">Gemini AI Mode</option>
          </select>
        </div>

        <textarea
          rows={3}
          value={objective}
          onChange={(e) => setObjective(e.target.value)}
          placeholder="Describe your analytical investigation objective..."
          className="w-full p-3 text-sm bg-slate-50 dark:bg-[#080d1e] border border-slate-300 dark:border-indigo-500/25 rounded-lg text-slate-900 dark:text-white focus:outline-2 focus:outline-blue-500"
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            {SAMPLE_OBJECTIVES.map((sample, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setObjective(sample)}
                className="px-2.5 py-1.5 text-xs rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
              >
                Objective Preset {idx + 1}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={starting || state?.status === 'running' || !objective.trim()}
            onClick={() => void handleStart()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-500 hover:to-violet-500 rounded-lg disabled:opacity-50"
          >
            <Play className="w-3.5 h-3.5" aria-hidden="true" />
            {starting ? 'Initializing...' : 'Start Autonomous Investigation'}
          </button>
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

      {state && (
        <div className="space-y-5">
          {/* Progress & Controls */}
          <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5 space-y-4 backdrop-blur-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
                  Run ID: {state.runId} · Status:{' '}
                  <strong className="uppercase text-blue-600 dark:text-blue-400">{state.status}</strong>
                </div>
                <div className="mt-1 font-display text-base font-semibold text-slate-900 dark:text-white">
                  Step {Math.min(state.currentStepIndex + 1, state.totalSteps)} of {state.totalSteps} (
                  <span className="tabular-nums">{state.progressPct}%</span>)
                </div>
              </div>

              <div className="flex items-center gap-2">
                {state.status === 'running' && (
                  <button
                    type="button"
                    onClick={() => void handleControl('pause')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-300 border border-amber-500/30"
                  >
                    <Pause className="w-3.5 h-3.5" />
                    Pause
                  </button>
                )}
                {state.status === 'paused' && (
                  <button
                    type="button"
                    onClick={() => void handleControl('resume')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border border-emerald-500/30"
                  >
                    <Play className="w-3.5 h-3.5" />
                    Resume
                  </button>
                )}
                {(state.status === 'running' || state.status === 'paused') && (
                  <button
                    type="button"
                    onClick={() => void handleControl('cancel')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-rose-500/15 text-rose-600 dark:text-rose-300 border border-rose-500/30"
                  >
                    <Square className="w-3.5 h-3.5" />
                    Cancel
                  </button>
                )}
              </div>
            </div>

            <div className="w-full h-2.5 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-blue-500 to-violet-500 transition-all duration-300"
                style={{ width: `${state.progressPct}%` }}
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {state.steps.map((step, idx) => (
                <div
                  key={idx}
                  className="p-3 rounded-lg bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/15 space-y-1 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">
                      {step.agentName}
                    </span>
                    <span className="font-mono text-[11px] uppercase text-emerald-600 dark:text-emerald-400">
                      {step.status}
                    </span>
                  </div>
                  <div className="font-medium text-slate-900 dark:text-white">{step.stepTitle}</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">{step.detail}</div>
                </div>
              ))}
            </div>
          </section>

          {/* Consolidated Findings & Recommendations */}
          {(state.findings.length > 0 || state.finalSummary) && (
            <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-6 space-y-4 backdrop-blur-sm">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                  Investigation Briefing
                </h2>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => onNavigateTab('Reports')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-indigo-500/25 text-slate-800 dark:text-slate-200"
                  >
                    <FileText className="w-3.5 h-3.5 text-blue-500" />
                    Report Studio
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigateTab('Presentation Studio')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-indigo-500/25 text-slate-800 dark:text-slate-200"
                  >
                    <Presentation className="w-3.5 h-3.5 text-violet-500" />
                    Presentation Studio
                  </button>
                </div>
              </div>

              {state.finalSummary && (
                <p className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed">
                  {state.finalSummary}
                </p>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
                <div className="p-4 rounded-lg bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/15 space-y-2">
                  <div className="font-semibold text-slate-900 dark:text-white">Verified Findings</div>
                  <ul className="space-y-1.5 list-disc pl-4 text-slate-600 dark:text-slate-300">
                    {state.findings.map((f, i) => (
                      <li key={i}>{f}</li>
                    ))}
                  </ul>
                </div>

                <div className="p-4 rounded-lg bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/15 space-y-2">
                  <div className="font-semibold text-slate-900 dark:text-white">Recommended Actions</div>
                  <ul className="space-y-1.5 list-disc pl-4 text-slate-600 dark:text-slate-300">
                    {state.recommendations.map((r, i) => (
                      <li key={i}>{r}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
};

export default AutonomousView;
