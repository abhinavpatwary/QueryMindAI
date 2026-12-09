import React, { useEffect, useState } from 'react';
import { CheckCircle2, Layers, Moon, Plus, RefreshCw, ShieldCheck, Sun } from 'lucide-react';
import type { AnalystMode, HealthResponse } from '../types';

export interface SettingsViewProps {
  health: HealthResponse | null;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  defaultMode: AnalystMode;
  onChangeDefaultMode: (mode: AnalystMode) => void;
  authorName: string;
  onChangeAuthorName: (name: string) => void;
  organizationName: string;
  onChangeOrganizationName: (org: string) => void;
  activeWorkspaceId: string;
  onSelectWorkspaceId: (id: string) => void;
  onWorkspacesChanged: () => void;
  onCacheCleared: () => void;
}

const API_ENDPOINTS = [
  { method: 'GET', path: '/api/health', purpose: 'Database status, workspaces, schema summary, telemetry & alerts' },
  { method: 'GET', path: '/api/dashboard', purpose: 'Live SQL KPIs, monthly revenue, categories, top products' },
  { method: 'POST', path: '/api/generate-sql', purpose: 'Schema-aware RAG Text-to-SQL generation (Demo or Gemini AI)' },
  { method: 'POST', path: '/api/execute-sql', purpose: 'AST-validated read-only SQLite execution + EXPLAIN plan' },
  { method: 'POST', path: '/api/orchestrator/run', purpose: 'Multi-Agent Orchestrator execution + Critical Review gate' },
  { method: 'POST', path: '/api/autonomous/start', purpose: 'Autonomous AI Data Analyst with Pause / Resume / Cancel' },
  { method: 'POST', path: '/api/dashboards/generate', purpose: 'Prompt-to-Dashboard studio widget builder & refresh' },
  { method: 'POST', path: '/api/root-cause', purpose: 'Period-over-period Root Cause variance decomposition' },
  { method: 'POST', path: '/api/simulate', purpose: 'What-If Business Simulation & sensitivity model' },
  { method: 'GET', path: '/api/observability', purpose: 'Agent completion, tool success, holdout forecast MAE/RMSE & audit trail' },
];

