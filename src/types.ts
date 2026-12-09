export type SampleDbId = 'retail_2025' | 'holiday_q4';
export type AnalystMode = 'demo' | 'ai';

export type NavTab =
  | 'Dashboard'
  | 'AI Analyst'
  | 'Autonomous Investigation'
  | 'Dashboard Studio'
  | 'Database'
  | 'Explore'
  | 'Chat with Charts'
  | 'AI Insights'
  | 'Root Cause Analysis'
  | 'Business Simulations'
  | 'Voice Analyst'
  | 'Document Intelligence'
  | 'Data Quality'
  | 'Predictions'
  | 'Monitoring & Alerts'
  | 'Automation Builder'
  | 'Reports'
  | 'Presentation Studio'
  | 'Query History'
  | 'Saved Queries'
  | 'Workspace Memory'
  | 'Query Evaluation'
  | 'Settings';

export interface WorkspaceRecord {
  id: string;
  name: string;
  description: string;
  ownerEmail: string;
  memoryEnabled: boolean;
  createdAt: string;
}

export interface CustomDatasetRecord {
  id: number;
  workspaceId: string;
  tableName: string;
  displayName: string;
  sourceFilesJson: string;
  joinSpecJson: string;
  columnsJson: string;
  rowCount: number;
  createdAt: string;
}

export interface ColumnSchema {
  name: string;
  type: string;
  isPrimaryKey: boolean;
  nullable: boolean;
}

export interface TableSchema {
  name: string;
  rowCount: number;
  columns: ColumnSchema[];
}

export interface SampleDbSummary {
  id: SampleDbId;
  label: string;
  description: string;
  tableCount: number;
  totalRows: number;
}

export interface TelemetrySummary {
  totalQueries: number;
  successfulQueries: number;
  failedQueries: number;
  avgExecutionMs: number;
  avgLlmLatencyMs: number;
  totalTokensUsed: number;
  cacheHits: number;
  cacheMisses: number;
}

export interface HealthResponse {
  ok: boolean;
  connected: boolean;
  engine: string;
  geminiConfigured: boolean;
  activeDbId: SampleDbId;
  activeWorkspaceId?: string;
  workspaces?: WorkspaceRecord[];
  customDatasets?: CustomDatasetRecord[];
  unacknowledgedAlerts?: number;
  databases: SampleDbSummary[];
  activeSchema: TableSchema[];
  telemetry?: TelemetrySummary;
  cacheSize?: number;
}

export interface ClarificationResult {
  needsClarification: boolean;
  message: string;
  suggestions: string[];
}

export interface GenerateSqlResponse {
  sql: string;
  explanation: string;
  simpleExplanation: string;
  technicalExplanation: string;
  modeUsed: AnalystMode;
  tablesUsed: string[];
  relevantTables: string[];
  joinPaths: string[];
  correctionTrace: string[];
  cacheHit: boolean;
  tokensUsed: number;
  llmLatencyMs: number;
  clarification?: ClarificationResult;
}

export interface ChartConfig {
  type: 'line' | 'bar' | 'pie' | 'histogram' | 'scatter' | 'none';
  xKey: string;
  yKey: string;
  yLabel: string;
  isCurrency: boolean;
}

export interface QueryOptimizationReport {
  planSteps: Array<{ id: number; parent: number; detail: string }>;
  recommendations: Array<{
    severity: 'info' | 'warning';
    title: string;
    detail: string;
  }>;
  usesFullScan: boolean;
  usesTempBtree: boolean;
}

export interface StructuredInsights {
  summary: string;
  takeaways: string[];
  recommendations: string[];
}

export interface ExecuteSqlResponse {
  historyId: number;
  safeSql: string;
  tablesUsed: string[];
  columns: string[];
  rows: Array<Record<string, unknown>>;
  rowCount: number;
  elapsedMs: number;
  chartConfig: ChartConfig;
  insight: string;
  structuredInsights?: StructuredInsights;
  optimization?: QueryOptimizationReport;
  correctionTrace?: string[];
}

export interface HistoryItem {
  id: number;
  question: string;
  sqlQuery: string;
  status: 'success' | 'error';
  rowCount: number;
  executionMs: number;
  mode: AnalystMode;
  errorMessage: string;
  dbId: SampleDbId;
  createdAt: string;
}

