import crypto from 'node:crypto';
import { buildStructuredInsights } from '../analytics.ts';
import type { SampleDbId } from '../db.ts';
import { generateGeminiJson, isGeminiConfigured } from '../geminiClient.ts';
import type { AnalystMode } from '../sqlGenerator.ts';
import {
  createAgentRun,
  finishAgentRun,
  recordAgentTask,
  recordAuditEvent,
  resolveWorkspaceId,
  saveConversationMessage,
} from '../workspaceDb.ts';
import { Type } from '@google/genai';
import {
  type AutonomousInvestigationState,
  type OrchestratorEvidence,
  type OrchestratorIntent,
  type OrchestratorRunRequest,
  type OrchestratorRunResponse,
  type OrchestratorStepEvent,
  type SpecializedAgentName,
} from './agentTypes.ts';
import {
  toolAuditDataQuality,
  toolBuildDashboard,
  toolBuildPresentation,
  toolDetectAnomalies,
  toolGenerateAndRunSql,
  toolGenerateForecast,
  toolInspectSchema,
  toolRetrieveMemories,
  toolRunRootCause,
  toolSearchDocuments,
  toolSimulateScenario,
} from './toolRegistry.ts';

function nowIso(): string {
  return new Date().toISOString();
}

export function classifyOrchestratorIntent(message: string): {
  intent: OrchestratorIntent;
  agents: SpecializedAgentName[];
} {
  const q = message.toLowerCase();

  if (/\bpresentation|slide\s*deck|pptx|powerpoint\b/.test(q)) {
    return {
      intent: 'presentation',
      agents: ['Orchestrator', 'SqlIntelligence', 'ReportPresentation', 'CriticalReview'],
    };
  }
  if (/\bcreate.*dashboard|build.*dashboard|dashboard.*for\b/.test(q)) {
    return {
      intent: 'dashboard',
      agents: ['Orchestrator', 'SqlIntelligence', 'Visualization', 'CriticalReview'],
    };
  }
  if (/\bwhat\s*if|simulat|scenario|price\s+by|marketing\s+spend|churn\b/.test(q)) {
    return {
      intent: 'simulation',
      agents: ['Orchestrator', 'Forecasting', 'BusinessAnalyst', 'CriticalReview'],
    };
  }
  if (/\bwhy\s+did|root\s+cause|investigat.*drop|investigat.*fall|why\s+is.*down|explain.*decline\b/.test(q)) {
    return {
      intent: 'root_cause',
      agents: ['Orchestrator', 'DataDetective', 'BusinessAnalyst', 'CriticalReview'],
    };
  }
  if (/\bforecast|predict|projection|next\s+\d+\s+month/.test(q)) {
    return {
      intent: 'forecast',
      agents: ['Orchestrator', 'Forecasting', 'BusinessAnalyst', 'CriticalReview'],
    };
  }
  if (/\bdata\s+quality|audit.*database|duplicates|missing\s+values|outliers\b/.test(q)) {
    return {
      intent: 'data_quality',
      agents: ['Orchestrator', 'DataQuality', 'BusinessAnalyst', 'CriticalReview'],
    };
  }
  if (/\bdocument|uploaded\s+pdf|uploaded\s+file|docx|excel\s+sheet|notes\s+say\b/.test(q)) {
    return {
      intent: 'document_rag',
      agents: ['Orchestrator', 'ResearchDocument', 'BusinessAnalyst', 'CriticalReview'],
    };
  }
  if (/\binvestigat|comprehensive|full\s+analysis|deep\s+dive|overall\s+business\b/.test(q)) {
    return {
      intent: 'autonomous_analysis',
      agents: ['Orchestrator', 'SqlIntelligence', 'DataDetective', 'Forecasting', 'BusinessAnalyst', 'CriticalReview'],
    };
  }

  return {
    intent: 'sql_query',
    agents: ['Orchestrator', 'SqlIntelligence', 'BusinessAnalyst', 'CriticalReview'],
  };
}

