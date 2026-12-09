/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import { AiAnalystView } from './components/AiAnalystView';
import { AiInsightsView } from './components/AiInsightsView';
import { AutomationView } from './components/AutomationView';
import { AutonomousView } from './components/AutonomousView';
import { ChartChatView, type ChartChatPreset } from './components/ChartChatView';
import { DashboardStudioView } from './components/DashboardStudioView';
import { DashboardView } from './components/DashboardView';
import { DataQualityView } from './components/DataQualityView';
import { DatabaseView } from './components/DatabaseView';
import { DocumentsView } from './components/DocumentsView';
import { EvaluationView } from './components/EvaluationView';
import { ExploreView, type ReopenQueryPayload } from './components/ExploreView';
import { HistoryView } from './components/HistoryView';
import { MemoryView } from './components/MemoryView';
import { MonitoringView } from './components/MonitoringView';
import { PredictionsView } from './components/PredictionsView';
import { PresentationView } from './components/PresentationView';
import { ReportsView } from './components/ReportsView';
import { RootCauseView } from './components/RootCauseView';
import { SavedQueriesView } from './components/SavedQueriesView';
import { SettingsView } from './components/SettingsView';
import { Sidebar } from './components/Sidebar';
import { SimulationView } from './components/SimulationView';
import { TopBar } from './components/TopBar';
import { VoiceAnalystView } from './components/VoiceAnalystView';
import type {
  AlertRecord,
  AnalystMode,
  GeneratedPresentation,
  HealthResponse,
  HistoryItem,
  NavTab,
  SampleDbId,
  SavedQueryItem,
} from './types';

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('Explore');
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);

  const [selectedDbId, setSelectedDbId] = useState<SampleDbId>('retail_2025');
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string>('default-workspace');
  const [defaultMode, setDefaultMode] = useState<AnalystMode>('demo');
  const [authorName, setAuthorName] = useState<string>('Analytics Lead');
  const [organizationName, setOrganizationName] = useState<string>('QueryCart Workspace');

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [recentHistory, setRecentHistory] = useState<HistoryItem[]>([]);
  const [recentAlerts, setRecentAlerts] = useState<AlertRecord[]>([]);
  const [resetNonce, setResetNonce] = useState<number>(0);
  const [historyRefreshNonce, setHistoryRefreshNonce] = useState<number>(0);
  const [reopenPayload, setReopenPayload] = useState<ReopenQueryPayload | null>(null);
  const [preselectedReportQueryIds, setPreselectedReportQueryIds] = useState<number[] | undefined>(
    undefined,
  );
  const [chartChatPreset, setChartChatPreset] = useState<ChartChatPreset | null>(null);
  const [rootCauseQuestion, setRootCauseQuestion] = useState<string | undefined>(undefined);
  const [studioDeckPreset, setStudioDeckPreset] = useState<GeneratedPresentation | null>(null);

  // Sync theme class with Tailwind v4 @custom-variant dark
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  // Fetch server health, schema, telemetry, recent history & monitoring alerts
  useEffect(() => {
    let cancelled = false;
    fetch(
      `/api/health?db=${encodeURIComponent(selectedDbId)}&workspaceId=${encodeURIComponent(activeWorkspaceId)}`,
      { headers: { 'x-workspace-id': activeWorkspaceId } },
    )
      .then((res) => res.json())
      .then((data: HealthResponse) => {
        if (!cancelled && data.ok) {
          setHealth(data);
        }
      })
      .catch(() => {
        // Individual views render actionable error banners
      });

    fetch('/api/history?limit=15')
      .then((res) => res.json())
      .then((data: { items?: HistoryItem[] }) => {
        if (!cancelled && Array.isArray(data.items)) {
          setRecentHistory(data.items);
        }
      })
      .catch(() => {
        // Non-fatal
      });

    fetch(`/api/monitoring/alerts?workspaceId=${encodeURIComponent(activeWorkspaceId)}`, {
      headers: { 'x-workspace-id': activeWorkspaceId },
    })
      .then((res) => res.json())
      .then((data: { items?: AlertRecord[] }) => {
        if (!cancelled && Array.isArray(data.items)) {
          setRecentAlerts(data.items);
        }
      })
      .catch(() => {
        // Non-fatal
      });

    return () => {
      cancelled = true;
    };
  }, [selectedDbId, activeWorkspaceId, historyRefreshNonce]);

  const handleNewQuery = () => {
    setReopenPayload(null);
    setResetNonce((prev) => prev + 1);
    setActiveTab('Explore');
  };

  const handleAskExplore = (presetQuestion: string, autoRun = false) => {
    setReopenPayload({
      id: Date.now(),
      question: presetQuestion,
      sqlQuery: '',
      dbId: selectedDbId,
      mode: defaultMode,
      autoRun,
    });
    setActiveTab('Explore');
  };

  const handleReopenFromHistory = (item: HistoryItem) => {
    setSelectedDbId(item.dbId);
    setReopenPayload({
      id: item.id,
      question: item.question,
      sqlQuery: item.sqlQuery,
      dbId: item.dbId,
      mode: item.mode,
    });
    setActiveTab('Explore');
  };

  const handleOpenSavedQuery = (item: SavedQueryItem, autoRun = false) => {
    setSelectedDbId(item.dbId);
    setReopenPayload({
      id: item.id,
      question: item.question,
      sqlQuery: item.sqlQuery,
      dbId: item.dbId,
      mode: defaultMode,
      autoRun,
    });
    setActiveTab('Explore');
  };

  const handleNavigateToReport = (queryIds?: number[]) => {
    setPreselectedReportQueryIds(queryIds);
    setActiveTab('Reports');
  };

  const handleInspectChart = (payload: ChartChatPreset) => {
    setChartChatPreset(payload);
    setActiveTab('Chat with Charts');
  };

  const handleInvestigateAlert = (question: string) => {
    setRootCauseQuestion(question);
    setActiveTab('Root Cause Analysis');
  };

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-[#060A16] text-slate-900 dark:text-slate-100 transition-colors">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        health={health}
        selectedDbId={selectedDbId}
        activeWorkspaceId={activeWorkspaceId}
        onConnectDatabase={() => setActiveTab('Database')}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <TopBar
          activeTab={activeTab}
          theme={theme}
          onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onNewQuery={handleNewQuery}
          onSelectTab={setActiveTab}
          onRunSampleSearch={(question) => handleAskExplore(question, false)}
          health={health}
          recentHistory={recentHistory}
          recentAlerts={recentAlerts}
          activeWorkspaceId={activeWorkspaceId}
          onSelectWorkspaceId={setActiveWorkspaceId}
          authorName={authorName}
        />

        <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-6">
          {activeTab === 'Dashboard' && (
            <DashboardView
              health={health}
              selectedDbId={selectedDbId}
              onSelectDbId={setSelectedDbId}
              onAskExplore={(q) => handleAskExplore(q, false)}
              onReopenHistoryItem={handleReopenFromHistory}
            />
          )}

          {activeTab === 'AI Analyst' && (
            <AiAnalystView
              health={health}
              selectedDbId={selectedDbId}
              onSelectDbId={setSelectedDbId}
              activeWorkspaceId={activeWorkspaceId}
              defaultMode={defaultMode}
              onNavigateTab={setActiveTab}
              onInspectChart={handleInspectChart}
            />
          )}

          {activeTab === 'Autonomous Investigation' && (
            <AutonomousView
              health={health}
              selectedDbId={selectedDbId}
              activeWorkspaceId={activeWorkspaceId}
              defaultMode={defaultMode}
              onNavigateTab={setActiveTab}
            />
          )}

          {activeTab === 'Dashboard Studio' && (
            <DashboardStudioView
              health={health}
              selectedDbId={selectedDbId}
              activeWorkspaceId={activeWorkspaceId}
              defaultMode={defaultMode}
              onInspectChart={handleInspectChart}
            />
          )}

          {activeTab === 'Explore' && (
            <ExploreView
              health={health}
              selectedDbId={selectedDbId}
              onSelectDbId={setSelectedDbId}
              activeWorkspaceId={activeWorkspaceId}
              defaultMode={defaultMode}
              resetNonce={resetNonce}
              reopenPayload={reopenPayload}
              onQueryExecuted={() => setHistoryRefreshNonce((prev) => prev + 1)}
              onGenerateReport={() => handleNavigateToReport()}
            />
          )}

          {activeTab === 'Chat with Charts' && (
            <ChartChatView
              selectedDbId={selectedDbId}
              activeWorkspaceId={activeWorkspaceId}
              initialChart={chartChatPreset}
            />
          )}

          {activeTab === 'Root Cause Analysis' && (
            <RootCauseView
              selectedDbId={selectedDbId}
              activeWorkspaceId={activeWorkspaceId}
              defaultMode={defaultMode}
              initialQuestion={rootCauseQuestion}
            />
          )}

          {activeTab === 'Business Simulations' && (
            <SimulationView selectedDbId={selectedDbId} activeWorkspaceId={activeWorkspaceId} />
          )}

          {activeTab === 'Voice Analyst' && (
            <VoiceAnalystView
              selectedDbId={selectedDbId}
              activeWorkspaceId={activeWorkspaceId}
              defaultMode={defaultMode}
              onNavigateTab={setActiveTab}
            />
          )}

          {activeTab === 'Document Intelligence' && (
            <DocumentsView
              selectedDbId={selectedDbId}
              activeWorkspaceId={activeWorkspaceId}
              onDatasetMaterialized={() => setHistoryRefreshNonce((prev) => prev + 1)}
              onAskExploreQuestion={(q) => handleAskExplore(q, false)}
              onNavigateTab={setActiveTab}
            />
          )}

          {activeTab === 'Data Quality' && (
            <DataQualityView selectedDbId={selectedDbId} activeWorkspaceId={activeWorkspaceId} />
          )}

          {activeTab === 'Predictions' && <PredictionsView selectedDbId={selectedDbId} />}

          {activeTab === 'Monitoring & Alerts' && (
            <MonitoringView
              selectedDbId={selectedDbId}
              activeWorkspaceId={activeWorkspaceId}
              onAlertsChanged={() => setHistoryRefreshNonce((prev) => prev + 1)}
              onInvestigateAlert={handleInvestigateAlert}
            />
          )}

          {activeTab === 'Automation Builder' && (
            <AutomationView selectedDbId={selectedDbId} activeWorkspaceId={activeWorkspaceId} />
          )}

          {activeTab === 'Reports' && (
            <ReportsView
              health={health}
              selectedDbId={selectedDbId}
              activeWorkspaceId={activeWorkspaceId}
              defaultAuthorName={authorName}
              defaultOrganizationName={organizationName}
              refreshNonce={historyRefreshNonce}
              preselectedQueryIds={preselectedReportQueryIds}
              onOpenDeckInStudio={(deck) => {
                setStudioDeckPreset(deck);
                setActiveTab('Presentation Studio');
              }}
            />
          )}

          {activeTab === 'Presentation Studio' && (
            <PresentationView
              selectedDbId={selectedDbId}
              activeWorkspaceId={activeWorkspaceId}
              authorName={authorName}
              defaultMode={defaultMode}
              initialDeck={studioDeckPreset}
            />
          )}

          {activeTab === 'Query History' && (
            <HistoryView
              refreshNonce={historyRefreshNonce}
              onReopenQuery={handleReopenFromHistory}
              onUseInReport={(ids) => handleNavigateToReport(ids)}
              onNewQuery={handleNewQuery}
            />
          )}

          {activeTab === 'Database' && (
            <DatabaseView
              health={health}
              selectedDbId={selectedDbId}
              onSelectDbId={setSelectedDbId}
              onOpenExploreWithQuestion={(q) => handleAskExplore(q, false)}
            />
          )}

          {activeTab === 'Saved Queries' && (
            <SavedQueriesView
              refreshNonce={historyRefreshNonce}
              onOpenSavedQuery={handleOpenSavedQuery}
              onNewQuery={handleNewQuery}
            />
          )}

          {activeTab === 'Workspace Memory' && (
            <MemoryView activeWorkspaceId={activeWorkspaceId} />
          )}

          {activeTab === 'AI Insights' && (
            <AiInsightsView
              health={health}
              selectedDbId={selectedDbId}
              onSelectDbId={setSelectedDbId}
            />
          )}

          {activeTab === 'Query Evaluation' && (
            <EvaluationView
              health={health}
              selectedDbId={selectedDbId}
              activeWorkspaceId={activeWorkspaceId}
            />
          )}

          {activeTab === 'Settings' && (
            <SettingsView
              health={health}
              theme={theme}
              onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
              defaultMode={defaultMode}
              onChangeDefaultMode={setDefaultMode}
              authorName={authorName}
              onChangeAuthorName={setAuthorName}
              organizationName={organizationName}
              onChangeOrganizationName={setOrganizationName}
              activeWorkspaceId={activeWorkspaceId}
              onSelectWorkspaceId={setActiveWorkspaceId}
              onWorkspacesChanged={() => setHistoryRefreshNonce((prev) => prev + 1)}
              onCacheCleared={() => setHistoryRefreshNonce((prev) => prev + 1)}
            />
          )}
        </main>
      </div>
    </div>
  );
}
