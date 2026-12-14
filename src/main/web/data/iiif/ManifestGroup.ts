/**
 * ResearchSpace
 * Copyright (C) 2022-2024, © Kartography Community Interest Company
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.

 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program.  If not, see <http://www.gnu.org/licenses/>.
 */

/**
 * A group of images shown together in the viewer, in a set order: IIIF manifests that are not
 * imported (fetched from their URL, nothing stored) and images in ResearchSpace (chosen by a query,
 * with no structural relation needed between them). Every source is resolved to canvases, and the
 * canvases of all sources become one manifest (see ManifestBuilder), so the book, scroll and gallery
 * views run across the sources.
 *
 * Canvases of external manifests are not records in ResearchSpace, so regions cannot be drawn on
 * them: a group with any such canvas is shown read-only.
 *
 * Images in ResearchSpace are resolved in ManifestGroupInternal, which needs the SPARQL services.
 */
import * as Kefir from 'kefir';

import * as ImageApi from './ImageAPI';
import { parseManifest } from './manifest';
import { summarizeManifest, imageOfCanvas, ManifestSummary, ManifestLayout, ViewingDirection } from './ManifestSummary';
import { ViewerCanvas, ManifestDescription, Manifest, composeManifest } from './ManifestBuilder';
import { routeServiceUri, fetchExternalText, ProxyMap } from './ImageSource';
import { throttled } from './Throttle';
import type { ImageOrRegionInfo } from './ImageAnnotationService';

/**
 * One source of a group: an external manifest by URL, an image in ResearchSpace by IRI, or an
 * external IIIF image service by URL (for collections that publish images but no manifests).
 */
export type GroupSource =
  | { kind: 'manifest'; url: string; label?: string }
  | { kind: 'service'; url: string; label?: string }
  | { kind: 'image'; iri: string; label?: string };

export interface GroupCanvas extends ViewerCanvas {
  /** Whether the canvas is an image record in ResearchSpace (its id is the record IRI). */
  internal: boolean;
}

/** A source resolved to the canvases it adds to the group. */
export interface GroupPart {
  source: GroupSource;
  /** A name for the source: the label given with it, else the manifest's label. */
  label?: string;
  canvases: GroupCanvas[];
  /** The external manifest (or, for an image made from one, the stored manifest) it comes from. */
  summary?: ManifestSummary;
  /** Canvases or images of the source that could not be shown (no IIIF image, not found, ...). */
  skipped: number;
  /** Why the source could not be shown at all. */
  error?: string;
  /** For images in ResearchSpace: what the annotation endpoint needs to know about them. */
  infos?: ImageOrRegionInfo[];
}

/** Views of the viewer a group can open in. */
export type GroupViewType = 'image' | 'book' | 'scroll' | 'gallery';

const MIRADOR_VIEW: { [K in GroupViewType]: Mirador.WindowView } = {
  image: 'ImageView',
  book: 'BookView',
  scroll: 'ScrollView',
  gallery: 'ThumbnailsView',
};

/**
 * The manifest URLs of the `manifests` option: a JSON array, or URLs separated by whitespace or by
 * commas. A comma separates only where an http(s) URL follows it (or, for a local path, a comma and
 * a space), so a comma inside a URL (e.g. an Image API size or a query) stays part of that URL.
 */
export function parseManifestList(value: string | string[] | undefined): string[] {
  if (value === undefined || value === null) {
    return [];
  }
  let list: unknown = value;
  if (typeof value === 'string') {
    const text = value.trim();
    if (text.startsWith('[')) {
      try {
        list = JSON.parse(text);
      } catch (e) {
        throw new Error('The manifests option is not a valid JSON array of URLs');
      }
    } else {
      list = text.split(/\s+|,\s*(?=https?:\/\/)|,\s+(?=\/)/i).map((u) => u.replace(/,+$/, ''));
    }
  }
  if (!Array.isArray(list)) {
    throw new Error('The manifests option must be a list of manifest URLs');
  }
  return list.map((u) => (typeof u === 'string' ? u.trim() : '')).filter((u) => u.length > 0);
}

/** A query result value that is an IRI: an Rdf node (termType), or a SPARQL JSON binding (type). */
function isIriBinding(value: { termType?: string; type?: string }): boolean {
  if (value.termType !== undefined) {
    return value.termType === 'NamedNode';
  }
  return value.type === undefined || value.type === 'uri';
}

/**
 * The sources a query returns, in order: each row gives an image (?image), an external manifest
 * (?manifest) or an external IIIF image service (?service, its base URI or info.json), and optionally ?order (a number; rows are sorted by it, keeping the query's order for
 * ties and rows without one) and ?label.
 */
