/**
 * Resolves the IIIF image service behind a ResearchSpace image id.
 *
 * An image id is normally the name of a file on the local IIIF server. An image created from an
 * external IIIF manifest instead stores that manifest (a .json file) as its file: the service is
 * then read from the manifest, so it can live on any IIIF server. An item (canvas) of a manifest
 * with several canvases has the id `<manifest file>#<canvas ref>`: the canvas id, percent-encoded,
 * or the canvas's position (from 1) when the manifest gives it no unique id.
 *
 * Requests to external servers can be routed through ResearchSpace's own reverse proxy
 * (config/proxy.prop) with a proxy map: { "https://iiif.example.org/": "/proxy/example/" } for
 *   config.proxy.example.targetUri=https://iiif.example.org
 * given to a component (proxy-map), or app-wide in config/ui.prop:
 *   iiifProxyMap = https://iiif.example.org/ -> /proxy/example/
 */
import * as Kefir from 'kefir';

import * as SparqlJs from 'sparqljs';

import { Rdf } from 'platform/api/rdf';
import { SparqlClient, SparqlUtil } from 'platform/api/sparql';
import { FileManager } from 'platform/api/services/file-manager';
import { ConfigHolder } from 'platform/api/services/config-holder';

import * as ImageApi from './ImageAPI';
import { parseManifest } from './manifest';
import { summarizeManifest, imageOfCanvas, findCanvas, ManifestSummary } from './ManifestSummary';

/** External URL prefix -> local proxy prefix. */
export type ProxyMap = { [externalPrefix: string]: string };

export interface ResolvedImage {
  /** Image API base URI (without /info.json), already rewritten through the proxy map. */
  serviceUri: string;
  /** Full image size in pixels; this is the canvas size ResearchSpace uses for regions. */
  bounds: ImageApi.ImageBounds;
  /** Image API version of the service, for building image requests (2 when not declared). */
  version: ImageApi.ImageApiVersion;
  /** Compliance level of the service, when declared. */
  level?: ImageApi.ComplianceLevel;
  /** Set when the image comes from a stored external manifest. */
  manifest?: {
    canvasId?: string;
    canvasCount: number;
    /** Position of the canvas shown in the manifest's list of canvases, counted from 1. */
    page: number;
    summary: ManifestSummary;
    /** The stored manifest file (set by resolveImageService). */
    file?: string;
    /** Where the stored manifest can be opened, in ResearchSpace (set by resolveImageService). */
    storedUrl?: string;
  };
}

export interface ResolveOptions {
  proxyMap?: ProxyMap;
  /** File storage holding manifests uploaded as image files. @default 'images' */
  manifestStorage?: string;
  /** Loads a stored manifest's text; defaults to the ResearchSpace file endpoint. */
  loadManifest?: (imageId: string, storage: string) => Promise<string>;
  /**
   * Finds the URL a stored manifest was fetched from, to resolve its relative ids as on import;
   * defaults to the import provenance the Image form records (see querySourceUrl). Without one
   * (a dropped file, or `loadManifest` given and this not), relative ids stay unresolved.
   */
  lookupSourceUrl?: (file: string) => Promise<string | undefined>;
}

export const DEFAULT_MANIFEST_STORAGE = 'images';

