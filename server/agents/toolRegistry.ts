import { detectAnomalies, generateForecast } from '../analytics.ts';
import { runDataQualityAudit } from '../dataQuality.ts';
import { generateDashboardFromPrompt } from '../dashboards.ts';
import { inspectSchema, openReadOnlyDb, type SampleDbId } from '../db.ts';
import { listCustomDatasets, queryWorkspaceDocuments } from '../documents.ts';
import { generatePresentationDeck } from '../presentation.ts';
import { runRootCauseInvestigation } from '../rootCause.ts';
import { runBusinessSimulation } from '../simulation.ts';
import { generateSqlForQuestion, inferChartConfig, type AnalystMode, type ConversationContext } from '../sqlGenerator.ts';
import { validateAndSanitizeSql } from '../sqlValidator.ts';
import {
  isWorkspaceMemoryEnabled,
  listWorkspaceMemories,
  markMemoriesUsed,
  openCustomDatasetsDb,
  recordToolExecution,
} from '../workspaceDb.ts';
import type { SpecializedAgentName } from './agentTypes.ts';

export async function runAuditedTool<T>(params: {
  runId: string;
  agentName: SpecializedAgentName;
  toolName: string;
  inputSummary: string;
  fn: () => Promise<T> | T;
  summarizeOutput: (val: T) => string;
}): Promise<T> {
  const started = performance.now();
  try {
    const result = await params.fn();
    const durationMs = Math.round((performance.now() - started) * 100) / 100;
    recordToolExecution({
      runId: params.runId,
      agentName: params.agentName,
      toolName: params.toolName,
      inputSummary: params.inputSummary,
      outputSummary: params.summarizeOutput(result),
      success: true,
      durationMs,
    });
    return result;
  } catch (err) {
    const durationMs = Math.round((performance.now() - started) * 100) / 100;
    recordToolExecution({
      runId: params.runId,
      agentName: params.agentName,
      toolName: params.toolName,
      inputSummary: params.inputSummary,
      outputSummary: err instanceof Error ? err.message : String(err),
      success: false,
      durationMs,
    });
    throw err;
  }
}

export async function toolInspectSchema(runId: string, agentName: SpecializedAgentName, dbId: SampleDbId, workspaceId: string) {
  return runAuditedTool({
    runId,
    agentName,
    toolName: 'inspect_schema',
    inputSummary: `dbId=${dbId}, workspace=${workspaceId}`,
    fn: () => {
      const baseTables = inspectSchema(dbId);
      const customTables = listCustomDatasets(workspaceId);
      return { baseTables, customTables };
    },
    summarizeOutput: (res) => `${res.baseTables.length} base tables, ${res.customTables.length} custom datasets`,
  });
}

export async function toolRetrieveMemories(runId: string, workspaceId: string) {
  return runAuditedTool({
    runId,
    agentName: 'Orchestrator',
    toolName: 'retrieve_memories',
    inputSummary: `workspaceId=${workspaceId}`,
    fn: () => {
      if (!isWorkspaceMemoryEnabled(workspaceId)) return [];
      const items = listWorkspaceMemories(workspaceId).filter((m) => m.enabled);
      if (items.length > 0) {
        markMemoriesUsed(
          workspaceId,
          items.map((m) => m.id),
        );
      }
      return items;
    },
    summarizeOutput: (items) => `Applied ${items.length} workspace memories`,
  });
}

export async function toolGenerateAndRunSql(params: {
  runId: string;
  agentName: SpecializedAgentName;
  workspaceId: string;
  dbId: SampleDbId;
  question: string;
  mode: AnalystMode;
  conversationContext?: ConversationContext | null;
  skipClarification?: boolean;
}) {
  return runAuditedTool({
    runId: params.runId,
    agentName: params.agentName,
    toolName: 'run_readonly_sql',
    inputSummary: `dbId=${params.dbId}, mode=${params.mode}, q=${params.question.slice(0, 120)}`,
    fn: async () => {
      const customTables = listCustomDatasets(params.workspaceId);
      const extraAllowedTables = customTables.map((d) => d.tableName);
      const gen = await generateSqlForQuestion({
        question: params.question,
        dbId: params.dbId,
        mode: params.mode,
        conversationContext: params.conversationContext,
        skipClarification: params.skipClarification,
      });
      if (gen.clarification?.needsClarification || !gen.sql) {
        return {
          gen,
          columns: [] as string[],
          rows: [] as Array<Record<string, unknown>>,
          chartConfig: { type: 'none' as const, xKey: '', yKey: '', yLabel: '', isCurrency: false },
          tablesUsed: [] as string[],
        };
      }

      const validated = validateAndSanitizeSql(gen.sql, { extraAllowedTables });
      const usesCustomTable = validated.tablesUsed.some((t) => extraAllowedTables.includes(t));
      const db = usesCustomTable ? openCustomDatasetsDb(true) : openReadOnlyDb(params.dbId);
      try {
        const stmt = db.prepare(validated.safeSql);
        const rows = stmt.all() as Array<Record<string, unknown>>;
        const columns = rows.length > 0 ? Object.keys(rows[0]!) : [];
        const chartConfig = inferChartConfig(columns, rows);
        return { gen: { ...gen, sql: validated.safeSql }, columns, rows, chartConfig, tablesUsed: validated.tablesUsed };
      } finally {
        db.close();
      }
    },
    summarizeOutput: (r) =>
      r.gen.clarification?.needsClarification
        ? 'Clarification requested'
        : `Executed SQL returning ${r.rows.length} rows (${r.tablesUsed.join(', ')})`,
  });
}