export function sourcesFromBindings(
  bindings: Array<{ [name: string]: { value: string; type?: string; termType?: string } | undefined }>
): GroupSource[] {
  const rows = bindings
    .map((row, index) => {
      const label = row.label ? row.label.value : undefined;
      const order = row.order ? Number(row.order.value) : NaN;
      let source: GroupSource | undefined;
      // ?image must be an IRI (a literal is not an image record); ?manifest may be either.
      if (row.image && row.image.value && isIriBinding(row.image)) {
        source = { kind: 'image', iri: row.image.value, label };
      } else if (row.manifest && row.manifest.value) {
        source = { kind: 'manifest', url: row.manifest.value, label };
      } else if (row.service && row.service.value) {
        source = { kind: 'service', url: row.service.value, label };
      }
      return { source, index, order: isFinite(order) ? order : undefined };
    })
    .filter((row) => row.source !== undefined);
  const ordered = rows.some((row) => row.order !== undefined);
  if (ordered) {
    rows.sort((a, b) => {
      if (a.order === undefined || b.order === undefined) {
        return a.order === b.order ? a.index - b.index : a.order === undefined ? 1 : -1;
      }
      return a.order - b.order || a.index - b.index;
    });
  }
  return rows.map((row) => row.source);
}

/** A canvas of an external manifest; its size may still have to be asked of the image service. */
type ExternalCanvas = Omit<GroupCanvas, 'width' | 'height'> & { width?: number; height?: number };

/**
 * The canvases of an external manifest that have a IIIF image, in the manifest's order. Their size
 * is the canvas size (the space IIIF lays the image out in), else the image size, else unknown.
 * Throws when the text is not a manifest.
 */
export function canvasesOfManifest(
  text: string,
  url: string,
  proxyMap?: ProxyMap
): { summary: ManifestSummary; canvases: ExternalCanvas[]; skipped: number } {
  const result = parseManifest(text, { sourceUrl: url });
  if (!result.manifest) {
    throw new Error(
      result.status === 'not-manifest'
        ? `it is a IIIF ${result.resourceType || 'resource'}, not a manifest`
        : 'it could not be read as a IIIF manifest'
    );
  }
  const summary = summarizeManifest(result.manifest);
  const canvases: ExternalCanvas[] = [];
  let skipped = 0;
  result.manifest.canvases.forEach((canvas, index) => {
    const found = canvas && imageOfCanvas(canvas);
    if (!found) {
      skipped++;
      return;
    }
    const page = summary.canvases[index];
    const size = usableSize(canvas.width, canvas.height) || usableSize(page.width, page.height);
    canvases.push({
      id: page.id || `${url}#canvas-${index + 1}`,
      label: page.label,
      serviceUri: routeServiceUri(found.service.id.replace(/\/info\.json$/, ''), proxyMap),
      version: found.service.version === 3 ? 3 : 2,
      level: ImageApi.complianceLevelOf(found.service.profile),
      nonPaged: page.nonPaged,
      internal: false,
      ...(size || {}),
    });
  });
  return { summary, canvases, skipped };
}

function usableSize(width: unknown, height: unknown): { width: number; height: number } | undefined {
  return typeof width === 'number' && typeof height === 'number' && width > 0 && height > 0
    ? { width, height }
    : undefined;
}

export interface ExternalOptions {
  proxyMap?: ProxyMap;
  /** Loads a manifest's text; defaults to fetching it (through the proxy map). */
  fetchText?: (url: string) => Promise<string>;
  /** Asks an image service for its size; defaults to its info.json. */
  queryInformation?: (
    serviceUri: string
  ) => Kefir.Property<{ bounds: { width: number; height: number }; version: 2 | 3; level?: ImageApi.ComplianceLevel }>;
}

function fetchManifestText(url: string, proxyMap?: ProxyMap): Promise<string> {
  return fetchExternalText(url, { proxyMap, headers: { Accept: 'application/ld+json, application/json' } });
}