const MANIFEST_IMAGE_ID = /^(.*?\.json)(?:#(.+))?$/i;

/** Image ids of images created from an external manifest end in .json, or .json#<canvas ref> for an item. */
export function isManifestImageId(imageId: string): boolean {
  return MANIFEST_IMAGE_ID.test(imageId);
}

/** The stored manifest file of a manifest image id, and the canvas reference it names, if any. */
export function splitManifestImageId(imageId: string): { file: string; canvas?: string } {
  const match = MANIFEST_IMAGE_ID.exec(imageId);
  if (!match) {
    return { file: imageId };
  }
  return match[2] === undefined ? { file: match[1] } : { file: match[1], canvas: match[2] };
}

/** A canvas reference as the canvas id it names, for messages. */
function readableRef(ref: string): string {
  try {
    return decodeURIComponent(ref);
  } catch (e) {
    return ref;
  }
}

/**
 * The app-wide proxy map: iiifProxyMap in config/ui.prop, a list of
 * "<external prefix> -> <local prefix>" entries. Empty when the config is not loaded (tests).
 */
export function defaultProxyMap(): ProxyMap {
  let entries: ReadonlyArray<string> | undefined;
  try {
    entries = ConfigHolder.getUIConfig().iiifProxyMap;
  } catch (e) {
    entries = undefined;
  }
  return parseProxyMapEntries(entries || []);
}

/** Reads "<external prefix> -> <local prefix>" entries; malformed ones are skipped with a warning. */
export function parseProxyMapEntries(entries: ReadonlyArray<string>): ProxyMap {
  const map: ProxyMap = {};
  for (const entry of entries) {
    const match = /^\s*(\S+)\s*->\s*(\S+)\s*$/.exec(entry);
    if (match) {
      map[match[1]] = match[2];
    } else if (entry.trim()) {
      console.warn('Ignoring invalid iiifProxyMap entry: ' + entry);
    }
  }
  return map;
}

/** The URL as a browser would request it (dot segments resolved, host lowercased); unchanged if not absolute. */
function canonicalUrl(url: string): string {
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) {
    return url;
  }
  try {
    return new URL(url).href;
  } catch (e) {
    return url;
  }
}

