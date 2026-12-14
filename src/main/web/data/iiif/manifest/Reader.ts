import {
  AnnotationPage, ContentBody, Description, Diagnostic, ImageService, JsonObject, LanguageMap,
  ManifestCanvas, Painting, ParseOptions, Scope, SourceNode, Target,
} from './ManifestModel';

export const object = (v: unknown): v is JsonObject => v !== null && typeof v === 'object' && !Array.isArray(v);
export const own = (v: JsonObject, k: string) => Object.prototype.hasOwnProperty.call(v, k);
export const escapePointer = (s: string) => s.replace(/~/g, '~0').replace(/\//g, '~1');
export const array = (v: unknown): unknown[] => v === undefined ? [] : Array.isArray(v) ? v : [v];
export const text = (v: unknown): string | undefined => typeof v === 'string' ? v : undefined;
export const typeOf = (v: JsonObject): string | undefined => text(v.type) || text(v['@type']);

export class Reader {
  constructor(public readonly version: 2 | 3, public readonly options: ParseOptions,
    public readonly diagnostics: Diagnostic[]) {}

  issue(code: string, path: string, severity: Diagnostic['severity'] = 'warning', scope: Scope = 'document', message = code) {
    this.diagnostics.push({ code, path, severity, scope, message });
  }

  /** Only structural lists use compatibility coercion. Arbitrary properties are never coerced. */
  list(value: unknown, path: string, scope: Scope = 'document', required = false): unknown[] {
    if (Array.isArray(value)) { return value; }
    if (value === undefined && !required) { return []; }
    if (object(value) && this.options.mode !== 'strict') {
      this.issue('SINGLETON_COERCED', path);
      return [value];
    }
    this.issue('INVALID_ARRAY', path, 'error', scope);
    return [];
  }

  id(value: unknown, path: string, scope: Scope = 'document', requiredCode?: string): string | undefined {
    if (typeof value !== 'string' || !value.trim()) {
      if (requiredCode || value !== undefined) { this.issue(requiredCode || 'INVALID_ID', path, 'error', scope); }
      return undefined;
    }
    // Preserve opaque identifiers byte-for-byte; URL objects are only used to validate/resolve.
    if (/^https?:\/\//i.test(value)) {
      try {
        const u = new URL(value);
        if (u.username || u.password || /[\s\u0000-\u001f]/.test(value)) { throw new Error('Unsafe URL'); }
        return value;
      } catch (_) { this.issue('UNSAFE_RESOURCE_URL', path, 'error', scope); return undefined; }
    }
    if (/^[a-z][a-z0-9+.-]*:/i.test(value) || /^[\s\u0000-\u001f]*\/\//.test(value)) {
      this.issue('UNSAFE_RESOURCE_URL', path, 'error', scope); return undefined;
    }
    if (this.options.mode !== 'strict' && this.options.sourceUrl) {
      try {
        const resolved = new URL(value, this.options.sourceUrl).href;
        if (!/^https?:\/\//i.test(resolved) || /[\s\u0000-\u001f]/.test(value)) { throw new Error('Invalid URL'); }
        // Validate the resulting transport URL as well (credentials, malformed base, etc.).
        const checked = this.id(resolved, path, scope);
        if (checked) { this.issue('RELATIVE_ID_RESOLVED', path); }
        return checked;
      } catch (_) { /* handled below */ }
    }
    this.issue('UNRESOLVED_RELATIVE_ID', path, 'error', scope);
    return undefined;
  }

  nodeId(raw: JsonObject, path: string, scope: Scope = 'document', requiredCode?: string): string | undefined {
    if (own(raw, 'id') && own(raw, '@id') && raw.id !== raw['@id']) {
      this.issue('CONFLICTING_IDENTIFIERS', path, 'error', scope);
      return undefined;
    }
    const key = own(raw, 'id') ? 'id' : own(raw, '@id') ? '@id' : this.version === 3 ? 'id' : '@id';
    return this.id(raw[key], `${path}/${key}`, scope, requiredCode);
  }

  dimension(value: unknown, path: string, scope: Scope): number | undefined {
    if (value === undefined) { return undefined; }
    if (typeof value === 'string' && /^\d+$/.test(value) && this.options.mode !== 'strict') {
      this.issue('NUMERIC_STRING_COERCED', path); value = Number(value);
    }
    if (typeof value === 'number' && isFinite(value) && value > 0 && Math.floor(value) === value && value <= Number.MAX_SAFE_INTEGER) {
      return value;
    }
    this.issue('INVALID_DIMENSION', path, 'error', scope);
    return undefined;
  }

  /** Values are text, not sanitised HTML. Consumers must use text nodes/React interpolation. */
  language(value: unknown, path: string, fallback?: string): LanguageMap {
    const out: LanguageMap = Object.create(null);
    const add = (lang: string, val: unknown) => {
      if (typeof val !== 'string') { this.issue('INVALID_TEXT_VALUE', path); return; }
      if (/<\s*(script|iframe|object|embed|style)\b|\bon\w+\s*=|javascript\s*:/i.test(val)) {
        if (!this.diagnostics.some(d => d.code === 'UNSAFE_HTML' && d.path === path)) { this.issue('UNSAFE_HTML', path); }
      }
      if (!own(out, lang)) { out[lang] = []; }
      out[lang].push(val);
    };
    if (value !== undefined) {
      if (this.version === 3 && object(value)) {
        Object.keys(value).forEach(lang => array(value[lang]).forEach(val => add(lang, val)));
      } else if (this.version === 3 && typeof value === 'string' && this.options.mode !== 'strict') {
        // A common producer mistake: v3 requires a language map.
        this.issue('TEXT_VALUE_COERCED', path);
        add('none', value);
      } else if (this.version === 2) {
        array(value).forEach(val => {
          if (object(val)) { add(text(val['@language']) || 'none', val['@value']); }
          else { add('none', val); }
        });
      } else { this.issue('INVALID_TEXT_VALUE', path); }
    }
    if (!Object.keys(out).length && fallback !== undefined) {
      out.none = [fallback];
      this.issue('MISSING_LABEL', path);
    }
    return out;
  }

  describe(raw: JsonObject, path: string, fallback?: string): Description {
    const metadata: Description['metadata'] = [];
    array(raw.metadata).forEach((entry, i) => {
      if (!object(entry) || !own(entry, 'label') || !own(entry, 'value')) {
        this.issue('INVALID_METADATA', `${path}/metadata/${i}`); return;
      }
      metadata.push({ label: this.language(entry.label, `${path}/metadata/${i}/label`),
        value: this.language(entry.value, `${path}/metadata/${i}/value`) });
    });
    const statement = raw.requiredStatement;
    const requiredStatement = object(statement) ? {
      label: this.language(statement.label, `${path}/requiredStatement/label`),
      value: this.language(statement.value, `${path}/requiredStatement/value`),
    } : this.version === 2 && raw.attribution !== undefined ? {
      label: { none: ['Attribution'] }, value: this.language(raw.attribution, `${path}/attribution`),
    } : undefined;
    return { label: this.language(raw.label, `${path}/label`, fallback), metadata,
      summary: this.language(this.version === 3 ? raw.summary : raw.description, `${path}/${this.version === 3 ? 'summary' : 'description'}`),
      requiredStatement, rights: this.version === 3 ? raw.rights : raw.license };
  }

  services(value: unknown, path: string): ImageService[] {
    return array(value).map((raw, i) => {
      const p = Array.isArray(value) ? `${path}/${i}` : path;
      if (!object(raw)) {
        this.issue('UNRECOGNISED_SERVICE', path);
        return { raw, path: p, kind: 'unknown' as 'unknown' };
      }
      const type = typeOf(raw) || '';
      const signals: number[] = [];
      const typed = /^ImageService([123])$/.exec(type);
      if (typed) { signals.push(Number(typed[1])); }
      array(raw['@context']).concat(array(raw.profile)).forEach(signal => {
        if (typeof signal !== 'string') { return; }
        const m = /^https?:\/\/iiif\.io\/api\/image\/([123])(?:\.\d+)?\//.exec(signal);
        if (m) { signals.push(Number(m[1])); }
        if (/^http:\/\/library\.stanford\.edu\/iiif\/image-api\/1\.1\//.test(signal)) { signals.push(1); }
      });
      const unique = signals.filter((n, index) => signals.indexOf(n) === index);
      const auth = /^Auth\w*Service[12]$/.test(type) || array(raw.profile).some(pf =>
        typeof pf === 'string' && /^https?:\/\/iiif\.io\/api\/auth\//.test(pf));
      let kind: ImageService['kind'] = unique.length === 1 && !auth ? 'image' : auth ? 'authentication' : 'unknown';
      if (unique.length > 1 || (auth && unique.length)) {
        this.issue('SERVICE_VERSION_CONFLICT', p, 'warning', 'painting'); kind = 'unknown';
      } else if (kind === 'unknown') { this.issue('UNRECOGNISED_SERVICE', path); }
      return { raw, path: p, id: this.nodeId(raw, p, 'painting', 'MISSING_SERVICE_ID'), kind,
        version: kind === 'image' ? unique[0] as 1 | 2 | 3 : undefined, profile: raw.profile };
    });
  }

  body(raw: unknown, path: string): ContentBody {
    const base: ContentBody = { raw, path, kind: 'unsupported', label: Object.create(null), services: [], options: [] };
    if (!object(raw)) { this.issue('INVALID_PAINTING_BODY', path, 'error', 'painting'); return base; }
    const type = typeOf(raw);
    if (type === 'SpecificResource' || type === 'oa:SpecificResource') {
      // v3 'source' / v2 'full': the body describes the source; the selector is kept as given.
      const sourceKey = own(raw, 'source') ? 'source' : 'full';
      if (!object(raw[sourceKey])) {
        this.issue('UNSUPPORTED_PAINTING_BODY', path, 'warning', 'painting');
        return Object.assign(base, { type, selector: raw.selector });
      }
      const inner = this.body(raw[sourceKey], `${path}/${sourceKey}`);
      inner.selector = raw.selector;
      return inner;
    }
    base.type = type;
    base.label = this.language(raw.label, `${path}/label`);
    if (type === 'Choice' || type === 'oa:Choice') {
      base.kind = 'choice';
      if (this.version === 2) {
        if (raw.default !== undefined) { base.options.push(this.body(raw.default, `${path}/default`)); }
        array(raw.item).forEach((v, i) => base.options.push(this.body(v, `${path}/item/${i}`)));
      } else { this.list(raw.items, `${path}/items`, 'painting', true).forEach((v, i) => base.options.push(this.body(v, `${path}/items/${i}`))); }
      if (!base.options.length) { this.issue('EMPTY_CHOICE', path, 'error', 'painting'); }
      return base;
    }
    const isImage = type === 'Image' || type === 'dctypes:Image' || type === 'http://purl.org/dc/dcmitype/Image';
    // Inline non-image resources (e.g. TextualBody/SpecificResource) need not have an ID.
    base.id = this.nodeId(raw, path, 'painting', isImage ? 'MISSING_BODY_ID' : undefined);
    base.format = text(raw.format);
    base.width = this.dimension(raw.width, `${path}/width`, 'painting');
    base.height = this.dimension(raw.height, `${path}/height`, 'painting');
    base.services = this.services(raw.service, `${path}/service`);
    if (isImage) {
      base.kind = 'image';
    } else { this.issue('UNSUPPORTED_PAINTING_BODY', path, 'warning', 'painting'); }
    return base;
  }

  target(raw: unknown, path: string, canvasId?: string): Target {
    const out: Target = { raw, path, supported: true };
    let source: unknown = raw;
    let selector: unknown;
    if (object(raw) && ['Canvas', 'sc:Canvas'].indexOf(typeOf(raw) || '') >= 0) {
      // A reference to the whole canvas: {id, type: 'Canvas'}.
      source = raw.id || raw['@id'];
    } else if (object(raw)) {
      const type = typeOf(raw);
      if (type !== 'SpecificResource' && type !== 'oa:SpecificResource') {
        this.issue('UNSUPPORTED_TARGET', path, 'warning', 'painting'); out.supported = false; return out;
      }
      source = own(raw, 'source') ? raw.source : raw.full;
      selector = raw.selector;
      if (object(source)) { source = source.id || source['@id']; }
      out.selector = selector;
    }
    if (typeof source !== 'string') {
      this.issue('INVALID_TARGET', path, 'error', 'painting'); out.supported = false; return out;
    }
    const hash = source.indexOf('#');
    out.canvasId = this.id(hash < 0 ? source : source.slice(0, hash), path, 'painting');
    let fragment: string | undefined = hash < 0 ? undefined : source.slice(hash + 1);
    if (selector !== undefined) {
      if (!object(selector) || !['FragmentSelector', 'oa:FragmentSelector'].some(t => t === typeOf(selector))) {
        this.issue('UNSUPPORTED_SELECTOR', `${path}/selector`, 'warning', 'painting'); out.supported = false;
      } else if (fragment !== undefined) {
        this.issue('UNSUPPORTED_SELECTOR', `${path}/selector`, 'warning', 'painting'); out.supported = false;
      } else { fragment = text(selector.value); if (fragment === undefined) { out.supported = false; this.issue('INVALID_SELECTOR', `${path}/selector`, 'error', 'painting'); } }
    }
    if (fragment !== undefined) {
      // Media Fragments: xywh=[pixel:|percent:]x,y,w,h. 'pct:' is Image API region syntax, accepted
      // with a warning in compatibility mode because producers mix the two.
      let match = /^xywh=(?:(pixel|percent|pct):)?(\d+(?:\.\d+)?),(\d+(?:\.\d+)?),(\d+(?:\.\d+)?),(\d+(?:\.\d+)?)$/.exec(fragment);
      if (match && match[1] === 'pct') {
        if (this.options.mode === 'strict') { match = null; }
        else { this.issue('NONSTANDARD_FRAGMENT_UNIT', path, 'warning', 'painting'); }
      }
      if (match) {
        const rect = match.slice(2).map(Number) as [number, number, number, number];
        if (rect.every(n => isFinite(n)) && rect[2] > 0 && rect[3] > 0) {
          out.rectangle = rect; out.unit = match[1] === 'percent' || match[1] === 'pct' ? 'percent' : 'pixel';
        } else { this.issue('INVALID_SELECTOR', path, 'error', 'painting'); out.supported = false; }
      } else { this.issue('UNSUPPORTED_SELECTOR', path, 'warning', 'painting'); out.supported = false; }
    }
    if (canvasId && out.canvasId && out.canvasId !== canvasId) {
      this.issue('TARGET_CANVAS_MISMATCH', path, 'error', 'painting'); out.supported = false;
    }
    if (!out.canvasId) { out.supported = false; }
    return out;
  }

  painting(raw: unknown, path: string, canvasId?: string): Painting | undefined {
    if (!object(raw)) { this.issue('INVALID_PAINTING', path, 'error', 'painting'); return undefined; }
    const motivations = array(raw.motivation);
    if (!motivations.some(m => m === 'painting' || m === 'sc:painting' || m === 'http://iiif.io/api/presentation/2#painting')) {
      this.issue('NON_PAINTING_ANNOTATION', `${path}/motivation`, 'warning', 'painting'); return undefined;
    }
    const key = this.version === 3 ? 'body' : 'resource';
    const targetKey = this.version === 3 ? 'target' : 'on';
    const out: Painting = { raw, path, id: this.nodeId(raw, path, 'painting'), bodies: [], targets: [] };
    if (!own(raw, key)) { this.issue('MISSING_PAINTING_BODY', `${path}/${key}`, 'error', 'painting'); }
    else { out.bodies = array(raw[key]).map((v, i) => this.body(v, `${path}/${key}${Array.isArray(raw[key]) ? '/' + i : ''}`)); }
    if (own(raw, key) && !out.bodies.length) { this.issue('EMPTY_PAINTING_BODY', `${path}/${key}`, 'error', 'painting'); }
    if (!own(raw, targetKey)) { this.issue('MISSING_TARGET', `${path}/${targetKey}`, 'error', 'painting'); }
    else { out.targets = array(raw[targetKey]).map((v, i) => this.target(v, `${path}/${targetKey}${Array.isArray(raw[targetKey]) ? '/' + i : ''}`, canvasId)); }
    if (own(raw, targetKey) && !out.targets.length) { this.issue('EMPTY_TARGET', `${path}/${targetKey}`, 'error', 'painting'); }
    return out;
  }

  canvas(raw: unknown, path: string): ManifestCanvas {
    const start = this.diagnostics.length;
    const obj = object(raw) ? raw : Object.create(null) as JsonObject;
    if (!object(raw)) { this.issue('INVALID_CANVAS', path, 'error', 'canvas'); }
    const canvas: ManifestCanvas = {
      raw, path, id: this.nodeId(obj, path, 'canvas', 'MISSING_CANVAS_ID'),
      width: this.dimension(obj.width, `${path}/width`, 'canvas'), height: this.dimension(obj.height, `${path}/height`, 'canvas'),
      paintings: [], paintingPages: [], supplementary: [], annotationEligibility: 'requires-viewer-check', annotationBlockers: [],
      ...this.describe(obj, path),
    };
    const type = typeOf(obj);
    if (type !== (this.version === 3 ? 'Canvas' : 'sc:Canvas')) { this.issue('INVALID_CANVAS_TYPE', path, 'error', 'canvas'); }
    if (obj.width === undefined || obj.height === undefined) { this.issue('MISSING_CANVAS_DIMENSIONS', path, 'error', 'canvas'); }
    const append = (v: unknown, p: string) => { const a = this.painting(v, p, canvas.id); if (a) { canvas.paintings.push(a); } };
    if (this.version === 2) {
      this.list(obj.images, `${path}/images`, 'canvas').forEach((v, i) => append(v, `${path}/images/${i}`));
    } else {
      this.list(obj.items, `${path}/items`, 'canvas').forEach((v, i) => {
        const p = `${path}/items/${i}`;
        const page: AnnotationPage = { raw: v, path: p, state: 'invalid' };
        canvas.paintingPages.push(page);
        if (!object(v) || typeOf(v) !== 'AnnotationPage') { this.issue('INVALID_ANNOTATION_PAGE', p, 'error', 'canvas'); return; }
        page.id = this.nodeId(v, p, 'canvas');
        if (!own(v, 'items')) {
          if (page.id) { page.state = 'reference'; this.issue('EXTERNAL_RESOURCE_REQUIRED', p, 'info', 'canvas'); }
          else { this.issue('INVALID_ANNOTATION_PAGE', p, 'error', 'canvas'); }
        } else {
          page.state = 'embedded';
          this.list(v.items, `${p}/items`, 'canvas', true).forEach((a, n) => append(a, `${p}/items/${n}`));
        }
      });
    }
    const supplementaryKey = this.version === 3 ? 'annotations' : 'otherContent';
    canvas.supplementary = array(obj[supplementaryKey]).map((v, i): SourceNode => ({ raw: v, path: `${path}/${supplementaryKey}/${i}` }));
    if (!canvas.paintings.length && !canvas.paintingPages.some(p => p.state === 'reference')) { this.issue('NO_PAINTING_CONTENT', path, 'warning', 'canvas'); }
    canvas.annotationBlockers = this.diagnostics.slice(start).filter(d =>
      d.severity === 'error' || ['UNSUPPORTED_SELECTOR', 'UNSUPPORTED_TARGET', 'UNSUPPORTED_PAINTING_BODY',
        'EXTERNAL_RESOURCE_REQUIRED', 'NO_PAINTING_CONTENT'].indexOf(d.code) >= 0).map(d => d.code);
    if (!canvas.paintings.some(p => p.bodies.length > 0)) { canvas.annotationBlockers.push('NO_USABLE_PAINTING'); }
    if (canvas.annotationBlockers.length) { canvas.annotationEligibility = 'blocked'; }
    return canvas;
  }

  duplicateCanvases(canvases: ManifestCanvas[]): void {
    const seen = new Map<string, ManifestCanvas>();
    canvases.forEach(c => {
      if (!c.id) { return; }
      const previous = seen.get(c.id);
      if (previous) {
        const key = object(c.raw) && own(c.raw, 'id') ? 'id' : '@id';
        this.issue('DUPLICATE_CANVAS_ID', `${c.path}/${key}`, 'error', 'canvas');
        [previous, c].forEach(v => { v.annotationEligibility = 'blocked'; v.annotationBlockers.push('DUPLICATE_CANVAS_ID'); });
      } else { seen.set(c.id, c); }
    });
  }
}