/** Fetches an external manifest and resolves it to canvases; a failure is reported in the part, never as an error. */
export function loadExternalPart(
  source: Extract<GroupSource, { kind: 'manifest' }>,
  options: ExternalOptions = {}
): Kefir.Property<GroupPart> {
  const fetchText = options.fetchText || ((url: string) => fetchManifestText(url, options.proxyMap));
  const queryInformation = options.queryInformation || ImageApi.queryImageInformationAt;
  return throttled(() => Kefir.fromPromise<string>(fetchText(source.url)))
    .flatMap((text) => {
      // canvasesOfManifest throws for text that is not a manifest. A throw inside a Kefir callback
      // is not turned into an error event (here it would end in an unhandled promise rejection and
      // the group would wait for this source forever): turn it into one.
      let read: ReturnType<typeof canvasesOfManifest>;
      try {
        read = canvasesOfManifest(text, source.url, options.proxyMap);
      } catch (e) {
        return Kefir.constantError<any>(e);
      }
      const { summary, canvases, skipped } = read;
      const sized = canvases.map((canvas) =>
        canvas.width && canvas.height
          ? Kefir.constant<GroupCanvas | undefined>(canvas as GroupCanvas)
          : queryInformation(canvas.serviceUri)
              .map<GroupCanvas | undefined>(({ bounds, version, level }) => ({
                ...canvas, ...bounds, version, level: level !== undefined ? level : canvas.level,
              }))
              .flatMapErrors(() => Kefir.constant<GroupCanvas | undefined>(undefined))
      );
      return (sized.length ? Kefir.zip(sized) : Kefir.constant([])).map((resolved: Array<GroupCanvas | undefined>) => ({
        source,
        label: source.label || summary.label,
        summary,
        canvases: resolved.filter((c) => c !== undefined),
        skipped: skipped + resolved.filter((c) => c === undefined).length,
      }));
    })
    .flatMapErrors((error: any) =>
      Kefir.constant<GroupPart>({
        source,
        label: source.label,
        canvases: [],
        skipped: 0,
        error: `Manifest ${source.url}: ${error && error.message ? error.message : error}`,
      })
    )
    .toProperty();
}

/**
 * An external IIIF image service as a one-canvas source: its info.json gives the size and Image API
 * version (so the server must allow cross-origin requests, or be in the proxy map). The canvas is
 * the whole image; a failure is reported in the part, never as an error.
 */
export function loadServicePart(
  source: Extract<GroupSource, { kind: 'service' }>,
  options: Pick<ExternalOptions, 'proxyMap' | 'queryInformation'> = {}
): Kefir.Property<GroupPart> {
  const queryInformation = options.queryInformation || ImageApi.queryImageInformationAt;
  const given = source.url.trim().replace(/\/info\.json$/, '').replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(given)) {
    return Kefir.constant<GroupPart>({ source, label: source.label, canvases: [], skipped: 0, error: `Image service ${source.url}: not an http(s) URL` });
  }
  const serviceUri = routeServiceUri(given, options.proxyMap);
  return queryInformation(serviceUri)
    .map((info): GroupPart => ({
      source,
      label: source.label,
      skipped: 0,
      canvases: [{
        id: given,
        label: source.label,
        serviceUri,
        width: info.bounds.width,
        height: info.bounds.height,
        version: info.version,
        ...(info.level !== undefined ? { level: info.level } : {}),
        internal: false,
      }],
    }))
    .flatMapErrors((error: any) =>
      Kefir.constant<GroupPart>({
        source,
        label: source.label,
        canvases: [],
        skipped: 0,
        error: `Image service ${source.url}: ${error && error.message ? error.message : error || 'its information (info.json) could not be read'}`,
      })
    )
    .toProperty();
}

export interface ComposedGroup {
  manifest: Manifest;
  /** Whether regions cannot be drawn: some canvas is not an image record in ResearchSpace. */
  readOnly: boolean;
  layout: ManifestLayout;
  canvasCount: number;
  /** The sources that could not be shown, or only partly. */
  problems: string[];
  /** Image records shown, with what the annotation endpoint needs. */
  infos: ImageOrRegionInfo[];
}

/**
 * The group's manifest: the canvases of all parts in order, laid out as `layout` says, else as the
 * first source declares, else one at a time. Each canvas keeps its source's credit line, licence and
 * link; the info panel lists the sources.
 */
