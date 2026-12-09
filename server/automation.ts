import { Type } from '@google/genai';
import { getDashboardMetrics, type SampleDbId } from './db.ts';
import { generateGeminiJson, isGeminiConfigured } from './geminiClient.ts';
import {
  openStateDb,
  recordAuditEvent,
  resolveWorkspaceId,
  type AutomationWorkflowRecord,
  type WorkflowLogRecord,
} from './workspaceDb.ts';

function nowUtc(): string {
  return new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
}

export interface WorkflowStep {
  order: number;
  action: string;
  tool: string;
  description: string;
}

export async function parseNaturalLanguageWorkflow(prompt: string): Promise<{
  name: string;
  scheduleCron: string;
  scheduleLabel: string;
  steps: WorkflowStep[];
  requiresApproval: boolean;
}> {
  const q = prompt.toLowerCase();
  let scheduleCron = '0 9 * * 1';
  let scheduleLabel = 'Every Monday at 09:00 UTC';

  if (/\bdaily|every day|each morning\b/.test(q)) {
    scheduleCron = '0 9 * * *';
    scheduleLabel = 'Daily at 09:00 UTC';
  } else if (/\bhourly|every hour\b/.test(q)) {
    scheduleCron = '0 * * * *';
    scheduleLabel = 'Every hour';
  } else if (/\bmonthly|first of month\b/.test(q)) {
    scheduleCron = '0 9 1 * *';
    scheduleLabel = 'Monthly on day 1 at 09:00 UTC';
  }

  const steps: WorkflowStep[] = [
    {
      order: 1,
      action: 'query_period_metrics',
      tool: 'sql_intelligence',
      description: 'Execute read-only SQLite revenue & order comparisons across target periods.',
    },
  ];
  if (/\banomal|investigat|declin|drop\b/.test(q)) {
    steps.push({
      order: steps.length + 1,
      action: 'detect_anomalies_and_drivers',
      tool: 'data_detective',
      description: 'Run Z-score anomaly check and regional/category variance breakdown.',
    });
  }
  if (/\bforecast|predict\b/.test(q)) {
    steps.push({
      order: steps.length + 1,
      action: 'forecast_next_period',
      tool: 'forecasting_agent',
      description: 'Generate exponential smoothing forecast with 90% confidence intervals.',
    });
  }
  if (/\bpdf|report|export|presentation\b/.test(q)) {
    steps.push({
      order: steps.length + 1,
      action: 'compile_pdf_report',
      tool: 'report_agent',
      description: 'Compile findings, charts, and SQL evidence into a formatted PDF deliverable.',
    });
  }
  if (/\bnotify|email|alert|send\b/.test(q)) {
    steps.push({
      order: steps.length + 1,
      action: 'dispatch_confirmed_notification',
      tool: 'notification_dispatcher',
      description: 'Send summary notification strictly to the confirmed workspace recipient.',
    });
  }

  let name = prompt.trim().slice(0, 72) || 'Scheduled Analytics Workflow';

  if (isGeminiConfigured()) {
    try {
      const aiRes = await generateGeminiJson<{
        name: string;
        scheduleCron: string;
        scheduleLabel: string;
        steps: WorkflowStep[];
      }>({
        systemInstruction:
          'Convert the analytics workflow request into a concise workflow name, 5-field cron schedule, human schedule label, and safe read-only ordered steps.',
        prompt,
        schema: {
          type: Type.OBJECT,
          properties: {
            name: { type: Type.STRING },
            scheduleCron: { type: Type.STRING },
            scheduleLabel: { type: Type.STRING },
            steps: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  order: { type: Type.INTEGER },
                  action: { type: Type.STRING },
                  tool: { type: Type.STRING },
                  description: { type: Type.STRING },
                },
                required: ['order', 'action', 'tool', 'description'],
              },
            },
          },
          required: ['name', 'scheduleCron', 'scheduleLabel', 'steps'],
        },
      });
      if (aiRes.data.steps?.length > 0) {
        return {
          name: aiRes.data.name || name,
          scheduleCron: aiRes.data.scheduleCron || scheduleCron,
          scheduleLabel: aiRes.data.scheduleLabel || scheduleLabel,
          steps: aiRes.data.steps,
          requiresApproval: true,
        };
      }
    } catch {
      // Keep deterministic parse
    }
  }

  return {
    name,
    scheduleCron,
    scheduleLabel,
    steps,
    requiresApproval: true,
  };
}

