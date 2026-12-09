import { detectAnomalies } from './analytics.ts';
import { openReadOnlyDb, type SampleDbId } from './db.ts';
import {
  openStateDb,
  recordAuditEvent,
  resolveWorkspaceId,
  type AlertRecord,
  type MonitoringRuleRecord,
} from './workspaceDb.ts';

function nowUtc(): string {
  return new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
}

export function listMonitoringRules(workspaceId: string): MonitoringRuleRecord[] {
  const db = openStateDb();
  try {
    const rows = db
      .prepare('SELECT * FROM monitoring_rules WHERE workspace_id = ? ORDER BY id DESC')
      .all(resolveWorkspaceId(workspaceId)) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: Number(r.id),
      workspaceId: String(r.workspace_id),
      name: String(r.name),
      metric: String(r.metric) as MonitoringRuleRecord['metric'],
      dimension: String(r.dimension) as MonitoringRuleRecord['dimension'],
      dimensionValue: String(r.dimension_value ?? ''),
      operator: String(r.operator) as MonitoringRuleRecord['operator'],
      threshold: Number(r.threshold),
      lookbackDays: Number(r.lookback_days ?? 30),
      notifyChannel: String(r.notify_channel ?? 'In-App Alert'),
      enabled: Number(r.enabled ?? 1) === 1,
      lastCheckedAt: r.last_checked_at ? String(r.last_checked_at) : null,
      createdAt: String(r.created_at),
    }));
  } finally {
    db.close();
  }
}

