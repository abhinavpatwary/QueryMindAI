import sqlParserPkg from 'node-sql-parser';
import { ALLOWED_TABLES } from './db.ts';

const { Parser } = sqlParserPkg;
const parser = new Parser();

const MAX_ROWS = 500;
const ALLOWED_TABLE_SET = new Set<string>(ALLOWED_TABLES);

const FORBIDDEN_KEYWORDS_RE =
  /\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|REPLACE|TRUNCATE|PRAGMA|ATTACH|DETACH|VACUUM|REINDEX)\b/i;

const FORBIDDEN_SQLITE_INTERNALS_RE =
  /\b(sqlite_master|sqlite_schema|sqlite_temp_master|sqlite_temp_schema|load_extension|randomblob|zeroblob|fts3_tokenizer|readfile|writefile)\b/i;

export class SqlValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SqlValidationError';
  }
}

export interface ValidatedSqlResult {
  safeSql: string;
  tablesUsed: string[];
  limitApplied: number;
}

export function extractSqlText(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:sql)?\s*([\s\S]*?)```/i);
  return (fenced ? fenced[1] : trimmed).trim();
}

function collectNestedAstViolations(node: unknown, allowedSet: Set<string>, cteNames: Set<string>, foundTables: Set<string>): void {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) {
      collectNestedAstViolations(item, allowedSet, cteNames, foundTables);
    }
    return;
  }

  const record = node as Record<string, unknown>;
  if (typeof record.type === 'string') {
    const t = record.type.toLowerCase();
    if (['insert', 'update', 'delete', 'drop', 'create', 'alter', 'replace'].includes(t)) {
      throw new SqlValidationError(`Forbidden SQL operation '${t.toUpperCase()}' is not permitted.`);
    }
  }

  if (typeof record.table === 'string' && record.table.trim() && record.type !== 'column_ref') {
    const dbPrefix = typeof record.db === 'string' ? record.db.trim() : '';
    if (dbPrefix) {
      throw new SqlValidationError(`Cross-database reference '${dbPrefix}.${record.table}' is not allowed.`);
    }
    const tbl = record.table.trim().toLowerCase();
    if (!cteNames.has(tbl)) {
      if (!allowedSet.has(tbl)) {
        throw new SqlValidationError(
          `Table '${record.table}' is not in the allowed schema tables (${ALLOWED_TABLES.join(', ')}).`,
        );
      }
      foundTables.add(tbl);
    }
  }

  for (const val of Object.values(record)) {
    if (val && typeof val === 'object') {
      collectNestedAstViolations(val, allowedSet, cteNames, foundTables);
    }
  }
}

export function validateAndSanitizeSql(
  rawSql: string,
  options?: { extraAllowedTables?: string[] },
): ValidatedSqlResult {
  const cleaned = extractSqlText(rawSql).replace(/;\s*$/, '').trim();
  if (!cleaned) {
    throw new SqlValidationError('SQL query is empty.');
  }

  if (FORBIDDEN_KEYWORDS_RE.test(cleaned)) {
    throw new SqlValidationError('Only read-only SELECT queries are permitted.');
  }

  if (FORBIDDEN_SQLITE_INTERNALS_RE.test(cleaned)) {
    throw new SqlValidationError('Access to internal SQLite tables or unsafe functions is blocked.');
  }

  let ast: unknown;
  try {
    ast = parser.astify(cleaned, { database: 'Sqlite' });
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new SqlValidationError(`SQL syntax error: ${detail}`);
  }

  const statements = Array.isArray(ast) ? ast : [ast];
  if (statements.length !== 1) {
    throw new SqlValidationError('Only a single SQL SELECT statement is allowed.');
  }

  const stmt = statements[0] as Record<string, unknown>;
  if (!stmt || String(stmt.type).toLowerCase() !== 'select') {
    throw new SqlValidationError('Only read-only SELECT statements are permitted.');
  }

  // Collect CTE alias names so WITH cte AS (...) SELECT ... FROM cte passes table allow-list
  const cteNames = new Set<string>();
  if (Array.isArray(stmt.with)) {
    for (const cte of stmt.with) {
      if (cte && typeof cte === 'object') {
        const cteObj = cte as { name?: { value?: string } | string };
        const alias =
          typeof cteObj.name === 'string'
            ? cteObj.name
            : cteObj.name && typeof cteObj.name.value === 'string'
              ? cteObj.name.value
              : '';
        if (alias) cteNames.add(alias.toLowerCase());
      }
    }
  }

  const dynamicAllowed = new Set<string>(ALLOWED_TABLE_SET);
  if (Array.isArray(options?.extraAllowedTables)) {
    for (const t of options.extraAllowedTables) {
      const normalized = t.trim().toLowerCase();
      if (/^[a-z_][a-z0-9_]*$/.test(normalized)) {
        dynamicAllowed.add(normalized);
      }
    }
  }

  const foundTables = new Set<string>();
  collectNestedAstViolations(stmt, dynamicAllowed, cteNames, foundTables);

  // Enforce safe row cap <= 500
  let limitApplied = MAX_ROWS;
  let safeSql = cleaned;
  const limitMatch = cleaned.match(/\bLIMIT\s+(\d+)\s*$/i);
  if (limitMatch) {
    const requested = Number(limitMatch[1]);
    if (requested >= 1 && requested <= MAX_ROWS) {
      limitApplied = requested;
    } else {
      safeSql = cleaned.replace(/\bLIMIT\s+\d+\s*$/i, `LIMIT ${MAX_ROWS}`);
      limitApplied = MAX_ROWS;
    }
  } else {
    safeSql = `${cleaned} LIMIT ${MAX_ROWS}`;
  }

  return {
    safeSql,
    tablesUsed: Array.from(foundTables).sort(),
    limitApplied,
  };
}
