import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { SampleDbId } from './db.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STATE_DB_PATH = path.join(DATA_DIR, 'querycart_history.db');
const CUSTOM_DATA_DB_PATH = path.join(DATA_DIR, 'querycart_custom_datasets.db');

export interface WorkspaceRecord {
  id: string;
  name: string;
  description: string;
  ownerEmail: string;
  memoryEnabled: boolean;
  createdAt: string;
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

export interface ConversationMessage {
  id: number;
  conversationId: string;
  workspaceId: string;
  role: 'user' | 'assistant';
  content: string;
  sqlQuery: string;
  agentRunId: string | null;
  evidenceJson: string;
  createdAt: string;
}

export interface AgentRunRecord {
  id: string;
  workspaceId: string;
  dbId: SampleDbId;
  intent: string;
  objective: string;
  status: 'running' | 'paused' | 'completed' | 'cancelled' | 'failed';
  agentsUsed: string[];
  summary: string;
  totalDurationMs: number;
  tokensUsed: number;
  estimatedCostUsd: number;
  criticalReviewPassed: boolean;
  createdAt: string;
}

export interface AgentTaskRecord {
  id: number;
  runId: string;
  agentName: string;
  stepTitle: string;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'skipped';
  detail: string;
  durationMs: number;
  createdAt: string;
}

export interface ToolExecutionRecord {
  id: number;
  runId: string;
  agentName: string;
  toolName: string;
  inputSummary: string;
  outputSummary: string;
  success: boolean;
  durationMs: number;
  createdAt: string;
}

export interface CustomDashboardRecord {
  id: number;
  workspaceId: string;
  title: string;
  description: string;
  prompt: string;
  dbId: SampleDbId;
  summary: string;
  filtersJson: string;
  widgetsJson: string;
  shareToken: string;
  createdAt: string;
  updatedAt: string;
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

export interface DocumentChunkRecord {
  id: number;
  documentId: number;
  workspaceId: string;
  sourceRef: string;
  chunkIndex: number;
  content: string;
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

export interface PresentationRecord {
  id: number;
  workspaceId: string;
  templateId?: string;
  title: string;
  subtitle: string;
  prompt: string;
  dbId: SampleDbId;
  slidesJson: string;
  createdAt: string;
}

export interface AuditEventRecord {
  id: number;
  workspaceId: string;
  actor: string;
  action: string;
  resourceType: string;
  resourceId: string;
  detail: string;
  createdAt: string;
}

function nowUtc(): string {
  return new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
}

export function resolveWorkspaceId(raw?: unknown): string {
  if (typeof raw !== 'string') return 'default-workspace';
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '');
  return cleaned || 'default-workspace';
}

export function openStateDb(): DatabaseSync {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const db = new DatabaseSync(STATE_DB_PATH);
  db.exec(`
    CREATE TABLE IF NOT EXISTS workspaces (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      owner_email TEXT NOT NULL DEFAULT 'analyst@querypilot.local',
      memory_enabled INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS conversations (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      title TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      conversation_id TEXT NOT NULL,
      workspace_id TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      sql_query TEXT NOT NULL DEFAULT '',
      agent_run_id TEXT,
      evidence_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS agent_runs (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      db_id TEXT NOT NULL,
      intent TEXT NOT NULL,
      objective TEXT NOT NULL,
      status TEXT NOT NULL,
      agents_used_json TEXT NOT NULL DEFAULT '[]',
      summary TEXT NOT NULL DEFAULT '',
      total_duration_ms REAL NOT NULL DEFAULT 0,
      tokens_used INTEGER NOT NULL DEFAULT 0,
      estimated_cost_usd REAL NOT NULL DEFAULT 0,
      critical_review_passed INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS agent_tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      run_id TEXT NOT NULL,
      agent_name TEXT NOT NULL,
      step_title TEXT NOT NULL,
      status TEXT NOT NULL,
      detail TEXT NOT NULL DEFAULT '',
      duration_ms REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tool_executions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      run_id TEXT NOT NULL,
      agent_name TEXT NOT NULL,
      tool_name TEXT NOT NULL,
      input_summary TEXT NOT NULL DEFAULT '',
      output_summary TEXT NOT NULL DEFAULT '',
      success INTEGER NOT NULL DEFAULT 1,
      duration_ms REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS workspace_memories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workspace_id TEXT NOT NULL,
      category TEXT NOT NULL,
      memory_key TEXT NOT NULL,
      definition TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      usage_count INTEGER NOT NULL DEFAULT 0,
      last_used_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS custom_dashboards (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workspace_id TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      prompt TEXT NOT NULL DEFAULT '',
      db_id TEXT NOT NULL DEFAULT 'retail_2025',
      summary TEXT NOT NULL DEFAULT '',
      filters_json TEXT NOT NULL DEFAULT '{}',
      widgets_json TEXT NOT NULL DEFAULT '[]',
      share_token TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS uploaded_documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workspace_id TEXT NOT NULL,
      filename TEXT NOT NULL,
      file_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL DEFAULT 0,
      page_or_sheet_count INTEGER NOT NULL DEFAULT 1,
      summary TEXT NOT NULL DEFAULT '',
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS document_chunks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      document_id INTEGER NOT NULL,
      workspace_id TEXT NOT NULL,
      source_ref TEXT NOT NULL,
      chunk_index INTEGER NOT NULL,
      content TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS custom_datasets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workspace_id TEXT NOT NULL,
      table_name TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      source_files_json TEXT NOT NULL DEFAULT '[]',
      join_spec_json TEXT NOT NULL DEFAULT '{}',
      columns_json TEXT NOT NULL DEFAULT '[]',
      row_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS monitoring_rules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workspace_id TEXT NOT NULL,
      name TEXT NOT NULL,
      metric TEXT NOT NULL,
      dimension TEXT NOT NULL DEFAULT 'overall',
      dimension_value TEXT NOT NULL DEFAULT '',
      operator TEXT NOT NULL,
      threshold REAL NOT NULL,
      lookback_days INTEGER NOT NULL DEFAULT 30,
      notify_channel TEXT NOT NULL DEFAULT 'In-App Alert',
      enabled INTEGER NOT NULL DEFAULT 1,
      last_checked_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS alerts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workspace_id TEXT NOT NULL,
      rule_id INTEGER NOT NULL,
      rule_name TEXT NOT NULL,
      severity TEXT NOT NULL,
      title TEXT NOT NULL,
      explanation TEXT NOT NULL,
      baseline_method TEXT NOT NULL,
      metric_value REAL NOT NULL DEFAULT 0,
      baseline_value REAL NOT NULL DEFAULT 0,
      delta_pct REAL NOT NULL DEFAULT 0,
      acknowledged INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS automation_workflows (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workspace_id TEXT NOT NULL,
      name TEXT NOT NULL,
      natural_language_prompt TEXT NOT NULL,
      schedule_cron TEXT NOT NULL,
      schedule_label TEXT NOT NULL,
      steps_json TEXT NOT NULL DEFAULT '[]',
      recipient_email TEXT NOT NULL DEFAULT '',
      recipient_confirmed INTEGER NOT NULL DEFAULT 0,
      approved INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'draft',
      retry_count INTEGER NOT NULL DEFAULT 0,
      last_run_at TEXT,
      next_run_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS workflow_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workflow_id INTEGER NOT NULL,
      workspace_id TEXT NOT NULL,
      status TEXT NOT NULL,
      summary TEXT NOT NULL,
      duration_ms REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS generated_presentations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workspace_id TEXT NOT NULL,
      template_id TEXT NOT NULL DEFAULT 'executive_navy',
      title TEXT NOT NULL,
      subtitle TEXT NOT NULL DEFAULT '',
      prompt TEXT NOT NULL DEFAULT '',
      db_id TEXT NOT NULL DEFAULT 'retail_2025',
      slides_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_feedback (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workspace_id TEXT NOT NULL,
      run_id TEXT,
      rating INTEGER NOT NULL,
      comment TEXT NOT NULL DEFAULT '',
      correction_text TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workspace_id TEXT NOT NULL,
      actor TEXT NOT NULL,
      action TEXT NOT NULL,
      resource_type TEXT NOT NULL,
      resource_id TEXT NOT NULL,
      detail TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
  `);

  try {
    db.exec("ALTER TABLE generated_presentations ADD COLUMN template_id TEXT NOT NULL DEFAULT 'executive_navy'");
  } catch {
    // Column already exists
  }

  // Ensure default workspaces & starter business convention memories exist
  const ts = nowUtc();
  db.prepare(
    `INSERT OR IGNORE INTO workspaces (id, name, description, owner_email, memory_enabled, created_at)
     VALUES (?, ?, ?, ?, 1, ?)`,
  ).run(
    'default-workspace',
    'Primary Retail Analytics',
    'Default QueryPilot AI analytics workspace with retail_2025 & holiday_q4 datasets.',
    'analytics@querypilot.local',
    ts,
  );
  db.prepare(
    `INSERT OR IGNORE INTO workspaces (id, name, description, owner_email, memory_enabled, created_at)
     VALUES (?, ?, ?, ?, 1, ?)`,
  ).run(
    'finance-audit',
    'Executive Finance Audit',
    'Isolated workspace for executive margin reviews and board deliverables.',
    'finance@querypilot.local',
    ts,
  );

  const memCnt = db
    .prepare('SELECT COUNT(*) AS cnt FROM workspace_memories WHERE workspace_id = ?')
    .get('default-workspace') as { cnt: number };
  if (memCnt.cnt === 0) {
    const insMem = db.prepare(
      `INSERT INTO workspace_memories (workspace_id, category, memory_key, definition, enabled, usage_count, created_at)
       VALUES (?, ?, ?, ?, 1, 0, ?)`,
    );
    insMem.run(
      'default-workspace',
      'metric',
      'Net Revenue Definition',
      "Net revenue excludes orders with status = 'cancelled' unless cancellation analysis is explicitly requested.",
      ts,
    );
    insMem.run(
      'default-workspace',
      'convention',
      'Fiscal Currency & Rounding',
      'Format monetary metrics in USD rounded to 2 decimal places.',
      ts,
    );
  }

  // Ensure at least 2 starter monitoring rules exist so Monitoring & Alerts is immediately inspectable
  const ruleCnt = db
    .prepare('SELECT COUNT(*) AS cnt FROM monitoring_rules WHERE workspace_id = ?')
    .get('default-workspace') as { cnt: number };
  if (ruleCnt.cnt === 0) {
    const insRule = db.prepare(
      `INSERT INTO monitoring_rules
       (workspace_id, name, metric, dimension, dimension_value, operator, threshold, lookback_days, notify_channel, enabled, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
    );
    insRule.run(
      'default-workspace',
      'Regional Revenue Drop > 15% vs Trailing Baseline',
      'revenue',
      'region',
      '',
      'drop_pct_gt',
      15,
      30,
      'In-App Alert',
      ts,
    );
    insRule.run(
      'default-workspace',
      'Category Revenue Z-Score Anomaly Watch',
      'revenue',
      'category',
      '',
      'zscore_anomaly',
      1.65,
      60,
      'In-App Alert',
      ts,
    );
  }

  return db;
}

export function openCustomDatasetsDb(readOnly = false): DatabaseSync {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(CUSTOM_DATA_DB_PATH)) {
    const initDb = new DatabaseSync(CUSTOM_DATA_DB_PATH);
    initDb.close();
  }
  return readOnly
    ? new DatabaseSync(CUSTOM_DATA_DB_PATH, { readOnly: true })
    : new DatabaseSync(CUSTOM_DATA_DB_PATH);
}

export function listWorkspaces(): WorkspaceRecord[] {
  const db = openStateDb();
  try {
    const rows = db.prepare('SELECT * FROM workspaces ORDER BY created_at ASC').all() as Array<
      Record<string, unknown>
    >;
    return rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      description: String(r.description ?? ''),
      ownerEmail: String(r.owner_email ?? ''),
      memoryEnabled: Number(r.memory_enabled ?? 1) === 1,
      createdAt: String(r.created_at),
    }));
  } finally {
    db.close();
  }
}

export function createWorkspace(input: {
  name: string;
  description?: string;
  ownerEmail?: string;
}): WorkspaceRecord {
  const db = openStateDb();
  try {
    const slug = input.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 32);
    const id = `${slug || 'workspace'}-${Date.now().toString(36).slice(-4)}`;
    const ts = nowUtc();
    db.prepare(
      'INSERT INTO workspaces (id, name, description, owner_email, memory_enabled, created_at) VALUES (?, ?, ?, ?, 1, ?)',
    ).run(
      id,
      input.name.trim(),
      (input.description ?? '').trim(),
      (input.ownerEmail ?? 'analyst@querypilot.local').trim(),
      ts,
    );
    return {
      id,
      name: input.name.trim(),
      description: (input.description ?? '').trim(),
      ownerEmail: (input.ownerEmail ?? 'analyst@querypilot.local').trim(),
      memoryEnabled: true,
      createdAt: ts,
    };
  } finally {
    db.close();
  }
}

export function setWorkspaceMemoryEnabled(workspaceId: string, enabled: boolean): void {
  const db = openStateDb();
  try {
    db.prepare('UPDATE workspaces SET memory_enabled = ? WHERE id = ?').run(
      enabled ? 1 : 0,
      resolveWorkspaceId(workspaceId),
    );
  } finally {
    db.close();
  }
}

export function isWorkspaceMemoryEnabled(workspaceId: string): boolean {
  const db = openStateDb();
  try {
    const row = db
      .prepare('SELECT memory_enabled FROM workspaces WHERE id = ?')
      .get(resolveWorkspaceId(workspaceId)) as { memory_enabled?: number } | undefined;
    return row ? Number(row.memory_enabled ?? 1) === 1 : true;
  } finally {
    db.close();
  }
}

export function listWorkspaceMemories(workspaceId: string): WorkspaceMemoryItem[] {
  const db = openStateDb();
  try {
    const rows = db
      .prepare('SELECT * FROM workspace_memories WHERE workspace_id = ? ORDER BY id DESC')
      .all(resolveWorkspaceId(workspaceId)) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: Number(r.id),
      workspaceId: String(r.workspace_id),
      category: (String(r.category) as WorkspaceMemoryItem['category']) || 'metric',
      memoryKey: String(r.memory_key),
      definition: String(r.definition),
      enabled: Number(r.enabled ?? 1) === 1,
      usageCount: Number(r.usage_count ?? 0),
      lastUsedAt: r.last_used_at ? String(r.last_used_at) : null,
      createdAt: String(r.created_at),
    }));
  } finally {
    db.close();
  }
}

export function upsertWorkspaceMemory(input: {
  workspaceId: string;
  category: WorkspaceMemoryItem['category'];
  memoryKey: string;
  definition: string;
}): WorkspaceMemoryItem {
  const db = openStateDb();
  try {
    const wsId = resolveWorkspaceId(input.workspaceId);
    const ts = nowUtc();
    const existing = db
      .prepare('SELECT id FROM workspace_memories WHERE workspace_id = ? AND lower(memory_key) = lower(?)')
      .get(wsId, input.memoryKey.trim()) as { id?: number } | undefined;

    if (existing?.id) {
      db.prepare('UPDATE workspace_memories SET category = ?, definition = ?, enabled = 1 WHERE id = ?').run(
        input.category,
        input.definition.trim(),
        existing.id,
      );
      const updated = db.prepare('SELECT * FROM workspace_memories WHERE id = ?').get(existing.id) as Record<
        string,
        unknown
      >;
      return {
        id: Number(updated.id),
        workspaceId: String(updated.workspace_id),
        category: String(updated.category) as WorkspaceMemoryItem['category'],
        memoryKey: String(updated.memory_key),
        definition: String(updated.definition),
        enabled: Number(updated.enabled ?? 1) === 1,
        usageCount: Number(updated.usage_count ?? 0),
        lastUsedAt: updated.last_used_at ? String(updated.last_used_at) : null,
        createdAt: String(updated.created_at),
      };
    }

    const info = db
      .prepare(
        `INSERT INTO workspace_memories (workspace_id, category, memory_key, definition, enabled, usage_count, created_at)
         VALUES (?, ?, ?, ?, 1, 0, ?)`,
      )
      .run(wsId, input.category, input.memoryKey.trim(), input.definition.trim(), ts);
    return {
      id: Number(info.lastInsertRowid),
      workspaceId: wsId,
      category: input.category,
      memoryKey: input.memoryKey.trim(),
      definition: input.definition.trim(),
      enabled: true,
      usageCount: 0,
      lastUsedAt: null,
      createdAt: ts,
    };
  } finally {
    db.close();
  }
}

export function updateWorkspaceMemoryItem(
  id: number,
  workspaceId: string,
  patch: { memoryKey?: string; definition?: string; enabled?: boolean; category?: WorkspaceMemoryItem['category'] },
): void {
  const db = openStateDb();
  try {
    const wsId = resolveWorkspaceId(workspaceId);
    const cur = db
      .prepare('SELECT * FROM workspace_memories WHERE id = ? AND workspace_id = ?')
      .get(id, wsId) as Record<string, unknown> | undefined;
    if (!cur) return;
    db.prepare(
      'UPDATE workspace_memories SET category = ?, memory_key = ?, definition = ?, enabled = ? WHERE id = ? AND workspace_id = ?',
    ).run(
      patch.category ?? String(cur.category),
      patch.memoryKey !== undefined ? patch.memoryKey.trim() : String(cur.memory_key),
      patch.definition !== undefined ? patch.definition.trim() : String(cur.definition),
      patch.enabled !== undefined ? (patch.enabled ? 1 : 0) : Number(cur.enabled ?? 1),
      id,
      wsId,
    );
  } finally {
    db.close();
  }
}

export function markMemoriesUsed(workspaceId: string, memoryIds: number[]): void {
  if (memoryIds.length === 0) return;
  const db = openStateDb();
  try {
    const ts = nowUtc();
    const wsId = resolveWorkspaceId(workspaceId);
    const stmt = db.prepare(
      'UPDATE workspace_memories SET usage_count = usage_count + 1, last_used_at = ? WHERE id = ? AND workspace_id = ?',
    );
    for (const id of memoryIds) {
      stmt.run(ts, id, wsId);
    }
  } finally {
    db.close();
  }
}

export function deleteWorkspaceMemory(id: number, workspaceId: string): void {
  const db = openStateDb();
  try {
    db.prepare('DELETE FROM workspace_memories WHERE id = ? AND workspace_id = ?').run(
      id,
      resolveWorkspaceId(workspaceId),
    );
  } finally {
    db.close();
  }
}

export function resetWorkspaceMemories(workspaceId: string): void {
  const db = openStateDb();
  try {
    db.prepare('DELETE FROM workspace_memories WHERE workspace_id = ?').run(resolveWorkspaceId(workspaceId));
  } finally {
    db.close();
  }
}

export function recordAuditEvent(input: {
  workspaceId: string;
  actor?: string;
  action: string;
  resourceType: string;
  resourceId: string;
  detail?: string;
}): void {
  const db = openStateDb();
  try {
    db.prepare(
      `INSERT INTO audit_events (workspace_id, actor, action, resource_type, resource_id, detail, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      resolveWorkspaceId(input.workspaceId),
      input.actor ?? 'workspace-user',
      input.action,
      input.resourceType,
      input.resourceId,
      (input.detail ?? '').slice(0, 600),
      nowUtc(),
    );
  } finally {
    db.close();
  }
}

export function listAuditEvents(workspaceId: string, limit = 80): AuditEventRecord[] {
  const db = openStateDb();
  try {
    const rows = db
      .prepare('SELECT * FROM audit_events WHERE workspace_id = ? ORDER BY id DESC LIMIT ?')
      .all(resolveWorkspaceId(workspaceId), Math.min(limit, 200)) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: Number(r.id),
      workspaceId: String(r.workspace_id),
      actor: String(r.actor),
      action: String(r.action),
      resourceType: String(r.resource_type),
      resourceId: String(r.resource_id),
      detail: String(r.detail ?? ''),
      createdAt: String(r.created_at),
    }));
  } finally {
    db.close();
  }
}

