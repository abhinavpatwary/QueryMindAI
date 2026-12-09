import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  analyzeQueryPlan,
  buildStructuredInsights,
  detectAnomalies,
  evaluateForecastAccuracy,
  generateForecast,
} from './server/analytics.ts';
import { AGENT_CONTRACTS } from './server/agents/agentTypes.ts';
import {
  controlAutonomousInvestigation,
  getAutonomousInvestigation,
  runOrchestratorWorkflow,
  startAutonomousInvestigation,
  subscribeAutonomousInvestigation,
} from './server/agents/orchestrator.ts';
import {
  listAutomations,
  parseNaturalLanguageWorkflow,
  saveAutomationDraft,
  approveAndActivateAutomation,
  setAutomationStatus,
  deleteAutomation,
  executeAutomationNow,
  listWorkflowLogs,
} from './server/automation.ts';
import { handleChartConversation } from './server/chartChat.ts';
import {
  deleteStudioDashboard,
  generateDashboardFromPrompt,
  listStudioDashboards,
  refreshDashboardWidgets,
  saveStudioDashboard,
  type StudioDashboard,
} from './server/dashboards.ts';
import {
  approveQualityAction,
  previewQualityTransformation,
  runDataQualityAudit,
} from './server/dataQuality.ts';
import {
  SAMPLE_DATABASES,
  deleteHistoryItem,
  deleteSavedQuery,
  ensureDatabasesReady,
  getDashboardMetrics,
  getTelemetrySummary,
  inspectSchema,
  listQueryHistory,
  listSavedQueries,
  openReadOnlyDb,
  previewTableRows,
  recordQueryHistory,
  recordTelemetryEvent,
  resolveSampleDbId,
  saveQueryRecord,
} from './server/db.ts';
import {
  analyzeImageComparison,
  deleteWorkspaceDocument,
  inferDatasetJoinKeys,
  ingestUploadedDocument,
  listCustomDatasets,
  listWorkspaceDocuments,
  materializeConfirmedJoinDataset,
  queryWorkspaceDocuments,
  type ParsedTabularSheet,
} from './server/documents.ts';
import { BENCHMARK_DATASET, runBenchmarkEvaluation } from './server/evaluation.ts';
import {
  acknowledgeAlert,
  createMonitoringRule,
  deleteMonitoringRule,
  evaluateMonitoringRules,
  listMonitoringRules,
  listWorkspaceAlerts,
  toggleMonitoringRule,
} from './server/monitoring.ts';
import {
  exportPresentationPdf,
  exportPresentationPptx,
  generatePresentationDeck,
  generatePresentationFromReport,
  listPresentations,
  listPptTemplates,
  resolvePptTemplateId,
  type GeneratedPresentation,
} from './server/presentation.ts';
import {
  generateDocxExport,
  generatePdfExport,
  generateReportDocument,
  getSavedReportsHistory,
  regenerateSingleReportSection,
  removeSavedReport,
} from './server/report/report_service.ts';
import type { GeneratedReportDocument, ReportTemplateId } from './server/report/report_types.ts';
import { runRootCauseInvestigation } from './server/rootCause.ts';
import { runBusinessSimulation, type SimulationAssumptions } from './server/simulation.ts';
import {
  DemoTemplateError,
  MissingApiKeyError,
  attemptSqlSelfCorrection,
  buildFactualInsight,
  clearSqlCache,
  generateSqlForQuestion,
  getSqlCacheSize,
  inferChartConfig,
  isGeminiConfigured,
  type AnalystMode,
  type ConversationContext,
} from './server/sqlGenerator.ts';
import { SqlValidationError, validateAndSanitizeSql } from './server/sqlValidator.ts';
import {
  createWorkspace,
  deleteWorkspaceMemory,
  getAgentObservabilitySummary,
  isWorkspaceMemoryEnabled,
  listAuditEvents,
  listConversationMessages,
  listWorkspaceMemories,
  listWorkspaces,
  openCustomDatasetsDb,
  recordUserFeedback,
  resetWorkspaceMemories,
  resolveWorkspaceId,
  setWorkspaceMemoryEnabled,
  updateWorkspaceMemoryItem,
  upsertWorkspaceMemory,
  type WorkspaceMemoryItem,
} from './server/workspaceDb.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);

function resolveMode(raw?: unknown): AnalystMode {
  return raw === 'ai' ? 'ai' : 'demo';
}

function getWsId(req: Request): string {
  const headerWs = req.headers['x-workspace-id'];
  const queryWs = req.query.workspaceId;
  const bodyWs = (req.body as Record<string, unknown> | undefined)?.workspaceId;
  return resolveWorkspaceId(bodyWs ?? queryWs ?? headerWs);
}

// Lightweight per-client sliding-window rate limiter for AI/upload routes
const RATE_BUCKETS = new Map<string, number[]>();
function rateLimit(maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const key = `${req.ip || 'local'}::${req.path}`;
    const now = Date.now();
    const recent = (RATE_BUCKETS.get(key) ?? []).filter((t) => now - t < windowMs);
    if (recent.length >= maxRequests) {
      res.status(429).json({
        error: `Rate limit exceeded for ${req.path}. Wait a moment before retrying.`,
        code: 'RATE_LIMITED',
      });
      return;
    }
    recent.push(now);
    RATE_BUCKETS.set(key, recent);
    next();
  };
}

function logStructured(level: 'info' | 'warn' | 'error', event: string, meta?: Record<string, unknown>) {
  const entry = {
    ts: new Date().toISOString(),
    level,
    event,
    ...(meta ?? {}),
  };
  console.log(JSON.stringify(entry));
}

function getDbSummaries() {
  return Object.values(SAMPLE_DATABASES).map((info) => {
    const schema = inspectSchema(info.id);
    const totalRows = schema.reduce((sum, t) => sum + t.rowCount, 0);
    return {
      id: info.id,
      label: info.label,
      description: info.description,
      tableCount: schema.length,
      totalRows,
    };
  });
}

