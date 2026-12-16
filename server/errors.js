/**
 * Structured TRACE errors and diagnostic helpers.
 *
 * Error categories are deliberately explicit. Engine layers attach diagnostic
 * metadata when they have it; the HTTP and UI layers never invent missing
 * locations, columns, or categories from HTTP status codes.
 */

export const DIAGNOSTIC_CATEGORIES = Object.freeze({
  SYNTAX: 'Syntax Error',
  COMPILE: 'Compilation Error',
  RUNTIME: 'Runtime Error',
  INVALID_INPUT: 'Invalid Input',
  TIMEOUT: 'Execution Timeout',
  DEBUGGER: 'Internal Debugger Error',
});

export class TraceError extends Error {
  constructor(message, opts = {}) {
    super(message || 'TRACE could not complete the request.');
    this.name = opts.name || 'TraceError';
    if (opts.status != null) this.status = opts.status;
    if (opts.code) this.code = opts.code;
    if (opts.category) this.category = opts.category;
    if (opts.phase) this.phase = opts.phase;
    for (const key of [
      'diagnostic', 'diagnostics', 'line', 'column', 'endLine', 'endColumn',
      'file', 'origin', 'sourceExcerpt', 'details', 'stackTrace', 'errorType',
    ]) {
      if (opts[key] !== undefined) this[key] = opts[key];
    }
  }
}

export function userInputError(message, opts = {}) {
  return new TraceError(message, {
    status: 400,
    code: opts.code || 'INVALID_INPUT',
    category: DIAGNOSTIC_CATEGORIES.INVALID_INPUT,
    ...opts,
  });
}

export function debuggerError(message, opts = {}) {
  return new TraceError(message, {
    status: opts.status ?? 500,
    code: opts.code || 'DEBUGGER_ERROR',
    category: DIAGNOSTIC_CATEGORIES.DEBUGGER,
    ...opts,
  });
}

export function timeoutError(message, opts = {}) {
  return new TraceError(message || 'The debugger did not respond in time. The program may be stuck in a long loop.', {
    status: 504,
    code: 'EXECUTION_TIMEOUT',
    category: DIAGNOSTIC_CATEGORIES.TIMEOUT,
    phase: opts.phase || 'execution',
    ...opts,
  });
}

/**
 * Build the JSON-safe diagnostic payload used by session state and errors.
 * Undefined fields are omitted; null means "not supplied by the engine".
 */
export function makeDiagnostic({
  category,
  errorType = null,
  message = '',
  file = null,
  line = null,
  column = null,
  endLine = null,
  endColumn = null,
  origin = 'user',
  sourceExcerpt = null,
  code = null,
  details = null,
  stackTrace = null,
  phase = null,
} = {}) {
  const diag = {
    category: category || DIAGNOSTIC_CATEGORIES.DEBUGGER,
    errorType: errorType || null,
    message: String(message || ''),
    file: file || null,
    line: Number.isInteger(line) && line > 0 ? line : null,
    column: Number.isInteger(column) && column >= 0 ? column : null,
    endLine: Number.isInteger(endLine) && endLine > 0 ? endLine : null,
    endColumn: Number.isInteger(endColumn) && endColumn >= 0 ? endColumn : null,
    origin: origin === 'generated' ? 'generated' : origin === 'unknown' ? 'unknown' : 'user',
  };
  if (sourceExcerpt != null && sourceExcerpt !== '') diag.sourceExcerpt = String(sourceExcerpt);
  if (code != null && code !== '') diag.code = String(code);
  if (details != null && details !== '') diag.details = String(details);
  if (stackTrace != null && stackTrace !== '') diag.stackTrace = String(stackTrace);
  if (phase) diag.phase = String(phase);
  return diag;
}

/** Attach structured diagnostic metadata to a JS Error thrown by an adapter. */
export function attachDiagnostic(err, payload = {}) {
  const error = err instanceof Error ? err : new Error(String(err || 'Execution failed.'));
  const diagnostic = payload.diagnostic || makeDiagnostic({
    category: payload.category,
    errorType: payload.errorType,
    message: payload.message || error.message,
    file: payload.file,
    line: payload.line,
    column: payload.column,
    endLine: payload.endLine,
    endColumn: payload.endColumn,
    origin: payload.origin,
    sourceExcerpt: payload.sourceExcerpt,
    code: payload.code,
    details: payload.details ?? payload.traceback,
    stackTrace: payload.stackTrace,
    phase: payload.phase,
  });
  error.category = diagnostic.category;
  error.phase = payload.phase || diagnostic.phase || undefined;
  error.line = diagnostic.line;
  error.column = diagnostic.column;
  error.file = diagnostic.file;
  error.origin = diagnostic.origin;
  error.code = payload.code || error.code;
  error.diagnostic = diagnostic;
  error.diagnostics = Array.isArray(payload.diagnostics) && payload.diagnostics.length
    ? payload.diagnostics
    : [diagnostic];
  for (const key of ['endLine', 'endColumn', 'sourceExcerpt', 'details', 'stackTrace', 'errorType']) {
    const value = payload[key] ?? diagnostic[key === 'errorType' ? 'errorType' : key];
    if (value !== undefined) error[key] = value;
  }
  return error;
}

export function errorEnvelope(e) {
  const category = e?.category;
  const inferredStatus = category === DIAGNOSTIC_CATEGORIES.SYNTAX
    || category === DIAGNOSTIC_CATEGORIES.COMPILE
    || category === DIAGNOSTIC_CATEGORIES.RUNTIME
    || category === DIAGNOSTIC_CATEGORIES.INVALID_INPUT
    ? 400
    : category === DIAGNOSTIC_CATEGORIES.TIMEOUT
      ? 504
      : category === DIAGNOSTIC_CATEGORIES.DEBUGGER
        ? 500
        : /not found|Unknown language|Write some code|Could not find|No conventional|Testcase:/i.test(String(e?.message || ''))
          ? 400
          : 500;
  const status = Number.isInteger(e?.status) && e.status >= 400 && e.status < 600
    ? e.status
    : inferredStatus;
  const payload = {
    error: e?.message || 'Internal error',
  };
  for (const key of [
    'code', 'category', 'phase', 'diagnostic', 'diagnostics', 'line', 'column',
    'endLine', 'endColumn', 'file', 'origin', 'sourceExcerpt', 'details',
    'stackTrace', 'errorType',
  ]) {
    if (e?.[key] !== undefined) payload[key] = e[key];
  }
  return { status, payload };
}