export function listAutomations(workspaceId: string): AutomationWorkflowRecord[] {
  const db = openStateDb();
  try {
    const rows = db
      .prepare('SELECT * FROM automation_workflows WHERE workspace_id = ? ORDER BY id DESC')
      .all(resolveWorkspaceId(workspaceId)) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: Number(r.id),
      workspaceId: String(r.workspace_id),
      name: String(r.name),
      naturalLanguagePrompt: String(r.natural_language_prompt),
      scheduleCron: String(r.schedule_cron),
      scheduleLabel: String(r.schedule_label),
      stepsJson: String(r.steps_json ?? '[]'),
      recipientEmail: String(r.recipient_email ?? ''),
      recipientConfirmed: Number(r.recipient_confirmed ?? 0) === 1,
      approved: Number(r.approved ?? 0) === 1,
      status: (String(r.status) as AutomationWorkflowRecord['status']) || 'draft',
      retryCount: Number(r.retry_count ?? 0),
      lastRunAt: r.last_run_at ? String(r.last_run_at) : null,
      nextRunAt: r.next_run_at ? String(r.next_run_at) : null,
      createdAt: String(r.created_at),
    }));
  } finally {
    db.close();
  }
}

export function saveAutomationDraft(input: {
  workspaceId: string;
  name: string;
  naturalLanguagePrompt: string;
  scheduleCron: string;
  scheduleLabel: string;
  steps: WorkflowStep[];
  recipientEmail?: string;
}): AutomationWorkflowRecord {
  const db = openStateDb();
  try {
    const wsId = resolveWorkspaceId(input.workspaceId);
    const ts = nowUtc();
    const info = db
      .prepare(
        `INSERT INTO automation_workflows
         (workspace_id, name, natural_language_prompt, schedule_cron, schedule_label, steps_json, recipient_email, recipient_confirmed, approved, status, retry_count, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, 'draft', 0, ?)`,
      )
      .run(
        wsId,
        input.name.trim(),
        input.naturalLanguagePrompt.trim(),
        input.scheduleCron.trim(),
        input.scheduleLabel.trim(),
        JSON.stringify(input.steps),
        (input.recipientEmail ?? '').trim(),
        ts,
      );
    return {
      id: Number(info.lastInsertRowid),
      workspaceId: wsId,
      name: input.name.trim(),
      naturalLanguagePrompt: input.naturalLanguagePrompt.trim(),
      scheduleCron: input.scheduleCron.trim(),
      scheduleLabel: input.scheduleLabel.trim(),
      stepsJson: JSON.stringify(input.steps),
      recipientEmail: (input.recipientEmail ?? '').trim(),
      recipientConfirmed: false,
      approved: false,
      status: 'draft',
      retryCount: 0,
      lastRunAt: null,
      nextRunAt: null,
      createdAt: ts,
    };
  } finally {
    db.close();
  }
}

export function approveAndActivateAutomation(input: {
  workspaceId: string;
  id: number;
  recipientEmail?: string;
  recipientConfirmed: boolean;
  scheduleCron?: string;
  scheduleLabel?: string;
}): void {
  const wsId = resolveWorkspaceId(input.workspaceId);
  const db = openStateDb();
  try {
    const existing = db
      .prepare('SELECT * FROM automation_workflows WHERE id = ? AND workspace_id = ?')
      .get(input.id, wsId) as Record<string, unknown> | undefined;
    if (!existing) throw new Error('Workflow not found in workspace.');

    const email = (input.recipientEmail ?? String(existing.recipient_email ?? '')).trim();
    const steps = JSON.parse(String(existing.steps_json || '[]')) as WorkflowStep[];
    const needsRecipient = steps.some((s) =>
      /notify|email|mail|alert|send/i.test(`${s.action} ${s.tool} ${s.description}`),
    );
    if (!input.recipientConfirmed) {
      throw new Error('Explicit human approval and recipient confirmation are required before activating any workflow.');
    }
    if (needsRecipient && !email) {
      throw new Error(
        'Cannot activate notification workflow without a valid recipient email.',
      );
    }

    db.prepare(
      `UPDATE automation_workflows
       SET recipient_email = ?, recipient_confirmed = ?, approved = 1, status = 'active',
           schedule_cron = COALESCE(?, schedule_cron), schedule_label = COALESCE(?, schedule_label),
           next_run_at = 'Scheduled (Next Cron Window)'
       WHERE id = ? AND workspace_id = ?`,
    ).run(
      email,
      input.recipientConfirmed ? 1 : 0,
      input.scheduleCron ?? null,
      input.scheduleLabel ?? null,
      input.id,
      wsId,
    );

    recordAuditEvent({
      workspaceId: wsId,
      action: 'AUTOMATION_APPROVED',
      resourceType: 'automation_workflow',
      resourceId: String(input.id),
      detail: `Activated "${String(existing.name)}" (recipientConfirmed=${input.recipientConfirmed})`,
    });
  } finally {
    db.close();
  }
}

