import React, { useEffect, useState } from 'react';
import { BrainCircuit, Plus, RotateCcw, Trash2 } from 'lucide-react';
import type { WorkspaceMemoryItem } from '../types';

export interface MemoryViewProps {
  activeWorkspaceId: string;
}

export const MemoryView: React.FC<MemoryViewProps> = ({ activeWorkspaceId }) => {
  const [memoryEnabled, setMemoryEnabled] = useState(true);
  const [items, setItems] = useState<WorkspaceMemoryItem[]>([]);
  const [category, setCategory] = useState<WorkspaceMemoryItem['category']>('metric');
  const [memoryKey, setMemoryKey] = useState('');
  const [definition, setDefinition] = useState('');
  const [error, setError] = useState<string | null>(null);

  const loadMemories = async () => {
    try {
      const res = await fetch(`/api/memories?workspaceId=${encodeURIComponent(activeWorkspaceId)}`, {
        headers: { 'x-workspace-id': activeWorkspaceId },
      });
      const data = (await res.json()) as {
        memoryEnabled?: boolean;
        items?: WorkspaceMemoryItem[];
      };
      if (typeof data.memoryEnabled === 'boolean') setMemoryEnabled(data.memoryEnabled);
      if (Array.isArray(data.items)) setItems(data.items);
    } catch {
      // non-fatal
    }
  };

  useEffect(() => {
    void loadMemories();
  }, [activeWorkspaceId]);

  const handleToggleMaster = async () => {
    const next = !memoryEnabled;
    setMemoryEnabled(next);
    await fetch(`/api/workspaces/${encodeURIComponent(activeWorkspaceId)}/memory-toggle`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: next }),
    });
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!memoryKey.trim() || !definition.trim()) return;
    setError(null);
    const res = await fetch('/api/memories', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-workspace-id': activeWorkspaceId,
      },
      body: JSON.stringify({
        workspaceId: activeWorkspaceId,
        category,
        memoryKey: memoryKey.trim(),
        definition: definition.trim(),
      }),
    });
    if (!res.ok) {
      setError('Failed to add workspace memory.');
      return;
    }
    setMemoryKey('');
    setDefinition('');
    await loadMemories();
  };

  const handleToggleItem = async (item: WorkspaceMemoryItem) => {
    await fetch(`/api/memories/${item.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'x-workspace-id': activeWorkspaceId,
      },
      body: JSON.stringify({ enabled: !item.enabled }),
    });
    await loadMemories();
  };

  const handleDelete = async (id: number) => {
    await fetch(`/api/memories/${id}`, {
      method: 'DELETE',
      headers: { 'x-workspace-id': activeWorkspaceId },
    });
    await loadMemories();
  };

  const handleReset = async () => {
    await fetch('/api/memories/reset', {
      method: 'POST',
      headers: { 'x-workspace-id': activeWorkspaceId },
    });
    await loadMemories();
  };

  return (
    <div className="space-y-6">
      <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 backdrop-blur-sm">
        <div>
          <div className="flex items-center gap-2">
            <BrainCircuit className="w-5 h-5 text-violet-500" aria-hidden="true" />
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              Workspace AI Memory ({activeWorkspaceId})
            </h1>
          </div>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Control persistent business metric definitions, SQL conventions, and KPI terminology injected into Text-to-SQL and Multi-Agent analysis for this workspace.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0 text-xs">
          <button
            type="button"
            onClick={() => void handleToggleMaster()}
            className={`px-3.5 py-2 font-semibold rounded-lg border ${
              memoryEnabled
                ? 'bg-emerald-600 text-white border-emerald-500'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-indigo-500/25'
            }`}
          >
            Memory: {memoryEnabled ? 'Enabled' : 'Disabled'}
          </button>
          <button
            type="button"
            onClick={() => void handleReset()}
            className="inline-flex items-center gap-1.5 px-3 py-2 font-medium rounded-lg bg-rose-500/15 text-rose-600 dark:text-rose-300 border border-rose-500/30"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Workspace Memory
          </button>
        </div>
      </section>

      {error && (
        <div className="p-3 rounded-lg bg-red-500/15 text-xs text-red-400 border border-red-500/30">
          {error}
        </div>
      )}

      <form
        onSubmit={(e) => void handleAdd(e)}
        className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5 grid grid-cols-1 md:grid-cols-4 gap-3 text-xs items-end"
      >
        <div>
          <label className="block font-medium text-slate-500 mb-1">Category</label>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as WorkspaceMemoryItem['category'])}
            className="w-full h-9 px-2.5 bg-slate-50 dark:bg-[#080d1e] border border-slate-300 dark:border-indigo-500/25 rounded-lg"
          >
            <option value="metric">Metric Definition</option>
            <option value="terminology">Business Terminology</option>
            <option value="convention">SQL Convention</option>
            <option value="schema_note">Schema Note</option>
            <option value="preference">Reporting Preference</option>
          </select>
        </div>
        <div>
          <label className="block font-medium text-slate-500 mb-1">Key / Term</label>
          <input
            type="text"
            value={memoryKey}
            onChange={(e) => setMemoryKey(e.target.value)}
            placeholder="e.g., Net Revenue"
            className="w-full h-9 px-3 bg-slate-50 dark:bg-[#080d1e] border border-slate-300 dark:border-indigo-500/25 rounded-lg"
          />
        </div>
        <div>
          <label className="block font-medium text-slate-500 mb-1">Definition / Rule</label>
          <input
            type="text"
            value={definition}
            onChange={(e) => setDefinition(e.target.value)}
            placeholder="e.g., Exclude status = 'cancelled'"
            className="w-full h-9 px-3 bg-slate-50 dark:bg-[#080d1e] border border-slate-300 dark:border-indigo-500/25 rounded-lg"
          />
        </div>
        <button
          type="submit"
          className="inline-flex items-center justify-center gap-1.5 h-9 px-4 font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-lg"
        >
          <Plus className="w-3.5 h-3.5" />
          Add Memory
        </button>
      </form>

      <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5 space-y-3">
        <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
          Stored Rules & Definitions ({items.length})
        </h2>
        {items.length === 0 ? (
          <p className="text-xs text-slate-500">No workspace memories stored yet.</p>
        ) : (
          <div className="space-y-2.5">
            {items.map((item) => (
              <div
                key={item.id}
                className="p-3.5 rounded-lg bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/20 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono uppercase text-[10px] font-semibold text-violet-600 dark:text-violet-400">
                      {item.category}
                    </span>
                    <span className="font-semibold text-slate-900 dark:text-white">{item.memoryKey}</span>
                  </div>
                  <p className="mt-1 text-slate-600 dark:text-slate-300">{item.definition}</p>
                  <div className="mt-1 font-mono text-[10px] text-slate-400 tabular-nums">
                    Used {item.usageCount} times {item.lastUsedAt ? `· Last used ${item.lastUsedAt}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleToggleItem(item)}
                    className={`px-2.5 py-1 rounded font-medium ${
                      item.enabled
                        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                        : 'bg-slate-200 dark:bg-slate-800 text-slate-500'
                    }`}
                  >
                    {item.enabled ? 'Active' : 'Muted'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(item.id)}
                    aria-label="Delete memory"
                    className="text-slate-400 hover:text-rose-500 p-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};

export default MemoryView;