/** Whether prefix covers url: a prefix not ending in / must end at a path, query or fragment boundary. */
function prefixMatches(url: string, prefix: string): boolean {
  if (prefix.length === 0 || !url.startsWith(prefix)) {
    return false;
  }
  if (/[/?#=&]$/.test(prefix) || url.length === prefix.length) {
    return true;
  }
  return /[/?#]/.test(url.charAt(prefix.length));
}

/**
 * Rewrites url with the longest matching prefix of the proxy map, merged over the app-wide map
 * (defaultProxyMap); unchanged if none matches. The URL is canonicalised first, so
 * https://host/a/../b does not escape a prefix https://host/b/, and a prefix
 * https://iiif.example.org does not match https://iiif.example.org.evil.net/.
 */
export function applyProxyMap(url: string, proxyMap?: ProxyMap): string {
  const map = { ...defaultProxyMap(), ...(proxyMap || {}) };
  const keys = Object.keys(map);
  if (keys.length === 0) {
    return url;
  }
  const target = canonicalUrl(url);
  const prefix = keys
    .map((p) => canonicalPrefix(p))
    .filter((p) => prefixMatches(target, p.canonical))
    .sort((a, b) => b.canonical.length - a.canonical.length)[0];
  return prefix === undefined ? url : map[prefix.key] + target.slice(prefix.canonical.length);
}

/** A map key in canonical form (as canonicalUrl), without the / that URL adds to a bare origin. */
function canonicalPrefix(key: string): { key: string; canonical: string } {
  const canonical = canonicalUrl(key);
  return { key, canonical: !key.endsWith('/') && canonical.endsWith('/') ? canonical.slice(0, -1) : canonical };
}

/** Accepts a proxy map given as an object or as a JSON string (from an HTML attribute). */
export function normalizeProxyMap(value: ProxyMap | string | undefined): ProxyMap | undefined {
  if (!value) {
    return undefined;
  }
  if (typeof value !== 'string') {
    return value;
  }
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : undefined;
  } catch (e) {
    console.warn('Ignoring invalid IIIF proxy map: ' + value);
    return undefined;
  }
}

export class ManifestImageError extends Error {}

/**
 * The image of a stored manifest. Its size is left out when neither the image nor its canvas gives
 * a usable one; resolveImageService then asks the image service.
 */
export type ManifestImage = Omit<ResolvedImage, 'bounds'> & { bounds?: ImageApi.ImageBounds };

/**
 * Picks the image of a manifest: that of the canvas the reference names (see findCanvas), or else
 * the first canvas whose painting has a
 * IIIF image service (inside a Choice, its first option), preferring one with a known size. Bounds
 * are the image service size as the manifest gives it (see CanvasSummary.width); when it does not
 * give it reliably they are left out, and resolveImageService asks the service.
 */
export function imageFromManifest(text: string, options: { canvas?: string; sourceUrl?: string } = {}): ManifestImage {
  const result = parseManifest(text, { sourceUrl: options.sourceUrl });
  if (!result.manifest) {
    const first = result.diagnostics.find((d) => d.severity === 'error');
    throw new ManifestImageError(
      result.status === 'not-manifest'
        ? `Stored file is a IIIF ${result.resourceType || 'resource'}, not a manifest`
        : `Stored manifest could not be read${first ? ` (${first.code})` : ''}`
    );
  }
  const canvases = result.manifest.canvases;
  const summary = summarizeManifest(result.manifest);
  const imageAt = (index: number): ManifestImage | undefined => {
    const canvas = canvases[index];
    const found = canvas && imageOfCanvas(canvas);
    if (!found) {
      return undefined;
    }
    const page = summary.canvases[index];
    const image: ManifestImage = {
      serviceUri: found.service.id.replace(/\/info\.json$/, ''),
      version: found.service.version === 3 ? 3 : 2,
      level: ImageApi.complianceLevelOf(found.service.profile),
      manifest: { canvasId: canvas.id, canvasCount: canvases.length, page: index + 1, summary },
    };
    if (page && page.width && page.height) {
      image.bounds = { width: page.width, height: page.height };
    }
    return image;
  };
  if (options.canvas !== undefined) {
    const position = findCanvas(summary, options.canvas);
    if (position === undefined || position < 1 || position > canvases.length) {
      throw new ManifestImageError(
        position === undefined
          ? `Stored manifest has no canvas ${readableRef(options.canvas)}`
          : `Stored manifest has no canvas at position ${position} (it has ${canvases.length})`
      );
    }
    const image = imageAt(position - 1);
    if (!image) {
      throw new ManifestImageError(`Canvas ${readableRef(options.canvas)} of the stored manifest has no image with a IIIF image service`);
    }
    return image;
  }
  let unsized: ManifestImage | undefined;
  for (let index = 0; index < canvases.length; index++) {
    const image = imageAt(index);
    if (image && image.bounds) {
      return image;
    }
    unsized = unsized || image;
  }
  if (unsized) {
    return unsized;
  }
  throw new ManifestImageError('Stored manifest has no image with a IIIF image service');
}

/**
 * An http: service seen from an https: page would be blocked as mixed content, so it is asked over
 * https: instead; most IIIF servers answer on both. Other URIs are returned unchanged.
 */
export function secureServiceUri(uri: string, pageProtocol: string = currentProtocol()): string {
  return pageProtocol === 'https:' && /^http:\/\//i.test(uri) ? 'https://' + uri.slice('http://'.length) : uri;
}

/**
 * The URI to ask an image service at: through the proxy map when it matches the URI as given, else
 * upgraded to https: on an https: page (see secureServiceUri) and through the proxy map if that
 * matches the upgraded URI. Mapping first lets a map keyed on either scheme catch the service.
 */
export function routeServiceUri(uri: string, proxyMap?: ProxyMap, pageProtocol: string = currentProtocol()): string {
  const mapped = applyProxyMap(uri, proxyMap);
  return mapped !== uri ? mapped : applyProxyMap(secureServiceUri(uri, pageProtocol), proxyMap);
}

/** Why fetchExternalText failed: kind says which, message says it for people. */
export class ExternalFetchError extends Error {
  constructor(message: string, readonly kind: 'timeout' | 'network' | 'proxy' | 'status', readonly target: string) {
    super(message);
  }
}

/** How long an external manifest or info.json may take before it is given up. */
export const EXTERNAL_FETCH_TIMEOUT_MS = 30000;

/**
 * Fetches the text at an external URL (a manifest), routed as routeServiceUri does: through the
 * proxy map, or upgraded to https: on an https: page. Fails with an ExternalFetchError whose
 * message gives the likely reason, also when there is no answer within timeoutMs.
 */
export function fetchExternalText(
  url: string,
  options: { proxyMap?: ProxyMap; timeoutMs?: number; headers?: Record<string, string>; pageProtocol?: string } = {}
): Promise<string> {
  const pageProtocol = options.pageProtocol !== undefined ? options.pageProtocol : currentProtocol();
  const target = routeServiceUri(url, options.proxyMap, pageProtocol);
  const proxied = target !== url && target !== secureServiceUri(url, pageProtocol);
  const upgraded = !proxied && target !== url;
  const timeoutMs = options.timeoutMs || EXTERNAL_FETCH_TIMEOUT_MS;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : undefined;
  let timedOut = false;
  let timer: any;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      if (controller) {
        controller.abort();
      }
      reject(new ExternalFetchError(`there was no answer within ${Math.round(timeoutMs / 1000)} s`, 'timeout', target));
    }, timeoutMs);
  });
  const loading = fetch(target, { headers: options.headers, signal: controller ? controller.signal : undefined })
    .catch((error: Error) => {
      if (timedOut) {
        throw new ExternalFetchError(`there was no answer within ${Math.round(timeoutMs / 1000)} s`, 'timeout', target);
      }
      const detail = error && error.message ? ` (${error.message})` : '';
      if (proxied) {
        throw new ExternalFetchError(`it could not be fetched through the proxy at ${target}${detail}`, 'proxy', target);
      }
      if (upgraded) {
        throw new ExternalFetchError(
          `it was requested as ${target}, since this page is served over https and browsers block http ` +
            `requests from it, and that failed: the server may not support https or may not allow requests ` +
            `from this site (CORS); add it to the IIIF proxy map${detail}`,
          'network',
          target
        );
      }
      throw new ExternalFetchError(
        `the server may not allow requests from this site (CORS); add it to the IIIF proxy map${detail}`,
        'network',
        target
      );
    })
    .then((response) => {
      if (!response.ok) {
        throw new ExternalFetchError(`the server answered ${response.status} ${response.statusText}`.trim(), 'status', target);
      }
      return response.text();
    });
  return Promise.race([loading, timeout]).then(
    (text) => {
      clearTimeout(timer);
      return text;
    },
    (error) => {
      clearTimeout(timer);
      throw error;
    }
  );
}

