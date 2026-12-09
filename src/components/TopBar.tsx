import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Command,
  Layers,
  Menu,
  Moon,
  Plus,
  Search,
  Settings as SettingsIcon,
  Sun,
  User,
} from 'lucide-react';
import type { AlertRecord, HealthResponse, HistoryItem, NavTab } from '../types';

export interface TopBarProps {
  activeTab: NavTab;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onOpenMobileMenu: () => void;
  onNewQuery: () => void;
  onSelectTab: (tab: NavTab) => void;
  onRunSampleSearch: (question: string) => void;
  health: HealthResponse | null;
  recentHistory: HistoryItem[];
  recentAlerts: AlertRecord[];
  activeWorkspaceId: string;
  onSelectWorkspaceId: (id: string) => void;
  authorName: string;
}

const QUICK_PROMPTS = [
  'What are the top 5 products by revenue?',
  'Show monthly revenue for 2025.',
  'Which region has the highest sales?',
  'Who are our most valuable customers?',
  'Which products have declining sales?',
  "Compare this year's revenue with last year's revenue.",
];

const COMMAND_VIEWS: Array<{ tab: NavTab; keywords: string }> = [
  { tab: 'Dashboard', keywords: 'overview kpi revenue orders home' },
  { tab: 'AI Analyst', keywords: 'orchestrator chat copilot agents stream' },
  { tab: 'Autonomous Investigation', keywords: 'autonomous pause resume objective deep dive' },
  { tab: 'Dashboard Studio', keywords: 'prompt dashboard widgets builder resize' },
  { tab: 'Explore', keywords: 'sql workspace editor query run table' },
  { tab: 'Chat with Charts', keywords: 'chart visual drilldown interactive slice' },
  { tab: 'Root Cause Analysis', keywords: 'why revenue fell variance decomposition detective' },
  { tab: 'Business Simulations', keywords: 'what if pricing elasticity marketing churn scenario' },
  { tab: 'Voice Analyst', keywords: 'microphone speech audio voice stt tts' },
  { tab: 'Document Intelligence', keywords: 'pdf docx xlsx csv upload rag image join' },
  { tab: 'Data Quality', keywords: 'null duplicates outliers hygiene cleaning approval' },
  { tab: 'Predictions', keywords: 'forecast exponential smoothing predictions' },
  { tab: 'AI Insights', keywords: 'anomalies zscore iqr insights' },
  { tab: 'Monitoring & Alerts', keywords: 'rules alerts thresholds z-score' },
  { tab: 'Automation Builder', keywords: 'cron schedule workflow natural language approve' },
  { tab: 'Reports', keywords: 'report studio pdf docx export' },
  { tab: 'Presentation Studio', keywords: 'slides deck powerpoint pptx pdf' },
  { tab: 'Workspace Memory', keywords: 'memory definitions metrics terminology conventions' },
  { tab: 'Query History', keywords: 'history previous runs' },
  { tab: 'Saved Queries', keywords: 'bookmarks saved' },
  { tab: 'Database', keywords: 'schema tables columns datasets' },
  { tab: 'Query Evaluation', keywords: 'benchmark evaluation mae rmse accuracy feedback observability' },
  { tab: 'Settings', keywords: 'settings workspace api key audit logs theme' },
];