async function startServer() {
  ensureDatabasesReady();

  const app = express();
  app.use(express.json({ limit: '16mb' }));

  // Health & telemetry
  app.get('/api/health', (req: Request, res: Response) => {
    try {
      const dbId = resolveSampleDbId(typeof req.query.db === 'string' ? req.query.db : undefined);
      const workspaceId = getWsId(req);
      const activeSchema = inspectSchema(dbId);
      const customDatasets = listCustomDatasets(workspaceId);
      const unacknowledgedAlerts = listWorkspaceAlerts(workspaceId).filter((a) => !a.acknowledged).length;

      res.json({
        ok: true,
        connected: true,
        engine: 'SQLite',
        geminiConfigured: isGeminiConfigured(),
        activeDbId: dbId,
        activeWorkspaceId: workspaceId,
        workspaces: listWorkspaces(),
        customDatasets,
        unacknowledgedAlerts,
        databases: getDbSummaries(),
        activeSchema,
        telemetry: getTelemetrySummary(),
        cacheSize: getSqlCacheSize(),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Database health check failed.';
      res.status(500).json({ ok: false, connected: false, error: message });
    }
  });

  app.get('/api/schema', (req: Request, res: Response) => {
    try {
      const dbId = resolveSampleDbId(typeof req.query.db === 'string' ? req.query.db : undefined);
      const workspaceId = getWsId(req);
      const tableParam = typeof req.query.table === 'string' ? req.query.table : undefined;
      const tables = inspectSchema(dbId);
      const customDatasets = listCustomDatasets(workspaceId);
      const preview = tableParam ? previewTableRows(dbId, tableParam, 12) : undefined;
      res.json({
        dbId,
        label: SAMPLE_DATABASES[dbId].label,
        tables,
        customDatasets,
        totalRows: tables.reduce((sum, t) => sum + t.rowCount, 0),
        preview,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to inspect schema.';
      res.status(400).json({ error: message });
    }
  });

  app.get('/api/dashboard', (req: Request, res: Response) => {
    try {
      const dbId = resolveSampleDbId(typeof req.query.db === 'string' ? req.query.db : undefined);
      const metrics = getDashboardMetrics(dbId);
      const recentQueries = listQueryHistory(6);

      const topCategory = metrics.revenueByCategory[0];
      const topProduct = metrics.topProducts[0];
      const topRegion = metrics.revenueByRegion[0];
      const latestMonth = metrics.monthlyRevenue[metrics.monthlyRevenue.length - 1];

      const aiInsights = [
        topRegion
          ? `${topRegion.region} leads regional sales with $${topRegion.revenue.toLocaleString('en-US', { minimumFractionDigits: 2 })} across ${topRegion.orders} orders.`
          : '',
        topCategory
          ? `${topCategory.category} is the highest-grossing product category ($${topCategory.revenue.toLocaleString('en-US', { minimumFractionDigits: 2 })}, ${topCategory.units.toLocaleString('en-US')} units).`
          : '',
        topProduct
          ? `Top product: ${topProduct.product} generated $${topProduct.revenue.toLocaleString('en-US', { minimumFractionDigits: 2 })} (${topProduct.unitsSold} units sold).`
          : '',
        latestMonth
          ? `Most recent month (${latestMonth.month}) recorded $${latestMonth.revenue.toLocaleString('en-US', { minimumFractionDigits: 2 })} across ${latestMonth.orders} orders.`
          : '',
      ].filter(Boolean);

      res.json({
        ...metrics,
        recentQueries,
        aiInsights,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load dashboard metrics.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/generate-sql', rateLimit(45, 60_000), async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const question = typeof body.question === 'string' ? body.question : '';
    const dbId = resolveSampleDbId(typeof body.dbId === 'string' ? body.dbId : undefined);
    const workspaceId = getWsId(req);
    const mode = resolveMode(body.mode);
    const skipClarification = body.skipClarification === true;
    const rawCtx = body.conversationContext as Record<string, unknown> | undefined;
    const conversationContext: ConversationContext | null =
      rawCtx && typeof rawCtx.previousSql === 'string' && rawCtx.previousSql.trim()
        ? {
            previousQuestion: typeof rawCtx.previousQuestion === 'string' ? rawCtx.previousQuestion : '',
            previousSql: rawCtx.previousSql,
          }
        : null;

    const memoryNotes = isWorkspaceMemoryEnabled(workspaceId)
      ? listWorkspaceMemories(workspaceId)
          .filter((m) => m.enabled)
          .map((m) => `${m.memoryKey}: ${m.definition}`)
      : [];

    try {
      const result = await generateSqlForQuestion({
        question,
        dbId,
        mode,
        conversationContext,
        skipClarification,
        memoryNotes,
      });
      logStructured('info', 'sql_generated', { dbId, mode, cacheHit: result.cacheHit });
      res.json(result);
    } catch (err) {
      logStructured('warn', 'sql_generation_failed', {
        dbId,
        mode,
        error: err instanceof Error ? err.message : String(err),
      });
      if (err instanceof MissingApiKeyError) {
        res.status(err.statusCode).json({ error: err.message, code: err.code });
        return;
      }
      if (err instanceof DemoTemplateError) {
        res.status(err.statusCode).json({ error: err.message, code: err.code });
        return;
      }
      if (err instanceof SqlValidationError) {
        res.status(400).json({ error: err.message, code: 'SQL_VALIDATION_FAILED' });
        return;
      }

      const rawMessage = err instanceof Error ? err.message : 'SQL generation failed.';
      let cleanMessage = rawMessage;
      try {
        const parsed = JSON.parse(rawMessage) as { error?: { message?: string } };
        if (parsed?.error?.message) cleanMessage = parsed.error.message;
      } catch {
        // Keep rawMessage
      }

      if (/API_KEY_INVALID|PERMISSION_DENIED|401|403/i.test(rawMessage)) {
        res.status(403).json({
          error:
            'Gemini API key was rejected (403/400). Verify GEMINI_API_KEY in AI Studio Settings > Secrets, or switch to Demo Mode.',
          code: 'GEMINI_AUTH_ERROR',
        });
        return;
      }
      if (/RESOURCE_EXHAUSTED|429/i.test(rawMessage)) {
        res.status(429).json({
          error: 'Gemini quota exceeded (429). Try again shortly or switch to Demo Mode.',
          code: 'GEMINI_QUOTA_ERROR',
        });
        return;
      }
      if (/503|UNAVAILABLE|high demand/i.test(rawMessage)) {
        res.status(503).json({
          error: `Gemini is temporarily experiencing high demand: ${cleanMessage} You can retry shortly or switch to Demo Mode.`,
          code: 'GEMINI_UNAVAILABLE',
        });
        return;
      }
      res.status(400).json({ error: cleanMessage, code: 'GENERATION_ERROR' });
    }
  });

  app.post('/api/execute-sql', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const rawSql = typeof body.sql === 'string' ? body.sql : '';
    const question =
      typeof body.question === 'string' && body.question.trim()
        ? body.question.trim().slice(0, 1000)
        : 'Custom SQL query';
    const dbId = resolveSampleDbId(typeof body.dbId === 'string' ? body.dbId : undefined);
    const workspaceId = getWsId(req);
    const mode = resolveMode(body.mode);
    const allowSelfCorrection = body.allowSelfCorrection === true && mode === 'ai';
    const incomingTrace = Array.isArray(body.correctionTrace)
      ? body.correctionTrace.filter((x): x is string => typeof x === 'string')
      : [];

    const customDatasets = listCustomDatasets(workspaceId);
    const extraAllowedTables = customDatasets.map((d) => d.tableName);

    const startNs = performance.now();
    const trace = [...incomingTrace];
    let currentSql = rawSql;

    const runValidatedOnce = (sqlText: string) => {
      const validated = validateAndSanitizeSql(sqlText, { extraAllowedTables });
      const usesCustomTable = validated.tablesUsed.some((t) => extraAllowedTables.includes(t));
      const db = usesCustomTable ? openCustomDatasetsDb(true) : openReadOnlyDb(dbId);
      try {
        const stmt = db.prepare(validated.safeSql);
        const rows = stmt.all() as Array<Record<string, unknown>>;
        const columns =
          rows.length > 0
            ? Object.keys(rows[0]!)
            : (stmt.columns?.() ?? []).map((c) => c.name);
        return { validated, rows, columns, usesCustomTable };
      } finally {
        db.close();
      }
    };

    try {
      let executionResult: ReturnType<typeof runValidatedOnce> | null = null;
      let lastErr: unknown;

      const maxAttempts = allowSelfCorrection ? 3 : 1;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
          executionResult = runValidatedOnce(currentSql);
          if (attempt > 1) {
            trace.push('Corrected query -> Execution successful');
          } else if (trace.length > 0) {
            trace.push('Execution successful');
          }
          break;
        } catch (err) {
          lastErr = err;
          const errMsg = err instanceof Error ? err.message : String(err);
          trace.push(`Execution failed (attempt ${attempt}): ${errMsg}`);
          if (!allowSelfCorrection || attempt === maxAttempts || err instanceof SqlValidationError) {
            throw err;
          }
          const fixed = await attemptSqlSelfCorrection({
            question,
            failedSql: currentSql,
            errorMessage: errMsg,
            dbId,
          });
          if (!fixed) throw err;
          currentSql = fixed.sql;
          trace.push('AI generated corrected SQL');
        }
      }

      if (!executionResult) throw lastErr;

      const { validated, rows, columns, usesCustomTable } = executionResult;
      const elapsedMs = Math.round((performance.now() - startNs) * 100) / 100;
      const chartConfig = inferChartConfig(columns, rows);
      const insight = buildFactualInsight(question, columns, rows);
      const structuredInsights = buildStructuredInsights(question, columns, rows, chartConfig);
      const optimization = usesCustomTable
        ? {
            planSteps: [{ id: 0, parent: 0, detail: 'SCAN materialized custom joined dataset' }],
            recommendations: [],
            usesFullScan: true,
            usesTempBtree: false,
          }
        : analyzeQueryPlan(dbId, validated.safeSql);

      const historyId = recordQueryHistory({
        question,
        sqlQuery: validated.safeSql,
        status: 'success',
        rowCount: rows.length,
        executionMs: elapsedMs,
        mode,
        dbId,
      });

      recordTelemetryEvent({
        eventType: 'sql_exec',
        latencyMs: elapsedMs,
        success: true,
      });

      res.json({
        historyId,
        safeSql: validated.safeSql,
        tablesUsed: validated.tablesUsed,
        columns,
        rows,
        rowCount: rows.length,
        elapsedMs,
        chartConfig,
        insight,
        structuredInsights,
        optimization,
        correctionTrace: trace,
      });
    } catch (err) {
      const elapsedMs = Math.round((performance.now() - startNs) * 100) / 100;
      const message = err instanceof Error ? err.message : 'Query execution failed.';

      if (rawSql.trim()) {
        recordQueryHistory({
          question,
          sqlQuery: rawSql.trim().slice(0, 4000),
          status: 'error',
          rowCount: 0,
          executionMs: elapsedMs,
          mode,
          errorMessage: message,
          dbId,
        });
      }
      recordTelemetryEvent({
        eventType: 'sql_exec',
        latencyMs: elapsedMs,
        success: false,
      });

      const code = err instanceof SqlValidationError ? 'SQL_VALIDATION_FAILED' : 'SQL_EXECUTION_ERROR';
      res.status(400).json({ error: message, code, correctionTrace: trace });
    }
  });

  // Query History
  app.get('/api/history', (req: Request, res: Response) => {
    try {
      const rawLimit = Number(req.query.limit ?? 100);
      const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 300) : 100;
      const items = listQueryHistory(limit);
      res.json({ items });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load query history.';
      res.status(500).json({ error: message });
    }
  });

  app.delete('/api/history/:id', (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid history item ID.' });
      return;
    }
    try {
      deleteHistoryItem(id);
      res.json({ ok: true });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to delete history item.';
      res.status(500).json({ error: message });
    }
  });

  // Saved Queries
  app.get('/api/saved-queries', (_req: Request, res: Response) => {
    try {
      res.json({ items: listSavedQueries() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to list saved queries.' });
    }
  });

  app.post('/api/saved-queries', (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    const question = typeof body.question === 'string' ? body.question.trim() : '';
    const sqlQuery = typeof body.sqlQuery === 'string' ? body.sqlQuery.trim() : '';
    const dbId = resolveSampleDbId(typeof body.dbId === 'string' ? body.dbId : undefined);
    if (!title || !sqlQuery) {
      res.status(400).json({ error: 'Both title and SQL query are required to save.' });
      return;
    }
    try {
      const validated = validateAndSanitizeSql(sqlQuery);
      const item = saveQueryRecord({
        title: title.slice(0, 140),
        question: question || title,
        sqlQuery: validated.safeSql,
        dbId,
      });
      res.json({ item });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not save query.' });
    }
  });

  app.delete('/api/saved-queries/:id', (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid saved query ID.' });
      return;
    }
    deleteSavedQuery(id);
    res.json({ ok: true });
  });

  // Statistical Anomaly Detection & Forecasting
  app.get('/api/insights/anomalies', (req: Request, res: Response) => {
    try {
      const dbId = resolveSampleDbId(typeof req.query.db === 'string' ? req.query.db : undefined);
      const metric = req.query.metric === 'orders' ? 'orders' : 'revenue';
      res.json(detectAnomalies(dbId, metric));
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Anomaly detection failed.' });
    }
  });

  app.get('/api/insights/forecast', (req: Request, res: Response) => {
    try {
      const dbId = resolveSampleDbId(typeof req.query.db === 'string' ? req.query.db : undefined);
      const metric =
        req.query.metric === 'orders'
          ? 'orders'
          : req.query.metric === 'units'
            ? 'units'
            : 'revenue';
      const method = req.query.method === 'moving_average' ? 'moving_average' : 'exponential_smoothing';
      const horizon = Number(req.query.horizon ?? 3);
      res.json({
        ...generateForecast(dbId, metric, method, horizon),
        accuracyEvaluation: evaluateForecastAccuracy(dbId, metric, method),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Forecast generation failed.' });
    }
  });

  // Query Evaluation Benchmark Suite
  app.get('/api/evaluation/dataset', (_req: Request, res: Response) => {
    res.json({
      total: BENCHMARK_DATASET.length,
      preview: BENCHMARK_DATASET.slice(0, 20),
    });
  });

  app.post('/api/evaluation/run', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const dbId = resolveSampleDbId(typeof body.dbId === 'string' ? body.dbId : undefined);
    const mode = resolveMode(body.mode);
    const sampleLimit = typeof body.sampleLimit === 'number' ? body.sampleLimit : undefined;

    if (mode === 'ai' && !isGeminiConfigured()) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is not configured. Configure it in Settings > Secrets to evaluate AI Mode, or run the full 100-question Demo benchmark.',
        code: 'MISSING_API_KEY',
      });
      return;
    }

    try {
      const report = await runBenchmarkEvaluation({ dbId, mode, sampleLimit });
      res.json(report);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Benchmark evaluation failed.' });
    }
  });

  // ------------------------------------------------------------------
  // NEW AGENTIC PLATFORM ROUTES
  // ------------------------------------------------------------------

  // 1. Workspaces & Isolation
  app.get('/api/workspaces', (_req: Request, res: Response) => {
    res.json({ items: listWorkspaces() });
  });

  app.post('/api/workspaces', (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name) {
      res.status(400).json({ error: 'Workspace name is required.' });
      return;
    }
    const ws = createWorkspace({
      name,
      description: typeof body.description === 'string' ? body.description : '',
      ownerEmail: typeof body.ownerEmail === 'string' ? body.ownerEmail : undefined,
    });
    res.json({ workspace: ws });
  });

  app.patch('/api/workspaces/:id/memory-toggle', (req: Request, res: Response) => {
    const enabled = Boolean((req.body as Record<string, unknown> | undefined)?.enabled);
    setWorkspaceMemoryEnabled(req.params.id, enabled);
    res.json({ ok: true, enabled });
  });

  // 2. Central AI Orchestrator (JSON + SSE Streaming)
  app.get('/api/agents/contracts', (_req: Request, res: Response) => {
    res.json({ agents: Object.values(AGENT_CONTRACTS) });
  });

  app.post('/api/orchestrator/run', rateLimit(40, 60_000), async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const message = typeof body.message === 'string' ? body.message.trim() : '';
    if (!message) {
      res.status(400).json({ error: 'Prompt message is required.' });
      return;
    }
    const workspaceId = getWsId(req);
    const dbId = resolveSampleDbId(typeof body.dbId === 'string' ? body.dbId : undefined);
    const mode = resolveMode(body.mode);
    const conversationId =
      typeof body.conversationId === 'string' && body.conversationId.trim()
        ? body.conversationId.trim()
        : `conv-${workspaceId}`;
    const rawCtx = body.conversationContext as Record<string, unknown> | undefined;
    const conversationContext: ConversationContext | null =
      rawCtx && typeof rawCtx.previousSql === 'string' && rawCtx.previousSql.trim()
        ? {
            previousQuestion: typeof rawCtx.previousQuestion === 'string' ? rawCtx.previousQuestion : '',
            previousSql: rawCtx.previousSql,
          }
        : null;

    try {
      const result = await runOrchestratorWorkflow({
        workspaceId,
        dbId,
        conversationId,
        message,
        mode,
        conversationContext,
        skipClarification: body.skipClarification === true,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Orchestrator failed.' });
    }
  });

  app.get('/api/orchestrator/stream', rateLimit(40, 60_000), async (req: Request, res: Response) => {
    const message = typeof req.query.message === 'string' ? req.query.message.trim() : '';
    if (!message) {
      res.status(400).json({ error: 'Query parameter "message" is required.' });
      return;
    }
    const workspaceId = getWsId(req);
    const dbId = resolveSampleDbId(typeof req.query.dbId === 'string' ? req.query.dbId : undefined);
    const mode = resolveMode(req.query.mode);
    const conversationId =
      typeof req.query.conversationId === 'string' && req.query.conversationId.trim()
        ? req.query.conversationId.trim()
        : `conv-${workspaceId}`;

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');

    const sendEvent = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      const result = await runOrchestratorWorkflow({
        workspaceId,
        dbId,
        conversationId,
        message,
        mode,
        skipClarification: req.query.skipClarification === 'true',
        onProgress: (step) => sendEvent('step', step),
      });
      sendEvent('result', result);
      res.end();
    } catch (err) {
      sendEvent('error', { error: err instanceof Error ? err.message : 'Stream failed.' });
      res.end();
    }
  });

  app.get('/api/conversations/:id/messages', (req: Request, res: Response) => {
    const workspaceId = getWsId(req);
    res.json({ items: listConversationMessages(workspaceId, req.params.id) });
  });

  // 3. Autonomous AI Data Analyst (Start / Pause / Resume / Cancel / Stream)
  app.post('/api/autonomous/start', rateLimit(20, 60_000), (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const objective = typeof body.objective === 'string' ? body.objective.trim() : '';
    if (!objective) {
      res.status(400).json({ error: 'Business objective is required.' });
      return;
    }
    const workspaceId = getWsId(req);
    const dbId = resolveSampleDbId(typeof body.dbId === 'string' ? body.dbId : undefined);
    const mode = resolveMode(body.mode);
    const state = startAutonomousInvestigation({ workspaceId, dbId, objective, mode });
    res.json({ state });
  });

  app.get('/api/autonomous/:runId/status', (req: Request, res: Response) => {
    const state = getAutonomousInvestigation(req.params.runId);
    if (!state) {
      res.status(404).json({ error: 'Investigation run not found.' });
      return;
    }
    res.json({ state });
  });

  app.get('/api/autonomous/:runId/stream', (req: Request, res: Response) => {
    const state = getAutonomousInvestigation(req.params.runId);
    if (!state) {
      res.status(404).json({ error: 'Investigation run not found.' });
      return;
    }
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.write(`event: state\ndata: ${JSON.stringify(state)}\n\n`);

    const unsub = subscribeAutonomousInvestigation(req.params.runId, (nextState) => {
      res.write(`event: state\ndata: ${JSON.stringify(nextState)}\n\n`);
      if (nextState.status === 'completed' || nextState.status === 'cancelled' || nextState.status === 'failed') {
        unsub();
        res.end();
      }
    });
    req.on('close', unsub);
  });

  app.post('/api/autonomous/:runId/control', (req: Request, res: Response) => {
    const action = (req.body as Record<string, unknown> | undefined)?.action;
    if (action !== 'pause' && action !== 'resume' && action !== 'cancel') {
      res.status(400).json({ error: 'Action must be pause, resume, or cancel.' });
      return;
    }
    const updated = controlAutonomousInvestigation(req.params.runId, action);
    if (!updated) {
      res.status(404).json({ error: 'Investigation run not found.' });
      return;
    }
    res.json({ state: updated });
  });

  // 4. Prompt-to-Dashboard Studio
  app.get('/api/dashboards', (req: Request, res: Response) => {
    const workspaceId = getWsId(req);
    res.json({ items: listStudioDashboards(workspaceId) });
  });

  app.post('/api/dashboards/generate', rateLimit(25, 60_000), async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : 'Executive sales overview';
    const workspaceId = getWsId(req);
    const dbId = resolveSampleDbId(typeof body.dbId === 'string' ? body.dbId : undefined);
    const filters = (body.filters as StudioDashboard['filters'] | undefined) ?? {};
    try {
      const dashboard = await generateDashboardFromPrompt({
        workspaceId,
        dbId,
        prompt,
        filters,
        useAi: body.mode === 'ai',
      });
      res.json({ dashboard });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Dashboard generation failed.' });
    }
  });

  app.post('/api/dashboards/refresh', (req: Request, res: Response) => {
    const dashboard = (req.body as { dashboard?: StudioDashboard } | undefined)?.dashboard;
    if (!dashboard) {
      res.status(400).json({ error: 'Dashboard payload is required.' });
      return;
    }
    res.json({ dashboard: refreshDashboardWidgets(dashboard) });
  });

  app.post('/api/dashboards/save', (req: Request, res: Response) => {
    const workspaceId = getWsId(req);
    const dashboard = (req.body as { dashboard?: StudioDashboard } | undefined)?.dashboard;
    if (!dashboard) {
      res.status(400).json({ error: 'Dashboard payload is required.' });
      return;
    }
    const saved = saveStudioDashboard({ ...dashboard, workspaceId });
    res.json({ dashboard: saved });
  });

  app.delete('/api/dashboards/:id', (req: Request, res: Response) => {
    const workspaceId = getWsId(req);
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid dashboard ID.' });
      return;
    }
    deleteStudioDashboard(workspaceId, id);
    res.json({ ok: true });
  });

  // 5. Chat with Charts
  app.post('/api/charts/chat', rateLimit(40, 60_000), async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const question = typeof body.question === 'string' ? body.question.trim() : '';
    if (!question) {
      res.status(400).json({ error: 'Chart question is required.' });
      return;
    }
    try {
      const response = await handleChartConversation({
        dbId: resolveSampleDbId(typeof body.dbId === 'string' ? body.dbId : undefined),
        question,
        chartTitle: typeof body.chartTitle === 'string' ? body.chartTitle : 'Analytics Chart',
        chartType: typeof body.chartType === 'string' ? body.chartType : 'bar',
        sql: typeof body.sql === 'string' ? body.sql : '',
        selectedLabel: typeof body.selectedLabel === 'string' ? body.selectedLabel : undefined,
        selectedValue: typeof body.selectedValue === 'number' ? body.selectedValue : undefined,
        rows: Array.isArray(body.rows) ? (body.rows as Array<Record<string, unknown>>) : [],
      });
      res.json(response);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Chart conversation failed.' });
    }
  });

  // 6. Root Cause Investigation Engine
  app.post('/api/root-cause', rateLimit(30, 60_000), async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const question =
      typeof body.question === 'string' && body.question.trim()
        ? body.question.trim()
        : 'Why did revenue change in the latest period?';
    const dbId = resolveSampleDbId(typeof body.dbId === 'string' ? body.dbId : undefined);
    try {
      const report = await runRootCauseInvestigation({
        dbId,
        question,
        targetMonth: typeof body.targetMonth === 'string' ? body.targetMonth : undefined,
        useAi: body.mode === 'ai',
      });
      res.json({ report });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Root cause investigation failed.' });
    }
  });

  // 7. Business Simulation & What-If
  app.post('/api/simulate', (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const dbId = resolveSampleDbId(typeof body.dbId === 'string' ? body.dbId : undefined);
    const prompt = typeof body.prompt === 'string' ? body.prompt : undefined;
    const assumptions = (body.assumptions as Partial<SimulationAssumptions> | undefined) ?? undefined;
    try {
      const result = runBusinessSimulation({ dbId, prompt, assumptions });
      res.json({ result });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Simulation failed.' });
    }
  });

  // 8. Data Quality Agent
  app.get('/api/data-quality/audit', (req: Request, res: Response) => {
    const dbId = resolveSampleDbId(typeof req.query.db === 'string' ? req.query.db : undefined);
    res.json({ report: runDataQualityAudit(dbId) });
  });

  app.post('/api/data-quality/preview', (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const dbId = resolveSampleDbId(typeof body.dbId === 'string' ? body.dbId : undefined);
    const previewSql = typeof body.previewSql === 'string' ? body.previewSql : '';
    try {
      res.json(previewQualityTransformation(dbId, previewSql));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Preview failed.' });
    }
  });

  app.post('/api/data-quality/approve', (req: Request, res: Response) => {
    const workspaceId = getWsId(req);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const issueId = typeof body.issueId === 'string' ? body.issueId : '';
    const actionNote = typeof body.actionNote === 'string' ? body.actionNote : 'Approved via Data Quality Console';
    if (!issueId) {
      res.status(400).json({ error: 'issueId is required.' });
      return;
    }
    res.json(approveQualityAction({ workspaceId, issueId, actionNote }));
  });

  // 9. Document Intelligence, Image Intelligence & Multi-CSV Joining
  app.get('/api/documents', (req: Request, res: Response) => {
    const workspaceId = getWsId(req);
    res.json({ items: listWorkspaceDocuments(workspaceId) });
  });

  app.post('/api/documents/upload', rateLimit(20, 60_000), async (req: Request, res: Response) => {
    const workspaceId = getWsId(req);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const filename = typeof body.filename === 'string' ? body.filename : '';
    const base64Content = typeof body.base64Content === 'string' ? body.base64Content : '';
    if (!filename || !base64Content) {
      res.status(400).json({ error: 'filename and base64Content are required.' });
      return;
    }
    try {
      const result = await ingestUploadedDocument({
        workspaceId,
        filename,
        base64Content,
        mimeType: typeof body.mimeType === 'string' ? body.mimeType : undefined,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Document ingestion failed.' });
    }
  });

  app.delete('/api/documents/:id', (req: Request, res: Response) => {
    const workspaceId = getWsId(req);
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid document ID.' });
      return;
    }
    deleteWorkspaceDocument(workspaceId, id);
    res.json({ ok: true });
  });

  app.post('/api/documents/query', rateLimit(30, 60_000), async (req: Request, res: Response) => {
    const workspaceId = getWsId(req);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const question = typeof body.question === 'string' ? body.question.trim() : '';
    if (!question) {
      res.status(400).json({ error: 'Question is required.' });
      return;
    }
    const documentIds = Array.isArray(body.documentIds)
      ? body.documentIds.filter((x): x is number => typeof x === 'number' && Number.isInteger(x))
      : undefined;
    try {
      const result = await queryWorkspaceDocuments({ workspaceId, question, documentIds });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Document search failed.' });
    }
  });

  app.post('/api/documents/analyze-image', rateLimit(15, 60_000), async (req: Request, res: Response) => {
    const workspaceId = getWsId(req);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const filename = typeof body.filename === 'string' ? body.filename : 'chart.png';
    const base64Content = typeof body.base64Content === 'string' ? body.base64Content : '';
    const mimeType = typeof body.mimeType === 'string' ? body.mimeType : 'image/png';
    const question =
      typeof body.question === 'string' && body.question.trim()
        ? body.question.trim()
        : 'Explain trends, extract key figures, and compare with database performance.';
    const dbId = resolveSampleDbId(typeof body.dbId === 'string' ? body.dbId : undefined);
    if (!base64Content) {
      res.status(400).json({ error: 'Image content is required.' });
      return;
    }
    try {
      const metrics = getDashboardMetrics(dbId);
      const dbSummaryContext = `${metrics.dbLabel}: Total Revenue $${metrics.kpis.totalRevenue.toLocaleString('en-US')}, Orders ${metrics.kpis.totalOrders}, Customers ${metrics.kpis.totalCustomers}, AOV $${metrics.kpis.averageOrderValue}`;
      const result = await analyzeImageComparison({
        workspaceId,
        filename,
        base64Content,
        mimeType,
        question,
        dbSummaryContext,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Image analysis failed.' });
    }
  });

  app.get('/api/datasets', (req: Request, res: Response) => {
    const workspaceId = getWsId(req);
    res.json({ items: listCustomDatasets(workspaceId) });
  });

  app.post('/api/datasets/infer-join', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const datasets = Array.isArray(body.datasets)
      ? (body.datasets as Array<{ name: string; csvOrRows: string | Array<Record<string, string | number | null>> }>)
      : [];
    try {
      const inferred = await inferDatasetJoinKeys({ datasets });
      res.json(inferred);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Join inference failed.' });
    }
  });

  app.post('/api/datasets/confirm-join', (req: Request, res: Response) => {
    const workspaceId = getWsId(req);
    const body = (req.body ?? {}) as Record<string, unknown>;
    try {
      const created = materializeConfirmedJoinDataset({
        workspaceId,
        displayName: typeof body.displayName === 'string' ? body.displayName : 'Joined Dataset',
        leftTable: body.leftTable as ParsedTabularSheet,
        rightTable: body.rightTable as ParsedTabularSheet,
        leftColumn: typeof body.leftColumn === 'string' ? body.leftColumn : '',
        rightColumn: typeof body.rightColumn === 'string' ? body.rightColumn : '',
        confirmedByUser: body.confirmedByUser === true,
      });
      res.json({ dataset: created });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Join materialization failed.' });
    }
  });

  // 10. Workspace AI Memory
  app.get('/api/memories', (req: Request, res: Response) => {
    const workspaceId = getWsId(req);
    res.json({
      workspaceId,
      memoryEnabled: isWorkspaceMemoryEnabled(workspaceId),
      items: listWorkspaceMemories(workspaceId),
    });
  });

  app.post('/api/memories', (req: Request, res: Response) => {
    const workspaceId = getWsId(req);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const memoryKey = typeof body.memoryKey === 'string' ? body.memoryKey.trim() : '';
    const definition = typeof body.definition === 'string' ? body.definition.trim() : '';
    const category = (
      ['metric', 'terminology', 'preference', 'schema_note', 'convention'].includes(String(body.category))
        ? String(body.category)
        : 'metric'
    ) as WorkspaceMemoryItem['category'];
    if (!memoryKey || !definition) {
      res.status(400).json({ error: 'memoryKey and definition are required.' });
      return;
    }
    const item = upsertWorkspaceMemory({ workspaceId, category, memoryKey, definition });
    res.json({ item });
  });

  app.patch('/api/memories/:id', (req: Request, res: Response) => {
    const workspaceId = getWsId(req);
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid memory ID.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    updateWorkspaceMemoryItem(id, workspaceId, {
      memoryKey: typeof body.memoryKey === 'string' ? body.memoryKey : undefined,
      definition: typeof body.definition === 'string' ? body.definition : undefined,
      enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
      category: typeof body.category === 'string' ? (body.category as WorkspaceMemoryItem['category']) : undefined,
    });
    res.json({ ok: true });
  });

  app.delete('/api/memories/:id', (req: Request, res: Response) => {
    const workspaceId = getWsId(req);
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid memory ID.' });
      return;
    }
    deleteWorkspaceMemory(id, workspaceId);
    res.json({ ok: true });
  });

  app.post('/api/memories/reset', (req: Request, res: Response) => {
    const workspaceId = getWsId(req);
    resetWorkspaceMemories(workspaceId);
    res.json({ ok: true });
  });

  // 11. Proactive Business Monitoring & Alerts
  app.get('/api/monitoring/rules', (req: Request, res: Response) => {
    const workspaceId = getWsId(req);
    res.json({ items: listMonitoringRules(workspaceId) });
  });

  app.post('/api/monitoring/rules', (req: Request, res: Response) => {
    const workspaceId = getWsId(req);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name) {
      res.status(400).json({ error: 'Rule name is required.' });
      return;
    }
    const rule = createMonitoringRule({
      workspaceId,
      name,
      metric: (['revenue', 'orders', 'aov', 'cancelled_rate'].includes(String(body.metric))
        ? body.metric
        : 'revenue') as 'revenue' | 'orders' | 'aov' | 'cancelled_rate',
      dimension: (['overall', 'region', 'category'].includes(String(body.dimension))
        ? body.dimension
        : 'overall') as 'overall' | 'region' | 'category',
      dimensionValue: typeof body.dimensionValue === 'string' ? body.dimensionValue : '',
      operator: (['drop_pct_gt', 'below_target', 'above_target', 'zscore_anomaly'].includes(String(body.operator))
        ? body.operator
        : 'drop_pct_gt') as 'drop_pct_gt' | 'below_target' | 'above_target' | 'zscore_anomaly',
      threshold: Number(body.threshold ?? 15),
      lookbackDays: Number(body.lookbackDays ?? 30),
      notifyChannel: typeof body.notifyChannel === 'string' ? body.notifyChannel : 'In-App Alert',
    });
    res.json({ rule });
  });

  app.patch('/api/monitoring/rules/:id', (req: Request, res: Response) => {
    const workspaceId = getWsId(req);
    const id = Number(req.params.id);
    const enabled = Boolean((req.body as Record<string, unknown> | undefined)?.enabled);
    toggleMonitoringRule(workspaceId, id, enabled);
    res.json({ ok: true });
  });

  app.delete('/api/monitoring/rules/:id', (req: Request, res: Response) => {
    const workspaceId = getWsId(req);
    const id = Number(req.params.id);
    deleteMonitoringRule(workspaceId, id);
    res.json({ ok: true });
  });

  app.get('/api/monitoring/alerts', (req: Request, res: Response) => {
    const workspaceId = getWsId(req);
    res.json({ items: listWorkspaceAlerts(workspaceId) });
  });

  app.post('/api/monitoring/evaluate', (req: Request, res: Response) => {
    const workspaceId = getWsId(req);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const dbId = resolveSampleDbId(typeof body.dbId === 'string' ? body.dbId : undefined);
    const newAlerts = evaluateMonitoringRules(workspaceId, dbId);
    res.json({ newAlerts, allAlerts: listWorkspaceAlerts(workspaceId) });
  });

  app.post('/api/monitoring/alerts/:id/ack', (req: Request, res: Response) => {
    const workspaceId = getWsId(req);
    acknowledgeAlert(workspaceId, Number(req.params.id));
    res.json({ ok: true });
  });

  // 12. Natural-Language Automation Builder
  app.get('/api/automations', (req: Request, res: Response) => {
    const workspaceId = getWsId(req);
    res.json({
      items: listAutomations(workspaceId),
      logs: listWorkflowLogs(workspaceId),
    });
  });

  app.post('/api/automations/parse', rateLimit(20, 60_000), async (req: Request, res: Response) => {
    const prompt = typeof (req.body as Record<string, unknown> | undefined)?.prompt === 'string'
      ? String((req.body as Record<string, unknown>).prompt).trim()
      : '';
    if (!prompt) {
      res.status(400).json({ error: 'Workflow instruction prompt is required.' });
      return;
    }
    const parsed = await parseNaturalLanguageWorkflow(prompt);
    res.json({ parsed });
  });

  app.post('/api/automations/draft', (req: Request, res: Response) => {
    const workspaceId = getWsId(req);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const name = typeof body.name === 'string' ? body.name.trim() : 'Scheduled Analytics Workflow';
    const workflow = saveAutomationDraft({
      workspaceId,
      name,
      naturalLanguagePrompt: typeof body.naturalLanguagePrompt === 'string' ? body.naturalLanguagePrompt : name,
      scheduleCron: typeof body.scheduleCron === 'string' ? body.scheduleCron : '0 9 * * 1',
      scheduleLabel: typeof body.scheduleLabel === 'string' ? body.scheduleLabel : 'Every Monday at 09:00 UTC',
      steps: Array.isArray(body.steps) ? (body.steps as Array<{ order: number; action: string; tool: string; description: string }>) : [],
      recipientEmail: typeof body.recipientEmail === 'string' ? body.recipientEmail : '',
    });
    res.json({ workflow });
  });

  app.post('/api/automations/:id/approve', (req: Request, res: Response) => {
    const workspaceId = getWsId(req);
    const id = Number(req.params.id);
    const body = (req.body ?? {}) as Record<string, unknown>;
    try {
      approveAndActivateAutomation({
        workspaceId,
        id,
        recipientEmail: typeof body.recipientEmail === 'string' ? body.recipientEmail : undefined,
        recipientConfirmed: body.recipientConfirmed === true,
        scheduleCron: typeof body.scheduleCron === 'string' ? body.scheduleCron : undefined,
        scheduleLabel: typeof body.scheduleLabel === 'string' ? body.scheduleLabel : undefined,
      });
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Approval failed.' });
    }
  });

  app.patch('/api/automations/:id/status', (req: Request, res: Response) => {
    const workspaceId = getWsId(req);
    const id = Number(req.params.id);
    const status = (req.body as Record<string, unknown> | undefined)?.status === 'active' ? 'active' : 'paused';
    try {
      setAutomationStatus(workspaceId, id, status);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Status update failed.' });
    }
  });

  app.post('/api/automations/:id/run', (req: Request, res: Response) => {
    const workspaceId = getWsId(req);
    const id = Number(req.params.id);
    const dbId = resolveSampleDbId(typeof (req.body as Record<string, unknown> | undefined)?.dbId === 'string'
      ? String((req.body as Record<string, unknown>).dbId)
      : undefined);
    try {
      const log = executeAutomationNow(workspaceId, id, dbId);
      res.json({ log });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Execution failed.' });
    }
  });

  app.delete('/api/automations/:id', (req: Request, res: Response) => {
    const workspaceId = getWsId(req);
    deleteAutomation(workspaceId, Number(req.params.id));
    res.json({ ok: true });
  });

  // 13. AI Presentation Studio (PPTX & PDF export)
  app.get('/api/presentations/templates', (_req: Request, res: Response) => {
    res.json({ templates: listPptTemplates() });
  });

  app.get('/api/presentations', (req: Request, res: Response) => {
    const workspaceId = getWsId(req);
    res.json({ items: listPresentations(workspaceId) });
  });

  app.post('/api/presentations/generate', rateLimit(15, 60_000), async (req: Request, res: Response) => {
    const workspaceId = getWsId(req);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const dbId = resolveSampleDbId(typeof body.dbId === 'string' ? body.dbId : undefined);
    const prompt = typeof body.prompt === 'string' ? body.prompt : 'Q4 Executive Performance Review';
    const authorName = typeof body.authorName === 'string' ? body.authorName : 'Analytics Lead';
    const templateId = resolvePptTemplateId(typeof body.templateId === 'string' ? body.templateId : undefined);
    try {
      const deck = await generatePresentationDeck({
        workspaceId,
        dbId,
        prompt,
        authorName,
        useAi: body.mode === 'ai',
        templateId,
      });
      res.json({ deck });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Presentation generation failed.' });
    }
  });

  app.post('/api/presentations/export/pdf', async (req: Request, res: Response) => {
    const deck = (req.body as { deck?: GeneratedPresentation } | undefined)?.deck;
    if (!deck || !Array.isArray(deck.slides)) {
      res.status(400).json({ error: 'Presentation deck payload is required.' });
      return;
    }
    try {
      const pdfBuf = await exportPresentationPdf(deck);
      const safeName = (deck.title || 'querypilot_deck').replace(/[^a-z0-9_-]+/gi, '_').slice(0, 60);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}.pdf"`);
      res.send(pdfBuf);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Presentation PDF export failed.' });
    }
  });

  app.post('/api/presentations/export/pptx', async (req: Request, res: Response) => {
    const deck = (req.body as { deck?: GeneratedPresentation } | undefined)?.deck;
    if (!deck || !Array.isArray(deck.slides)) {
      res.status(400).json({ error: 'Presentation deck payload is required.' });
      return;
    }
    try {
      const pptxBuf = await exportPresentationPptx(deck);
      const safeName = (deck.title || 'querypilot_deck').replace(/[^a-z0-9_-]+/gi, '_').slice(0, 60);
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      );
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}.pptx"`);
      res.send(pptxBuf);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Presentation PPTX export failed.' });
    }
  });

  // 14. Observability, Forecast Accuracy, Feedback & Audit Log
  app.get('/api/observability', (req: Request, res: Response) => {
    const workspaceId = getWsId(req);
    const dbId = resolveSampleDbId(typeof req.query.db === 'string' ? req.query.db : undefined);
    res.json({
      observability: getAgentObservabilitySummary(workspaceId),
      forecastAccuracy: {
        revenueExp: evaluateForecastAccuracy(dbId, 'revenue', 'exponential_smoothing'),
        revenueMa: evaluateForecastAccuracy(dbId, 'revenue', 'moving_average'),
        ordersExp: evaluateForecastAccuracy(dbId, 'orders', 'exponential_smoothing'),
      },
      auditEvents: listAuditEvents(workspaceId, 40),
    });
  });

  app.post('/api/feedback', (req: Request, res: Response) => {
    const workspaceId = getWsId(req);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const rating = Number(body.rating ?? 5);
    const id = recordUserFeedback({
      workspaceId,
      runId: typeof body.runId === 'string' ? body.runId : null,
      rating,
      comment: typeof body.comment === 'string' ? body.comment : '',
      correctionText: typeof body.correctionText === 'string' ? body.correctionText : '',
    });
    res.json({ ok: true, id });
  });

  app.get('/api/audit', (req: Request, res: Response) => {
    const workspaceId = getWsId(req);
    res.json({ items: listAuditEvents(workspaceId, 100) });
  });

  // Professional Report Generation & Export
  app.post('/api/reports/generate', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const queryIds = Array.isArray(body.queryIds)
      ? body.queryIds.filter((id): id is number => typeof id === 'number' && Number.isInteger(id))
      : [];

    if (queryIds.length === 0) {
      res.status(400).json({ error: 'Select at least one successfully executed query to generate a report.' });
      return;
    }

    try {
      const rawTpl = typeof body.templateId === 'string' ? body.templateId : undefined;
      const templateId: ReportTemplateId =
        rawTpl === 'boardroom_slate' || rawTpl === 'editorial_serif' ? rawTpl : 'executive_navy';
      const report = await generateReportDocument({
        title: typeof body.title === 'string' ? body.title : 'Sales Analytics & Revenue Report',
        projectName: typeof body.projectName === 'string' ? body.projectName : 'QueryCart AI Analytics Session',
        authorName: typeof body.authorName === 'string' ? body.authorName : 'Analytics Lead',
        organizationName: typeof body.organizationName === 'string' ? body.organizationName : 'QueryCart Workspace',
        description: typeof body.description === 'string' ? body.description : '',
        includeSqlAppendix: body.includeSqlAppendix !== false,
        includeCharts: body.includeCharts !== false,
        includeDetailedTables: body.includeDetailedTables !== false,
        dbId: resolveSampleDbId(typeof body.dbId === 'string' ? body.dbId : undefined),
        queryIds,
        useAiNarrative: body.useAiNarrative === true,
        templateId,
      });
      res.json({ report });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Report generation failed.' });
    }
  });

  app.post('/api/reports/regenerate-section', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as {
      report?: GeneratedReportDocument;
      sectionKey?: 'executiveSummary' | 'introduction' | 'conclusion' | 'recommendations';
      useAiNarrative?: boolean;
    };
    if (!body.report || !body.sectionKey) {
      res.status(400).json({ error: 'Report payload and sectionKey are required.' });
      return;
    }
    try {
      const updated = await regenerateSingleReportSection({
        report: body.report,
        sectionKey: body.sectionKey,
        useAiNarrative: body.useAiNarrative,
      });
      res.json({ updated });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not regenerate section.' });
    }
  });

  app.post('/api/reports/export/pdf', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as { report?: GeneratedReportDocument };
    if (!body.report) {
      res.status(400).json({ error: 'Report payload is required for PDF export.' });
      return;
    }
    try {
      const pdfBuf = await generatePdfExport(body.report);
      const safeName = (body.report.title || 'querycart_report').replace(/[^a-z0-9_-]+/gi, '_').slice(0, 60);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}.pdf"`);
      res.send(pdfBuf);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'PDF export failed.' });
    }
  });

  app.post('/api/reports/export/docx', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as { report?: GeneratedReportDocument };
    if (!body.report) {
      res.status(400).json({ error: 'Report payload is required for DOCX export.' });
      return;
    }
    try {
      const docxBuf = await generateDocxExport(body.report);
      const safeName = (body.report.title || 'querycart_report').replace(/[^a-z0-9_-]+/gi, '_').slice(0, 60);
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      );
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}.docx"`);
      res.send(docxBuf);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'DOCX export failed.' });
    }
  });

  app.post('/api/reports/generate-pptx', async (req: Request, res: Response) => {
    const workspaceId = getWsId(req);
    const body = (req.body ?? {}) as { report?: GeneratedReportDocument; templateId?: string };
    if (!body.report) {
      res.status(400).json({ error: 'Report payload is required to generate a presentation deck.' });
      return;
    }
    try {
      const deck = await generatePresentationFromReport({
        report: body.report,
        workspaceId,
        templateId: resolvePptTemplateId(body.templateId),
      });
      res.json({ deck });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Report-to-PPT generation failed.' });
    }
  });

  app.post('/api/reports/export/pptx', async (req: Request, res: Response) => {
    const workspaceId = getWsId(req);
    const body = (req.body ?? {}) as { report?: GeneratedReportDocument; templateId?: string };
    if (!body.report) {
      res.status(400).json({ error: 'Report payload is required for PPTX export.' });
      return;
    }
    try {
      const deck = await generatePresentationFromReport({
        report: body.report,
        workspaceId,
        templateId: resolvePptTemplateId(body.templateId),
      });
      const pptxBuf = await exportPresentationPptx(deck);
      const safeName = (body.report.title || 'querycart_presentation').replace(/[^a-z0-9_-]+/gi, '_').slice(0, 60);
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      );
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}.pptx"`);
      res.send(pptxBuf);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'PPTX export failed.' });
    }
  });

  app.get('/api/reports/history', (_req: Request, res: Response) => {
    try {
      res.json({ items: getSavedReportsHistory(50) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to list reports.' });
    }
  });

  app.delete('/api/reports/history/:id', (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid report ID.' });
      return;
    }
    removeSavedReport(id);
    res.json({ ok: true });
  });

  // Cache Management
  app.post('/api/cache/clear', (_req: Request, res: Response) => {
    const cleared = clearSqlCache();
    res.json({ ok: true, cleared });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    logStructured('info', 'server_started', { port: PORT });
  });
}

startServer().catch((err) => {
  console.error('Failed to start QueryCart server:', err);
  process.exit(1);
});
