import { ManifestParseResult, ParseOptions, ParsedManifest, JsonObject } from './ManifestModel';
import { readJson } from './RawJson';
import { array, escapePointer, object, own, Reader, typeOf } from './Reader';
import { readPresentation2 } from './Presentation2Parser';
import { readPresentation3 } from './Presentation3Parser';

/** Terms whose redefinition would invalidate interpretation of compact IIIF JSON. */
const CORE_TERMS = new Set([
  'id', 'type', 'items', 'sequences', 'canvases', 'images', 'resource', 'body', 'target', 'on',
  'source', 'full', 'selector', 'value', 'motivation', 'service', 'profile', 'width', 'height',
  'label', 'metadata', 'summary', 'description', 'requiredStatement', 'rights', 'license',
  'attribution', 'annotations', 'otherContent', 'default', 'item', 'format',
]);

/** JSON-LD keywords that do not change how the compact IIIF terms above are interpreted. */
const HARMLESS_KEYWORDS = new Set(['@language', '@direction', '@version', '@vocab', '@protected']);

/**
 * Synchronous parse of compact Presentation 2/3 JSON. Does not perform JSON-LD expansion,
 * rendering, network requests, RDF writes, or annotation-coordinate conversion.
 */
export function parseManifest(rawText: string, options: ParseOptions = {}): ManifestParseResult {
  const result: ManifestParseResult = { status: 'rejected', rawText, diagnostics: [] };
  const decoded = readJson(rawText, options);
  result.diagnostics.push(...decoded.warnings);
  if (decoded.diagnostic) { result.diagnostics.push(decoded.diagnostic); return result; }
  result.raw = decoded.raw;
  if (!object(decoded.raw)) {
    result.diagnostics.push({ code: 'INVALID_ROOT', path: '', severity: 'error', scope: 'document', message: 'Expected a JSON object.' });
    return result;
  }
  const raw = decoded.raw;
  const type = typeOf(raw);
  result.resourceType = type;
  // Explicit non-manifest types must never be inferred as manifests from an items field.
  if (type && type !== 'Manifest' && type !== 'sc:Manifest') {
    result.status = 'not-manifest';
    result.diagnostics.push({ code: 'NOT_A_MANIFEST', path: own(raw, 'type') ? '/type' : '/@type', severity: 'info', scope: 'document', message: `Resource type ${type} is not a supported Manifest type.` });
    return result;
  }
  const contexts = array(raw['@context']);
  const contextVersions: number[] = [];
  contexts.forEach(c => {
    if (typeof c !== 'string') { return; }
    const m = /^https?:\/\/iiif\.io\/api\/presentation\/(2(?:\.1)?|3)\/context\.json$/.exec(c);
    if (m) { contextVersions.push(Number(m[1][0])); }
  });
  const v2Shape = own(raw, 'sequences') || type === 'sc:Manifest';
  const v3Shape = own(raw, 'items') || type === 'Manifest';
  const declared = contextVersions[0];
  const conflict = (v2Shape && v3Shape) || contextVersions.some(v => v !== declared)
    || (declared === 2 && v3Shape) || (declared === 3 && v2Shape);
  const version: 2 | 3 = declared === 2 || (!declared && v2Shape) ? 2 : 3;
  const reader = new Reader(version, options, result.diagnostics);
  if (conflict) { reader.issue('VERSION_CONFLICT', '/@context', 'error'); return result; }
  if (!declared) {
    // Unknown explicit IIIF versions must not be silently interpreted as v3.
    const unknownIiif = contexts.some(c => typeof c === 'string' && /^https?:\/\/iiif\.io\/api\/presentation\//.test(c));
    if (unknownIiif) { reader.issue('UNSUPPORTED_PRESENTATION_VERSION', '/@context', 'error'); return result; }
    if (options.mode === 'strict') { reader.issue('MISSING_CONTEXT', '/@context', 'error'); return result; }
    if (!v2Shape && !v3Shape) { reader.issue('UNKNOWN_DOCUMENT', '', 'error'); return result; }
    reader.issue('VERSION_INFERRED', '/@context');
  }
  if (!checkContexts(raw, reader)) { return result; }
  result.presentationVersion = version;
  const sequences = version === 2 ? readPresentation2(raw, reader) : [];
  const selectedSequence = options.sequenceIndex === undefined ? 0 : options.sequenceIndex;
  if (version === 2 && (!Number.isInteger(selectedSequence) || selectedSequence < 0 || selectedSequence >= sequences.length)) {
    reader.issue('INVALID_SEQUENCE_SELECTION', '/sequences', 'error'); return result;
  }
  const canvases = version === 2 ? sequences[selectedSequence].canvases : readPresentation3(raw, reader);
  if (!canvases.length) { reader.issue('NO_CANVASES', version === 2 ? '/sequences' : '/items'); }
  const manifest: ParsedManifest = {
    raw, path: '', version, sourceUrl: options.sourceUrl, selectedSequence, sequences, canvases,
    id: reader.nodeId(raw, '', 'document', 'MISSING_MANIFEST_ID'),
    ...reader.describe(raw, '', 'Untitled manifest'),
  };
  if (result.diagnostics.some(d => d.severity === 'error' && d.scope === 'document')) { return result; }
  result.manifest = manifest;
  result.status = result.diagnostics.some(d => d.severity === 'error') ? 'partial'
    : result.diagnostics.some(d => d.code === 'EXTERNAL_RESOURCE_REQUIRED') ? 'deferred' : 'accepted';
  return result;
}

/** Check inline contexts at every depth without fetching unknown context URLs. */
function checkContexts(root: JsonObject, reader: Reader): boolean {
  const pending: Array<{ value: unknown; path: string }> = [{ value: root, path: '' }];
  let valid = true;
  while (pending.length) {
    const entry = pending.pop()!;
    if (Array.isArray(entry.value)) {
      entry.value.forEach((value, i) => pending.push({ value, path: `${entry.path}/${i}` }));
    } else if (object(entry.value)) {
      const obj = entry.value;
      if (own(obj, '@context')) {
        const contexts = array(obj['@context']);
        contexts.forEach((context, i) => {
          if (!object(context)) { return; }
          Object.keys(context).forEach(term => {
            if (CORE_TERMS.has(term) || (term[0] === '@' && !HARMLESS_KEYWORDS.has(term)) || term === 'sc' || term === 'oa' || term === 'dctypes') {
              const path = `${entry.path}/@context${Array.isArray(obj['@context']) ? '/' + i : ''}/${escapePointer(term)}`;
              reader.issue('CORE_TERM_REDEFINED', path, 'error'); valid = false;
            }
          });
        });
      }
      Object.keys(obj).filter(k => k !== '@context').forEach(k =>
        pending.push({ value: obj[k], path: `${entry.path}/${escapePointer(k)}` }));
    }
  }
  return valid;
}