export function createMonitoringRule(input: {
  workspaceId: string;
  name: string;
  metric: MonitoringRuleRecord['metric'];
  dimension: MonitoringRuleRecord['dimension'];
  dimensionValue?: string;
  operator: MonitoringRuleRecord['operator'];
  threshold: number;
  lookbackDays?: number;
  notifyChannel?: string;
}): MonitoringRuleRecord {
  const db = openStateDb();
  try {
    const wsId = resolveWorkspaceId(input.workspaceId);
    const ts = nowUtc();
    const info = db
      .prepare(
        `INSERT INTO monitoring_rules
         (workspace_id, name, metric, dimension, dimension_value, operator, threshold, lookback_days, notify_channel, enabled, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
      )
      .run(
        wsId,
        input.name.trim(),
        input.metric,
        input.dimension,
        (input.dimensionValue ?? '').trim(),
        input.operator,
        Number(input.threshold),
        Number(input.lookbackDays ?? 30),
        (input.notifyChannel ?? 'In-App Alert').trim(),
        ts,
      );
    recordAuditEvent({
      workspaceId: wsId,
      action: 'MONITORING_RULE_CREATED',
      resourceType: 'monitoring_rule',
      resourceId: String(info.lastInsertRowid),
      detail: input.name.trim(),
    });
    return {
      id: Number(info.lastInsertRowid),
      workspaceId: wsId,
      name: input.name.trim(),
      metric: input.metric,
      dimension: input.dimension,
      dimensionValue: (input.dimensionValue ?? '').trim(),
      operator: input.operator,
      threshold: Number(input.threshold),
      lookbackDays: Number(input.lookbackDays ?? 30),
      notifyChannel: (input.notifyChannel ?? 'In-App Alert').trim(),
      enabled: true,
      lastCheckedAt: null,
      createdAt: ts,
    };
  } finally {
    db.close();
  }
}

export function toggleMonitoringRule(workspaceId: string, id: number, enabled: boolean): void {
  const db = openStateDb();
  try {
    db.prepare('UPDATE monitoring_rules SET enabled = ? WHERE id = ? AND workspace_id = ?').run(
      enabled ? 1 : 0,
      id,
      resolveWorkspaceId(workspaceId),
    );
  } finally {
    db.close();
  }
}

export function deleteMonitoringRule(workspaceId: string, id: number): void {
  const db = openStateDb();
  try {
    db.prepare('DELETE FROM monitoring_rules WHERE id = ? AND workspace_id = ?').run(
      id,
      resolveWorkspaceId(workspaceId),
    );
  } finally {
    db.close();
  }
}

export function listWorkspaceAlerts(workspaceId: string): AlertRecord[] {
  const db = openStateDb();
  try {
    const rows = db
      .prepare('SELECT * FROM alerts WHERE workspace_id = ? ORDER BY id DESC LIMIT 100')
      .all(resolveWorkspaceId(workspaceId)) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: Number(r.id),
      workspaceId: String(r.workspace_id),
      ruleId: Number(r.rule_id),
      ruleName: String(r.rule_name),
      severity: (String(r.severity) as AlertRecord['severity']) || 'medium',
      title: String(r.title),
      explanation: String(r.explanation),
      baselineMethod: String(r.baseline_method),
      metricValue: Number(r.metric_value ?? 0),
      baselineValue: Number(r.baseline_value ?? 0),
      deltaPct: Number(r.delta_pct ?? 0),
      acknowledged: Number(r.acknowledged ?? 0) === 1,
      createdAt: String(r.created_at),
    }));
  } finally {
    db.close();
  }
}

export function acknowledgeAlert(workspaceId: string, id: number): void {
  const db = openStateDb();
  try {
    db.prepare('UPDATE alerts SET acknowledged = 1 WHERE id = ? AND workspace_id = ?').run(
      id,
      resolveWorkspaceId(workspaceId),
    );
  } finally {
    db.close();
  }
}

export function evaluateMonitoringRules(workspaceId: string, dbId: SampleDbId): AlertRecord[] {
  const wsId = resolveWorkspaceId(workspaceId);
  const rules = listMonitoringRules(wsId).filter((r) => r.enabled);
  const dataDb = openReadOnlyDb(dbId);
  const stateDb = openStateDb();
  const createdAlerts: AlertRecord[] = [];
  const ts = nowUtc();

  try {
    const months = dataDb
      .prepare("SELECT DISTINCT strftime('%Y-%m', order_date) AS ym FROM orders ORDER BY ym ASC")
      .all() as Array<{ ym: string }>;
    const currentMonth = months[months.length - 1]?.ym ?? '2025-12';
    const priorMonths = months.slice(-4, -1).map((m) => m.ym);

    const insAlert = stateDb.prepare(
      `INSERT INTO alerts
       (workspace_id, rule_id, rule_name, severity, title, explanation, baseline_method, metric_value, baseline_value, delta_pct, acknowledged, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
    );

    for (const rule of rules) {
      stateDb.prepare('UPDATE monitoring_rules SET last_checked_at = ? WHERE id = ?').run(ts, rule.id);

      if (rule.operator === 'zscore_anomaly') {
        const report = detectAnomalies(dbId, rule.metric === 'orders' ? 'orders' : 'revenue');
        const topAnom = report.anomalies[0];
        if (topAnom && Math.abs(topAnom.zScore) >= rule.threshold) {
          const deltaPct =
            topAnom.rollingAvg > 0
              ? Math.round(((topAnom.value - topAnom.rollingAvg) / topAnom.rollingAvg) * 1000) / 10
              : 0;
          const title = `${topAnom.period} ${rule.metric} ${topAnom.direction} (${deltaPct >= 0 ? '+' : ''}${deltaPct}%)`;
          const info = insAlert.run(
            wsId,
            rule.id,
            rule.name,
            topAnom.severity === 'high' ? 'high' : 'medium',
            title,
            topAnom.explanation,
            report.methodSummary,
            topAnom.value,
            topAnom.rollingAvg,
            deltaPct,
            ts,
          );
          createdAlerts.push({
            id: Number(info.lastInsertRowid),
            workspaceId: wsId,
            ruleId: rule.id,
            ruleName: rule.name,
            severity: topAnom.severity === 'high' ? 'high' : 'medium',
            title,
            explanation: topAnom.explanation,
            baselineMethod: report.methodSummary,
            metricValue: topAnom.value,
            baselineValue: topAnom.rollingAvg,
            deltaPct,
            acknowledged: false,
            createdAt: ts,
          });
        }
        continue;
      }

      // Compare current month vs trailing 3-month baseline across chosen dimension
      if (priorMonths.length === 0) continue;
      const priorList = priorMonths.map((m) => `'${m}'`).join(',');

      // Clean direct query per dimension
      const dimSql =
        rule.dimension === 'region'
          ? `SELECT r.name AS seg,
               ROUND(COALESCE(SUM(CASE WHEN strftime('%Y-%m', o.order_date) = '${currentMonth}' THEN ${rule.metric === 'orders' ? '1' : 'o.total_amount'} ELSE 0 END), 0), 2) AS curr_val,
               ROUND(COALESCE(SUM(CASE WHEN strftime('%Y-%m', o.order_date) IN (${priorList}) THEN ${rule.metric === 'orders' ? '1' : 'o.total_amount'} ELSE 0 END), 0) / ${priorMonths.length}.0, 2) AS base_val
             FROM orders o JOIN regions r ON r.id = o.region_id
             WHERE o.status != 'cancelled'
             GROUP BY r.name`
          : rule.dimension === 'category'
            ? `SELECT p.category AS seg,
                 ROUND(COALESCE(SUM(CASE WHEN strftime('%Y-%m', o.order_date) = '${currentMonth}' THEN oi.line_total ELSE 0 END), 0), 2) AS curr_val,
                 ROUND(COALESCE(SUM(CASE WHEN strftime('%Y-%m', o.order_date) IN (${priorList}) THEN oi.line_total ELSE 0 END), 0) / ${priorMonths.length}.0, 2) AS base_val
               FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN products p ON p.id = oi.product_id
               WHERE o.status != 'cancelled'
               GROUP BY p.category`
            : `SELECT 'Overall' AS seg,
                 ROUND(COALESCE(SUM(CASE WHEN strftime('%Y-%m', o.order_date) = '${currentMonth}' THEN ${rule.metric === 'orders' ? '1' : 'o.total_amount'} ELSE 0 END), 0), 2) AS curr_val,
                 ROUND(COALESCE(SUM(CASE WHEN strftime('%Y-%m', o.order_date) IN (${priorList}) THEN ${rule.metric === 'orders' ? '1' : 'o.total_amount'} ELSE 0 END), 0) / ${priorMonths.length}.0, 2) AS base_val
               FROM orders o
               WHERE o.status != 'cancelled'`;

      const segRows = dataDb.prepare(dimSql).all() as Array<{
        seg: string;
        curr_val: number;
        base_val: number;
      }>;

      for (const sr of segRows) {
        if (rule.dimensionValue && sr.seg.toLowerCase() !== rule.dimensionValue.toLowerCase()) continue;
        const curr = Number(sr.curr_val ?? 0);
        const base = Number(sr.base_val ?? 0);
        const deltaPct = base > 0 ? Math.round(((curr - base) / base) * 1000) / 10 : 0;

        const triggered =
          (rule.operator === 'drop_pct_gt' && deltaPct < -Math.abs(rule.threshold)) ||
          (rule.operator === 'below_target' && curr < rule.threshold) ||
          (rule.operator === 'above_target' && curr > rule.threshold);

        if (triggered) {
          const title = `${sr.seg} ${rule.metric} ${deltaPct < 0 ? `${Math.abs(deltaPct)}% below` : 'crossed threshold vs'} baseline (${currentMonth})`;
          const explanation = `${sr.seg} recorded ${curr.toLocaleString('en-US')} in ${currentMonth} vs. trailing ${priorMonths.length}-month average of ${base.toLocaleString('en-US')}. Open Root Cause Analysis to inspect contributing SKUs and segments.`;
          const baselineMethod = `Trailing ${priorMonths.length}-month mean (${priorMonths.join(', ')}) compared against ${currentMonth}.`;
          const info = insAlert.run(
            wsId,
            rule.id,
            rule.name,
            Math.abs(deltaPct) >= 25 ? 'high' : 'medium',
            title,
            explanation,
            baselineMethod,
            curr,
            base,
            deltaPct,
            ts,
          );
          createdAlerts.push({
            id: Number(info.lastInsertRowid),
            workspaceId: wsId,
            ruleId: rule.id,
            ruleName: rule.name,
            severity: Math.abs(deltaPct) >= 25 ? 'high' : 'medium',
            title,
            explanation,
            baselineMethod,
            metricValue: curr,
            baselineValue: base,
            deltaPct,
            acknowledged: false,
            createdAt: ts,
          });
        }
      }
    }

    return createdAlerts;
  } finally {
    dataDb.close();
    stateDb.close();
  }
}
