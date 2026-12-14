/**
 * ResearchSpace
 * Copyright (C) 2015-2020, © Trustees of the British Museum
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program.  If not, see <http://www.gnu.org/licenses/>.
 */

/**
 * The manifest the viewer shows. Whatever the images come from (local files, pages of a stored
 * external manifest, ...), they are first resolved to canvases (an image service and a size), and
 * this module writes one manifest for them.
 *
 * The model is a list of canvases with layout hints, as in IIIF Presentation 3. Only the final step
 * writes it as Presentation 2, the only version Mirador 2 reads: that is the only place a
 * Sequence exists.
 */
import * as Kefir from 'kefir';

import { Rdf } from 'platform/api/rdf';
import { getLabel, getLabels } from 'platform/api/services/resource-label';

import { ImageApiVersion, ComplianceLevel } from './ImageAPI';
import { ManifestSummary, ViewingDirection, ManifestLayout } from './ManifestSummary';

export interface Manifest {
  __manifestBrand: void;
}

/** How the canvases are laid out: as facing pages, as one continuous strip, or one at a time. */
export type ViewerLayout = ManifestLayout;

/** One canvas of the viewer's manifest. */
export interface ViewerCanvas {
  /** Canvas id; for an image record, its IRI, which regions are attached to. */
  id: string;
  label?: string;
  /** Image API base URI (without /info.json). */
  serviceUri: string;
  /** Full image size in pixels: the coordinate space of regions. */
  width: number;
  height: number;
  /** Image API version of the service. @default 2 */
  version?: ImageApiVersion;
  /** Compliance level of the service, when known. @default 1 */
  level?: ComplianceLevel;
  /** Outside the page sequence (e.g. a binding or a colour chart): shown on its own in the book view. */
  nonPaged?: boolean;
  /** Credit line, licence and link of the manifest this canvas comes from, when the canvases have several. */
  credit?: { attribution?: string; license?: string; related?: string };
}

export interface ViewerManifest {
  /** Base IRI of the manifest; its id is `<id>/manifest.json`. */
  id: string;
  label: string;
  /** In the order to show them. */
  canvases: ViewerCanvas[];
  /** The external manifest the canvases come from: its description, credit line, licence and link. */
  source?: ManifestSummary;
  /** Where ResearchSpace's stored copy of that manifest can be opened. */
  storedCopy?: string;
  layout?: ViewerLayout;
  viewingDirection?: ViewingDirection;
  /**
   * Description, credit line, licence and link to show instead of those of `source`, e.g. for
   * canvases from several manifests.
   */
  description?: ManifestDescription;
  /** Label/value pairs for the info panel; values are HTML, so text in them must be escaped. */
  metadata?: Array<{ label: string; value: string }>;
}

/** Writes the viewer's manifest as IIIF Presentation 2. */
export function composeManifest({
  id, label, canvases, source, storedCopy, layout, viewingDirection, description, metadata,
}: ViewerManifest): Manifest {
  const sequence: any = {
    '@id': `${id}/sequence`,
    '@type': 'sc:Sequence',
    canvases: canvases.map((canvas) => composeCanvas(canvas, layout === 'paged')),
  };
  const manifest: any = {
    '@context': 'http://iiif.io/api/presentation/2/context.json',
    '@id': `${id}/manifest.json`,
    '@type': 'sc:Manifest',
    label,
    ...(description || describeManifest(label, source)),
  };
  if (metadata && metadata.length) {
    manifest.metadata = metadata;
  }
  // The manifest itself is made here and served nowhere; its @id only identifies it in the viewer.
  if (storedCopy) {
    manifest.seeAlso = { '@id': storedCopy, format: 'application/ld+json', label: 'Stored copy of the IIIF manifest' };
  }
  if (layout) {
    manifest.viewingHint = layout;
    sequence.viewingHint = layout;
  }
  if (viewingDirection) {
    manifest.viewingDirection = viewingDirection;
    sequence.viewingDirection = viewingDirection;
  }
  manifest.sequences = [sequence];
  return manifest;
}

/**
 * Mirador 2 takes whatever follows a "#" in a canvas id for a media fragment (#xywh=...): it looks
 * canvases up by the id cut at the "#", and reads the fragment of an image's target as a region,
 * failing on anything else. Canvas ids of external manifests may have one (and the group gives a
 * repeated canvas one), so the viewer gets them with the "#" percent-encoded.
 */