export interface SavedQueryItem {
  id: number;
  title: string;
  question: string;
  sqlQuery: string;
  dbId: SampleDbId;
  createdAt: string;
}

export interface DashboardMetrics {
  dbId: SampleDbId;
  dbLabel: string;
  kpis: {
    totalRevenue: number;
    totalOrders: number;
    totalCustomers: number;
    averageOrderValue: number;
  };
  monthlyRevenue: Array<{ month: string; revenue: number; orders: number }>;
  revenueByCategory: Array<{ category: string; revenue: number; units: number }>;
  topProducts: Array<{ product: string; category: string; revenue: number; unitsSold: number }>;
  revenueByRegion: Array<{ region: string; revenue: number; orders: number }>;
  paymentBreakdown?: Array<{ method: string; paymentCount: number; totalAmount: number }>;
  recentQueries?: HistoryItem[];
  aiInsights?: string[];
}

export interface AnomalyReport {
  dbId: SampleDbId;
  metric: 'revenue' | 'orders';
  methodSummary: string;
  mean: number;
  stdDev: number;
  q1: number;
  q3: number;
  iqr: number;
  pointsEvaluated: number;
  anomalies: Array<{
    period: string;
    metric: 'revenue' | 'orders';
    value: number;
    rollingAvg: number;
    zScore: number;
    iqrFlag: boolean;
    direction: 'spike' | 'drop';
    severity: 'high' | 'moderate';
    explanation: string;
  }>;
  series: Array<{
    period: string;
    value: number;
    rollingAvg: number;
    zScore: number;
    isAnomaly: boolean;
  }>;
}

export interface ForecastReport {
  dbId: SampleDbId;
  metric: 'revenue' | 'orders' | 'units';
  method: 'exponential_smoothing' | 'moving_average';
  methodLabel: string;
  disclaimer: string;
  points: Array<{
    period: string;
    actual: number | null;
    forecast: number | null;
    lowerBound: number | null;
    upperBound: number | null;
    isEstimate: boolean;
  }>;
  projectedNextTotal: number;
  growthRatePct: number;
}

export interface BenchmarkSummaryReport {
  dbId: SampleDbId;
  mode: AnalystMode;
  totalQuestions: number;
  executionAccuracyPct: number;
  querySuccessRatePct: number;
  schemaLinkingAccuracyPct: number;
  selfCorrectionRatePct: number;
  avgLatencyMs: number;
  totalTokensUsed: number;
  estimatedCostUsd: number;
  categoryBreakdown: Array<{
    category: string;
    total: number;
    passed: number;
    accuracyPct: number;
    avgLatencyMs: number;
  }>;
  items: Array<{
    id: number;
    category: string;
    question: string;
    generatedSql: string;
    expectedTables: string[];
    linkedTables: string[];
    schemaLinked: boolean;
    executedOk: boolean;
    executionMatch: boolean;
    selfCorrected: boolean;
    latencyMs: number;
    tokensUsed: number;
    rowCount: number;
    error?: string;
  }>;
}

export type ReportTemplateId = 'executive_navy' | 'boardroom_slate' | 'editorial_serif';
export type PptTemplateId =
  | 'executive_navy'
  | 'midnight_saas'
  | 'mckinsey_editorial'
  | 'emerald_growth';

export interface PptTemplateMeta {
  id: PptTemplateId;
  name: string;
  tagline: string;
  isDarkSlideCanvas: boolean;
  coverBgHex: string;
  slideBgHex: string;
  headerBgHex: string;
  cardBgHex: string;
  primaryAccentHex: string;
  secondaryAccentHex: string;
  titleTextHex: string;
  bodyTextHex: string;
}

