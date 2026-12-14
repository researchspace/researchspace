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
 * Images in ResearchSpace as sources of a group (see ManifestGroup).
 */
import * as Kefir from 'kefir';

import { Rdf } from 'platform/api/rdf';
import * as SparqlJs from 'sparqljs';
import { SparqlClient, SparqlUtil } from 'platform/api/sparql';
import { getLabels } from 'platform/api/services/resource-label';

import { resolveImageService, ProxyMap } from './ImageSource';
import { queryIIIFImageOrRegion } from './ImageAnnotationService';
import { GroupSource, GroupPart } from './ManifestGroup';
import { throttled } from './Throttle';

export interface InternalOptions {
  imageIdPattern: string;
  iiifServerUrl: string;
  repositories: string[];
  proxyMap?: ProxyMap;
  manifestStorage?: string;
}

/** The items (canvases) of an image made from a manifest that have an image, in the manifest's order. */
const ITEMS_QUERY = `
  PREFIX crm: <http://www.cidoc-crm.org/cidoc-crm/>
  PREFIX crmdig: <http://www.cidoc-crm.org/extensions/crmdig/>
  PREFIX rs: <http://www.researchspace.org/ontology/>
  SELECT DISTINCT ?item ?position WHERE {
    ?__image__ crm:P148_has_component ?item .
    ?item rs:PX_sequence_position ?position .
    ?item crmdig:L60i_is_documented_by ?digitization .
  } ORDER BY ?position`;

function itemsOf(image: string, repositories: string[]): Kefir.Property<string[]> {
  // The image comes from the results of a query in the page: bound, not pasted into the query text.
  const query = SparqlClient.setBindings(SparqlUtil.parseQuery<SparqlJs.SelectQuery>(ITEMS_QUERY), {
    __image__: Rdf.iri(image),
  });
  return throttled(() => SparqlClient.select(query, { context: { repository: repositories[0] } }))
    .map((result) => result.results.bindings.map((b) => b.item.value))
    .flatMapErrors(() => Kefir.constant([]))
    .toProperty();
}

/**
 * An image in ResearchSpace resolved to canvases: the image itself, or, for an image made from a
 * multi-page manifest, its items in the manifest's order. Canvas ids are the image records' IRIs.
 */
export function resolveInternalPart(
  source: Extract<GroupSource, { kind: 'image' }>,
  options: InternalOptions
): Kefir.Property<GroupPart> {
  const resolveOptions = { proxyMap: options.proxyMap, manifestStorage: options.manifestStorage };
  return itemsOf(source.iri, options.repositories)
    .flatMap((items) => {
      const images = items.length ? items : [source.iri];
      const resolving = images.map((image) =>
        throttled(() => queryIIIFImageOrRegion(Rdf.iri(image), options.imageIdPattern, options.repositories))
          .flatMap((info) =>
            resolveImageService(options.iiifServerUrl, info.imageId, resolveOptions).map((resolved) => ({ info, resolved }))
          )
          .map((value) => value as typeof value | undefined)
          .flatMapErrors(() => Kefir.constant(undefined))
      );
      return Kefir.zip(resolving).flatMap((found) => {
        const ok = found.filter((f) => f !== undefined);
        if (!ok.length) {
          return Kefir.constant<GroupPart>({
            source,
            label: source.label,
            canvases: [],
            skipped: images.length,
            error: `Image ${source.iri}: not found, or it has no image the viewer can show`,
          });
        }
        return getLabels(ok.map((f) => f.info.imageIRI))
          .map((labels): GroupPart => {
            const summary = ok.map((f) => f.resolved.manifest && f.resolved.manifest.summary).find((s) => s !== undefined);
            return {
              source,
              label: source.label || (summary && summary.label),
              summary,
              skipped: images.length - ok.length,
              infos: ok.map((f) => f.info),
              canvases: ok.map(({ info, resolved }) => {
                const page = resolved.manifest ? resolved.manifest.summary.canvases[resolved.manifest.page - 1] : undefined;
                return {
                  id: info.imageIRI.value,
                  label: labels.get(info.imageIRI),
                  serviceUri: resolved.serviceUri,
                  width: resolved.bounds.width,
                  height: resolved.bounds.height,
                  version: resolved.version,
                  level: resolved.level,
                  nonPaged: Boolean(page && page.nonPaged),
                  internal: true,
                };
              }),
            };
          });
      });
    })
    .toProperty();
}

