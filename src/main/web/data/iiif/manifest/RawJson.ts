import { Diagnostic, ParseOptions } from './ManifestModel';

/**
 * Properties whose content is descriptive text only. A duplicate key inside them cannot change
 * structure, identity or geometry, so compatibility mode keeps the last value (as JSON.parse does)
 * and warns instead of rejecting the document.
 */
const DESCRIPTIVE = new Set(['label', 'metadata', 'summary', 'description', 'requiredStatement', 'attribution', 'navDate']);

interface Frame {
  /** Keys seen in this object; null for arrays. */
  keys: Set<string> | null;
  /** The property this container is the value of (inherited by array elements). */
  key?: string;
  descriptive: boolean;
}

export interface JsonReadResult {
  raw?: unknown;
  diagnostic?: Diagnostic;
  warnings: Diagnostic[];
}

/** Inspect tokens before JSON.parse loses duplicate keys. Never execute input. */
export function readJson(text: string, options: ParseOptions): JsonReadResult {
  const warnings: Diagnostic[] = [];
  const fail = (code: string, message: string): JsonReadResult => ({
    warnings,
    diagnostic: { code, message, path: '', severity: 'error', scope: 'document' },
  });
  if (typeof text !== 'string') { return fail('INVALID_JSON', 'Expected raw JSON text.'); }
  const limit = (n: number | undefined, fallback: number) =>
    typeof n === 'number' && isFinite(n) && n > 0 ? Math.floor(n) : fallback;
  if (text.length > limit(options.maxCharacters, 16 * 1024 * 1024)) {
    return fail('INPUT_LIMIT_EXCEEDED', 'Input exceeds the configured character limit.');
  }
  const stack: Frame[] = [];
  const token = /"(?:[^"\\]|\\[\s\S])*"|[{}\[\]:,]|[^\s{}\[\]:,"]+/g;
  let match: RegExpExecArray | null;
  let nodes = 0;
  let pendingKey: string | undefined;
  try {
    while ((match = token.exec(text)) !== null) {
      const value = match[0];
      if (value === '{' || value === '[') {
        if (++nodes > limit(options.maxNodes, 200000)) { return fail('INPUT_LIMIT_EXCEEDED', 'Too many containers.'); }
        const parent = stack[stack.length - 1];
        const key = parent && parent.keys === null ? parent.key : pendingKey;
        const descriptive = Boolean(parent && parent.descriptive) || (key !== undefined && DESCRIPTIVE.has(key));
        stack.push({ keys: value === '{' ? new Set<string>() : null, key, descriptive });
        pendingKey = undefined;
        if (stack.length > limit(options.maxDepth, 128)) { return fail('INPUT_LIMIT_EXCEEDED', 'JSON is too deeply nested.'); }
      } else if (value === '}' || value === ']') {
        stack.pop();
      } else if (value[0] === '"' && stack.length) {
        let next = token.lastIndex;
        while (next < text.length && /\s/.test(text[next])) { next++; }
        const frame = stack[stack.length - 1];
        if (text[next] === ':' && frame.keys) {
          const key = JSON.parse(value) as string;
          if (frame.keys.has(key)) {
            const message = `Duplicate property ${key} at offset ${match.index}.`;
            const harmless = frame.descriptive || DESCRIPTIVE.has(key);
            if (!harmless || options.mode === 'strict') { return fail('DUPLICATE_JSON_KEY', message); }
            warnings.push({ code: 'DUPLICATE_JSON_KEY', message, path: '', severity: 'warning', scope: 'document' });
          }
          frame.keys.add(key);
          pendingKey = key;
        }
      }
    }
    return { raw: JSON.parse(text), warnings };
  } catch (_) {
    return fail('INVALID_JSON', 'Input is not valid JSON.');
  }
}
