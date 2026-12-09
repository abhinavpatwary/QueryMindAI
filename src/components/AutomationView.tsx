import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Pause,
  Play,
  Sparkles,
  Trash2,
  Workflow,
} from 'lucide-react';
import type { AutomationWorkflowRecord, SampleDbId, WorkflowLogRecord } from '../types';

export interface AutomationViewProps {
  selectedDbId: SampleDbId;
  activeWorkspaceId: string;
}

interface ParsedWorkflowDraft {
  name: string;
  scheduleCron: string;
  scheduleLabel: string;
  steps: Array<{ order: number; action: string; tool: string; description: string }>;
}

export const AutomationView: React.FC<AutomationViewProps> = ({
  selectedDbId,
  activeWorkspaceId,
}) => {
  const [prompt, setPrompt] = useState(
    'Every Monday morning query weekly revenue anomalies, generate an executive summary report, and notify finance-lead@querycart.local',
  );
  const [parsed, setParsed] = useState<ParsedWorkflowDraft | null>(null);
  const [recipientEmail, setRecipientEmail] = useState('finance-lead@querycart.local');
  const [recipientConfirmed, setRecipientConfirmed] = useState(false);
  const [workflows, setWorkflows] = useState<AutomationWorkflowRecord[]>([]);
  const [logs, setLogs] = useState<WorkflowLogRecord[]>([]);
  const [parsing, setParsing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadAutomations = async () => {
    try {
      const res = await fetch(`/api/automations?workspaceId=${encodeURIComponent(activeWorkspaceId)}`, {
        headers: { 'x-workspace-id': activeWorkspaceId },
      });
      const data = (await res.json()) as {
        items?: AutomationWorkflowRecord[];
        logs?: WorkflowLogRecord[];
      };
      if (Array.isArray(data.items)) setWorkflows(data.items);
      if (Array.isArray(data.logs)) setLogs(data.logs);
    } catch {
      // non-fatal
    }
  };

  useEffect(() => {
    void loadAutomations();
  }, [activeWorkspaceId]);

  const handleParse = async () => {
    if (!prompt.trim()) return;
    setParsing(true);
    setError(null);
    try {
      const res = await fetch('/api/automations/parse', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-workspace-id': activeWorkspaceId,
        },
        body: JSON.stringify({ prompt: prompt.trim() }),
      });
      const data = (await res.json()) as { parsed?: ParsedWorkflowDraft; error?: string };
      if (!res.ok || !data.parsed) throw new Error(data.error || 'Parsing failed.');
      setParsed(data.parsed);
      setRecipientConfirmed(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse workflow.');
    } finally {
      setParsing(false);
    }
  };

  const handleSaveAndApprove = async () => {
    if (!parsed || !recipientConfirmed || !recipientEmail.trim()) return;
    setError(null);
    try {
      const draftRes = await fetch('/api/automations/draft', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-workspace-id': activeWorkspaceId,
        },
        body: JSON.stringify({
          workspaceId: activeWorkspaceId,
          name: parsed.name,
          naturalLanguagePrompt: prompt,
          scheduleCron: parsed.scheduleCron,
          scheduleLabel: parsed.scheduleLabel,
          steps: parsed.steps,
          recipientEmail: recipientEmail.trim(),
        }),
      });
      const draftData = (await draftRes.json()) as { workflow?: AutomationWorkflowRecord; error?: string };
      if (!draftRes.ok || !draftData.workflow) throw new Error(draftData.error || 'Could not save draft.');

      const appRes = await fetch(`/api/automations/${draftData.workflow.id}/approve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-workspace-id': activeWorkspaceId,
        },
        body: JSON.stringify({
          workspaceId: activeWorkspaceId,
          recipientEmail: recipientEmail.trim(),
          recipientConfirmed: true,
        }),
      });
      if (!appRes.ok) {
        const errD = (await appRes.json()) as { error?: string };
        throw new Error(errD.error || 'Approval failed.');
      }
      setParsed(null);
      await loadAutomations();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not activate automation.');
    }
  };

  const handleRunNow = async (id: number) => {
    setError(null);
    const res = await fetch(`/api/automations/${id}/run`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-workspace-id': activeWorkspaceId,
      },
      body: JSON.stringify({ workspaceId: activeWorkspaceId, dbId: selectedDbId }),
    });
    if (!res.ok) {
      const d = (await res.json()) as { error?: string };
      setError(d.error || 'Execution failed.');
    }
    await loadAutomations();
  };

  const handleToggleStatus = async (wf: AutomationWorkflowRecord) => {
    const next = wf.status === 'active' ? 'paused' : 'active';
    await fetch(`/api/automations/${wf.id}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'x-workspace-id': activeWorkspaceId,
      },
      body: JSON.stringify({ status: next }),
    });
    await loadAutomations();
  };

  const handleDelete = async (id: number) => {
    await fetch(`/api/automations/${id}`, {
      method: 'DELETE',
      headers: { 'x-workspace-id': activeWorkspaceId },
    });
    await loadAutomations();
  };

  return (
    <div className="space-y-6">
      <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-6 space-y-4 backdrop-blur-sm">
        <div className="flex items-center gap-2">
          <Workflow className="w-5 h-5 text-blue-500" aria-hidden="true" />
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Natural-Language Automation Builder
          </h1>
        </div>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Describe recurring analytics checks, PDF exports, or anomaly digests in plain English. All workflows require explicit human approval and recipient confirmation before activation.
        </p>

        <textarea
          rows={2}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          className="w-full p-3 text-sm bg-slate-50 dark:bg-[#080d1e] border border-slate-300 dark:border-indigo-500/25 rounded-lg text-slate-900 dark:text-white"
        />

        <button
          type="button"
          disabled={parsing || !prompt.trim()}
          onClick={() => void handleParse()}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-gradient-to-r from-blue-600 to-violet-600 rounded-lg disabled:opacity-50"
        >
          <Sparkles className="w-3.5 h-3.5" />
          {parsing ? 'Parsing Schedule & Steps...' : 'Parse Workflow Plan'}
        </button>

        {parsed && (
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#080d1e] border border-indigo-500/30 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className="text-sm text-slate-900 dark:text-white">{parsed.name}</strong>
              <span className="font-mono text-blue-600 dark:text-blue-400">
                {parsed.scheduleLabel} ({parsed.scheduleCron})
              </span>
            </div>

            <div className="space-y-1.5">
              {parsed.steps.map((s) => (
                <div key={s.order} className="text-slate-600 dark:text-slate-300">
                  <span className="font-mono text-violet-500 mr-1.5">{s.order}. [{s.tool}]</span>
                  {s.description}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
              <div>
                <label className="block mb-1 text-slate-500">Confirmed Notification Recipient</label>
                <input
                  type="email"
                  value={recipientEmail}
                  onChange={(e) => setRecipientEmail(e.target.value)}
                  className="w-full h-9 px-3 bg-white dark:bg-slate-900 border border-slate-300 dark:border-indigo-500/25 rounded-lg"
                />
              </div>
              <label className="flex items-center gap-2 text-slate-800 dark:text-slate-200 cursor-pointer pt-5">
                <input
                  type="checkbox"
                  checked={recipientConfirmed}
                  onChange={(e) => setRecipientConfirmed(e.target.checked)}
                  className="rounded accent-blue-600"
                />
                Approve workflow execution & confirm recipient email
              </label>
            </div>

            <button
              type="button"
              disabled={!recipientConfirmed || !recipientEmail.trim()}
              onClick={() => void handleSaveAndApprove()}
              className="inline-flex items-center gap-1.5 px-4 py-2 font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-lg disabled:opacity-40"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              Approve & Activate Workflow
            </button>
          </div>
        )}
      </section>

      {error && (
        <div className="bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-500/30 rounded-xl p-4 flex items-center gap-3 text-xs text-red-900 dark:text-red-200">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5 space-y-3">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            Configured Workflows ({workflows.length})
          </h2>
          {workflows.length === 0 ? (
            <p className="text-xs text-slate-500">No workflows saved in this workspace yet.</p>
          ) : (
            workflows.map((wf) => (
              <div
                key={wf.id}
                className="p-4 rounded-lg bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/20 space-y-2 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900 dark:text-white">{wf.name}</span>
                  <span className="font-mono uppercase text-[11px] text-emerald-600 dark:text-emerald-400">
                    {wf.status}
                  </span>
                </div>
                <div className="text-slate-500 font-mono text-[11px]">
                  {wf.scheduleLabel} · Recipient: {wf.recipientEmail || 'None'}
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void handleRunNow(wf.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-blue-600 text-white font-medium"
                  >
                    <Play className="w-3 h-3" />
                    Run Now
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleToggleStatus(wf)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200"
                  >
                    <Pause className="w-3 h-3" />
                    {wf.status === 'active' ? 'Pause' : 'Resume'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(wf.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-rose-500 hover:bg-rose-500/10"
                  >
                    <Trash2 className="w-3 h-3" />
                    Delete
                  </button>
                </div>
              </div>
            ))
          )}
        </section>

        <section className="lg:col-span-5 bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5 space-y-3">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            Execution Logs ({logs.length})
          </h2>
          {logs.length === 0 ? (
            <p className="text-xs text-slate-500">Run a workflow to record live execution outputs.</p>
          ) : (
            <div className="space-y-2 max-h-96 overflow-y-auto">
              {logs.map((log) => (
                <div
                  key={log.id}
                  className="p-3 rounded-lg bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/15 text-xs space-y-1"
                >
                  <div className="flex justify-between font-mono text-[11px]">
                    <span className="text-emerald-500 uppercase">{log.status}</span>
                    <span className="text-slate-400 tabular-nums">{log.durationMs.toFixed(0)} ms</span>
                  </div>
                  <p className="text-slate-700 dark:text-slate-300">{log.summary}</p>
                  <div className="text-[10px] text-slate-400">{log.createdAt}</div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};

export default AutomationView;
