import { Diagnostic, ParseOptions } from './ManifestModel';

/** Inspect tokens before JSON.parse loses duplicate keys. Never execute input. */
export function readJson(text: string, options: ParseOptions): { raw?: unknown; diagnostic?: Diagnostic } {
  const fail = (code: string, message: string) => ({
    diagnostic: { code, message, path: '', severity: 'error' as 'error', scope: 'document' as 'document' },
  });
  if (typeof text !== 'string') { return fail('INVALID_JSON', 'Expected raw JSON text.'); }
  const limit = (n: number | undefined, fallback: number) =>
    typeof n === 'number' && isFinite(n) && n > 0 ? Math.floor(n) : fallback;
  if (text.length > limit(options.maxCharacters, 16 * 1024 * 1024)) {
    return fail('INPUT_LIMIT_EXCEEDED', 'Input exceeds the configured character limit.');
  }
  const stack: Array<Set<string> | null> = [];
  const token = /"(?:[^"\\]|\\[\s\S])*"|[{}\[\]:,]|[^\s{}\[\]:,"]+/g;
  let match: RegExpExecArray | null;
  let nodes = 0;
  try {
    while ((match = token.exec(text)) !== null) {
      const value = match[0];
      if (value === '{' || value === '[') {
        if (++nodes > limit(options.maxNodes, 200000)) { return fail('INPUT_LIMIT_EXCEEDED', 'Too many containers.'); }
        stack.push(value === '{' ? new Set<string>() : null);
        if (stack.length > limit(options.maxDepth, 128)) { return fail('INPUT_LIMIT_EXCEEDED', 'JSON is too deeply nested.'); }
      } else if (value === '}' || value === ']') {
        stack.pop();
      } else if (value[0] === '"' && stack.length) {
        let next = token.lastIndex;
        while (next < text.length && /\s/.test(text[next])) { next++; }
        const keys = stack[stack.length - 1];
        if (text[next] === ':' && keys) {
          const key = JSON.parse(value) as string;
          if (keys.has(key)) { return fail('DUPLICATE_JSON_KEY', `Duplicate property ${key} at offset ${match.index}.`); }
          keys.add(key);
        }
      }
    }
    return { raw: JSON.parse(text) };
  } catch (_) {
    return fail('INVALID_JSON', 'Input is not valid JSON.');
  }
}