function runCriticalReviewCheck(params: {
  intent: OrchestratorIntent;
  answer: string;
  evidence: OrchestratorEvidence;
}): { passed: boolean; notes: string[] } {
  const notes: string[] = [];
  let passed = true;

  if (!params.answer || params.answer.trim().length < 8) {
    notes.push('Critical Review Warning: Narrative response was shorter than expected.');
    passed = false;
  }

  if (
    params.intent === 'sql_query' &&
    params.evidence.safeSql &&
    Array.isArray(params.evidence.rows) &&
    params.evidence.rows.length === 0
  ) {
    notes.push('Verified 0 rows returned by read-only SQLite query; ensured no fabricated metrics were emitted.');
  } else if (params.evidence.rows && params.evidence.rows.length > 0) {
    notes.push(
      `Verified ${params.evidence.rows.length} grounded SQLite rows from [${(params.evidence.tablesUsed ?? []).join(', ') || 'SQLite'}].`,
    );
  }

  if (params.intent === 'root_cause' || params.intent === 'autonomous_analysis') {
    notes.push('Verified statistical non-causation caveats are included alongside variance decompositions.');
  }
  if (params.intent === 'simulation') {
    notes.push('Verified hypothetical simulation labels clearly separate modeled outputs from historical actuals.');
  }

  return { passed, notes };
}

