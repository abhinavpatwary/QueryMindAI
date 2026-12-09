import assert from 'node:assert/strict';
import test from 'node:test';
import JSZip from 'jszip';
import {
  analyzeQuestionAmbiguity,
  analyzeQueryPlan,
  detectAnomalies,
  evaluateForecastAccuracy,
  generateForecast,
} from '../server/analytics.ts';
import { runOrchestratorWorkflow } from '../server/agents/orchestrator.ts';
import {
  approveAndActivateAutomation,
  deleteAutomation,
  executeAutomationNow,
  parseNaturalLanguageWorkflow,
  saveAutomationDraft,
} from '../server/automation.ts';
import { handleChartConversation } from '../server/chartChat.ts';
import { generateDashboardFromPrompt, refreshDashboardWidgets } from '../server/dashboards.ts';
import { approveQualityAction, previewQualityTransformation, runDataQualityAudit } from '../server/dataQuality.ts';
import {
  ALLOWED_TABLES,
  ensureDatabasesReady,
  getDashboardMetrics,
  inspectSchema,
  openReadOnlyDb,
  recordQueryHistory,
  deleteHistoryItem,
} from '../server/db.ts';
import {
  deleteWorkspaceDocument,
  inferDatasetJoinKeys,
  ingestUploadedDocument,
  materializeConfirmedJoinDataset,
  queryWorkspaceDocuments,
} from '../server/documents.ts';
import { BENCHMARK_DATASET, runBenchmarkEvaluation } from '../server/evaluation.ts';
import {
  createMonitoringRule,
  deleteMonitoringRule,
  evaluateMonitoringRules,
} from '../server/monitoring.ts';
import {
  exportPresentationPdf,
  exportPresentationPptx,
  generatePresentationDeck,
  generatePresentationFromReport,
  listPptTemplates,
  listPresentations,
} from '../server/presentation.ts';
import { retrieveSchemaContext } from '../server/ragSchema.ts';
import { generateReportDocument, generatePdfExport, generateDocxExport, removeSavedReport } from '../server/report/report_service.ts';
import { runRootCauseInvestigation } from '../server/rootCause.ts';
import { runBusinessSimulation } from '../server/simulation.ts';
import { generateSqlForQuestion } from '../server/sqlGenerator.ts';
import { SqlValidationError, validateAndSanitizeSql } from '../server/sqlValidator.ts';
import {
  createWorkspace,
  deleteWorkspaceMemory,
  getAgentObservabilitySummary,
  listWorkspaceMemories,
  openCustomDatasetsDb,
  upsertWorkspaceMemory,
} from '../server/workspaceDb.ts';

test('SQLite databases auto-seed all 6 tables with realistic row counts', () => {
  ensureDatabasesReady();
  const schema = inspectSchema('retail_2025');
  assert.deepEqual(
    schema.map((t) => t.name),
    [...ALLOWED_TABLES],
  );
  const counts = Object.fromEntries(schema.map((t) => [t.name, t.rowCount]));
  assert.equal(counts.regions, 5);
  assert.ok((counts.customers ?? 0) >= 100);
  assert.ok((counts.products ?? 0) >= 30);
  assert.ok((counts.orders ?? 0) >= 500);
  assert.ok((counts.order_items ?? 0) >= 1000);
  assert.ok((counts.payments ?? 0) >= 500);
});

test('SQL validator allows SELECT/CTE queries and blocks destructive or multi-statement SQL', () => {
  const valid = validateAndSanitizeSql(
    'SELECT p.name, SUM(oi.line_total) AS rev FROM order_items oi JOIN products p ON p.id = oi.product_id GROUP BY p.id;',
  );
  assert.ok(valid.safeSql.includes('LIMIT 500'));
  assert.deepEqual(valid.tablesUsed, ['order_items', 'products']);

  assert.throws(() => validateAndSanitizeSql('DROP TABLE orders;'), SqlValidationError);
  assert.throws(() => validateAndSanitizeSql('SELECT * FROM sqlite_master'), SqlValidationError);
  assert.throws(() => validateAndSanitizeSql('SELECT 1; DELETE FROM customers;'), SqlValidationError);
});

