import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Edit3,
  Play,
  RotateCcw,
} from 'lucide-react';

export interface SqlEditorProps {
  sql: string;
  onChangeSql: (nextSql: string) => void;
  onRunQuery: () => void;
  onReset: () => void;
  isExecuting: boolean;
  explanation?: string;
  tablesUsed?: string[];
  validationError?: string | null;
}

const SQL_KEYWORDS = new Set([
  'SELECT', 'FROM', 'WHERE', 'JOIN', 'INNER', 'LEFT', 'RIGHT', 'ON', 'GROUP', 'BY',
  'ORDER', 'ASC', 'DESC', 'LIMIT', 'WITH', 'AS', 'AND', 'OR', 'NOT', 'IN', 'CASE',
  'WHEN', 'THEN', 'ELSE', 'END', 'DISTINCT', 'NULLIF', 'CAST', 'INTEGER', 'OVER',
  'PARTITION', 'HAVING', 'UNION', 'ALL',
]);

const SQL_FUNCTIONS = new Set([
  'SUM', 'AVG', 'COUNT', 'MIN', 'MAX', 'ROUND', 'STRFTIME', 'COALESCE', 'ROW_NUMBER',
  'RANK', 'DENSE_RANK',
]);

function highlightSqlTokens(line: string): React.ReactNode[] {
  if (!line) return ['\u00a0'];
  const tokens = line.split(/('[^']*'|\b[A-Za-z_][A-Za-z0-9_]*\b|\b\d+(?:\.\d+)?\b|--.*$)/g);
  return tokens.map((tok, idx) => {
    if (!tok) return null;
    if (tok.startsWith('--')) {
      return (
        <span key={idx} className="text-slate-500 italic">
          {tok}
        </span>
      );
    }
    if (tok.startsWith("'") && tok.endsWith("'")) {
      return (
        <span key={idx} className="text-emerald-400">
          {tok}
        </span>
      );
    }
    if (/^\d+(?:\.\d+)?$/.test(tok)) {
      return (
        <span key={idx} className="text-amber-300">
          {tok}
        </span>
      );
    }
    const upper = tok.toUpperCase();
    if (SQL_KEYWORDS.has(upper)) {
      return (
        <span key={idx} className="text-violet-400 font-semibold">
          {tok}
        </span>
      );
    }
    if (SQL_FUNCTIONS.has(upper)) {
      return (
        <span key={idx} className="text-sky-400">
          {tok}
        </span>
      );
    }
    return (
      <span key={idx} className="text-slate-100">
        {tok}
      </span>
    );
  });
}

export const SqlEditor: React.FC<SqlEditorProps> = ({
  sql,
  onChangeSql,
  onRunQuery,
  onReset,
  isExecuting,
  explanation,
  tablesUsed = [],
  validationError,
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const [copied, setCopied] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const lines = useMemo(() => {
    const raw = sql ? sql.split('\n') : ['-- Generated read-only SQLite SELECT query will appear here'];
    return raw;
  }, [sql]);

  const localSafetyWarning = useMemo(() => {
    if (validationError) return validationError;
    if (!sql.trim()) return null;
    if (/\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|TRUNCATE|PRAGMA|ATTACH)\b/i.test(sql)) {
      return 'Blocked keyword detected: only read-only SELECT statements are permitted.';
    }
    return null;
  }, [sql, validationError]);

  const handleCopy = async () => {
    if (!sql.trim()) return;
    try {
      await navigator.clipboard.writeText(sql);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked in restricted frame
    }
  };

  return (
    <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl overflow-hidden backdrop-blur-sm">
      {/* Toolbar */}
      <div className="px-4 py-3 border-b border-slate-200 dark:border-indigo-500/15 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              Generated SQL Editor
            </h3>
            {sql.trim() ? (
              localSafetyWarning ? (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-rose-600 dark:text-rose-400">
                  <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                  Validation Warning
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                  AST Validated · Read-Only
                </span>
              )
            ) : (
              <span className="text-xs text-slate-500 dark:text-slate-400">Awaiting SQL</span>
            )}
          </div>
          {explanation && (
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate max-w-2xl">
              {explanation}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setIsEditing((prev) => !prev);
              setTimeout(() => textareaRef.current?.focus(), 0);
            }}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
              isEditing
                ? 'bg-blue-600/15 border-blue-500/40 text-blue-700 dark:text-blue-300'
                : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
            }`}
          >
            <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
            {isEditing ? 'Done Editing' : 'Edit SQL'}
          </button>

          <button
            type="button"
            onClick={() => void handleCopy()}
            disabled={!sql.trim()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 whitespace-nowrap"
          >
            {copied ? (
              <Check className="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" />
            ) : (
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            {copied ? 'Copied' : 'Copy SQL'}
          </button>

          <button
            type="button"
            onClick={onReset}
            disabled={!sql.trim() || isExecuting}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            Reset
          </button>

          <button
            type="button"
            onClick={onRunQuery}
            disabled={!sql.trim() || isExecuting}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-gradient-to-r from-blue-600 to-violet-600 rounded-lg hover:from-blue-500 hover:to-violet-500 disabled:opacity-40 whitespace-nowrap"
          >
            <Play className="w-3 h-3" aria-hidden="true" />
            {isExecuting ? 'Running...' : 'Run Query'}
          </button>
        </div>
      </div>

      {/* Code Area with Line Numbers & Syntax Highlighting */}
      <div className="bg-[#060914] text-slate-100 font-mono text-xs leading-6 flex min-h-[164px] max-h-[340px] overflow-auto">
        {/* Line Numbers Gutter */}
        <div
          aria-hidden="true"
          className="py-3.5 px-3 text-right text-slate-600 select-none border-r border-slate-800/80 bg-[#050811] shrink-0 tabular-nums"
        >
          {lines.map((_, idx) => (
            <div key={idx}>{idx + 1}</div>
          ))}
        </div>

        {/* Highlighted Code or Editable Textarea */}
        {isEditing ? (
          <textarea
            ref={textareaRef}
            aria-label="Editable SQL Query"
            value={sql}
            onChange={(e) => onChangeSql(e.target.value)}
            spellCheck={false}
            rows={Math.max(7, lines.length)}
            placeholder="-- Enter a read-only SQLite SELECT query"
            className="w-full py-3.5 px-4 bg-transparent text-slate-100 font-mono text-xs leading-6 focus:outline-none resize-y"
          />
        ) : (
          <pre
            onClick={() => {
              setIsEditing(true);
              setTimeout(() => textareaRef.current?.focus(), 0);
            }}
            title="Click or press Edit SQL to modify query"
            className="flex-1 py-3.5 px-4 overflow-x-auto cursor-text"
          >
            {lines.map((line, idx) => (
              <div key={idx} className={!sql ? 'text-slate-500' : ''}>
                {sql ? highlightSqlTokens(line) : line}
              </div>
            ))}
          </pre>
        )}
      </div>

      {/* Footer Metadata */}
      <div className="px-4 py-2 bg-slate-50 dark:bg-[#080d1e] border-t border-slate-200 dark:border-indigo-500/15 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
        <span>Click code or Edit SQL to customize · Single SELECT / CTE · Max 500 rows</span>
        {tablesUsed.length > 0 && (
          <span className="font-mono">Tables: {tablesUsed.join(', ')}</span>
        )}
      </div>
    </section>
  );
};

export default SqlEditor;
