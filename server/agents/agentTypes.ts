import type { SampleDbId } from '../db.ts';
import type { AnalystMode, ChartConfig, ConversationContext } from '../sqlGenerator.ts';

export type SpecializedAgentName =
  | 'Orchestrator'
  | 'SqlIntelligence'
  | 'DataDetective'
  | 'BusinessAnalyst'
  | 'Forecasting'
  | 'Visualization'
  | 'DataQuality'
  | 'ResearchDocument'
  | 'CriticalReview'
  | 'ReportPresentation';

export type OrchestratorIntent =
  | 'sql_query'
  | 'autonomous_analysis'
  | 'root_cause'
  | 'forecast'
  | 'simulation'
  | 'dashboard'
  | 'data_quality'
  | 'document_rag'
  | 'presentation'
  | 'combined';

export interface AgentContract {
  name: SpecializedAgentName;
  role: string;
  allowedTools: string[];
  maxSteps: number;
  maxRetries: number;
}

export const AGENT_CONTRACTS: Record<SpecializedAgentName, AgentContract> = {
  Orchestrator: {
    name: 'Orchestrator',
    role: 'Classifies business intent, checks ambiguity & workspace memories, plans selective agent execution, and handles failure recovery.',
    allowedTools: ['inspect_schema', 'retrieve_memories'],
    maxSteps: 4,
    maxRetries: 1,
  },
  SqlIntelligence: {
    name: 'SqlIntelligence',
    role: 'Generates AST-validated read-only SQLite SELECT queries with RAG schema context and self-correction.',
    allowedTools: ['inspect_schema', 'run_readonly_sql'],
    maxSteps: 3,
    maxRetries: 2,
  },
  DataDetective: {
    name: 'DataDetective',
    role: 'Performs numerical variance decomposition, Z-score/IQR anomaly scans, and segment/product root-cause analysis.',
    allowedTools: ['analyze_root_cause', 'detect_anomalies', 'run_readonly_sql'],
    maxSteps: 4,
    maxRetries: 1,
  },
  BusinessAnalyst: {
    name: 'BusinessAnalyst',
    role: 'Synthesizes clear executive takeaways, key drivers, and prioritized business recommendations grounded in query evidence.',
    allowedTools: ['run_readonly_sql'],
    maxSteps: 2,
    maxRetries: 1,
  },
  Forecasting: {
    name: 'Forecasting',
    role: 'Computes time-series forecasts with confidence bands and runs What-If business simulations.',
    allowedTools: ['generate_forecast', 'simulate_scenario'],
    maxSteps: 2,
    maxRetries: 1,
  },
  Visualization: {
    name: 'Visualization',
    role: 'Recommends chart types and builds live Prompt-to-Dashboard Studio specifications.',
    allowedTools: ['build_dashboard'],
    maxSteps: 2,
    maxRetries: 1,
  },
  DataQuality: {
    name: 'DataQuality',
    role: 'Audits NULLs, duplicates, order/payment mismatches, and inventory outliers without mutating source databases.',
    allowedTools: ['audit_data_quality'],
    maxSteps: 2,
    maxRetries: 1,
  },
  ResearchDocument: {
    name: 'ResearchDocument',
    role: 'Retrieves citations from uploaded PDF, DOCX, XLSX, CSV, and image files with untrusted-input fencing.',
    allowedTools: ['search_documents'],
    maxSteps: 2,
    maxRetries: 1,
  },
  CriticalReview: {
    name: 'CriticalReview',
    role: 'Verifies numeric alignment between final narrative and SQL evidence rows and enforces non-causation caveats.',
    allowedTools: [],
    maxSteps: 1,
    maxRetries: 0,
  },
  ReportPresentation: {
    name: 'ReportPresentation',
    role: 'Assembles verified queries and charts into formatted PDF/DOCX reports and 11-slide PowerPoint/PDF decks.',
    allowedTools: ['build_presentation'],
    maxSteps: 2,
    maxRetries: 1,
  },
};

export interface OrchestratorStepEvent {
  runId: string;
  agentName: SpecializedAgentName;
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
  rootCause?: unknown;
  anomalies?: unknown;
  forecast?: unknown;
  dataQuality?: unknown;
  simulation?: unknown;
  documentCitations?: Array<{ documentId: number; filename: string; sourceRef: string; excerpt: string }>;
  appliedMemories?: Array<{ id: number; key: string; category: string }>;
  criticalReviewNotes: string[];
}

export interface OrchestratorRunRequest {
  workspaceId: string;
  dbId: SampleDbId;
  conversationId: string;
  message: string;
  mode: AnalystMode;
  conversationContext?: ConversationContext | null;
  skipClarification?: boolean;
  onProgress?: (event: OrchestratorStepEvent) => void;
}

export interface OrchestratorRunResponse {
  runId: string;
  workspaceId: string;
  conversationId: string;
  intent: OrchestratorIntent;
  status: 'completed' | 'needs_clarification' | 'paused' | 'cancelled' | 'failed';
  agentsPlanned: SpecializedAgentName[];
  agentsExecuted: SpecializedAgentName[];
  steps: OrchestratorStepEvent[];
  answer: string;
  takeaways: string[];
  recommendations: string[];
  followUpSuggestions: string[];
  evidence: OrchestratorEvidence;
  clarification?: {
    needsClarification: boolean;
    message: string;
    suggestions: string[];
  };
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