test('RAG schema retrieval links expected tables and join paths', () => {
  const schema = inspectSchema('retail_2025');
  const res = retrieveSchemaContext('What are the top 5 products by revenue?', schema);
  assert.ok(res.relevantTables.includes('products'));
  assert.ok(res.relevantTables.includes('order_items'));
  assert.ok(res.relevantTables.includes('orders'));
  assert.ok(res.joinPaths.length >= 2);
});

test('Demo Mode SQL generation & conversational follow-up work end-to-end against SQLite', async () => {
  const first = await generateSqlForQuestion({
    question: 'What are the top 5 products by revenue?',
    dbId: 'retail_2025',
    mode: 'demo',
  });
  assert.equal(first.modeUsed, 'demo');

  const followUp = await generateSqlForQuestion({
    question: 'Now show only electronics.',
    dbId: 'retail_2025',
    mode: 'demo',
    conversationContext: {
      previousQuestion: 'What are the top 5 products by revenue?',
      previousSql: first.sql,
    },
  });
  assert.ok(followUp.sql.includes("Electronics"));

  const db = openReadOnlyDb('retail_2025');
  try {
    const rows = db.prepare(followUp.sql).all() as Array<{ category: string }>;
    assert.ok(rows.length > 0);
    assert.ok(rows.every((r) => r.category === 'Electronics'));
  } finally {
    db.close();
  }
});

test('Query Assistant detects materially ambiguous prompts', () => {
  const amb = analyzeQuestionAmbiguity('Show sales.');
  assert.equal(amb.needsClarification, true);
  assert.ok(amb.suggestions.length >= 3);

  const clear = analyzeQuestionAmbiguity('Show monthly revenue for 2025.');
  assert.equal(clear.needsClarification, false);
});

test('Dashboard metrics, anomaly detection, forecasting, and EXPLAIN query plan return real data', () => {
  const dash = getDashboardMetrics('retail_2025');
  assert.ok(dash.kpis.totalRevenue > 0);
  assert.ok(dash.kpis.totalOrders >= 500);

  const anomalies = detectAnomalies('retail_2025', 'revenue');
  assert.ok(anomalies.pointsEvaluated >= 20);
  assert.ok(anomalies.series.length > 0);

  const forecast = generateForecast('retail_2025', 'revenue', 'exponential_smoothing', 3);
  assert.ok(forecast.points.some((p) => p.isEstimate));

  const plan = analyzeQueryPlan('retail_2025', 'SELECT id, total_amount FROM orders LIMIT 10');
  assert.ok(plan.planSteps.length >= 1);
});

test('100-question evaluation benchmark suite contains 100 items and executes in Demo Mode', async () => {
  assert.equal(BENCHMARK_DATASET.length, 100);
  const report = await runBenchmarkEvaluation({ dbId: 'retail_2025', mode: 'demo' });
  assert.equal(report.totalQuestions, 100);
  assert.equal(report.querySuccessRatePct, 100);
  assert.equal(report.executionAccuracyPct, 100);
});