export function saveConversationMessage(input: {
  conversationId: string;
  workspaceId: string;
  role: 'user' | 'assistant';
  content: string;
  sqlQuery?: string;
  agentRunId?: string | null;
  evidenceJson?: string;
}): number {
  const db = openStateDb();
  try {
    const wsId = resolveWorkspaceId(input.workspaceId);
    const ts = nowUtc();
    db.prepare(
      'INSERT OR IGNORE INTO conversations (id, workspace_id, title, created_at) VALUES (?, ?, ?, ?)',
    ).run(input.conversationId, wsId, input.content.slice(0, 80), ts);

    const info = db
      .prepare(
        `INSERT INTO messages (conversation_id, workspace_id, role, content, sql_query, agent_run_id, evidence_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.conversationId,
        wsId,
        input.role,
        input.content,
        input.sqlQuery ?? '',
        input.agentRunId ?? null,
        input.evidenceJson ?? '{}',
        ts,
      );
    return Number(info.lastInsertRowid);
  } finally {
    db.close();
  }
}

export function listConversationMessages(workspaceId: string, conversationId: string): ConversationMessage[] {
  const db = openStateDb();
  try {
    const rows = db
      .prepare(
        'SELECT * FROM messages WHERE workspace_id = ? AND conversation_id = ? ORDER BY id ASC LIMIT 60',
      )
      .all(resolveWorkspaceId(workspaceId), conversationId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: Number(r.id),
      conversationId: String(r.conversation_id),
      workspaceId: String(r.workspace_id),
      role: r.role === 'assistant' ? 'assistant' : 'user',
      content: String(r.content),
      sqlQuery: String(r.sql_query ?? ''),
      agentRunId: r.agent_run_id ? String(r.agent_run_id) : null,
      evidenceJson: String(r.evidence_json ?? '{}'),
      createdAt: String(r.created_at),
    }));
  } finally {
    db.close();
  }
}

export function createAgentRun(input: {
  id: string;
  workspaceId: string;
  dbId: SampleDbId;
  intent: string;
  objective: string;
}): void {
  const db = openStateDb();
  try {
    db.prepare(
      `INSERT INTO agent_runs (id, workspace_id, db_id, intent, objective, status, agents_used_json, summary, total_duration_ms, tokens_used, estimated_cost_usd, critical_review_passed, created_at)
       VALUES (?, ?, ?, ?, ?, 'running', '[]', '', 0, 0, 0, 1, ?)`,
    ).run(input.id, resolveWorkspaceId(input.workspaceId), input.dbId, input.intent, input.objective, nowUtc());
  } finally {
    db.close();
  }
}

export function finishAgentRun(input: {
  id: string;
  status: AgentRunRecord['status'];
  agentsUsed: string[];
  summary: string;
  totalDurationMs: number;
  tokensUsed: number;
  criticalReviewPassed: boolean;
}): void {
  const db = openStateDb();
  try {
    const costUsd = Math.round(((input.tokensUsed / 1_000_000) * 0.3) * 1_000_000) / 1_000_000;
    db.prepare(
      `UPDATE agent_runs
       SET status = ?, agents_used_json = ?, summary = ?, total_duration_ms = ?, tokens_used = ?, estimated_cost_usd = ?, critical_review_passed = ?
       WHERE id = ?`,
    ).run(
      input.status,
      JSON.stringify(input.agentsUsed),
      input.summary.slice(0, 1500),
      Math.round(input.totalDurationMs * 100) / 100,
      input.tokensUsed,
      costUsd,
      input.criticalReviewPassed ? 1 : 0,
      input.id,
    );
  } finally {
    db.close();
  }
}

export function recordAgentTask(input: {
  runId: string;
  agentName: string;
  stepTitle: string;
  status: AgentTaskRecord['status'];
  detail: string;
  durationMs: number;
}): void {
  const db = openStateDb();
  try {
    db.prepare(
      `INSERT INTO agent_tasks (run_id, agent_name, step_title, status, detail, duration_ms, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      input.runId,
      input.agentName,
      input.stepTitle,
      input.status,
      input.detail.slice(0, 800),
      Math.round(input.durationMs * 100) / 100,
      nowUtc(),
    );
  } finally {
    db.close();
  }
}

export function recordToolExecution(input: {
  runId: string;
  agentName: string;
  toolName: string;
  inputSummary: string;
  outputSummary: string;
  success: boolean;
  durationMs: number;
}): void {
  const db = openStateDb();
  try {
    db.prepare(
      `INSERT INTO tool_executions (run_id, agent_name, tool_name, input_summary, output_summary, success, duration_ms, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      input.runId,
      input.agentName,
      input.toolName,
      input.inputSummary.slice(0, 400),
      input.outputSummary.slice(0, 500),
      input.success ? 1 : 0,
      Math.round(input.durationMs * 100) / 100,
      nowUtc(),
    );
  } finally {
    db.close();
  }
}

export function getAgentObservabilitySummary(workspaceId: string) {
  const db = openStateDb();
  try {
    const wsId = resolveWorkspaceId(workspaceId);
    const runs = db
      .prepare('SELECT * FROM agent_runs WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 40')
      .all(wsId) as Array<Record<string, unknown>>;
    const tools = db
      .prepare(
        `SELECT te.* FROM tool_executions te
         JOIN agent_runs ar ON ar.id = te.run_id
         WHERE ar.workspace_id = ?
         ORDER BY te.id DESC LIMIT 120`,
      )
      .all(wsId) as Array<Record<string, unknown>>;
    const tasks = db
      .prepare(
        `SELECT at.* FROM agent_tasks at
         JOIN agent_runs ar ON ar.id = at.run_id
         WHERE ar.workspace_id = ?
         ORDER BY at.id DESC LIMIT 120`,
      )
      .all(wsId) as Array<Record<string, unknown>>;
    const feedback = db
      .prepare('SELECT * FROM user_feedback WHERE workspace_id = ? ORDER BY id DESC LIMIT 30')
      .all(wsId) as Array<Record<string, unknown>>;

    const totalRuns = runs.length;
    const completedRuns = runs.filter((r) => r.status === 'completed').length;
    const totalTools = tools.length;
    const okTools = tools.filter((t) => Number(t.success ?? 1) === 1).length;
    const reviewChecked = runs.filter((r) => Number(r.critical_review_passed ?? 1) === 1).length;

    return {
      totalRuns,
      agentCompletionRatePct: totalRuns > 0 ? Math.round((completedRuns / totalRuns) * 1000) / 10 : 100,
      toolCallSuccessRatePct: totalTools > 0 ? Math.round((okTools / totalTools) * 1000) / 10 : 100,
      verifiedEvidenceRatePct: totalRuns > 0 ? Math.round((reviewChecked / totalRuns) * 1000) / 10 : 100,
      avgRunDurationMs:
        totalRuns > 0
          ? Math.round((runs.reduce((s, r) => s + Number(r.total_duration_ms ?? 0), 0) / totalRuns) * 10) / 10
          : 0,
      recentRuns: runs.map((r) => ({
        id: String(r.id),
        intent: String(r.intent),
        objective: String(r.objective),
        status: String(r.status),
        agentsUsed: JSON.parse(String(r.agents_used_json || '[]')) as string[],
        summary: String(r.summary ?? ''),
        totalDurationMs: Number(r.total_duration_ms ?? 0),
        tokensUsed: Number(r.tokens_used ?? 0),
        estimatedCostUsd: Number(r.estimated_cost_usd ?? 0),
        criticalReviewPassed: Number(r.critical_review_passed ?? 1) === 1,
        createdAt: String(r.created_at),
      })),
      recentTasks: tasks.slice(0, 40).map((t) => ({
        id: Number(t.id),
        runId: String(t.run_id),
        agentName: String(t.agent_name),
        stepTitle: String(t.step_title),
        status: String(t.status),
        detail: String(t.detail ?? ''),
        durationMs: Number(t.duration_ms ?? 0),
      })),
      recentTools: tools.slice(0, 40).map((t) => ({
        id: Number(t.id),
        runId: String(t.run_id),
        agentName: String(t.agent_name),
        toolName: String(t.tool_name),
        success: Number(t.success ?? 1) === 1,
        durationMs: Number(t.duration_ms ?? 0),
        outputSummary: String(t.output_summary ?? ''),
      })),
      feedback: feedback.map((f) => ({
        id: Number(f.id),
        runId: f.run_id ? String(f.run_id) : null,
        rating: Number(f.rating),
        comment: String(f.comment ?? ''),
        correctionText: String(f.correction_text ?? ''),
        createdAt: String(f.created_at),
      })),
    };
  } finally {
    db.close();
  }
}

export function recordUserFeedback(input: {
  workspaceId: string;
  runId?: string | null;
  rating: number;
  comment?: string;
  correctionText?: string;
}): number {
  const db = openStateDb();
  try {
    const info = db
      .prepare(
        `INSERT INTO user_feedback (workspace_id, run_id, rating, comment, correction_text, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        resolveWorkspaceId(input.workspaceId),
        input.runId ?? null,
        Math.min(Math.max(1, Math.round(input.rating)), 5),
        (input.comment ?? '').slice(0, 500),
        (input.correctionText ?? '').slice(0, 500),
        nowUtc(),
      );
    return Number(info.lastInsertRowid);
  } finally {
    db.close();
  }
}