export const SettingsView: React.FC<SettingsViewProps> = ({
  health,
  theme,
  onToggleTheme,
  defaultMode,
  onChangeDefaultMode,
  authorName,
  onChangeAuthorName,
  organizationName,
  onChangeOrganizationName,
  activeWorkspaceId,
  onSelectWorkspaceId,
  onWorkspacesChanged,
  onCacheCleared,
}) => {
  const [clearing, setClearing] = useState(false);
  const [cacheMessage, setCacheMessage] = useState<string | null>(null);
  const [newWsName, setNewWsName] = useState('');
  const [newWsDesc, setNewWsDesc] = useState('');
  const [wsMessage, setWsMessage] = useState<string | null>(null);
  const [auditItems, setAuditItems] = useState<
    Array<{ id: number; actor: string; action: string; resourceType: string; detail: string; createdAt: string }>
  >([]);

  useEffect(() => {
    fetch(`/api/audit?workspaceId=${encodeURIComponent(activeWorkspaceId)}`, {
      headers: { 'x-workspace-id': activeWorkspaceId },
    })
      .then((r) => r.json())
      .then((d: { items?: typeof auditItems }) => {
        if (Array.isArray(d.items)) setAuditItems(d.items);
      })
      .catch(() => {});
  }, [activeWorkspaceId]);

  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWsName.trim()) return;
    setWsMessage(null);
    try {
      const res = await fetch('/api/workspaces', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newWsName.trim(),
          description: newWsDesc.trim(),
        }),
      });
      const data = (await res.json()) as { workspace?: { id: string; name: string }; error?: string };
      if (!res.ok || !data.workspace) throw new Error(data.error || 'Could not create workspace.');
      setNewWsName('');
      setNewWsDesc('');
      setWsMessage(`Created workspace "${data.workspace.name}" (${data.workspace.id}).`);
      onWorkspacesChanged();
      onSelectWorkspaceId(data.workspace.id);
    } catch (err) {
      setWsMessage(err instanceof Error ? err.message : 'Workspace creation failed.');
    }
  };

  const handleClearCache = async () => {
    setClearing(true);
    setCacheMessage(null);
    try {
      const res = await fetch('/api/cache/clear', { method: 'POST' });
      const data = (await res.json()) as { cleared?: number };
      setCacheMessage(`Cleared ${data.cleared ?? 0} cached Text-to-SQL entries.`);
      onCacheCleared();
    } catch {
      setCacheMessage('Failed to clear cache.');
    } finally {
      setClearing(false);
    }
  };

  const telemetry = health?.telemetry;

  return (
    <div className="space-y-6">
      <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-6 backdrop-blur-sm">
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          Workspace Settings & MLOps Telemetry
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Configure UI appearance, default analyst mode, report author defaults, server SQL cache, and inspect live execution telemetry.
        </p>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Preferences */}
        <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-6 space-y-5 backdrop-blur-sm">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Analyst & Report Defaults
          </h2>

          <div className="flex items-center justify-between gap-4 py-2 border-b border-slate-100 dark:border-indigo-500/15">
            <div>
              <div className="text-xs font-semibold text-slate-900 dark:text-white">Interface Theme</div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Dark Navy SaaS default or Crisp Daylight mode
              </div>
            </div>
            <button
              type="button"
              onClick={onToggleTheme}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-indigo-500/25 rounded-lg"
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="w-3.5 h-3.5 text-amber-400" />
                  Switch to Light
                </>
              ) : (
                <>
                  <Moon className="w-3.5 h-3.5 text-indigo-600" />
                  Switch to Dark
                </>
              )}
            </button>
          </div>

          <div className="flex items-center justify-between gap-4 py-2 border-b border-slate-100 dark:border-indigo-500/15">
            <div>
              <div className="text-xs font-semibold text-slate-900 dark:text-white">
                Default Text-to-SQL Mode
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Demo Mode requires zero API key; AI Mode routes via server-side Gemini
              </div>
            </div>
            <select
              aria-label="Default Text-to-SQL mode"
              value={defaultMode}
              onChange={(e) => onChangeDefaultMode(e.target.value as AnalystMode)}
              className="h-9 px-3 text-xs font-medium bg-slate-50 dark:bg-[#080d1e] border border-slate-300 dark:border-indigo-500/25 rounded-lg text-slate-900 dark:text-white"
            >
              <option value="demo">Demo Mode (SQLite)</option>
              <option value="ai">AI Mode (Gemini)</option>
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Default Report Author
              </label>
              <input
                type="text"
                value={authorName}
                onChange={(e) => onChangeAuthorName(e.target.value)}
                className="w-full h-9 px-3 bg-slate-50 dark:bg-[#080d1e] border border-slate-300 dark:border-indigo-500/25 rounded-lg text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Organization / College
              </label>
              <input
                type="text"
                value={organizationName}
                onChange={(e) => onChangeOrganizationName(e.target.value)}
                className="w-full h-9 px-3 bg-slate-50 dark:bg-[#080d1e] border border-slate-300 dark:border-indigo-500/25 rounded-lg text-slate-900 dark:text-white"
              />
            </div>
          </div>
        </section>

        {/* AI Runtime & Cache */}
        <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-6 space-y-5 backdrop-blur-sm">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Server Security, Gemini Runtime & Cache
          </h2>

          <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/20 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-500" aria-hidden="true" />
                Server-Side Gemini API Key
              </span>
              <span
                className={`font-mono font-semibold ${
                  health?.geminiConfigured
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-amber-600 dark:text-amber-400'
                }`}
              >
                {health?.geminiConfigured ? 'Configured in Env' : 'Not Configured'}
              </span>
            </div>
            <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
              API credentials remain strictly server-side via <code className="font-mono">GEMINI_API_KEY</code> in{' '}
              <code className="font-mono">.env</code> or runtime Secrets and are never exposed to the browser.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/15">
              <div className="text-slate-500 dark:text-slate-400">Queries</div>
              <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-white">
                {telemetry?.totalQueries ?? 0}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/15">
              <div className="text-slate-500 dark:text-slate-400">Avg Exec</div>
              <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-white">
                {(telemetry?.avgExecutionMs ?? 0).toFixed(1)} ms
              </div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/15">
              <div className="text-slate-500 dark:text-slate-400">Cache Hits</div>
              <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-blue-600 dark:text-blue-400">
                {telemetry?.cacheHits ?? 0}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/15">
              <div className="text-slate-500 dark:text-slate-400">Tokens</div>
              <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-white">
                {(telemetry?.totalTokensUsed ?? 0).toLocaleString('en-US')}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="text-xs text-slate-600 dark:text-slate-400">
              In-memory Text-to-SQL cache entries:{' '}
              <strong className="font-mono text-slate-900 dark:text-white">
                {health?.cacheSize ?? 0}
              </strong>
            </div>
            <button
              type="button"
              onClick={() => void handleClearCache()}
              disabled={clearing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-indigo-500/20 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${clearing ? 'animate-spin' : ''}`} />
              Clear SQL Cache
            </button>
          </div>

          {cacheMessage && (
            <div className="flex items-center gap-2 text-xs text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{cacheMessage}</span>
            </div>
          )}
        </section>
      </div>

      {/* Workspace Isolation & Creation */}
      <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-6 space-y-4 backdrop-blur-sm">
        <div className="flex items-center gap-2">
          <Layers className="w-4 h-4 text-blue-500" />
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Isolated Workspaces ({health?.workspaces?.length ?? 0})
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {(health?.workspaces ?? []).map((ws) => {
            const active = ws.id === activeWorkspaceId;
            return (
              <button
                key={ws.id}
                type="button"
                onClick={() => onSelectWorkspaceId(ws.id)}
                className={`text-left p-3.5 rounded-lg border text-xs transition-colors ${
                  active
                    ? 'bg-blue-600/10 border-blue-500 text-slate-900 dark:text-white'
                    : 'bg-slate-50 dark:bg-[#080d1e] border-slate-200 dark:border-indigo-500/20 text-slate-700 dark:text-slate-300'
                }`}
              >
                <div className="font-semibold">{ws.name}</div>
                <div className="font-mono text-[10px] text-slate-400 mt-0.5">{ws.id}</div>
                <div className="text-[11px] text-slate-500 mt-1 line-clamp-1">{ws.description}</div>
              </button>
            );
          })}
        </div>

        <form onSubmit={(e) => void handleCreateWorkspace(e)} className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs pt-2">
          <input
            type="text"
            value={newWsName}
            onChange={(e) => setNewWsName(e.target.value)}
            placeholder="New workspace name..."
            className="h-9 px-3 bg-slate-50 dark:bg-[#080d1e] border border-slate-300 dark:border-indigo-500/25 rounded-lg"
          />
          <input
            type="text"
            value={newWsDesc}
            onChange={(e) => setNewWsDesc(e.target.value)}
            placeholder="Description (optional)..."
            className="h-9 px-3 bg-slate-50 dark:bg-[#080d1e] border border-slate-300 dark:border-indigo-500/25 rounded-lg"
          />
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1.5 h-9 px-4 font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-lg"
          >
            <Plus className="w-3.5 h-3.5" />
            Create Isolated Workspace
          </button>
        </form>
        {wsMessage && <div className="text-xs text-emerald-500">{wsMessage}</div>}
      </section>

      {/* Workspace Audit Trail */}
      <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-6 space-y-3 backdrop-blur-sm">
        <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
          Security & Action Audit Trail ({auditItems.length})
        </h2>
        {auditItems.length === 0 ? (
          <p className="text-xs text-slate-500">No audit events recorded in this workspace yet.</p>
        ) : (
          <div className="overflow-x-auto border border-slate-200 dark:border-indigo-500/20 rounded-lg max-h-64 overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                <tr>
                  <th className="py-2 px-3 font-semibold">Timestamp</th>
                  <th className="py-2 px-3 font-semibold">Action</th>
                  <th className="py-2 px-3 font-semibold">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-indigo-500/15">
                {auditItems.slice(0, 20).map((ev) => (
                  <tr key={ev.id} className="text-slate-700 dark:text-slate-300">
                    <td className="py-2 px-3 font-mono text-[11px] whitespace-nowrap">{ev.createdAt}</td>
                    <td className="py-2 px-3 font-mono font-semibold text-blue-600 dark:text-blue-400 whitespace-nowrap">
                      {ev.action}
                    </td>
                    <td className="py-2 px-3">{ev.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* REST API Reference */}
      <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-6 space-y-4 backdrop-blur-sm">
        <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
          Backend API Reference
        </h2>
        <div className="overflow-x-auto border border-slate-200 dark:border-indigo-500/20 rounded-lg">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
              <tr>
                <th className="py-2 px-3 font-semibold">Method</th>
                <th className="py-2 px-3 font-semibold">Endpoint</th>
                <th className="py-2 px-3 font-semibold">Purpose</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-indigo-500/15">
              {API_ENDPOINTS.map((ep) => (
                <tr key={ep.path} className="text-slate-700 dark:text-slate-300">
                  <td className="py-2 px-3 font-mono font-semibold text-blue-600 dark:text-blue-400">
                    {ep.method}
                  </td>
                  <td className="py-2 px-3 font-mono text-slate-900 dark:text-white">{ep.path}</td>
                  <td className="py-2 px-3">{ep.purpose}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};

export default SettingsView;