test('Report generator builds document and exports valid PDF and DOCX buffers', async () => {
  const h1 = recordQueryHistory({
    question: 'What are the top 5 products by revenue?',
    sqlQuery:
      "SELECT p.name AS product_name, p.category AS category, SUM(oi.quantity) AS units_sold, ROUND(SUM(oi.line_total), 2) AS total_revenue FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN products p ON p.id = oi.product_id WHERE o.status != 'cancelled' GROUP BY p.id, p.name, p.category ORDER BY total_revenue DESC LIMIT 5",
    status: 'success',
    rowCount: 5,
    executionMs: 3.1,
    mode: 'demo',
    dbId: 'retail_2025',
  });

  const h2 = recordQueryHistory({
    question: 'Show monthly revenue for 2025.',
    sqlQuery:
      "SELECT strftime('%Y-%m', order_date) AS month, COUNT(*) AS order_count, ROUND(SUM(total_amount), 2) AS monthly_revenue FROM orders WHERE status != 'cancelled' AND strftime('%Y', order_date) = '2025' GROUP BY month ORDER BY month ASC LIMIT 12",
    status: 'success',
    rowCount: 12,
    executionMs: 2.4,
    mode: 'demo',
    dbId: 'retail_2025',
  });

  try {
    const doc = await generateReportDocument({
      title: 'Test Sales Intelligence Report',
      projectName: 'QueryCart Verification',
      authorName: 'Test Suite',
      organizationName: 'QueryCart QA',
      description: 'Automated test report generation verification.',
      templateId: 'editorial_serif',
      includeSqlAppendix: true,
      includeCharts: true,
      includeDetailedTables: true,
      dbId: 'retail_2025',
      queryIds: [h1, h2],
    });

    assert.equal(doc.templateId, 'editorial_serif');
    assert.equal(doc.querySections.length, 2);
    assert.ok(doc.executiveKpis && doc.executiveKpis.totalRevenue > 0);
    assert.ok(doc.querySections[0]!.statsSummary && doc.querySections[0]!.statsSummary.totalSum > 0);
    assert.ok(doc.querySections[0]!.chart?.pngBase64);

    const pdfBuf = await generatePdfExport(doc);
    assert.ok(pdfBuf.subarray(0, 4).toString('utf8') === '%PDF');
    assert.ok(pdfBuf.length > 5000);

    const docxBuf = await generateDocxExport(doc);
    assert.ok(docxBuf.subarray(0, 2).toString('utf8') === 'PK'); // ZIP/DOCX magic bytes
    assert.ok(docxBuf.length > 5000);

    const reportDeck = await generatePresentationFromReport({
      workspaceId: 'default-workspace',
      report: doc,
      templateId: 'mckinsey_editorial',
    });
    assert.equal(reportDeck.templateId, 'mckinsey_editorial');
    assert.ok(reportDeck.slides.length >= 6);
    assert.ok(reportDeck.slides.some((s) => Boolean(s.tableData && s.tableData.rows.length > 0)));

    const reportPptxBuf = await exportPresentationPptx(reportDeck);
    assert.equal(reportPptxBuf.subarray(0, 2).toString('utf8'), 'PK');
    const pptZip = await JSZip.loadAsync(reportPptxBuf);
    assert.ok(pptZip.file('ppt/slides/slide1.xml'));
    assert.ok(pptZip.file('ppt/notesSlides/notesSlide1.xml'));
    const allSlideXml = await Promise.all(
      Object.keys(pptZip.files)
        .filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f))
        .map((f) => pptZip.file(f)!.async('string')),
    );
    assert.ok(allSlideXml.some((xml) => xml.includes('<a:tbl>')));

    if (doc.reportId) removeSavedReport(doc.reportId);
  } finally {
    deleteHistoryItem(h1);
    deleteHistoryItem(h2);
  }
});

test('Orchestrator routes SQL, Root Cause, and Simulation workflows with Critical Review & observability', async () => {
  const sqlRun = await runOrchestratorWorkflow({
    workspaceId: 'default-workspace',
    dbId: 'retail_2025',
    conversationId: 'test-conv-1',
    message: 'What are the top 5 products by revenue?',
    mode: 'demo',
    skipClarification: true,
  });
  assert.equal(sqlRun.status, 'completed');
  assert.equal(sqlRun.criticalReviewPassed, true);
  assert.ok((sqlRun.evidence.rows?.length ?? 0) > 0);

  const rcRun = await runOrchestratorWorkflow({
    workspaceId: 'default-workspace',
    dbId: 'retail_2025',
    conversationId: 'test-conv-1',
    message: 'Why did revenue change in the latest month?',
    mode: 'demo',
    skipClarification: true,
  });
  assert.equal(rcRun.intent, 'root_cause');
  assert.ok(rcRun.evidence.rootCause);
  const rcObj = rcRun.evidence.rootCause as { uncertaintyNotice?: string };
  assert.ok((rcObj.uncertaintyNotice ?? '').toLowerCase().includes('causal'));

  const obs = getAgentObservabilitySummary('default-workspace');
  assert.ok(obs.totalRuns >= 2);
  assert.ok(obs.toolCallSuccessRatePct > 0);
});