export async function toolRunRootCause(params: {
  runId: string;
  dbId: SampleDbId;
  question: string;
  useAi: boolean;
}) {
  return runAuditedTool({
    runId: params.runId,
    agentName: 'DataDetective',
    toolName: 'analyze_root_cause',
    inputSummary: `dbId=${params.dbId}, q=${params.question.slice(0, 100)}`,
    fn: () =>
      runRootCauseInvestigation({
        dbId: params.dbId,
        question: params.question,
        useAi: params.useAi,
      }),
    summarizeOutput: (res) =>
      `${res.baselineLabel} vs ${res.currentLabel}: ${res.percentDelta}% across ${res.contributingSegments.length} segments`,
  });
}

export async function toolDetectAnomalies(runId: string, dbId: SampleDbId, metric: 'revenue' | 'orders' = 'revenue') {
  return runAuditedTool({
    runId,
    agentName: 'DataDetective',
    toolName: 'detect_anomalies',
    inputSummary: `dbId=${dbId}, metric=${metric}`,
    fn: () => detectAnomalies(dbId, metric),
    summarizeOutput: (r) => `${r.anomalies.length} statistical anomalies detected across ${r.pointsEvaluated} weeks`,
  });
}

export async function toolGenerateForecast(
  runId: string,
  dbId: SampleDbId,
  metric: 'revenue' | 'orders' | 'units' = 'revenue',
  horizon = 3,
) {
  return runAuditedTool({
    runId,
    agentName: 'Forecasting',
    toolName: 'generate_forecast',
    inputSummary: `dbId=${dbId}, metric=${metric}, horizon=${horizon}`,
    fn: () => generateForecast(dbId, metric, 'exponential_smoothing', horizon),
    summarizeOutput: (r) => `Projected next ${horizon}mo total=${r.projectedNextTotal} (${r.growthRatePct}%)`,
  });
}

export async function toolSimulateScenario(runId: string, dbId: SampleDbId, prompt: string) {
  return runAuditedTool({
    runId,
    agentName: 'Forecasting',
    toolName: 'simulate_scenario',
    inputSummary: `dbId=${dbId}, prompt=${prompt.slice(0, 100)}`,
    fn: () => runBusinessSimulation({ dbId, prompt }),
    summarizeOutput: (r) => `Simulated delta=${r.projected.revenueDeltaPct}%`,
  });
}

export async function toolAuditDataQuality(runId: string, dbId: SampleDbId) {
  return runAuditedTool({
    runId,
    agentName: 'DataQuality',
    toolName: 'audit_data_quality',
    inputSummary: `dbId=${dbId}`,
    fn: () => runDataQualityAudit(dbId),
    summarizeOutput: (r) => `Score=${r.overallHealthScore}/100, issues=${r.issues.length}`,
  });
}

export async function toolSearchDocuments(runId: string, workspaceId: string, question: string) {
  return runAuditedTool({
    runId,
    agentName: 'ResearchDocument',
    toolName: 'search_documents',
    inputSummary: `workspace=${workspaceId}, q=${question.slice(0, 100)}`,
    fn: () => queryWorkspaceDocuments({ workspaceId, question }),
    summarizeOutput: (r) => `Found ${r.citations.length} citations (${r.modeUsed})`,
  });
}

export async function toolBuildDashboard(runId: string, workspaceId: string, dbId: SampleDbId, prompt: string, useAi: boolean) {
  return runAuditedTool({
    runId,
    agentName: 'Visualization',
    toolName: 'build_dashboard',
    inputSummary: `dbId=${dbId}, prompt=${prompt.slice(0, 100)}`,
    fn: () => generateDashboardFromPrompt({ workspaceId, dbId, prompt, useAi }),
    summarizeOutput: (r) => `Built ${r.widgets.length} live widgets`,
  });
}

export async function toolBuildPresentation(runId: string, workspaceId: string, dbId: SampleDbId, prompt: string, useAi: boolean) {
  return runAuditedTool({
    runId,
    agentName: 'ReportPresentation',
    toolName: 'build_presentation',
    inputSummary: `dbId=${dbId}, prompt=${prompt.slice(0, 100)}`,
    fn: () => generatePresentationDeck({ workspaceId, dbId, prompt, useAi }),
    summarizeOutput: (r) => `Created ${r.slides.length}-slide deck "${r.title}"`,
  });
}