export function setAutomationStatus(
  workspaceId: string,
  id: number,
  status: 'active' | 'paused',
): void {
  const wsId = resolveWorkspaceId(workspaceId);
  const db = openStateDb();
  try {
    const row = db
      .prepare('SELECT approved FROM automation_workflows WHERE id = ? AND workspace_id = ?')
      .get(id, wsId) as { approved?: number } | undefined;
    if (!row) throw new Error('Workflow not found.');
    if (status === 'active' && Number(row.approved ?? 0) !== 1) {
      throw new Error('Workflow must pass human approval before activation.');
    }
    db.prepare('UPDATE automation_workflows SET status = ? WHERE id = ? AND workspace_id = ?').run(
      status,
      id,
      wsId,
    );
  } finally {
    db.close();
  }
}

export function deleteAutomation(workspaceId: string, id: number): void {
  const wsId = resolveWorkspaceId(workspaceId);
  const db = openStateDb();
  try {
    db.prepare('DELETE FROM workflow_logs WHERE workflow_id = ? AND workspace_id = ?').run(id, wsId);
    db.prepare('DELETE FROM automation_workflows WHERE id = ? AND workspace_id = ?').run(id, wsId);
  } finally {
    db.close();
  }
}

export function executeAutomationNow(
  workspaceId: string,
  id: number,
  dbId: SampleDbId,
): WorkflowLogRecord {
  const wsId = resolveWorkspaceId(workspaceId);
  const db = openStateDb();
  const started = performance.now();
  try {
    const wf = db
      .prepare('SELECT * FROM automation_workflows WHERE id = ? AND workspace_id = ?')
      .get(id, wsId) as Record<string, unknown> | undefined;
    if (!wf) throw new Error('Workflow not found.');
    if (Number(wf.approved ?? 0) !== 1) {
      throw new Error('Human approval required before running this workflow.');
    }

    const metrics = getDashboardMetrics(dbId);
    const months = metrics.monthlyRevenue;
    const latest = months[months.length - 1];
    const prev = months[months.length - 2];
    const deltaPct =
      latest && prev && prev.revenue > 0
        ? Math.round(((latest.revenue - prev.revenue) / prev.revenue) * 1000) / 10
        : 0;

    const summary = `Executed "${String(wf.name)}": Verified ${metrics.kpis.totalOrders} orders ($${metrics.kpis.totalRevenue.toLocaleString('en-US', { minimumFractionDigits: 2 })}). Latest period ${latest?.month ?? 'N/A'} vs prior: ${deltaPct >= 0 ? '+' : ''}${deltaPct}%.${
      Number(wf.recipient_confirmed) === 1 && wf.recipient_email
        ? ` Notification logged for confirmed recipient ${String(wf.recipient_email)}.`
        : ''
    }`;

    const durationMs = Math.round((performance.now() - started) * 100) / 100;
    const ts = nowUtc();
    db.prepare('UPDATE automation_workflows SET last_run_at = ?, retry_count = 0 WHERE id = ?').run(ts, id);

    const logInfo = db
      .prepare(
        `INSERT INTO workflow_logs (workflow_id, workspace_id, status, summary, duration_ms, created_at)
         VALUES (?, ?, 'success', ?, ?, ?)`,
      )
      .run(id, wsId, summary, durationMs, ts);

    return {
      id: Number(logInfo.lastInsertRowid),
      workflowId: id,
      workspaceId: wsId,
      status: 'success',
      summary,
      durationMs,
      createdAt: ts,
    };
  } finally {
    db.close();
  }
}

export function listWorkflowLogs(workspaceId: string): WorkflowLogRecord[] {
  const db = openStateDb();
  try {
    const rows = db
      .prepare('SELECT * FROM workflow_logs WHERE workspace_id = ? ORDER BY id DESC LIMIT 60')
      .all(resolveWorkspaceId(workspaceId)) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: Number(r.id),
      workflowId: Number(r.workflow_id),
      workspaceId: String(r.workspace_id),
      status: r.status === 'failed' ? 'failed' : 'success',
      summary: String(r.summary),
      durationMs: Number(r.duration_ms ?? 0),
      createdAt: String(r.created_at),
    }));
  } finally {
    db.close();
  }
}
