import React, { useState } from 'react';
import {
  Activity,
  BarChart3,
  BellRing,
  Bookmark,
  Bot,
  BrainCircuit,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Compass,
  Database,
  FileSearch,
  FileText,
  FlaskConical,
  GitBranch,
  History,
  LayoutDashboard,
  LayoutGrid,
  MessageSquareCode,
  Mic,
  PlugZap,
  Presentation,
  Settings,
  ShieldAlert,
  SlidersHorizontal,
  TrendingUp,
  Workflow,
  X,
} from 'lucide-react';
import type { HealthResponse, NavTab, SampleDbId } from '../types';

export interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  health: HealthResponse | null;
  selectedDbId: SampleDbId;
  activeWorkspaceId: string;
  onConnectDatabase: () => void;
}

interface NavGroup {
  id: string;
  label: string;
  items: Array<{
    tab: NavTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    id: 'core',
    label: 'Core',
    items: [
      { tab: 'Dashboard', label: 'Overview', icon: LayoutDashboard },
      { tab: 'AI Analyst', label: 'AI Analyst', icon: Bot },
      { tab: 'Autonomous Investigation', label: 'Autonomous Analyst', icon: BrainCircuit },
      { tab: 'Dashboard Studio', label: 'Dashboard Studio', icon: LayoutGrid },
      { tab: 'Database', label: 'Database Explorer', icon: Database },
      { tab: 'Explore', label: 'SQL Workspace', icon: Compass },
    ],
  },
  {
    id: 'investigations',
    label: 'Analysis & Studios',
    items: [
      { tab: 'Chat with Charts', label: 'Chat with Charts', icon: MessageSquareCode },
      { tab: 'AI Insights', label: 'AI Business Insights', icon: Activity },
      { tab: 'Root Cause Analysis', label: 'Root Cause Analysis', icon: GitBranch },
      { tab: 'Business Simulations', label: 'Business Simulations', icon: SlidersHorizontal },
      { tab: 'Predictions', label: 'Predictions & Forecast', icon: TrendingUp },
    ],
  },
  {
    id: 'multimodal',
    label: 'Multimodal & Data',
    items: [
      { tab: 'Voice Analyst', label: 'Voice Analyst', icon: Mic },
      { tab: 'Document Intelligence', label: 'Document & Image AI', icon: FileSearch },
      { tab: 'Data Quality', label: 'Data Quality', icon: ShieldAlert },
    ],
  },
  {
    id: 'governance',
    label: 'Automation & Governance',
    items: [
      { tab: 'Monitoring & Alerts', label: 'Monitoring & Alerts', icon: BellRing },
      { tab: 'Automation Builder', label: 'Automation Builder', icon: Workflow },
      { tab: 'Reports', label: 'Report Studio', icon: FileText },
      { tab: 'Presentation Studio', label: 'Presentation Studio', icon: Presentation },
      { tab: 'Query History', label: 'Query History', icon: History },
      { tab: 'Saved Queries', label: 'Saved Queries', icon: Bookmark },
      { tab: 'Workspace Memory', label: 'Workspace Memory', icon: BrainCircuit },
      { tab: 'Query Evaluation', label: 'AI Evaluation', icon: FlaskConical },
      { tab: 'Settings', label: 'Settings', icon: Settings },
    ],
  },
];

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  onSelectTab,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
  health,
  selectedDbId,
  activeWorkspaceId,
  onConnectDatabase,
}) => {
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({
    core: true,
    investigations: true,
    multimodal: true,
    governance: true,
  });

  const totalQueries = health?.telemetry?.totalQueries ?? 0;
  const activeDb = health?.databases.find((d) => d.id === selectedDbId);
  const activeWs = health?.workspaces?.find((w) => w.id === activeWorkspaceId);
  const unreadAlerts = health?.unacknowledgedAlerts ?? 0;

  const toggleGroup = (id: string) => {
    setOpenGroups((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const navContent = (
    <div className="flex flex-col h-full bg-white dark:bg-[#080d1e] border-r border-slate-200 dark:border-indigo-500/20 select-none">
      {/* Brand Header */}
      <div className="h-16 px-4 flex items-center justify-between border-b border-slate-200 dark:border-indigo-500/15 shrink-0">
        <button
          type="button"
          onClick={() => {
            onSelectTab('Dashboard');
            onCloseMobile();
          }}
          className="flex items-center gap-2.5 text-left min-w-0 focus-visible:outline-2 focus-visible:outline-blue-500 rounded-md"
        >
          <span className="flex items-center justify-center w-8 h-8 rounded-lg bg-gradient-to-br from-blue-600 to-violet-600 text-white shrink-0">
            <BarChart3 className="w-4 h-4" aria-hidden="true" />
          </span>
          {!collapsed && (
            <span className="flex items-baseline gap-1.5 truncate">
              <span className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-white">
                QueryCart
              </span>
              <span className="text-[11px] font-semibold tracking-wider text-blue-600 dark:text-violet-400">
                AI
              </span>
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={onToggleCollapse}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="hidden lg:inline-flex items-center justify-center w-7 h-7 rounded-md text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors"
        >
          {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>

        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="lg:hidden inline-flex items-center justify-center w-8 h-8 rounded-md text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Grouped Collapsible Navigation Links */}
      <nav aria-label="Sidebar navigation" className="flex-1 overflow-y-auto px-2.5 py-3 space-y-3">
        {NAV_GROUPS.map((group) => {
          const isOpen = openGroups[group.id] !== false;
          return (
            <div key={group.id} className="space-y-0.5">
              {!collapsed && (
                <button
                  type="button"
                  onClick={() => toggleGroup(group.id)}
                  className="w-full flex items-center justify-between px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                >
                  <span>{group.label}</span>
                  <ChevronDown
                    className={`w-3 h-3 transition-transform ${isOpen ? '' : '-rotate-90'}`}
                    aria-hidden="true"
                  />
                </button>
              )}

              {(collapsed || isOpen) &&
                group.items.map(({ tab, label, icon: Icon }) => {
                  const isActive = activeTab === tab;
                  const showAlertCount = tab === 'Monitoring & Alerts' && unreadAlerts > 0;
                  return (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => {
                        onSelectTab(tab);
                        onCloseMobile();
                      }}
                      title={collapsed ? label : undefined}
                      aria-current={isActive ? 'page' : undefined}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                        isActive
                          ? 'bg-gradient-to-r from-blue-600/15 to-violet-600/15 text-blue-700 dark:text-white border border-blue-500/30 dark:border-indigo-400/30'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800/50 border border-transparent'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Icon
                          className={`w-4 h-4 shrink-0 ${
                            isActive
                              ? 'text-blue-600 dark:text-blue-400'
                              : 'text-slate-400 dark:text-slate-500'
                          }`}
                        />
                        {!collapsed && <span className="truncate">{label}</span>}
                      </span>
                      {!collapsed && showAlertCount && (
                        <span className="font-mono text-[10px] font-semibold text-rose-600 dark:text-rose-400 tabular-nums">
                          {unreadAlerts}
                        </span>
                      )}
                    </button>
                  );
                })}
            </div>
          );
        })}
      </nav>

      {/* Bottom Connection Status & Query Usage */}
      {!collapsed && (
        <div className="p-3 border-t border-slate-200 dark:border-indigo-500/15 space-y-2.5 shrink-0">
          <div className="rounded-lg p-2.5 bg-slate-50 dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                {health?.connected ? 'Connected' : 'Connecting'}
              </span>
              <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">SQLite</span>
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-400 truncate" title={activeDb?.label}>
              {activeDb?.label ?? 'Retail Sales 2024–2025'}
            </p>
            <p className="text-[10px] font-mono text-slate-500 dark:text-slate-500 truncate">
              WS: {activeWs?.name ?? activeWorkspaceId}
            </p>
            <button
              type="button"
              onClick={() => {
                onConnectDatabase();
                onCloseMobile();
              }}
              className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-800 border border-slate-300 dark:border-indigo-500/30 rounded-md hover:bg-slate-100 dark:hover:bg-slate-700/70 transition-colors"
            >
              <PlugZap className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
              Connect Database
            </button>
          </div>

          <div className="px-1 space-y-1">
            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
              <span>Query Usage</span>
              <span className="font-mono tabular-nums text-slate-700 dark:text-slate-200">
                {totalQueries} executed
              </span>
            </div>
            <div className="w-full h-1.5 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-blue-500 to-violet-500 rounded-full transition-all"
                style={{ width: `${Math.min(100, Math.max(8, totalQueries * 4))}%` }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <>
      <aside
        className={`hidden lg:block shrink-0 transition-[width] duration-200 ${
          collapsed ? 'w-[70px]' : 'w-64'
        }`}
      >
        <div className="sticky top-0 h-screen">{navContent}</div>
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-68 max-w-[85vw] h-full">{navContent}</aside>
        </div>
      )}
    </>
  );
};

export default Sidebar;
