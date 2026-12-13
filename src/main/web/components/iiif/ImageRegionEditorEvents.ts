/**
 * ResearchSpace
 * Copyright (C) 2022-2024, © Kartography Community Interest Company
 * Copyright (C) 2020, © Trustees of the British Museum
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

import { EventMaker } from 'platform/api/events';

export interface IiifManifestResource {
  resourceIri: string;

  /**
   * List of images associated with the resource
   */
  images?: string[];

  regions?: {"regionIri":string, visibility:boolean} []
}

export interface RegionTarget {
  imageIri: string;
  regionIri: string;
}

export interface RegionVisibilityChangedPayload {
  /** the image, when the page or the viewer knows it */
  imageIri?: string;
  regionIri: string;
  resourceIri?: string;
  visible: boolean;
}

export interface ImageRegionEditorEventData {
  // trigger
  'IIIFViewer.ManifestUpdated': {resources?: IiifManifestResource[]}

  'IIIFViewer.RegionCreated': {resourceIri: string, imageIri: string, regionIri: string, regionLabel: string, regions?: IiifManifestResource['regions']}

  'IIIFViewer.RegionRemoved': {resourceIri: string, imageIri: string, regionIri: string, regionLabel: string, regions?: IiifManifestResource['regions']}

  'IIIFViewer.RegionUpdated': {resourceIri: string, imageIri: string, regionIri: string, regionLabel: string, regions?: IiifManifestResource['regions']}

  'IIIFViewer.RegionVisibilityChanged': RegionVisibilityChangedPayload

  // listen
  'IIIFViewer.ZoomToRegion': RegionTarget
  'IIIFViewer.HighlightRegion': {regionIri: string}
  // imageIri optional: visibility is kept per region
  'IIIFViewer.ShowRegion': { imageIri?: string, regionIri: string }
  'IIIFViewer.HideRegion': { imageIri?: string, regionIri: string }
  'IIIFViewer.ToggleRegion': { imageIri?: string, regionIri: string }
  'IIIFViewer.ToggleRegions': {regionIris: string[]}

  // TODO, implement RemoveRegion
  'IIIFViewer.RemoveRegion': { resourceIri: string, imageIri: string, regionIri: string }

  'IIIFViewer.AddResourceImages': {resourceIri: string, imageIris: string[]}
  'IIIFViewer.AddImagesForResource': {resourceIri: string}
}

const event: EventMaker<ImageRegionEditorEventData> = EventMaker;

export const ManifestUpdatedEvent = event('IIIFViewer.ManifestUpdated');
export const RegionCreatedEvent = event('IIIFViewer.RegionCreated');
export const RegionUpdatedEvent = event('IIIFViewer.RegionUpdated');
export const RegionRemovedEvent = event('IIIFViewer.RegionRemoved');
export const RegionVisibilityChangedEvent = event('IIIFViewer.RegionVisibilityChanged');

export const ZoomToRegionEvent = event('IIIFViewer.ZoomToRegion');
export const HighlightRegion = event('IIIFViewer.HighlightRegion');
export const ShowRegionEvent = event('IIIFViewer.ShowRegion');
export const HideRegionEvent = event('IIIFViewer.HideRegion');
export const ToggleRegionEvent = event('IIIFViewer.ToggleRegion');
export const ToggleRegionsEvent = event('IIIFViewer.ToggleRegions');
export const RemoveRegion = event('IIIFViewer.RemoveRegion');
export const AddResourceImagesEvent = event('IIIFViewer.AddResourceImages');
export const AddImagesForResourceEvent = event('IIIFViewer.AddImagesForResource');
