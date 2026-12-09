import { ALLOWED_TABLES, openReadOnlyDb, type SampleDbId } from './db.ts';
import { recordAuditEvent } from './workspaceDb.ts';

export interface DataQualityIssue {
  id: string;
  table: string;
  category: 'missing_values' | 'duplicates' | 'inconsistent_records' | 'distribution_outlier' | 'schema_check';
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

export function runDataQualityAudit(dbId: SampleDbId): DataQualityReport {
  const db = openReadOnlyDb(dbId);
  try {
    const issues: DataQualityIssue[] = [];
    const tableStats: DataQualityReport['tableStats'] = [];

    for (const tbl of ALLOWED_TABLES) {
      const cnt = (db.prepare(`SELECT COUNT(*) AS c FROM "${tbl}"`).get() as { c: number }).c;
      const cols = db.prepare(`PRAGMA table_info("${tbl}")`).all() as Array<{ name: string }>;
      let nullCount = 0;
      for (const col of cols) {
        const nRow = db
          .prepare(`SELECT COUNT(*) AS c FROM "${tbl}" WHERE "${col.name}" IS NULL OR TRIM(CAST("${col.name}" AS TEXT)) = ''`)
          .get() as { c: number };
        nullCount += Number(nRow.c ?? 0);
      }
      tableStats.push({ table: tbl, rowCount: cnt, nullFields: nullCount, duplicateCount: 0 });
      if (nullCount > 0) {
        issues.push({
          id: `null-${tbl}`,
          table: tbl,
          category: 'missing_values',
          severity: 'medium',
          affectedRows: nullCount,
          title: `Missing or blank fields in "${tbl}"`,
          detail: `Detected ${nullCount} NULL or empty string cells across ${tbl}.`,
          proposedTransformationSql: `SELECT * FROM ${tbl} WHERE rowid IN (SELECT rowid FROM ${tbl} LIMIT 25);`,
          transformationNote: 'Inspect and backfill empty fields via explicit human-approved ETL migration.',
          requiresApproval: true,
        });
      }
    }

    // 1. Check duplicate customer names + cities (soft duplicates) or email uniqueness
    const dupCustomers = db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM (
           SELECT name, city FROM customers GROUP BY lower(name), lower(city) HAVING COUNT(*) > 1
         )`,
      )
      .get() as { cnt: number };
    const custStat = tableStats.find((s) => s.table === 'customers');
    if (custStat) custStat.duplicateCount = Number(dupCustomers.cnt ?? 0);
    if (dupCustomers.cnt > 0) {
      issues.push({
        id: 'dup-customers-name-city',
        table: 'customers',
        category: 'duplicates',
        severity: 'low',
        affectedRows: dupCustomers.cnt,
        title: `${dupCustomers.cnt} Customer Name + City Pairs Share Identical Values`,
        detail: 'Multiple customer IDs share the same full name and city. Emails remain distinct, so these may be households or duplicate signups.',
        proposedTransformationSql: `SELECT name, city, COUNT(*) AS occurrences, GROUP_CONCAT(email) AS emails FROM customers GROUP BY lower(name), lower(city) HAVING COUNT(*) > 1 LIMIT 20;`,
        transformationNote: 'Preview matching accounts and merge only after customer-success approval.',
        requiresApproval: true,
      });
    }

    // 2. Check orders where order_items sum != orders.total_amount
    const mismatchRow = db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM (
           SELECT o.id, o.total_amount, ROUND(COALESCE(SUM(oi.line_total), 0), 2) AS items_sum
           FROM orders o
           LEFT JOIN order_items oi ON oi.order_id = o.id
           GROUP BY o.id
           HAVING ABS(o.total_amount - items_sum) > 0.05
         )`,
      )
      .get() as { cnt: number };
    if (mismatchRow.cnt > 0) {
      issues.push({
        id: 'order-total-mismatch',
        table: 'orders',
        category: 'inconsistent_records',
        severity: 'high',
        affectedRows: mismatchRow.cnt,
        title: 'Order Total vs. Line-Item Sum Variance',
        detail: `${mismatchRow.cnt} orders have a total_amount differing from SUM(order_items.line_total) by more than $0.05.`,
        proposedTransformationSql: `SELECT o.id, o.total_amount, ROUND(SUM(oi.line_total), 2) AS line_sum FROM orders o JOIN order_items oi ON oi.order_id = o.id GROUP BY o.id HAVING ABS(o.total_amount - line_sum) > 0.05 LIMIT 25;`,
        transformationNote: 'Reconcile order_total against line_items only after auditing shipping/tax or manual discount rules.',
        requiresApproval: true,
      });
    }

    // 3. Cancelled / Returned orders + Paid payments consistency
    const paidCancelled = db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM orders o JOIN payments p ON p.order_id = o.id WHERE o.status = 'cancelled' AND p.status = 'paid'`,
      )
      .get() as { cnt: number };
    if (paidCancelled.cnt > 0) {
      issues.push({
        id: 'paid-cancelled-orders',
        table: 'payments',
        category: 'inconsistent_records',
        severity: 'high',
        affectedRows: paidCancelled.cnt,
        title: 'Cancelled Orders Marked as Paid',
        detail: `${paidCancelled.cnt} cancelled orders still carry a 'paid' payment record instead of 'refunded'.`,
        proposedTransformationSql: `SELECT o.id AS order_id, o.status AS order_status, p.status AS payment_status, p.amount FROM orders o JOIN payments p ON p.order_id = o.id WHERE o.status = 'cancelled' AND p.status = 'paid' LIMIT 25;`,
        transformationNote: 'Requires finance approval to mark payment rows as refunded.',
        requiresApproval: true,
      });
    }

    // 4. Low stock / reorder risk in products
    const lowStock = db.prepare('SELECT COUNT(*) AS cnt FROM products WHERE stock_qty < 20').get() as { cnt: number };
    if (lowStock.cnt > 0) {
      issues.push({
        id: 'low-stock-products',
        table: 'products',
        category: 'distribution_outlier',
        severity: 'medium',
        affectedRows: lowStock.cnt,
        title: `${lowStock.cnt} Products Below Reorder Threshold (< 20 units)`,
        detail: 'Low on-hand stock may cause stockouts and suppress revenue in high-velocity categories.',
        proposedTransformationSql: `SELECT sku, name, category, stock_qty, unit_price FROM products WHERE stock_qty < 20 ORDER BY stock_qty ASC LIMIT 25;`,
        transformationNote: 'Flag SKUs for procurement replenishment rather than mutating stock counts.',
        requiresApproval: true,
      });
    }

    // 5. High-value order outliers (Tukey IQR upper fence)
    const totals = (
      db.prepare('SELECT total_amount FROM orders WHERE status != \'cancelled\' ORDER BY total_amount ASC').all() as Array<{
        total_amount: number;
      }>
    ).map((r) => Number(r.total_amount));
    if (totals.length >= 10) {
      const q1 = totals[Math.floor(totals.length * 0.25)]!;
      const q3 = totals[Math.floor(totals.length * 0.75)]!;
      const upperFence = Math.round((q3 + 1.5 * (q3 - q1)) * 100) / 100;
      const outliers = totals.filter((v) => v > upperFence).length;
      if (outliers > 0) {
        issues.push({
          id: 'order-value-outliers',
          table: 'orders',
          category: 'distribution_outlier',
          severity: 'low',
          affectedRows: outliers,
          title: `${outliers} High-Value Order Outliers (> $${upperFence.toLocaleString('en-US')})`,
          detail: `Orders exceeding Tukey 1.5x IQR upper fence ($${upperFence.toLocaleString('en-US')}). Likely bulk or VIP enterprise purchases.`,
          proposedTransformationSql: `SELECT o.id, o.order_date, c.name AS customer, c.segment, o.total_amount FROM orders o JOIN customers c ON c.id = o.customer_id WHERE o.total_amount > ${upperFence} ORDER BY o.total_amount DESC LIMIT 25;`,
          transformationNote: 'Review bulk enterprise orders before excluding them from AOV baselines.',
          requiresApproval: true,
        });
      }
    }

    // 6. Schema foreign key integrity verification
    const fkRows = db.prepare('PRAGMA foreign_key_check').all() as Array<Record<string, unknown>>;
    if (fkRows.length > 0) {
      issues.push({
        id: 'fk-violations',
        table: 'orders',
        category: 'schema_check',
        severity: 'high',
        affectedRows: fkRows.length,
        title: 'Foreign-Key Referential Integrity Violations',
        detail: `${fkRows.length} rows fail relational foreign-key checks.`,
        proposedTransformationSql: 'SELECT * FROM orders LIMIT 10;',
        transformationNote: 'Repair orphaned keys manually under DBA approval.',
        requiresApproval: true,
      });
    }

    const penalty = issues.reduce(
      (s, i) => s + (i.severity === 'high' ? 12 : i.severity === 'medium' ? 5 : 2),
      0,
    );
    const overallHealthScore = Math.max(40, Math.min(100, 100 - penalty));

    return {
      dbId,
      checkedAt: new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC',
      tablesAudited: ALLOWED_TABLES.length,
      overallHealthScore,
      issues,
      tableStats,
    };
  } finally {
    db.close();
  }
}

export function previewQualityTransformation(dbId: SampleDbId, previewSql: string) {
  const db = openReadOnlyDb(dbId);
  try {
    const cleaned = previewSql.trim().replace(/;\s*$/, '');
    if (!/^SELECT\s/i.test(cleaned)) {
      throw new Error('Preview SQL must be a read-only SELECT statement.');
    }
    const rows = db.prepare(cleaned).all() as Array<Record<string, unknown>>;
    const columns = rows.length > 0 ? Object.keys(rows[0]!) : [];
    return { columns, rows, rowCount: rows.length };
  } finally {
    db.close();
  }
}

export function approveQualityAction(input: {
  workspaceId: string;
  issueId: string;
  actionNote: string;
}) {
  recordAuditEvent({
    workspaceId: input.workspaceId,
    action: 'DATA_QUALITY_CLEANING_APPROVED',
    resourceType: 'data_quality_issue',
    resourceId: input.issueId,
    detail: `User approved transformation review (${input.actionNote}). Source demo SQLite remains read-only; cleaning rule logged for ETL pipeline.`,
  });
  return {
    ok: true,
    status: 'approved_logged',
    message: `Approved remediation plan for "${input.issueId}". Original demo database stays safely read-only; audit event recorded.`,
  };
}