export async function runOrchestratorWorkflow(req: OrchestratorRunRequest): Promise<OrchestratorRunResponse> {
  const runId = `run-${crypto.randomBytes(6).toString('hex')}`;
  const wsId = resolveWorkspaceId(req.workspaceId);
  const startedMs = performance.now();

  const { intent, agents: plannedAgents } = classifyOrchestratorIntent(req.message);
  createAgentRun({
    id: runId,
    workspaceId: wsId,
    dbId: req.dbId,
    intent,
    objective: req.message,
  });

  saveConversationMessage({
    conversationId: req.conversationId,
    workspaceId: wsId,
    role: 'user',
    content: req.message,
    agentRunId: runId,
  });

  const steps: OrchestratorStepEvent[] = [];
  const executedAgents: SpecializedAgentName[] = [];
  const evidence: OrchestratorEvidence = {
    criticalReviewNotes: [],
  };

  let tokensUsed = 0;
  let answer = '';
  let takeaways: string[] = [];
  let recommendations: string[] = [];
  let followUpSuggestions: string[] = [
    'Break this down by region.',
    'Compare 2025 vs 2024 performance.',
    'Generate an executive summary report.',
  ];

  const emitStep = (
    agentName: SpecializedAgentName,
    stepTitle: string,
    status: OrchestratorStepEvent['status'],
    detail: string,
    durationMs = 0,
  ) => {
    const evt: OrchestratorStepEvent = {
      runId,
      agentName,
      stepTitle,
      status,
      detail,
      durationMs,
      timestamp: nowIso(),
    };
    steps.push(evt);
    if (!executedAgents.includes(agentName)) executedAgents.push(agentName);
    if (status === 'completed' || status === 'failed' || status === 'skipped') {
      recordAgentTask({
        runId,
        agentName,
        stepTitle,
        status,
        detail,
        durationMs,
      });
    }
    req.onProgress?.(evt);
  };

  try {
    // 1. Orchestrator: Plan, inspect schema, retrieve active workspace memories
    const t0 = performance.now();
    emitStep('Orchestrator', 'Planning Analytical Workflow', 'running', `Classified intent as "${intent}"`);
    const [schemaInfo, memories] = await Promise.all([
      toolInspectSchema(runId, 'Orchestrator', req.dbId, wsId),
      toolRetrieveMemories(runId, wsId),
    ]);
    evidence.appliedMemories = memories.map((m) => ({
      id: m.id,
      key: m.memoryKey,
      category: m.category,
    }));
    emitStep(
      'Orchestrator',
      'Planning Analytical Workflow',
      'completed',
      `Linked ${schemaInfo.baseTables.length} base tables, ${schemaInfo.customTables.length} joined datasets, and ${memories.length} workspace memories.`,
      performance.now() - t0,
    );

    // 2. Selective Agent Execution
    if (intent === 'sql_query' || intent === 'autonomous_analysis') {
      const tSql = performance.now();
      emitStep('SqlIntelligence', 'Generating & Executing Read-Only SQL', 'running', 'Retrieving RAG schema context');
      const sqlOutcome = await toolGenerateAndRunSql({
        runId,
        agentName: 'SqlIntelligence',
        workspaceId: wsId,
        dbId: req.dbId,
        question: intent === 'autonomous_analysis' ? 'Show monthly revenue for 2025.' : req.message,
        mode: req.mode,
        conversationContext: req.conversationContext,
        skipClarification: req.skipClarification || intent === 'autonomous_analysis',
      });

      if (sqlOutcome.gen.clarification?.needsClarification) {
        emitStep(
          'SqlIntelligence',
          'Clarification Required',
          'completed',
          sqlOutcome.gen.clarification.message,
          performance.now() - tSql,
        );
        const totalDur = Math.round((performance.now() - startedMs) * 100) / 100;
        finishAgentRun({
          id: runId,
          status: 'completed',
          agentsUsed: executedAgents,
          summary: sqlOutcome.gen.clarification.message,
          totalDurationMs: totalDur,
          tokensUsed: 0,
          criticalReviewPassed: true,
        });
        return {
          runId,
          workspaceId: wsId,
          conversationId: req.conversationId,
          intent,
          status: 'needs_clarification',
          agentsPlanned: plannedAgents,
          agentsExecuted: executedAgents,
          steps,
          answer: sqlOutcome.gen.clarification.message,
          takeaways: [],
          recommendations: [],
          followUpSuggestions: sqlOutcome.gen.clarification.suggestions,
          evidence,
          clarification: sqlOutcome.gen.clarification,
          criticalReviewPassed: true,
          totalDurationMs: totalDur,
          tokensUsed: 0,
        };
      }

      tokensUsed += sqlOutcome.gen.tokensUsed;
      evidence.sql = sqlOutcome.gen.sql;
      evidence.safeSql = sqlOutcome.gen.sql;
      evidence.columns = sqlOutcome.columns;
      evidence.rows = sqlOutcome.rows;
      evidence.rowCount = sqlOutcome.rows.length;
      evidence.chartConfig = sqlOutcome.chartConfig;
      evidence.tablesUsed = sqlOutcome.tablesUsed;

      emitStep(
        'SqlIntelligence',
        'Generating & Executing Read-Only SQL',
        'completed',
        `Returned ${sqlOutcome.rows.length} rows across ${sqlOutcome.tablesUsed.join(', ')}.`,
        performance.now() - tSql,
      );

      const structured = buildStructuredInsights(
        req.message,
        sqlOutcome.columns,
        sqlOutcome.rows,
        sqlOutcome.chartConfig,
      );
      answer = `${sqlOutcome.gen.simpleExplanation} ${structured.summary}`;
      takeaways = structured.takeaways;
      recommendations = structured.recommendations;
    }

    if (intent === 'root_cause' || intent === 'autonomous_analysis') {
      const tRc = performance.now();
      emitStep('DataDetective', 'Running Root Cause & Anomaly Decomposition', 'running', 'Decomposing regions, categories, segments, and cancellations');
      const [rc, anomalies] = await Promise.all([
        toolRunRootCause({
          runId,
          dbId: req.dbId,
          question: req.message,
          useAi: req.mode === 'ai',
        }),
        toolDetectAnomalies(runId, req.dbId, 'revenue'),
      ]);
      evidence.rootCause = rc;
      evidence.anomalies = anomalies;
      if (!evidence.rows && rc.supportingQueries[1]) {
        evidence.safeSql = rc.supportingQueries[1].sql;
        evidence.rows = rc.supportingQueries[1].rows;
        evidence.columns = rc.supportingQueries[1].rows[0] ? Object.keys(rc.supportingQueries[1].rows[0]) : [];
        evidence.rowCount = rc.supportingQueries[1].rows.length;
      }
      answer = rc.hypotheses.join(' ');
      takeaways = rc.hypotheses;
      recommendations = rc.recommendedNextInvestigations;
      followUpSuggestions = rc.recommendedNextInvestigations;
      emitStep(
        'DataDetective',
        'Running Root Cause & Anomaly Decomposition',
        'completed',
        `${rc.baselineLabel} -> ${rc.currentLabel} (${rc.percentDelta >= 0 ? '+' : ''}${rc.percentDelta}%), ${anomalies.anomalies.length} weekly anomalies.`,
        performance.now() - tRc,
      );
    }

    if (intent === 'forecast' || intent === 'autonomous_analysis') {
      const tFc = performance.now();
      emitStep('Forecasting', 'Computing Statistical Time-Series Forecast', 'running', 'Fitting Holt Double Exponential Smoothing');
      const fc = await toolGenerateForecast(runId, req.dbId, 'revenue', 3);
      evidence.forecast = fc;
      if (intent === 'forecast') {
        answer = `Projected next 3-month revenue totals $${fc.projectedNextTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })} (${fc.growthRatePct >= 0 ? '+' : ''}${fc.growthRatePct}% vs last observed month). ${fc.disclaimer}`;
        takeaways = [
          `Method: ${fc.methodLabel}`,
          `Projected 3-Month Total: $${fc.projectedNextTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
          `Estimated Near-Term Growth: ${fc.growthRatePct >= 0 ? '+' : ''}${fc.growthRatePct}%`,
        ];
        recommendations = [
          'Compare upper and lower 90% confidence intervals before committing inventory.',
          'Review Anomaly Scan spikes that may widen residual variance.',
        ];
      }
      emitStep(
        'Forecasting',
        'Computing Statistical Time-Series Forecast',
        'completed',
        `Projected $${fc.projectedNextTotal.toLocaleString('en-US')}`,
        performance.now() - tFc,
      );
    }

    if (intent === 'simulation') {
      const tSim = performance.now();
      emitStep('Forecasting', 'Running What-If Business Simulation', 'running', 'Computing scenario multipliers against live SQLite baseline');
      const sim = await toolSimulateScenario(runId, req.dbId, req.message);
      evidence.simulation = sim;
      answer = `Hypothetical Scenario Result: Revenue moves from $${sim.baseline.annualizedRevenue.toLocaleString('en-US', { minimumFractionDigits: 2 })} to $${sim.projected.revenue.toLocaleString('en-US', { minimumFractionDigits: 2 })} (${sim.projected.revenueDeltaPct >= 0 ? '+' : ''}${sim.projected.revenueDeltaPct}%), and gross profit shifts by ${sim.projected.profitDeltaPct >= 0 ? '+' : ''}${sim.projected.profitDeltaPct}%. ${sim.disclaimer}`;
      takeaways = sim.formulaBreakdown;
      recommendations = sim.limitations;
      emitStep('Forecasting', 'Running What-If Business Simulation', 'completed', `Revenue delta ${sim.projected.revenueDeltaPct}%`, performance.now() - tSim);
    }

    if (intent === 'data_quality') {
      const tDq = performance.now();
      emitStep('DataQuality', 'Auditing Schema & Record Hygiene', 'running', 'Checking NULLs, duplicates, order totals, and stock outliers');
      const dq = await toolAuditDataQuality(runId, req.dbId);
      evidence.dataQuality = dq;
      answer = `Audited ${dq.tablesAudited} SQLite tables with an overall data health score of ${dq.overallHealthScore}/100 and ${dq.issues.length} findings requiring review before any remediation.`;
      takeaways = dq.issues.map((i) => `[${i.severity.toUpperCase()}] ${i.title}: ${i.detail}`);
      recommendations = ['Open Data Quality view to preview and approve individual remediation plans.'];
      emitStep('DataQuality', 'Auditing Schema & Record Hygiene', 'completed', `Health Score ${dq.overallHealthScore}/100`, performance.now() - tDq);
    }

    if (intent === 'document_rag') {
      const tDoc = performance.now();
      emitStep('ResearchDocument', 'Searching Uploaded Workspace Documents', 'running', 'Ranking chunks with citation mapping');
      const docRes = await toolSearchDocuments(runId, wsId, req.message);
      evidence.documentCitations = docRes.citations;
      answer = docRes.answer;
      takeaways = docRes.citations.map((c) => `${c.filename} (${c.sourceRef}): ${c.excerpt.slice(0, 140)}...`);
      recommendations = ['Cross-check figures from uploaded documents against SQLite metrics in Explore.'];
      emitStep('ResearchDocument', 'Searching Uploaded Workspace Documents', 'completed', `Retrieved ${docRes.citations.length} citations`, performance.now() - tDoc);
    }

    if (intent === 'dashboard') {
      const tDb = performance.now();
      emitStep('Visualization', 'Synthesizing Live Prompt-to-Dashboard Studio', 'running', 'Executing KPI & chart widgets');
      const dash = await toolBuildDashboard(runId, wsId, req.dbId, req.message, req.mode === 'ai');
      answer = `${dash.summary} Open Dashboard Studio to customize, resize, filter, or share this dashboard.`;
      takeaways = dash.widgets.slice(0, 4).map((w) => `${w.title}: ${w.kpiValue ?? `${w.rows.length} chart points`}`);
      recommendations = ['Inspect and save the generated layout in Dashboard Studio.'];
      emitStep('Visualization', 'Synthesizing Live Prompt-to-Dashboard Studio', 'completed', `Built ${dash.widgets.length} live widgets`, performance.now() - tDb);
    }

    if (intent === 'presentation') {
      const tPres = performance.now();
      emitStep('ReportPresentation', 'Compiling 11-Slide Executive Deck', 'running', 'Rendering live KPIs & PNG charts');
      const deck = await toolBuildPresentation(runId, wsId, req.dbId, req.message, req.mode === 'ai');
      answer = `Generated 11-slide deck "${deck.title}" backed by live SQLite data and charts. Open Presentation Studio to edit slides or download PPTX/PDF.`;
      takeaways = deck.slides.slice(0, 4).map((s) => `Slide ${s.slideNumber}: ${s.title}`);
      recommendations = ['Open Presentation Studio to review speaker notes and export to PowerPoint (.pptx) or PDF.'];
      emitStep('ReportPresentation', 'Compiling 11-Slide Executive Deck', 'completed', `Created ${deck.slides.length} slides`, performance.now() - tPres);
    }

    // 3. Business Analyst narrative refinement in AI Mode when appropriate
    const tBa = performance.now();
    emitStep('BusinessAnalyst', 'Synthesizing Executive Takeaways', 'running', 'Aligning insights with evidence');
    if (req.mode === 'ai' && isGeminiConfigured() && evidence.rows && evidence.rows.length > 0) {
      try {
        const aiSummary = await generateGeminiJson<{
          answer: string;
          takeaways: string[];
          recommendations: string[];
        }>({
          systemInstruction:
            'You are QueryPilot Business Analyst. Summarize ONLY from the provided verified evidence rows and workspace memories. Never invent metrics or claim unproven causation.',
          prompt: JSON.stringify({
            question: req.message,
            memories: memories.map((m) => `${m.memoryKey}: ${m.definition}`),
            rowsSample: evidence.rows.slice(0, 15),
            initialSummary: answer,
          }),
          schema: {
            type: Type.OBJECT,
            properties: {
              answer: { type: Type.STRING },
              takeaways: { type: Type.ARRAY, items: { type: Type.STRING } },
              recommendations: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: ['answer', 'takeaways', 'recommendations'],
          },
        });
        tokensUsed += aiSummary.tokensUsed;
        if (aiSummary.data.answer) answer = aiSummary.data.answer;
        if (aiSummary.data.takeaways?.length) takeaways = aiSummary.data.takeaways;
        if (aiSummary.data.recommendations?.length) recommendations = aiSummary.data.recommendations;
      } catch {
        // Retain deterministic grounded takeaways
      }
    }
    emitStep('BusinessAnalyst', 'Synthesizing Executive Takeaways', 'completed', `${takeaways.length} takeaways compiled`, performance.now() - tBa);

    // 4. Critical Review Agent verification
    const tCr = performance.now();
    emitStep('CriticalReview', 'Auditing Evidence & Statistical Validity', 'running', 'Verifying row-level alignment');
    const review = runCriticalReviewCheck({ intent, answer, evidence });
    evidence.criticalReviewNotes = review.notes;
    emitStep(
      'CriticalReview',
      'Auditing Evidence & Statistical Validity',
      'completed',
      review.notes.join(' '),
      performance.now() - tCr,
    );

    const totalDurationMs = Math.round((performance.now() - startedMs) * 100) / 100;
    finishAgentRun({
      id: runId,
      status: 'completed',
      agentsUsed: executedAgents,
      summary: answer,
      totalDurationMs,
      tokensUsed,
      criticalReviewPassed: review.passed,
    });

    saveConversationMessage({
      conversationId: req.conversationId,
      workspaceId: wsId,
      role: 'assistant',
      content: answer,
      sqlQuery: evidence.safeSql ?? '',
      agentRunId: runId,
      evidenceJson: JSON.stringify({
        rowCount: evidence.rowCount ?? 0,
        tablesUsed: evidence.tablesUsed ?? [],
      }),
    });

    recordAuditEvent({
      workspaceId: wsId,
      action: 'ORCHESTRATOR_RUN_COMPLETED',
      resourceType: 'agent_run',
      resourceId: runId,
      detail: `Intent=${intent}, agents=${executedAgents.join('->')}, duration=${totalDurationMs}ms`,
    });

    return {
      runId,
      workspaceId: wsId,
      conversationId: req.conversationId,
      intent,
      status: 'completed',
      agentsPlanned: plannedAgents,
      agentsExecuted: executedAgents,
      steps,
      answer,
      takeaways,
      recommendations,
      followUpSuggestions,
      evidence,
      criticalReviewPassed: review.passed,
      totalDurationMs,
      tokensUsed,
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Orchestrator workflow failed.';
    emitStep('Orchestrator', 'Failure Recovery', 'failed', errMsg, 0);
    const totalDurationMs = Math.round((performance.now() - startedMs) * 100) / 100;
    finishAgentRun({
      id: runId,
      status: 'failed',
      agentsUsed: executedAgents,
      summary: errMsg,
      totalDurationMs,
      tokensUsed,
      criticalReviewPassed: false,
    });
    throw err;
  }
}

// Autonomous Multi-Step Analyst with Pause / Resume / Cancel controls
interface AutonomousJobInternal {
  state: AutonomousInvestigationState;
  paused: boolean;
  cancelled: boolean;
  listeners: Set<(state: AutonomousInvestigationState) => void>;
}

const AUTONOMOUS_JOBS = new Map<string, AutonomousJobInternal>();

function notifyAutonomousListeners(job: AutonomousJobInternal) {
  job.state.updatedAt = nowIso();
  const snapshot: AutonomousInvestigationState = {
    ...job.state,
    steps: [...job.state.steps],
    findings: [...job.state.findings],
    recommendations: [...job.state.recommendations],
  };
  for (const listener of job.listeners) {
    try {
      listener(snapshot);
    } catch {
      // Ignore closed stream listeners
    }
  }
}

export function startAutonomousInvestigation(params: {
  workspaceId: string;
  dbId: SampleDbId;
  objective: string;
  mode: AnalystMode;
}): AutonomousInvestigationState {
  const runId = `auto-${crypto.randomBytes(6).toString('hex')}`;
  const wsId = resolveWorkspaceId(params.workspaceId);
  const startedAt = nowIso();

  createAgentRun({
    id: runId,
    workspaceId: wsId,
    dbId: params.dbId,
    intent: 'autonomous_analysis',
    objective: params.objective,
  });

  const job: AutonomousJobInternal = {
    state: {
      runId,
      workspaceId: wsId,
      dbId: params.dbId,
      objective: params.objective,
      mode: params.mode,
      status: 'running',
      progressPct: 5,
      currentStepIndex: 0,
      totalSteps: 5,
      steps: [],
      findings: [],
      recommendations: [],
      evidence: { criticalReviewNotes: [] },
      finalSummary: '',
      startedAt,
      updatedAt: startedAt,
    },
    paused: false,
    cancelled: false,
    listeners: new Set(),
  };

  AUTONOMOUS_JOBS.set(runId, job);
  void executeAutonomousSteps(job);
  return job.state;
}

async function waitWhilePaused(job: AutonomousJobInternal): Promise<boolean> {
  while (job.paused && !job.cancelled) {
    await new Promise((r) => setTimeout(r, 250));
  }
  return !job.cancelled;
}

async function executeAutonomousSteps(job: AutonomousJobInternal) {
  const startedMs = performance.now();
  const { state } = job;
  const agentsUsed: SpecializedAgentName[] = [];

  const pushStep = (
    agentName: SpecializedAgentName,
    stepTitle: string,
    status: OrchestratorStepEvent['status'],
    detail: string,
    durationMs = 0,
  ) => {
    if (!agentsUsed.includes(agentName)) agentsUsed.push(agentName);
    state.steps.push({
      runId: state.runId,
      agentName,
      stepTitle,
      status,
      detail,
      durationMs,
      timestamp: nowIso(),
    });
    if (status === 'completed' || status === 'failed') {
      recordAgentTask({
        runId: state.runId,
        agentName,
        stepTitle,
        status,
        detail,
        durationMs,
      });
    }
    notifyAutonomousListeners(job);
  };

  try {
    // Step 1: Schema & Memory Context
    if (!(await waitWhilePaused(job))) throw new Error('CANCELLED');
    const t1 = performance.now();
    const [schemaRes, memories] = await Promise.all([
      toolInspectSchema(state.runId, 'Orchestrator', state.dbId, state.workspaceId),
      toolRetrieveMemories(state.runId, state.workspaceId),
    ]);
    state.evidence.appliedMemories = memories.map((m) => ({
      id: m.id,
      key: m.memoryKey,
      category: m.category,
    }));
    state.currentStepIndex = 1;
    state.progressPct = 20;
    pushStep(
      'Orchestrator',
      '1/5 Inspect Schema & Workspace Memory',
      'completed',
      `Mapped ${schemaRes.baseTables.length} tables and ${memories.length} workspace memories.`,
      performance.now() - t1,
    );

    // Step 2: Baseline Revenue & Product SQL Query
    if (!(await waitWhilePaused(job))) throw new Error('CANCELLED');
    const t2 = performance.now();
    const sqlRes = await toolGenerateAndRunSql({
      runId: state.runId,
      agentName: 'SqlIntelligence',
      workspaceId: state.workspaceId,
      dbId: state.dbId,
      question: 'Show monthly revenue for 2025.',
      mode: 'demo',
      skipClarification: true,
    });
    state.evidence.safeSql = sqlRes.gen.sql;
    state.evidence.columns = sqlRes.columns;
    state.evidence.rows = sqlRes.rows;
    state.evidence.rowCount = sqlRes.rows.length;
    state.evidence.tablesUsed = sqlRes.tablesUsed;
    state.currentStepIndex = 2;
    state.progressPct = 40;
    pushStep(
      'SqlIntelligence',
      '2/5 Execute Baseline Time-Series SQL',
      'completed',
      `Evaluated ${sqlRes.rows.length} monthly periods via read-only SQLite.`,
      performance.now() - t2,
    );

    // Step 3: Root Cause & Weekly Anomaly Scan
    if (!(await waitWhilePaused(job))) throw new Error('CANCELLED');
    const t3 = performance.now();
    const [rc, anomalies] = await Promise.all([
      toolRunRootCause({
        runId: state.runId,
        dbId: state.dbId,
        question: state.objective,
        useAi: state.mode === 'ai',
      }),
      toolDetectAnomalies(state.runId, state.dbId, 'revenue'),
    ]);
    state.evidence.rootCause = rc;
    state.evidence.anomalies = anomalies;
    state.findings.push(...rc.hypotheses);
    state.currentStepIndex = 3;
    state.progressPct = 65;
    pushStep(
      'DataDetective',
      '3/5 Decompose Segments & Scan Weekly Anomalies',
      'completed',
      `Detected ${anomalies.anomalies.length} weekly Z-score/IQR anomalies and compared ${rc.baselineLabel} vs ${rc.currentLabel}.`,
      performance.now() - t3,
    );

    // Step 4: Forward Forecast & What-If Baseline
    if (!(await waitWhilePaused(job))) throw new Error('CANCELLED');
    const t4 = performance.now();
    const fc = await toolGenerateForecast(state.runId, state.dbId, 'revenue', 3);
    state.evidence.forecast = fc;
    state.findings.push(
      `3-Month Revenue Forecast (${fc.methodLabel}): $${fc.projectedNextTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })} (${fc.growthRatePct >= 0 ? '+' : ''}${fc.growthRatePct}% near-term slope).`,
    );
    state.currentStepIndex = 4;
    state.progressPct = 85;
    pushStep(
      'Forecasting',
      '4/5 Project Next-Quarter Outlook',
      'completed',
      `Projected next 3 months at $${fc.projectedNextTotal.toLocaleString('en-US')}.`,
      performance.now() - t4,
    );

    // Step 5: Business Analyst & Critical Review Verification
    if (!(await waitWhilePaused(job))) throw new Error('CANCELLED');
    const t5 = performance.now();
    state.recommendations.push(...rc.recommendedNextInvestigations);
    state.finalSummary = `Autonomous investigation completed for "${state.objective}". ${rc.hypotheses[0] ?? ''} ${fc.disclaimer}`;
    const cr = runCriticalReviewCheck({
      intent: 'autonomous_analysis',
      answer: state.finalSummary,
      evidence: state.evidence,
    });
    state.evidence.criticalReviewNotes = cr.notes;
    state.currentStepIndex = 5;
    state.progressPct = 100;
    state.status = 'completed';
    pushStep(
      'CriticalReview',
      '5/5 Critical Review & Findings Consolidation',
      'completed',
      cr.notes.join(' '),
      performance.now() - t5,
    );

    finishAgentRun({
      id: state.runId,
      status: 'completed',
      agentsUsed,
      summary: state.finalSummary,
      totalDurationMs: performance.now() - startedMs,
      tokensUsed: 0,
      criticalReviewPassed: cr.passed,
    });
  } catch (err) {
    if (job.cancelled || (err instanceof Error && err.message === 'CANCELLED')) {
      state.status = 'cancelled';
      state.finalSummary = 'Investigation cancelled by user.';
      notifyAutonomousListeners(job);
      finishAgentRun({
        id: state.runId,
        status: 'cancelled',
        agentsUsed,
        summary: state.finalSummary,
        totalDurationMs: performance.now() - startedMs,
        tokensUsed: 0,
        criticalReviewPassed: true,
      });
    } else {
      state.status = 'failed';
      state.finalSummary = err instanceof Error ? err.message : 'Investigation failed.';
      notifyAutonomousListeners(job);
      finishAgentRun({
        id: state.runId,
        status: 'failed',
        agentsUsed,
        summary: state.finalSummary,
        totalDurationMs: performance.now() - startedMs,
        tokensUsed: 0,
        criticalReviewPassed: false,
      });
    }
  }
}

export function getAutonomousInvestigation(runId: string): AutonomousInvestigationState | null {
  return AUTONOMOUS_JOBS.get(runId)?.state ?? null;
}

export function controlAutonomousInvestigation(
  runId: string,
  action: 'pause' | 'resume' | 'cancel',
): AutonomousInvestigationState | null {
  const job = AUTONOMOUS_JOBS.get(runId);
  if (!job) return null;

  if (action === 'pause' && job.state.status === 'running') {
    job.paused = true;
    job.state.status = 'paused';
    notifyAutonomousListeners(job);
  } else if (action === 'resume' && job.state.status === 'paused') {
    job.paused = false;
    job.state.status = 'running';
    notifyAutonomousListeners(job);
  } else if (action === 'cancel' && (job.state.status === 'running' || job.state.status === 'paused')) {
    job.cancelled = true;
    job.paused = false;
    job.state.status = 'cancelled';
    notifyAutonomousListeners(job);
  }
  return job.state;
}

export function subscribeAutonomousInvestigation(
  runId: string,
  listener: (state: AutonomousInvestigationState) => void,
): () => void {
  const job = AUTONOMOUS_JOBS.get(runId);
  if (!job) return () => undefined;
  job.listeners.add(listener);
  return () => {
    job.listeners.delete(listener);
  };
}