export function viewerCanvasId(id: string): string {
  return id.replace(/#/g, '%23');
}

function composeCanvas(canvas: ViewerCanvas, paged: boolean) {
  const { label, serviceUri, width, height, version, level, nonPaged, credit } = canvas;
  const id = viewerCanvasId(canvas.id);
  const full = `${serviceUri}/full/${version === 3 ? 'max' : 'full'}/0/default.jpg`;
  const declaredLevel = level === undefined ? 1 : level;
  const service = {
    '@context': 'http://iiif.io/api/image/2/context.json',
    '@id': serviceUri,
    profile: `http://iiif.io/api/image/2/level${declaredLevel}.json`,
  };
  return {
    '@id': id,
    '@type': 'sc:Canvas',
    label: label || '',
    width,
    height,
    ...(paged && nonPaged ? { viewingHint: 'non-paged' } : {}),
    ...(credit && credit.attribution ? { attribution: credit.attribution } : {}),
    ...(credit && credit.license ? { license: credit.license } : {}),
    ...(credit && credit.related ? { related: credit.related } : {}),
    // Mirador asks an image service for thumbnails of any width, which a level 0 service does
    // not serve; given a thumbnail whose service says level 0, it shows that image as it is.
    ...(declaredLevel === 0 ? { thumbnail: { '@id': full, service } } : {}),
    images: [
      {
        '@id': `${id}/imageanno/anno-1`,
        '@type': 'oa:Annotation',
        motivation: 'sc:painting',
        on: id,
        resource: {
          '@id': full,
          '@type': 'dctypes:Image',
          format: 'image/jpeg',
          width,
          height,
          service,
        },
      },
    ],
  };
}

export type CreateManifestParams = {
  /** The resource whose images are shown: the manifest's id and label. */
  baseIri: Rdf.Iri;
  /** The image record: the canvas id, and its label. */
  imageIri: Rdf.Iri;
  imageServiceUri: string;
  canvasSize: { width: number; height: number };
  /** Image API version of the service. @default 2 */
  version?: ImageApiVersion;
  /** Compliance level of the service, when known. */
  level?: ComplianceLevel;
  /** For an image from an external manifest: that manifest's summary. */
  source?: ManifestSummary;
  /** For an image from an external manifest: its page there, counted from 1. */
  page?: number;
  /** For an image from an external manifest: where ResearchSpace's stored copy can be opened. */
  storedCopy?: string;
  /**
   * Identifies the manifest an image comes from (e.g. the stored file). Images with the same key
   * are pages of one manifest, laid out as that manifest says.
   */
  sourceKey?: string;
};

/**
 * The layout of images shown together: the layout and reading direction their manifest declares,
 * when they are two or more pages of the same manifest; otherwise none (one at a time).
 */
export function viewerLayoutOf(
  params: Array<Pick<CreateManifestParams, 'source' | 'sourceKey'>>
): { layout?: ViewerLayout; viewingDirection?: ViewingDirection } {
  if (params.length < 2) {
    return {};
  }
  const key = params[0].sourceKey;
  if (!key || params.some((p) => p.sourceKey !== key)) {
    return {};
  }
  const source = params.map((p) => p.source).find((s) => s !== undefined);
  if (!source || !source.layout) {
    return {};
  }
  return source.viewingDirection
    ? { layout: source.layout, viewingDirection: source.viewingDirection }
    : { layout: source.layout };
}

/** The viewer's manifest of a resource's images, in the order given, labelled from the database. */
export function createManifest(params: Array<CreateManifestParams>): Kefir.Property<Manifest> {
  if (params.length === 0) {
    return Kefir.constantError<any>(new Error('No images to show'));
  }
  const baseIri = params[0].baseIri;
  return Kefir.zip<any>([getLabel(baseIri), getLabels(params.map((p) => p.imageIri))])
    .map(([displayLabel, labels]: [string, Map<Rdf.Iri, string>]) => {
      // Descriptive values are per manifest; with images from several manifests, the first one's are shown.
      const described = params.find((p) => p.source !== undefined);
      const canvases = params.map(
        ({ imageIri, imageServiceUri, canvasSize, version, level, source: imageSource, page }): ViewerCanvas => {
          const original = imageSource && page !== undefined ? imageSource.canvases[page - 1] : undefined;
          return {
            id: imageIri.value,
            label: labels.get(imageIri),
            serviceUri: imageServiceUri,
            width: canvasSize.width,
            height: canvasSize.height,
            version,
            level,
            nonPaged: Boolean(original && original.nonPaged),
          };
        }
      );
      return composeManifest({
        id: baseIri.value,
        label: displayLabel,
        canvases,
        source: described ? described.source : undefined,
        storedCopy: described ? described.storedCopy : undefined,
        ...viewerLayoutOf(params),
      });
    })
    .toProperty();
}

/** Shown as the attribution of images that do not come from an external manifest. */
const DEFAULT_ATTRIBUTION = 'Provided by the ...';

export interface ManifestDescription {
  description: string;
  attribution?: string;
  license?: string;
  related?: string;
}

/** Attribution, description, licence and link to the original for the manifest shown in the viewer. */
export function describeManifest(displayLabel: string, source?: ManifestSummary): ManifestDescription {
  const values: ManifestDescription = { description: (source && source.summary) || displayLabel };
  const attribution = source ? source.creditLine : DEFAULT_ATTRIBUTION;
  if (attribution) {
    values.attribution = attribution;
  }
  const license = httpIri(source && source.rights);
  if (license) {
    values.license = license;
  }
  const related = httpIri(source && source.id);
  if (related) {
    values.related = related;
  }
  return values;
}

function httpIri(value: string | undefined): string | undefined {
  return value && /^https?:\/\/[^\s<>"{}|\\^`]+$/.test(value) ? value : undefined;
}