test('Root cause decomposition, business simulation, and data quality audit operate on real SQLite data', async () => {
  const rc = await runRootCauseInvestigation({
    dbId: 'retail_2025',
    question: 'Why did revenue shift?',
    useAi: false,
  });
  assert.ok(rc.contributingSegments.length > 0);
  assert.ok(rc.supportingQueries.length > 0);

  const sim = runBusinessSimulation({
    dbId: 'retail_2025',
    prompt: 'Increase price 5% and reduce churn 4%',
  });
  assert.ok(sim.baseline.annualizedRevenue > 0);
  assert.ok(sim.monthlyComparison.length > 0);
  assert.ok(sim.disclaimer.toLowerCase().includes('hypothetical'));

  const dq = runDataQualityAudit('retail_2025');
  assert.equal(dq.tablesAudited, ALLOWED_TABLES.length);
  assert.ok(dq.overallHealthScore > 0 && dq.overallHealthScore <= 100);
  const preview = previewQualityTransformation('retail_2025', 'SELECT id, total_amount FROM orders LIMIT 5');
  assert.equal(preview.rows.length, 5);
  const ack = approveQualityAction({
    workspaceId: 'default-workspace',
    issueId: 'test-dq-check',
    actionNote: 'Reviewed in automated test',
  });
  assert.equal(ack.ok, true);
});

test('Document RAG search and Multi-CSV join confirmation gate work end-to-end', async () => {
  const csvB64 = Buffer.from('metric,value,region\nQ4 Target,180000,North America\n', 'utf8').toString('base64');
  const ingested = await ingestUploadedDocument({
    workspaceId: 'default-workspace',
    filename: 'q4_targets_test.csv',
    base64Content: csvB64,
  });
  try {
    const rag = await queryWorkspaceDocuments({
      workspaceId: 'default-workspace',
      question: 'What is the Q4 Target for North America?',
      documentIds: [ingested.document.id],
    });
    assert.ok(rag.citations.length >= 1);
  } finally {
    deleteWorkspaceDocument('default-workspace', ingested.document.id);
  }

  const inferred = await inferDatasetJoinKeys({
    datasets: [
      { name: 'left_orders.csv', csvOrRows: 'region_id,revenue\nR1,1000\nR2,2000' },
      { name: 'right_regions.csv', csvOrRows: 'region_id,manager\nR1,Alice\nR2,Bob' },
    ],
  });
  assert.ok(inferred.suggestions.length >= 1);
  assert.equal(inferred.suggestions[0]!.leftColumn, 'region_id');

  assert.throws(() =>
    materializeConfirmedJoinDataset({
      workspaceId: 'default-workspace',
      displayName: 'Unconfirmed Join',
      leftTable: inferred.parsedTables[0]!,
      rightTable: inferred.parsedTables[1]!,
      leftColumn: 'region_id',
      rightColumn: 'region_id',
      confirmedByUser: false,
    }),
  );

  const created = materializeConfirmedJoinDataset({
    workspaceId: 'default-workspace',
    displayName: 'Confirmed Regional Join',
    leftTable: inferred.parsedTables[0]!,
    rightTable: inferred.parsedTables[1]!,
    leftColumn: 'region_id',
    rightColumn: 'region_id',
    confirmedByUser: true,
  });
  assert.equal(created.rowCount, 2);

  const checkSql = validateAndSanitizeSql(`SELECT * FROM ${created.tableName}`, {
    extraAllowedTables: [created.tableName],
  });
  const cdb = openCustomDatasetsDb(true);
  try {
    const joinedRows = cdb.prepare(checkSql.safeSql).all();
    assert.equal(joinedRows.length, 2);
  } finally {
    cdb.close();
  }
});

