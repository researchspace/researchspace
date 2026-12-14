/**
 * Copyright (c) 2026 ResearchSpace contributors.
 *
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * The basic, reliable parts of a IIIF manifest, as plain values: what ResearchSpace records about
 * an imported manifest and shows in the viewer. Everything else (metadata pairs, structures, other
 * annotations) stays in the stored manifest file.
 *
 * Text values come from language maps: English first, then values without a language, then the
 * first language given. IIIF allows a little HTML in values; it is reduced to plain text.
 */
import { ParsedManifest, LanguageMap, ManifestCanvas, ContentBody, ImageService } from './manifest';

export interface ManifestSummary {
  /** The manifest's own id. */
  id?: string;
  label?: string;
  summary?: string;
  /** Licence or rights statement URI (v3 `rights`, v2 `license`); only absolute http(s) URIs. */
  rights?: string;
  /** The value of the required statement (v3 `requiredStatement`, v2 `attribution`). */
  creditLine?: string;
  /** The label of the required statement, e.g. "Attribution". */
  creditLabel?: string;
  /** Reading direction (v3 `viewingDirection`, also v2, on the manifest or its sequence). */
  viewingDirection?: ViewingDirection;
  /**
   * How the manifest says its canvases are shown (v3 `behavior`, v2 `viewingHint`, on the sequence
   * or the manifest): `paged` as facing pages, `continuous` as one strip, `individuals` one at a time.
   */
  layout?: ManifestLayout;
  canvases: CanvasSummary[];
}

export type ManifestLayout = 'paged' | 'continuous' | 'individuals';

export type ViewingDirection = 'left-to-right' | 'right-to-left' | 'top-to-bottom' | 'bottom-to-top';

/**
 * One canvas. Every canvas is listed, also one without a usable image (a blank, missing or
 * audio-only canvas), so that the items of the object stay complete and in the manifest's order.
 */
export interface CanvasSummary {
  /** Position in the manifest's list of canvases, counted from 1: the order of the items. */
  page: number;
  /** The canvas id; left out when it is missing or not unique in the manifest, as it cannot identify the canvas. */
  id?: string;
  /**
   * How an image id names this canvas, after `#` (`file.json#<ref>`): the canvas id, percent-encoded
   * so that it has no `/`; the position when the canvas has no usable id.
   */
  ref: string;
  /** The canvas label: a name to show, never a key or a sort order. */
  label?: string;
  /** Whether the canvas has an image with a IIIF image service, the only images ResearchSpace can show. */
  hasImage: boolean;
  /** The image service (without /info.json) of that image. */
  imageService?: string;
  /**
   * Pixel size of the image service, the space regions are drawn in, when the manifest gives it
   * reliably: the image size when it matches the canvas size, or the one of the two that is given.
   * Left out when neither is given, or when they differ: the image may then be a scaled copy (a
   * cached JPEG) or the canvas a scaled space, so only the service's info.json can tell.
   */
  width?: number;
  height?: number;
  /** Set when the canvas is not part of the page sequence (`non-paged`), e.g. a binding or a colour chart. */
  nonPaged?: boolean;
}

/** Labels longer than this are shortened: they name a page, they do not describe it. */
export const MAX_LABEL_LENGTH = 200;

const PREFERRED_LANGUAGES = ['en', 'none', '@none'];

/** One text from a language map, or undefined when it has none. Several values are joined with "; ". */
export function pickLanguage(map: LanguageMap | undefined, preferred: string[] = PREFERRED_LANGUAGES): string | undefined {
  if (!map) {
    return undefined;
  }
  const keys = Object.keys(map);
  const key =
    preferred.find((k) => hasText(map[k])) ||
    keys.find((k) => /^en(-|$)/i.test(k) && hasText(map[k])) ||
    keys.find((k) => hasText(map[k]));
  if (key === undefined) {
    return undefined;
  }
  const text = map[key].map(plainText).filter((v) => v.length > 0).join('; ');
  return text.length > 0 ? text : undefined;
}

function hasText(values: string[] | undefined): boolean {
  return Array.isArray(values) && values.some((v) => typeof v === 'string' && plainText(v).length > 0);
}