function currentProtocol(): string | undefined {
  return typeof window !== 'undefined' && window.location ? window.location.protocol : undefined;
}

/** Stored manifests (text and source URL) by storage and file, so the items of one manifest load it once. */
const manifestCache = new Map<string, Promise<{ text: string; sourceUrl?: string }>>();

/** Forgets cached manifests (e.g. after an image file was replaced). */
export function clearManifestCache() {
  manifestCache.clear();
}

const SOURCE_URL_QUERY = `
  PREFIX crmdig: <http://www.cidoc-crm.org/extensions/crmdig/>
  PREFIX rs: <http://www.researchspace.org/ontology/>
  SELECT ?source WHERE {
    ?file rs:PX_has_file_name ?__fileName__ .
    ?import crmdig:L11_had_output ?file ;
      crmdig:L14_transferred ?source .
  } LIMIT 1`;

/**
 * The URL a stored manifest was fetched from: the Image form records the import as
 * `?import crmdig:L11_had_output <file> ; crmdig:L14_transferred <url>`. Undefined for a manifest
 * that was dropped as a file, and when the lookup fails.
 */
export function querySourceUrl(file: string): Promise<string | undefined> {
  const query = SparqlClient.setBindings(SparqlUtil.parseQuery<SparqlJs.SelectQuery>(SOURCE_URL_QUERY), {
    __fileName__: Rdf.literal(file),
  });
  return new Promise<string | undefined>((resolve) => {
    SparqlClient.select(query).observe({
      value: (result) => {
        const row = result.results.bindings[0];
        resolve(row && row.source ? row.source.value : undefined);
      },
      error: () => resolve(undefined),
    });
  });
}

/** Loads the text of a manifest stored as an image file. */
export function loadStoredManifest(imageId: string, storage: string = DEFAULT_MANIFEST_STORAGE): Promise<string> {
  return fetch(FileManager.getFileUrl(imageId, storage)).then((response) => {
    if (!response.ok) {
      throw new ManifestImageError(`Stored manifest ${imageId} could not be loaded (${response.status})`);
    }
    return response.text();
  });
}

/**
 * Resolves an image id to its image service and size. Local images query info.json on
 * iiifServerUrl; images created from a manifest read the stored manifest instead.
 */