export function composeGroup({
  id,
  label,
  parts,
  layout,
  viewingDirection,
}: {
  id: string;
  label: string;
  parts: GroupPart[];
  layout?: ManifestLayout;
  viewingDirection?: ViewingDirection;
}): ComposedGroup {
  const seen = new Map<string, number>();
  const canvases: GroupCanvas[] = [];
  const problems: string[] = [];
  parts.forEach((part) => {
    if (part.error) {
      problems.push(part.error);
      return;
    }
    if (part.skipped) {
      problems.push(`${describeSource(part)}: ${part.skipped} of its images could not be shown`);
    }
    const credit = creditOf(part);
    let repeatedImages = 0;
    part.canvases.forEach((canvas) => {
      // A source may be listed twice; canvas ids must stay unique in the manifest.
      const count = seen.get(canvas.id) || 0;
      if (count && canvas.internal) {
        // An image record is shown once: its canvas id is the record IRI, which regions drawn on it
        // are stored against, so a renamed copy would match no record.
        repeatedImages++;
        return;
      }
      seen.set(canvas.id, count + 1);
      canvases.push({ ...canvas, id: count ? `${canvas.id}#group-${count + 1}` : canvas.id, ...(credit ? { credit } : {}) });
    });
    if (repeatedImages) {
      problems.push(`${describeSource(part)}: ${repeatedImages} of its images ${repeatedImages === 1 ? 'is' : 'are'} already in the group and shown once`);
    }
  });
  const shown = parts.filter((p) => !p.error && p.canvases.length);
  const declared = shown.map((p) => p.summary).find((s) => s !== undefined && s.layout !== undefined);
  const groupLayout: ManifestLayout = layout || (declared && declared.layout) || 'individuals';
  const direction = viewingDirection || (declared && declared.viewingDirection);
  const manifest = composeManifest({
    id,
    label,
    canvases,
    layout: groupLayout,
    ...(direction ? { viewingDirection: direction } : {}),
    description: describeGroup(label, shown),
    metadata: shown.map((part, index) => ({ label: `Source ${index + 1}`, value: sourceHtml(part) })),
  });
  return {
    manifest,
    readOnly: canvases.some((c) => !c.internal),
    layout: groupLayout,
    canvasCount: canvases.length,
    problems,
    infos: [].concat(...parts.map((p) => p.infos || [])),
  };
}

/** The Mirador view a group opens in: the one asked for, else the one its layout suggests. */
export function groupViewType(viewType: GroupViewType | undefined, layout: ManifestLayout, readOnly: boolean): Mirador.WindowView {
  if (viewType && MIRADOR_VIEW[viewType]) {
    return MIRADOR_VIEW[viewType];
  }
  if (!readOnly) {
    // Regions are drawn and shown only in the image view.
    return 'ImageView';
  }
  return layout === 'paged' ? 'BookView' : layout === 'continuous' ? 'ScrollView' : 'ImageView';
}

function creditOf(part: GroupPart): GroupCanvas['credit'] | undefined {
  const summary = part.summary;
  const related = part.source.kind === 'manifest' ? part.source.url : summary && summary.id;
  const credit = {
    ...(summary && summary.creditLine ? { attribution: escapeHtml(summary.creditLine) } : {}),
    ...(summary && summary.rights ? { license: summary.rights } : {}),
    ...(related && /^https?:\/\//.test(related) ? { related } : {}),
  };
  return Object.keys(credit).length ? credit : undefined;
}

function describeSource(part: GroupPart): string {
  return part.label || (part.source.kind === 'image' ? part.source.iri : part.source.url);
}

function describeGroup(label: string, parts: GroupPart[]): ManifestDescription {
  const credits = unique(parts.map((p) => p.summary && p.summary.creditLine).filter(Boolean));
  const licences = parts.map((p) => (p.summary && p.summary.rights) || '');
  const description: ManifestDescription = {
    description: escapeHtml(`${label}: ${parts.length} ${parts.length === 1 ? 'source' : 'sources'} shown together`),
  };
  if (credits.length) {
    description.attribution = credits.map(escapeHtml).join('; ');
  }
  // One licence for the group only when every source has the same one; otherwise each source lists its own.
  if (licences.length && licences[0] && licences.every((l) => l === licences[0])) {
    description.license = licences[0];
  }
  return description;
}

function sourceHtml(part: GroupPart): string {
  const summary = part.summary;
  const lines = [`<b>${escapeHtml(describeSource(part))}</b>`];
  if (summary && summary.creditLine) {
    lines.push(escapeHtml(summary.creditLine));
  }
  if (summary && summary.rights) {
    lines.push(link(summary.rights, 'Licence'));
  }
  if (part.source.kind === 'manifest') {
    lines.push(link(part.source.url, 'IIIF manifest'));
  } else if (part.source.kind === 'service') {
    lines.push(link(part.source.url, 'IIIF image service'));
  }
  return lines.join('<br/>');
}

function link(url: string, text: string): string {
  return /^https?:\/\/[^\s<>"'{}|\\^`]+$/.test(url)
    ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(text)}</a>`
    : escapeHtml(url);
}

function unique<T>(values: T[]): T[] {
  return values.filter((v, i) => values.indexOf(v) === i);
}

/** Text from external manifests goes into Mirador's info panel as HTML: it is escaped first. */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
