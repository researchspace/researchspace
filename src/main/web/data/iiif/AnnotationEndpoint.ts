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

import * as Kefir from 'kefir';

import * as React from 'react';

import { Rdf } from 'platform/api/rdf';
import { trigger } from 'platform/api/events';
import { addNotification } from 'platform/components/ui/notification';
import { FormResourceChanged } from 'platform/components/forms/FormEvents';

import { LdpRegionService, OARegionAnnotation, RegionChange } from './LDPImageRegionService';

import { ImageOrRegionInfo } from './ImageAnnotationService';

export interface AnnotationEndpoint {
  init?: () => void;
  search?: (canvasIri: Rdf.Iri) => Kefir.Property<OARegionAnnotation[]>;
  create?: (annotation: OARegionAnnotation) => Kefir.Property<Rdf.Iri>;
  update?: (annotation: OARegionAnnotation) => Kefir.Property<Rdf.Iri>;
  remove?: (annotationIri: OARegionAnnotation) => Kefir.Property<void>;
  userAuthorize?: (action: any, annotation: OARegionAnnotation) => boolean;
}

export type ImagesInfoByIri = Map<string, ImageOrRegionInfo>;

/**
 * After a region was saved in the viewer (created, edited or deleted): the forms showing the region or
 * a resource linked to it reload (unless they have unsaved changes), and the user is told which
 * resources were renamed with the region.
 */
function onRegionSaved(change: RegionChange) {
  change.related.forEach((iri) =>
    trigger({ eventType: FormResourceChanged, source: 'image-region-editor', data: { iri } })
  );
  if (change.renamed.length === 0) {
    return;
  }
  const labels = change.renamed.map((resource) => resource.label);
  addNotification({
    level: 'info',
    title: labels.length === 1 ? 'Connected resource renamed' : `${labels.length} connected resources renamed`,
    children: React.createElement(
      'div',
      {},
      React.createElement('p', {}, 'The image region was renamed, and so were the resources it represents:'),
      React.createElement('ul', {}, labels.map((label) => React.createElement('li', { key: label }, label)))
    ),
  });
}

export class LdpAnnotationEndpoint implements AnnotationEndpoint {
  private readonly imagesInfo: ImagesInfoByIri;

  constructor(options: { imagesInfo?: ImagesInfoByIri }) {
    this.imagesInfo = options.imagesInfo || new Map<string, ImageOrRegionInfo>();
  }

  search(canvasIri: Rdf.Iri) {
    let annotationList = LdpRegionService.search(canvasIri);
    // filtering specific image region if we're called to display only one region.
    // This is overhead, all regions are retreived and only one is used,
    // but i'm unshure should we change API here
    const imageInfo = this.imagesInfo.get(canvasIri.value);
    if (imageInfo && imageInfo.isRegion) {
      annotationList = annotationList.map((list) =>
        list.filter((annotation) => annotation['@id'] === imageInfo.iri.value)
      );
    }
    return annotationList;
  }

  create(annotation: OARegionAnnotation) {
    return LdpRegionService.addRegion({ annotation }, onRegionSaved);
  }

  update(annotation: OARegionAnnotation) {
    const id = Rdf.iri(annotation['@id']);
    return LdpRegionService.updateRegion(id, { annotation }, onRegionSaved);
  }

  remove(annotation: OARegionAnnotation) {
    return LdpRegionService.deleteRegion(Rdf.iri(annotation['@id']), onRegionSaved) as Kefir.Property<any>;
  }
}