export function resolveImageService(
  iiifServerUrl: string,
  imageId: string,
  options: ResolveOptions = {}
): Kefir.Property<ResolvedImage> {
  const { proxyMap } = options;
  if (!isManifestImageId(imageId)) {
    const serviceUri = applyProxyMap(ImageApi.constructServiceRequestUri(iiifServerUrl, imageId), proxyMap);
    return ImageApi.queryImageInformationAt(serviceUri).map(({ bounds, version, level }) => ({ serviceUri, bounds, version, level }));
  }
  const storage = options.manifestStorage || DEFAULT_MANIFEST_STORAGE;
  const load = options.loadManifest || loadStoredManifest;
  const lookup =
    options.lookupSourceUrl || (options.loadManifest ? () => Promise.resolve<string | undefined>(undefined) : querySourceUrl);
  const { file, canvas } = splitManifestImageId(imageId);
  const key = `${storage}/${file}`;
  let loading = manifestCache.get(key);
  if (!loading || options.loadManifest || options.lookupSourceUrl) {
    loading = Promise.all([load(file, storage), lookup(file).catch((): string | undefined => undefined)]).then(
      ([text, sourceUrl]) => ({ text, sourceUrl })
    );
    if (!options.loadManifest && !options.lookupSourceUrl) {
      manifestCache.set(key, loading);
      loading.catch(() => manifestCache.delete(key));
    }
  }
  const storedUrl = FileManager.getFileUrl(file, storage);
  const resolving = loading.then(({ text, sourceUrl }) => {
    // Parsed as on import: relative ids resolved against the URL the manifest came from, so item
    // ids (canvas refs) computed then are found again.
    const image = imageFromManifest(text, { canvas, sourceUrl });
    return { ...image, manifest: { ...image.manifest, file, storedUrl } };
  });
  return Kefir.fromPromise<ManifestImage>(resolving)
    .flatMap((image) => {
      const serviceUri = routeServiceUri(image.serviceUri, proxyMap);
      if (image.bounds) {
        return Kefir.constant<ResolvedImage>({ ...image, bounds: image.bounds, serviceUri });
      }
      // Neither the image nor its canvas gives a size: ask the image service.
      return ImageApi.queryImageInformationAt(serviceUri).map<ResolvedImage>(({ bounds, version, level }) => ({
        ...image, serviceUri, bounds, version, level: level !== undefined ? level : image.level,
      }));
    })
    .toProperty();
}

/**
 * An Image API request whose image id is a stored manifest:
 * <server>/<file>.json[#<canvas ref>]/<region>/<size>/<rotation>/<quality>.<format>. The server's
 * thumbnail queries (preferredThumbnails in config/ui.prop) build these from the file name, as
 * for a local image; the id may also be percent-encoded (%23 for #).
 */
const MANIFEST_IMAGE_REQUEST = /^(?:.*\/)?([^/]+?\.json(?:(?:#|%23)[^/]+)?)\/([^/#]+\/[^/#]+\/[^/#]+\/[^/#]+)$/i;

/** The manifest image id and the region/size/rotation/quality part of such a request, or undefined. */
export function parseManifestImageRequest(uri: string): { imageId: string; request: string } | undefined {
  const match = typeof uri === 'string' ? MANIFEST_IMAGE_REQUEST.exec(uri) : null;
  if (!match) {
    return undefined;
  }
  let imageId = match[1];
  try {
    imageId = decodeURIComponent(imageId);
  } catch (e) {
    // keep the id as written
  }
  return isManifestImageId(imageId) ? { imageId, request: match[2] } : undefined;
}

/**
 * Rewrites an Image API request on a stored manifest to the same request on the image service the
 * manifest names; any other URI is returned unchanged.
 */
export function resolveImageRequestUri(uri: string, options: ResolveOptions = {}): Kefir.Property<string> {
  const parsed = parseManifestImageRequest(uri);
  if (!parsed) {
    return Kefir.constant(uri);
  }
  return resolveImageService('', parsed.imageId, options)
    .map(({ serviceUri }) => `${serviceUri}/${parsed.request}`);
}