export const TopBar: React.FC<TopBarProps> = ({
  activeTab,
  theme,
  onToggleTheme,
  onOpenMobileMenu,
  onNewQuery,
  onSelectTab,
  onRunSampleSearch,
  health,
  recentHistory,
  recentAlerts,
  activeWorkspaceId,
  onSelectWorkspaceId,
  authorName,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteInput, setPaletteInput] = useState('');

  // Support Cmd+K / Ctrl+K shortcut for Command Palette
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        setPaletteOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return { views: [], prompts: [], tables: [], history: [] };
    return {
      views: COMMAND_VIEWS.filter(
        (v) => v.tab.toLowerCase().includes(q) || v.keywords.includes(q),
      ).slice(0, 4),
      prompts: QUICK_PROMPTS.filter((p) => p.toLowerCase().includes(q)).slice(0, 3),
      tables: (health?.activeSchema ?? []).filter((t) => t.name.toLowerCase().includes(q)).slice(0, 3),
      history: recentHistory
        .filter((h) => h.question.toLowerCase().includes(q) || h.sqlQuery.toLowerCase().includes(q))
        .slice(0, 3),
    };
  }, [searchQuery, health, recentHistory]);

  const paletteMatches = useMemo(() => {
    const q = paletteInput.trim().toLowerCase();
    if (!q) return COMMAND_VIEWS;
    return COMMAND_VIEWS.filter(
      (v) => v.tab.toLowerCase().includes(q) || v.keywords.includes(q),
    );
  }, [paletteInput]);

  const hasSearchHits =
    searchResults.views.length > 0 ||
    searchResults.prompts.length > 0 ||
    searchResults.tables.length > 0 ||
    searchResults.history.length > 0;

  const initials =
    authorName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((s) => s[0]?.toUpperCase() ?? '')
      .join('') || 'QC';

  const unreadCount = recentAlerts.filter((a) => !a.acknowledged).length;

  return (
    <>
      <header className="sticky top-0 z-30 h-16 px-4 sm:px-6 bg-white/90 dark:bg-[#080d1e]/90 backdrop-blur-md border-b border-slate-200 dark:border-indigo-500/20 flex items-center justify-between gap-3">
        {/* Left: Mobile trigger + Page Title + Workspace Switcher */}
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            aria-label="Open navigation menu"
            className="lg:hidden inline-flex items-center justify-center w-9 h-9 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70"
          >
            <Menu className="w-5 h-5" />
          </button>

          <h2 className="font-display text-base sm:text-lg font-semibold text-slate-900 dark:text-white truncate">
            {activeTab}
          </h2>

          {health?.workspaces && health.workspaces.length > 0 && (
            <div className="hidden xl:flex items-center gap-1.5 pl-3 border-l border-slate-200 dark:border-indigo-500/20">
              <Layers className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
              <select
                aria-label="Active workspace"
                value={activeWorkspaceId}
                onChange={(e) => onSelectWorkspaceId(e.target.value)}
                className="h-7 px-2 text-xs font-medium bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-indigo-500/25 rounded-md text-slate-800 dark:text-slate-200"
              >
                {health.workspaces.map((ws) => (
                  <option key={ws.id} value={ws.id}>
                    {ws.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Center: Global Search & Cmd+K Palette Trigger */}
        <div className="relative hidden md:flex items-center gap-2 w-full max-w-md">
          <div className="relative flex-1">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setTimeout(() => setSearchFocused(false), 180)}
              placeholder="Search tools, queries, or schema tables..."
              aria-label="Global workspace search"
              className="w-full h-9 pl-9 pr-14 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 bg-slate-100 dark:bg-slate-900/90 border border-slate-200 dark:border-indigo-500/20 rounded-lg focus:outline-2 focus:outline-blue-500"
            />
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              title="Open Command Palette (Cmd+K / Ctrl+K)"
              className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-mono text-slate-500 dark:text-slate-400 bg-white dark:bg-slate-800 border border-slate-200 dark:border-indigo-500/25 rounded"
            >
              <Command className="w-2.5 h-2.5" aria-hidden="true" />K
            </button>
          </div>

          {searchFocused && searchQuery.trim().length > 0 && (
            <div className="absolute left-0 right-0 top-10 rounded-xl bg-white dark:bg-[#0d142b] border border-slate-200 dark:border-indigo-500/30 shadow-xl p-2 space-y-1.5 z-50">
              {!hasSearchHits ? (
                <div className="px-3 py-2 text-xs text-slate-500 dark:text-slate-400">
                  No matching views, prompts, tables, or history entries.
                </div>
              ) : (
                <>
                  {searchResults.views.map((v) => (
                    <button
                      key={v.tab}
                      type="button"
                      onMouseDown={() => {
                        onSelectTab(v.tab);
                        setSearchQuery('');
                      }}
                      className="w-full text-left px-3 py-1.5 text-xs rounded-lg text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/80"
                    >
                      <span className="text-indigo-600 dark:text-indigo-400 font-medium mr-1.5">View:</span>
                      {v.tab}
                    </button>
                  ))}
                  {searchResults.prompts.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onMouseDown={() => {
                        onRunSampleSearch(p);
                        setSearchQuery('');
                      }}
                      className="w-full text-left px-3 py-1.5 text-xs rounded-lg text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/80"
                    >
                      <span className="text-blue-600 dark:text-blue-400 font-medium mr-1.5">Ask:</span>
                      {p}
                    </button>
                  ))}
                  {searchResults.tables.map((t) => (
                    <button
                      key={t.name}
                      type="button"
                      onMouseDown={() => {
                        onSelectTab('Database');
                        setSearchQuery('');
                      }}
                      className="w-full text-left px-3 py-1.5 text-xs rounded-lg text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/80"
                    >
                      <span className="text-violet-600 dark:text-violet-400 font-medium mr-1.5">Table:</span>
                      <span className="font-mono">{t.name}</span> ({t.rowCount.toLocaleString('en-US')} rows)
                    </button>
                  ))}
                  {searchResults.history.map((h) => (
                    <button
                      key={h.id}
                      type="button"
                      onMouseDown={() => {
                        onRunSampleSearch(h.question);
                        setSearchQuery('');
                      }}
                      className="w-full text-left px-3 py-1.5 text-xs rounded-lg text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/80 truncate"
                    >
                      <span className="text-emerald-600 dark:text-emerald-400 font-medium mr-1.5">History:</span>
                      {h.question}
                    </button>
                  ))}
                </>
              )}
            </div>
          )}
        </div>

        {/* Right Controls */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onNewQuery}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-gradient-to-r from-blue-600 to-violet-600 rounded-lg hover:from-blue-500 hover:to-violet-500 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            New Query
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setNotifOpen((prev) => !prev)}
              aria-label="Alerts and recent query activity"
              className="relative inline-flex items-center justify-center w-9 h-9 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 rounded-full bg-rose-500 text-white font-mono text-[10px] font-bold flex items-center justify-center">
                  {unreadCount}
                </span>
              )}
            </button>

            {notifOpen && (
              <div className="absolute right-0 mt-2 w-84 rounded-xl bg-white dark:bg-[#0d142b] border border-slate-200 dark:border-indigo-500/30 shadow-xl p-3 z-50 space-y-3">
                <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
                  <span className="text-xs font-semibold text-slate-900 dark:text-white">
                    Alerts & Recent Activity
                  </span>
                  <button
                    type="button"
                    onClick={() => setNotifOpen(false)}
                    className="text-[11px] text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    Close
                  </button>
                </div>

                {recentAlerts.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-rose-500">
                      Monitoring Alerts
                    </div>
                    {recentAlerts.slice(0, 3).map((a) => (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => {
                          onSelectTab('Monitoring & Alerts');
                          setNotifOpen(false);
                        }}
                        className="w-full text-left p-2 rounded-lg bg-rose-50/70 dark:bg-rose-950/25 hover:bg-rose-100/70 dark:hover:bg-rose-950/40"
                      >
                        <div className="text-xs font-medium text-slate-900 dark:text-white truncate">{a.title}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{a.ruleName}</div>
                      </button>
                    ))}
                  </div>
                )}

                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Recent Queries
                  </div>
                  {recentHistory.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400 py-1">
                      No recent executions yet.
                    </p>
                  ) : (
                    recentHistory.slice(0, 4).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          onRunSampleSearch(item.question);
                          setNotifOpen(false);
                        }}
                        className="w-full text-left p-2 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/60"
                      >
                        <div className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                          {item.question}
                        </div>
                        <div className="mt-0.5 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          {item.status === 'success' ? 'Success' : 'Error'} · {item.rowCount} rows · {item.executionMs.toFixed(1)} ms
                        </div>
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            className="inline-flex items-center justify-center w-9 h-9 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={() => onSelectTab('Settings')}
            aria-label="Open Settings"
            className="hidden sm:inline-flex items-center justify-center w-9 h-9 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors"
          >
            <SettingsIcon className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => onSelectTab('Settings')}
            title={`Profile: ${authorName}`}
            className="inline-flex items-center gap-2 pl-2 pr-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-900/90 border border-slate-200 dark:border-indigo-500/25 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:border-blue-500/40 whitespace-nowrap"
          >
            <User className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
            <span className="font-mono">{initials}</span>
          </button>
        </div>
      </header>

      {/* Command Palette Modal */}
      {paletteOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-start justify-center pt-20 px-4"
          onClick={() => setPaletteOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-xl bg-white dark:bg-[#0d142b] border border-slate-200 dark:border-indigo-500/30 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 px-4 py-3 border-b border-slate-200 dark:border-indigo-500/20">
              <Search className="w-4 h-4 text-slate-400" aria-hidden="true" />
              <input
                type="text"
                autoFocus
                value={paletteInput}
                onChange={(e) => setPaletteInput(e.target.value)}
                placeholder="Jump to any QueryCart studio, agent, or prompt..."
                className="flex-1 bg-transparent text-sm text-slate-900 dark:text-white focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setPaletteOpen(false)}
                className="text-[11px] font-mono text-slate-400 hover:text-slate-200"
              >
                ESC
              </button>
            </div>
            <div className="max-h-80 overflow-y-auto p-2 space-y-1">
              {paletteMatches.map((item) => (
                <button
                  key={item.tab}
                  type="button"
                  onClick={() => {
                    onSelectTab(item.tab);
                    setPaletteOpen(false);
                    setPaletteInput('');
                  }}
                  className="w-full flex items-center justify-between px-3 py-2 text-left text-xs rounded-lg text-slate-800 dark:text-slate-200 hover:bg-blue-600/10 hover:text-blue-600 dark:hover:text-blue-300"
                >
                  <span className="font-medium">{item.tab}</span>
                  <span className="text-[11px] text-slate-400 truncate max-w-52">{item.keywords}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default TopBar;