test('Workspace AI Memory isolates rules across workspaces and Prompt-to-Dashboard + Chart Chat run real SQL', async () => {
  const wsB = createWorkspace({ name: 'Isolated Test Workspace' });
  const memA = upsertWorkspaceMemory({
    workspaceId: 'default-workspace',
    category: 'metric',
    memoryKey: 'Test Net Revenue A',
    definition: 'Exclude cancelled orders',
  });
  try {
    const listB = listWorkspaceMemories(wsB.id);
    assert.ok(!listB.some((m) => m.memoryKey === 'Test Net Revenue A'));
  } finally {
    deleteWorkspaceMemory(memA.id, 'default-workspace');
  }

  const dash = await generateDashboardFromPrompt({
    workspaceId: 'default-workspace',
    dbId: 'retail_2025',
    prompt: 'Executive revenue and regional summary',
    filters: { year: '2025' },
  });
  assert.ok(dash.widgets.length >= 4);
  const refreshed = refreshDashboardWidgets({ ...dash, filters: { year: '2024' } });
  assert.equal(refreshed.widgets.length, dash.widgets.length);

  const chat = await handleChartConversation({
    dbId: 'retail_2025',
    question: 'Drill down into North America',
    chartTitle: 'Revenue by Region',
    chartType: 'bar',
    sql: 'SELECT r.name, SUM(o.total_amount) FROM orders o JOIN regions r ON r.id = o.region_id GROUP BY r.name',
    selectedLabel: 'North America',
    selectedValue: 50000,
    rows: [],
  });
  assert.ok(chat.drilldownSql);
  assert.ok((chat.drilldownRows?.length ?? 0) > 0);
});

test('Monitoring rules, automation approval gate, forecast accuracy MAE/RMSE, and PPTX/PDF presentation exports succeed', async () => {
  const rule = createMonitoringRule({
    workspaceId: 'default-workspace',
    name: 'Test Revenue Target Guard',
    metric: 'revenue',
    dimension: 'overall',
    operator: 'below_target',
    threshold: 99999999,
  });
  try {
    const alerts = evaluateMonitoringRules('default-workspace', 'retail_2025');
    assert.ok(alerts.some((a) => a.ruleId === rule.id));
  } finally {
    deleteMonitoringRule('default-workspace', rule.id);
  }

  const parsed = await parseNaturalLanguageWorkflow('Every Monday audit revenue anomalies and email exec@querycart.local');
  const wf = saveAutomationDraft({
    workspaceId: 'default-workspace',
    name: parsed.name,
    naturalLanguagePrompt: 'Every Monday audit revenue anomalies',
    scheduleCron: parsed.scheduleCron,
    scheduleLabel: parsed.scheduleLabel,
    steps: parsed.steps,
    recipientEmail: 'exec@querycart.local',
  });
  try {
    assert.throws(() =>
      approveAndActivateAutomation({
        workspaceId: 'default-workspace',
        id: wf.id,
        recipientConfirmed: false,
      }),
    );
    approveAndActivateAutomation({
      workspaceId: 'default-workspace',
      id: wf.id,
      recipientEmail: 'exec@querycart.local',
      recipientConfirmed: true,
    });
    const log = executeAutomationNow('default-workspace', wf.id, 'retail_2025');
    assert.equal(log.status, 'success');
  } finally {
    deleteAutomation('default-workspace', wf.id);
  }

  const accuracy = evaluateForecastAccuracy('retail_2025', 'revenue', 'exponential_smoothing');
  assert.ok(accuracy.holdoutPeriodsEvaluated >= 2);
  assert.ok(accuracy.mae >= 0 && accuracy.rmse >= 0);

  const templates = listPptTemplates();
  assert.equal(templates.length, 4);

  const deck = await generatePresentationDeck({
    workspaceId: 'default-workspace',
    dbId: 'retail_2025',
    prompt: 'Board Revenue Review',
    authorName: 'Test Runner',
    templateId: 'midnight_saas',
  });
  assert.equal(deck.slides.length, 11);
  assert.equal(deck.templateId, 'midnight_saas');

  const savedList = listPresentations('default-workspace');
  assert.ok(savedList.length > 0);
  assert.ok(Array.isArray(savedList[0]!.slides) && savedList[0]!.slides.length >= 1);
  assert.equal(savedList[0]!.templateId, 'midnight_saas');

  const pptxBuf = await exportPresentationPptx(deck);
  assert.equal(pptxBuf.subarray(0, 2).toString('utf8'), 'PK');
  assert.ok(pptxBuf.length > 5000);

  const emeraldPptx = await exportPresentationPptx({ ...deck, templateId: 'emerald_growth' });
  assert.equal(emeraldPptx.subarray(0, 2).toString('utf8'), 'PK');
  assert.ok(emeraldPptx.length > 5000);

  const pdfBuf = await exportPresentationPdf(deck);
  assert.equal(pdfBuf.subarray(0, 4).toString('utf8'), '%PDF');
  assert.ok(pdfBuf.length > 5000);
});