export interface GeneratedReportDocument {
  reportId?: number;
  templateId?: ReportTemplateId;
  title: string;
  projectName: string;
  authorName: string;
  organizationName: string;
  description: string;
  generatedDate: string;
  dbId: SampleDbId;
  dbLabel: string;
  executiveKpis?: {
    totalRevenue: number;
    totalOrders: number;
    totalCustomers: number;
    averageOrderValue: number;
    topRegion?: string;
    topCategory?: string;
  };
  includeSqlAppendix: boolean;
  includeCharts: boolean;
  includeDetailedTables: boolean;
  outline: Array<{ number: string; title: string; sectionKey: string; level: 1 | 2 }>;
  executiveSummary: string;
  introduction: string;
  datasetDescription: string;
  methodology: string;
  keyFindings: string[];
  recommendations: Array<{
    id: string;
    recommendation: string;
    reason: string;
    evidence: string;
    benefit: string;
    limitations: string;
  }>;
  conclusion: string;
  querySections: Array<{
    queryId: number;
    orderIndex: number;
    title: string;
    question: string;
    sqlQuery: string;
    executionMs: number;
    rowCount: number;
    createdAt: string;
    tablesUsed: string[];
    filtersDetected: string[];
    operationsDetected: string[];
    simpleExplanation: string;
    technicalExplanation: string;
    interpretation: string;
    observations: string[];
    statsSummary?: {
      measureLabel: string;
      totalSum: number;
      meanValue: number;
      medianValue: number;
      minLabel: string;
      minValue: number;
      maxLabel: string;
      maxValue: number;
      topThreeSharePct: number;
      isCurrency: boolean;
    } | null;
    includeSql: boolean;
    includeChart: boolean;
    includeTable: boolean;
    table: {
      caption: string;
      sourceRef: string;
      columns: Array<{ key: string; label: string; align: 'left' | 'right' }>;
      summaryRows: Array<Record<string, string>>;
      fullRows: Array<Record<string, string>>;
      wasTruncated: boolean;
      totalRowCount: number;
    };
    chart: {
      title: string;
      caption: string;
      chartType: 'bar' | 'line' | 'pie';
      xLabel: string;
      yLabel: string;
      svgMarkup: string;
      pngBase64: string;
    } | null;
  }>;
  schemaTables: TableSchema[];
  sqlGlossary: Array<{ term: string; definition: string }>;
  calculationDefinitions: Array<{ metric: string; formula: string }>;
  sectionOrder: string[];
  removedSections: string[];
}

export interface ReportHistoryItem {
  id: number;
  title: string;
  projectName: string;
  authorName: string;
  organizationName: string;
  dbId: SampleDbId;
  queryCount: number;
  exportFormat: string;
  status: string;
  reportJson: string;
  createdAt: string;
}

export interface OrchestratorStepEvent {
  runId: string;
  agentName: string;
  stepTitle: string;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'skipped' | 'paused' | 'cancelled';
  detail: string;
  durationMs?: number;
  timestamp: string;
}

export interface OrchestratorEvidence {
  sql?: string;
  safeSql?: string;
  columns?: string[];
  rows?: Array<Record<string, unknown>>;
  rowCount?: number;
  chartConfig?: ChartConfig;
  tablesUsed?: string[];
  rootCause?: RootCauseReport;
  anomalies?: AnomalyReport;
  forecast?: ForecastReport;
  dataQuality?: DataQualityReport;
  simulation?: SimulationScenarioResult;
  documentCitations?: Array<{ documentId: number; filename: string; sourceRef: string; excerpt: string }>;
  appliedMemories?: Array<{ id: number; key: string; category: string }>;
  criticalReviewNotes: string[];
}

export interface OrchestratorRunResponse {
  runId: string;
  workspaceId: string;
  conversationId: string;
  intent: string;
  status: 'completed' | 'needs_clarification' | 'paused' | 'cancelled' | 'failed';
  agentsPlanned: string[];
  agentsExecuted: string[];
  steps: OrchestratorStepEvent[];
  answer: string;
  takeaways: string[];
  recommendations: string[];
  followUpSuggestions: string[];
  evidence: OrchestratorEvidence;
  clarification?: ClarificationResult;
  criticalReviewPassed: boolean;
  totalDurationMs: number;
  tokensUsed: number;
}

export interface AutonomousInvestigationState {
  runId: string;
  workspaceId: string;
  dbId: SampleDbId;
  objective: string;
  mode: AnalystMode;
  status: 'running' | 'paused' | 'completed' | 'cancelled' | 'failed';
  progressPct: number;
  currentStepIndex: number;
  totalSteps: number;
  steps: OrchestratorStepEvent[];
  findings: string[];
  recommendations: string[];
  evidence: OrchestratorEvidence;
  finalSummary: string;
  startedAt: string;
  updatedAt: string;
}

