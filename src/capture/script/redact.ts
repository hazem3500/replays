import type { RedactionRules } from '../../shared/redaction.ts';
import { REDACTED } from '../../shared/network-bodies.ts';
import { isRecord } from '../../shared/validate.ts';
import { redactConsoleMessage, sanitizeEmbeddedUrls, sanitizeUrl } from '../sanitize.ts';
import type { CaseRunResult, CheckResult, RunScriptResult, SideRunResult } from './types.ts';

const MIN_SECRET_LENGTH = 6;
const SENSITIVE_STORAGE_KEY = /(?:token|auth|secret|session|jwt|password|passwd|cookie|credential|refresh|access|bearer|api[-_]?key)/i;
const JWT_LIKE = /^eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}$/;

const BEARER_HEADER = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{6,}/gi;
const COOKIE_LINE = /\b((?:set-)?cookie|authorization)\s*[:=]\s*[^\r\n]+/gi;
const SECRET_KV =
  /(["']?(?:password|passwd|cookie|cookies|storageState|access_token|refresh_token|id_token|api_key|api_token|secret|authorization)["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,}&;]+)/gi;

function collectCookieSecrets(cookies: unknown, found: Set<string>): void {
  if (!Array.isArray(cookies)) return;
  for (const item of cookies) {
    if (!isRecord(item) || typeof item.value !== 'string') continue;
    const trimmed = item.value.trim();
    if (trimmed.length >= MIN_SECRET_LENGTH) found.add(trimmed);
  }
}

function collectOriginSecrets(origins: unknown, found: Set<string>): void {
  if (!Array.isArray(origins)) return;
  for (const origin of origins) {
    if (!isRecord(origin) || !Array.isArray(origin.localStorage)) continue;
    for (const entry of origin.localStorage) {
      if (!isRecord(entry) || typeof entry.name !== 'string' || typeof entry.value !== 'string') continue;
      const trimmed = entry.value.trim();
      if (trimmed.length < MIN_SECRET_LENGTH) continue;
      if (SENSITIVE_STORAGE_KEY.test(entry.name) || JWT_LIKE.test(trimmed)) found.add(trimmed);
    }
  }
}

/** Extracts cookie values and sensitive localStorage values from a parsed Playwright storage state so logs never leak them. */
export function extractStateSecrets(state: unknown): string[] {
  if (!isRecord(state)) return [];
  const found = new Set<string>();
  collectCookieSecrets(state.cookies, found);
  collectOriginSecrets(state.origins, found);
  return [...found].sort((a, b) => b.length - a.length);
}

/** Redacts storage-state secrets, auth headers, cookies, passwords and sensitive URL parameters from output text. */
export function redactOutputText(text: string, secrets: readonly string[] = [], rules?: RedactionRules): string {
  let clean = text;
  for (const secret of secrets) {
    if (secret.length >= MIN_SECRET_LENGTH && clean.includes(secret)) clean = clean.replaceAll(secret, REDACTED);
  }
  clean = clean.replace(BEARER_HEADER, (_match, scheme: string) => `${scheme} ${REDACTED}`);
  clean = clean.replace(COOKIE_LINE, (_match, header: string) => `${header}: ${REDACTED}`);
  clean = clean.replace(SECRET_KV, (_match, prefix: string) => `${prefix}${REDACTED}`);
  clean = sanitizeEmbeddedUrls(clean, rules);
  return rules ? sanitizeEmbeddedUrls(redactConsoleMessage(clean, rules), rules) : clean;
}

/** Redacts secrets and sensitive patterns from one check result before local output or server upload. */
export function redactCheck(check: CheckResult, secrets: readonly string[], rules?: RedactionRules): CheckResult {
  const actual = typeof check.actual === 'string' ? redactOutputText(check.actual, secrets, rules) : check.actual;
  return {
    ...check,
    label: redactOutputText(check.label, secrets, rules),
    expected: redactOutputText(check.expected, secrets, rules),
    ...(actual === undefined ? {} : { actual }),
    ...(check.detail ? { detail: redactOutputText(check.detail, secrets, rules) } : {}),
  };
}

function redactSide(side: SideRunResult, secrets: readonly string[], rules?: RedactionRules): SideRunResult {
  return {
    ...side,
    origin: sanitizeUrl(side.origin, rules),
    checks: side.checks.map((check) => redactCheck(check, secrets, rules)),
    warnings: side.warnings.map((warning) => redactOutputText(warning, secrets, rules)),
    ...(side.error ? { error: redactOutputText(side.error, secrets, rules) } : {}),
  };
}

function redactCase(item: CaseRunResult, secrets: readonly string[], rules?: RedactionRules): CaseRunResult {
  return {
    ...item,
    title: redactOutputText(item.title, secrets, rules),
    sides: item.sides.map((side) => redactSide(side, secrets, rules)),
    ...(item.error ? { error: redactOutputText(item.error, secrets, rules) } : {}),
  };
}

/** Returns a copy of the run result with all cookies, storage-state secrets, passwords and URL tokens removed. */
export function sanitizeRunResult(result: RunScriptResult, secrets: readonly string[] = [], rules?: RedactionRules): RunScriptResult {
  return {
    ...result,
    title: redactOutputText(result.title, secrets, rules),
    cases: result.cases.map((item) => redactCase(item, secrets, rules)),
    warnings: result.warnings.map((warning) => redactOutputText(warning, secrets, rules)),
  };
}