const ENTITIES: { [name: string]: string } = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/** Removes HTML tags and comments, decodes common entities and collapses white space. */
export function plainText(value: string): string {
  if (typeof value !== 'string') {
    return '';
  }
  return value
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/?(p|div|li)\b[^>]*>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, name: string) => {
      if (name[0] === '#') {
        const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
        return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : entity;
      }
      const decoded = ENTITIES[name.toLowerCase()];
      return decoded === undefined ? entity : decoded;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

/** The first absolute http(s) URI in a rights value (a string, or a v2 array of strings). */
export function rightsUri(value: unknown): string | undefined {
  const candidates = Array.isArray(value) ? value : [value];
  for (const candidate of candidates) {
    const text = typeof candidate === 'string' ? candidate : candidate && typeof candidate === 'object'
      ? (candidate as any)['@id'] || (candidate as any).id : undefined;
    if (typeof text === 'string' && /^https?:\/\/[^\s<>"]+$/i.test(text.trim())) {
      return text.trim();
    }
  }
  return undefined;
}

export function summarizeManifest(manifest: ParsedManifest): ManifestSummary {
  const statement = manifest.requiredStatement;
  const sequence = manifest.sequences && manifest.sequences[manifest.selectedSequence];
  const levels = [sequence && sequence.raw, manifest.raw];
  const canvases = Array.isArray(manifest.canvases) ? manifest.canvases : [];
  const idCounts = new Map<string, number>();
  canvases.forEach((canvas) => {
    if (canvas && typeof canvas.id === 'string') {
      idCounts.set(canvas.id, (idCounts.get(canvas.id) || 0) + 1);
    }
  });
  const summary: ManifestSummary = {
    id: manifest.id,
    label: pickLanguage(manifest.label),
    summary: pickLanguage(manifest.summary),
    rights: rightsUri(manifest.rights),
    creditLine: statement ? pickLanguage(statement.value) : undefined,
    creditLabel: statement ? pickLanguage(statement.label) : undefined,
    canvases: canvases.map((canvas, index) => summarizeCanvas(canvas, index + 1, idCounts)),
  };
  const direction = levels.map(viewingDirectionOf).find((d) => d !== undefined);
  if (direction) {
    summary.viewingDirection = direction;
  }
  const layout = layoutOf(levels);
  if (layout) {
    summary.layout = layout;
  }
  return summary;
}

/** The reference of a canvas id in an image id (`file.json#<ref>`). */
export function canvasRef(canvasId: string): string {
  return encodeURIComponent(canvasId);
}

/**
 * The position (from 1) of the canvas an image id reference names: the canvas whose id it is
 * (percent-encoded or not), else, for a reference of digits only, the canvas at that position.
 */
export function findCanvas(summary: ManifestSummary, ref: string): number | undefined {
  let decoded = ref;
  try {
    decoded = decodeURIComponent(ref);
  } catch (e) {
    // not percent-encoded
  }
  const byId = summary.canvases.find((canvas) => canvas.id !== undefined && (canvas.id === decoded || canvas.id === ref));
  if (byId) {
    return byId.page;
  }
  return /^\d+$/.test(ref) ? parseInt(ref, 10) : undefined;
}

function summarizeCanvas(canvas: ManifestCanvas, page: number, idCounts: Map<string, number>): CanvasSummary {
  const result: CanvasSummary = {
    page,
    ref: String(page),
    label: shorten(canvas ? pickLanguage(canvas.label) : undefined),
    hasImage: false,
  };
  if (!canvas) {
    return result;
  }
  if (typeof canvas.id === 'string' && idCounts.get(canvas.id) === 1) {
    result.id = canvas.id;
    result.ref = canvasRef(canvas.id);
  }
  const found = imageOfCanvas(canvas);
  if (found) {
    result.hasImage = true;
    result.imageService = found.service.id.replace(/\/info\.json$/, '');
    const size = serviceSize(found.body, canvas);
    if (size) {
      result.width = size.width;
      result.height = size.height;
    }
  }
  if (hasHint(canvas.raw, 'non-paged')) {
    result.nonPaged = true;
  }
  return result;
}

/**
 * The image of a canvas: the first painting body that is an image with a IIIF image service
 * (inside a Choice, the first such option).
 */
export function imageOfCanvas(
  canvas: ManifestCanvas
): { body: ContentBody; service: ImageService & { id: string } } | undefined {
  const paintings = canvas && Array.isArray(canvas.paintings) ? canvas.paintings : [];
  for (const painting of paintings) {
    for (const body of (painting && painting.bodies) || []) {
      const candidates = body && body.kind === 'choice' ? body.options || [] : [body];
      for (const candidate of candidates) {
        if (!candidate || candidate.kind !== 'image') {
          continue;
        }
        const service = (candidate.services || []).find(
          (s) => s && s.kind === 'image' && typeof s.id === 'string' && /^https?:\/\//i.test(s.id)
        );
        if (service) {
          return { body: candidate, service: service as ImageService & { id: string } };
        }
      }
    }
  }
  return undefined;
}

function serviceSize(
  body: { width?: unknown; height?: unknown },
  canvas: { width?: unknown; height?: unknown }
): { width: number; height: number } | undefined {
  const image = sizeOf(body);
  const space = sizeOf(canvas);
  if (image && space) {
    return image.width === space.width && image.height === space.height ? image : undefined;
  }
  return image || space;
}

function sizeOf(value: { width?: unknown; height?: unknown }): { width: number; height: number } | undefined {
  const width = usableSize(value.width);
  const height = usableSize(value.height);
  return width && height ? { width, height } : undefined;
}

function usableSize(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : undefined;
}

function shorten(label: string | undefined): string | undefined {
  if (label === undefined || label.length <= MAX_LABEL_LENGTH) {
    return label;
  }
  return label.slice(0, MAX_LABEL_LENGTH - 1).replace(/\s+\S*$/, '') + '…';
}

const DIRECTIONS: ViewingDirection[] = ['left-to-right', 'right-to-left', 'top-to-bottom', 'bottom-to-top'];

function viewingDirectionOf(raw: unknown): ViewingDirection | undefined {
  const value = raw && typeof raw === 'object' ? (raw as any).viewingDirection : undefined;
  const text = typeof value === 'string' ? value.trim().toLowerCase() : undefined;
  return DIRECTIONS.find((d) => d === text);
}

/** Whether a v3 `behavior` or v2 `viewingHint` (a string or a list) includes the hint. */
const LAYOUTS: ManifestLayout[] = ['paged', 'continuous', 'individuals'];

/** The first layout hint found, the sequence's before the manifest's. */
function layoutOf(levels: unknown[]): ManifestLayout | undefined {
  for (const raw of levels) {
    const layout = LAYOUTS.find((hint) => hasHint(raw, hint));
    if (layout) {
      return layout;
    }
  }
  return undefined;
}

function hasHint(raw: unknown, hint: string): boolean {
  if (!raw || typeof raw !== 'object') {
    return false;
  }
  const values = [(raw as any).behavior, (raw as any).viewingHint];
  return values.some((value) => {
    const list = Array.isArray(value) ? value : [value];
    return list.some((v) => typeof v === 'string' && v.trim().toLowerCase() === hint);
  });
}