export interface DashboardWidget {
  id: string;
  kind: 'kpi' | 'chart';
  title: string;
  description: string;
  sql: string;
  chartType: 'bar' | 'line' | 'pie';
  isCurrency: boolean;
  colSpan: 1 | 2 | 3 | 4;
  kpiValue?: string;
  columns: string[];
  rows: Array<Record<string, unknown>>;
}

export interface StudioDashboard {
  id?: number;
  workspaceId: string;
  title: string;
  description: string;
  prompt: string;
  dbId: SampleDbId;
  summary: string;
  filters: {
    year?: string;
    region?: string;
    category?: string;
  };
  widgets: DashboardWidget[];
  shareToken: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface ChartChatResponse {
  answer: string;
  drilldownSql?: string;
  drilldownColumns?: string[];
  drilldownRows?: Array<Record<string, unknown>>;
  suggestedFollowUps: string[];
  modeUsed: 'sql_drilldown' | 'gemini_chart_ai';
}

export interface ContributingSegment {
  dimension: 'Region' | 'Category' | 'Customer Segment' | 'Order Status' | 'Product';
  name: string;
  baselineValue: number;
  currentValue: number;
  deltaAmount: number;
  deltaPct: number;
  contributionSharePct: number;
}

export interface RootCauseReport {
  dbId: SampleDbId;
  question: string;
  metric: 'revenue' | 'profit' | 'orders' | 'aov';
  baselineLabel: string;
  currentLabel: string;
  baselineValue: number;
  currentValue: number;
  absoluteDelta: number;
  percentDelta: number;
  contributingSegments: ContributingSegment[];
  cancellationImpact: {
    baselineCancelledOrders: number;
    currentCancelledOrders: number;
    baselineReturnedOrders: number;
    currentReturnedOrders: number;
    lostRevenueCurrent: number;
  };
  supportingQueries: Array<{ title: string; sql: string; rows: Array<Record<string, unknown>> }>;
  hypotheses: string[];
  uncertaintyNotice: string;
  recommendedNextInvestigations: string[];
  modeUsed: 'statistical' | 'ai_synthesized';
}

export interface SimulationAssumptions {
  priceChangePct: number;
  priceElasticity: number;
  marketingSpendChangePct: number;
  marketingLiftFactor: number;
  churnReductionPct: number;
  demandShiftPct: number;
  newRegionExpansionPct: number;
}

export interface SimulationScenarioResult {
  dbId: SampleDbId;
  prompt: string;
  baseline: {
    annualizedRevenue: number;
    grossProfit: number;
    grossMarginPct: number;
    orderCount: number;
    averageOrderValue: number;
    repeatCustomerSharePct: number;
    historicalPeriodLabel: string;
  };
  assumptions: SimulationAssumptions;
  projected: {
    revenue: number;
    grossProfit: number;
    grossMarginPct: number;
    orderCount: number;
    averageOrderValue: number;
    revenueDelta: number;
    revenueDeltaPct: number;
    profitDelta: number;
    profitDeltaPct: number;
  };
  monthlyComparison: Array<{
    month: string;
    baselineRevenue: number;
    simulatedRevenue: number;
    baselineProfit: number;
    simulatedProfit: number;
  }>;
  formulaBreakdown: string[];
  limitations: string[];
  disclaimer: string;
}

export interface DataQualityIssue {
  id: string;
  table: string;
  category: string;
  severity: 'high' | 'medium' | 'low';
  affectedRows: number;
  title: string;
  detail: string;
  proposedTransformationSql: string;
  transformationNote: string;
  requiresApproval: boolean;
}

export interface DataQualityReport {
  dbId: SampleDbId;
  checkedAt: string;
  tablesAudited: number;
  overallHealthScore: number;
  issues: DataQualityIssue[];
  tableStats: Array<{
    table: string;
    rowCount: number;
    nullFields: number;
    duplicateCount: number;
  }>;
}

export interface UploadedDocumentRecord {
  id: number;
  workspaceId: string;
  filename: string;
  fileType: 'pdf' | 'docx' | 'xlsx' | 'csv' | 'image';
  sizeBytes: number;
  pageOrSheetCount: number;
  summary: string;
  metadataJson: string;
  createdAt: string;
}

export interface ParsedTabularSheet {
  name: string;
  columns: string[];
  rows: Array<Record<string, string | number | null>>;
}

export interface JoinKeySuggestion {
  leftTable: string;
  rightTable: string;
  leftColumn: string;
  rightColumn: string;
  confidence: number;
  overlapCount: number;
  ambiguous: boolean;
  reason: string;
}

export interface WorkspaceMemoryItem {
  id: number;
  workspaceId: string;
  category: 'metric' | 'terminology' | 'preference' | 'schema_note' | 'convention';
  memoryKey: string;
  definition: string;
  enabled: boolean;
  usageCount: number;
  lastUsedAt: string | null;
  createdAt: string;
}

export interface MonitoringRuleRecord {
  id: number;
  workspaceId: string;
  name: string;
  metric: 'revenue' | 'orders' | 'aov' | 'cancelled_rate';
  dimension: 'overall' | 'region' | 'category';
  dimensionValue: string;
  operator: 'drop_pct_gt' | 'below_target' | 'above_target' | 'zscore_anomaly';
  threshold: number;
  lookbackDays: number;
  notifyChannel: string;
  enabled: boolean;
  lastCheckedAt: string | null;
  createdAt: string;
}

export interface AlertRecord {
  id: number;
  workspaceId: string;
  ruleId: number;
  ruleName: string;
  severity: 'high' | 'medium' | 'info';
  title: string;
  explanation: string;
  baselineMethod: string;
  metricValue: number;
  baselineValue: number;
  deltaPct: number;
  acknowledged: boolean;
  createdAt: string;
}

export interface AutomationWorkflowRecord {
  id: number;
  workspaceId: string;
  name: string;
  naturalLanguagePrompt: string;
  scheduleCron: string;
  scheduleLabel: string;
  stepsJson: string;
  recipientEmail: string;
  recipientConfirmed: boolean;
  approved: boolean;
  status: 'draft' | 'active' | 'paused';
  retryCount: number;
  lastRunAt: string | null;
  nextRunAt: string | null;
  createdAt: string;
}

export interface WorkflowLogRecord {
  id: number;
  workflowId: number;
  workspaceId: string;
  status: 'success' | 'failed';
  summary: string;
  durationMs: number;
  createdAt: string;
}

export interface PresentationSlide {
  id: string;
  slideNumber: number;
  kind: string;
  title: string;
  subtitle: string;
  bullets: string[];
  metrics?: Array<{ label: string; value: string }>;
  tableData?: { headers: string[]; rows: string[][] };
  chartPngBase64?: string;
  chartCaption?: string;
  speakerNotes: string;
}

export interface GeneratedPresentation {
  id?: number;
  workspaceId: string;
  templateId?: PptTemplateId;
  title: string;
  subtitle: string;
  prompt: string;
  dbId: SampleDbId;
  slides: PresentationSlide[];
  createdAt: string;
}

export interface ObservabilityResponse {
  observability: {
    totalRuns: number;
    agentCompletionRatePct: number;
    toolCallSuccessRatePct: number;
    verifiedEvidenceRatePct: number;
    avgRunDurationMs: number;
    recentRuns: Array<{
      id: string;
      intent: string;
      objective: string;
      status: string;
      agentsUsed: string[];
      summary: string;
      totalDurationMs: number;
      tokensUsed: number;
      estimatedCostUsd: number;
      criticalReviewPassed: boolean;
      createdAt: string;
    }>;
    recentTasks: Array<{
      id: number;
      runId: string;
      agentName: string;
      stepTitle: string;
      status: string;
      detail: string;
      durationMs: number;
    }>;
    recentTools: Array<{
      id: number;
      runId: string;
      agentName: string;
      toolName: string;
      success: boolean;
      durationMs: number;
      outputSummary: string;
    }>;
    feedback: Array<{
      id: number;
      runId: string | null;
      rating: number;
      comment: string;
      correctionText: string;
      createdAt: string;
    }>;
  };
  forecastAccuracy: {
    revenueExp: { holdoutPeriodsEvaluated: number; mae: number; rmse: number; mapePct: number };
    revenueMa: { holdoutPeriodsEvaluated: number; mae: number; rmse: number; mapePct: number };
    ordersExp: { holdoutPeriodsEvaluated: number; mae: number; rmse: number; mapePct: number };
  };
  auditEvents: Array<{
    id: number;
    workspaceId: string;
    actor: string;
    action: string;
    resourceType: string;
    resourceId: string;
    detail: string;
    createdAt: string;
  }>;
}
