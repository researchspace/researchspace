/**
 * ResearchSpace
 * Copyright (C) 2022-2024, © Kartography Community Interest Company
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

import * as React from 'react';
import * as D from 'react-dom-factories';
import * as PropTypes from 'prop-types';
import {
  isEqual, toPairs, some, find, last, size,
  forEach,
} from 'lodash';
import * as Maybe from 'data.maybe';
import * as Kefir from 'kefir';

import { trigger, listen } from 'platform/api/events';
import { Cancellation } from 'platform/api/async';
import { Rdf } from 'platform/api/rdf';
import { addNotification, ErrorNotification } from 'platform/components/ui/notification';
import { Component } from 'platform/api/components';
import { ResourceLinkComponent } from 'platform/api/navigation/components';

import * as ImageApi from '../../data/iiif/ImageAPI';
import { queryIIIFImageOrRegion, ImageOrRegionInfo, parseImageSubarea } from '../../data/iiif/ImageAnnotationService';
import { Manifest, createManifest } from '../../data/iiif/ManifestBuilder';
import { LdpAnnotationEndpoint, AnnotationEndpoint, ImagesInfoByIri } from '../../data/iiif/AnnotationEndpoint';
import { ManifestUpdatedEvent, ZoomToRegionEvent, IiifManifestResource, AddResourceImagesEvent, RegionCreatedEvent, RegionUpdatedEvent, RegionRemovedEvent, HighlightRegion, RemoveRegion, ShowRegionEvent, HideRegionEvent, ToggleRegionEvent, ToggleRegionsEvent, RegionVisibilityChangedEvent } from './ImageRegionEditorEvents';
import type { RegionTarget } from './ImageRegionEditorEvents';

import { renderMirador, removeMirador, scrollToRegions, scrollToRegion } from './mirador/Mirador';
import { computeDisplayedRegionWithMargin } from './ImageThumbnail';
import {
  OARegionAnnotation, SemanticAnnotationMode, getAnnotationTextResource, semanticAnnotationKind,
} from 'platform/data/iiif/LDPImageRegionService';
import { LayoutChanged } from '../dashboard/DashboardEvents';

export interface ImageRegionEditorConfig {
  id?: string;
  imageOrRegion: string | { [iri: string]: Array<string> } | IiifManifestResource[];
  imageIdPattern: string;
  iiifServerUrl: string;
  repositories?: Array<string>;

  /**
   * Use details sidebar instead of built-in mirador details view
   */
  useDetailsSidebar?: boolean;

  /**
   * These are special handlebars template passed to mirador, they don't work in the same
   * way as platform templates and can't be used with <template> tag
   */
  annotationViewTooltipTemplate?: string;

  semanticAnnotationMode?: SemanticAnnotationMode[];

  /**
   * Additional data passed from the configuration that will be merged into the
   * OARegionAnnotation payload so it can be consumed in the service layer.
   */
  annotationDataContext?: any;
}

export interface ImageRegionEditorProps extends ImageRegionEditorConfig {
  annotationEndpoint?: AnnotationEndpoint;
  onMiradorInitialized?: (miradorInstance: Mirador.Instance) => void;
}

interface ImageRegionEditorState {
  loading?: boolean;
  info?: Map<string, ImageOrRegionInfo>;
  iiifImageId?: Map<string, string>;
  errorMessage?: string;

  allImages: IiifManifestResource[];
}

export type { SemanticAnnotationMode };

/**
 * @example
 * <div style='height: 700px'>
 *   <rs-iiif-mirador image-or-region='http://example.com/AN00230/AN00230725_001_l.jpg'
 *     image-id-pattern='BIND(REPLACE(str(?imageIRI),
 *       "^.+/[A-Z0]*([1-9][0-9]*)_.*$", "$1") AS ?imageID)'
 *     iiif-server-url='http://example.com/IIIF'
 *     semantic-annotation-mode='[{"id":"annotateImage","label":"Image Region","iri":"http://www.researchspace.org/ontology/EX_Digital_Image_Region"},{"id":"digitalSample","label":"Sampling Site","iri":"http://www.cidoc-crm.org/cidoc-crm/E26_Physical_Feature","p2TypeIri":"http://www.researchspace.org/resource/system/vocab/resource_type/sampling_site"},{"id":"visualItem","label":"Visual Item","iri":"http://www.cidoc-crm.org/cidoc-crm/E36_Visual_Item"}]'>
 *   </rs-iiif-mirador>
 * </div>
 */
export class ImageRegionEditorComponentMirador extends Component<ImageRegionEditorProps, ImageRegionEditorState> {
  static defaultProps: Partial<ImageRegionEditorProps> = {
    id: 'mirador',
  };

  private readonly cancellation = new Cancellation();
  private annotationEndpoint: AnnotationEndpoint;
  private infoQueryingCancellation = this.cancellation.derive();
  private manifestQueryingCancellation = this.cancellation.derive();
  // the event listeners of the current Mirador instance: replaced each time Mirador is rendered,
  // so that a rendered-again viewer does not handle every event twice
  private eventsCancellation = this.cancellation.derive();

  static readonly propTypes: { [K in keyof ImageRegionEditorProps]?: any } = {
    imageOrRegion: PropTypes.any.isRequired,
    imageIdPattern: PropTypes.string.isRequired,
    iiifServerUrl: PropTypes.string.isRequired,
    semanticAnnotationMode: PropTypes.array,
    annotationDataContext: PropTypes.object,
  };

  private miradorElement: HTMLElement;
  private miradorInstance: Mirador.Instance;
  /**
   * The semantic mode chosen last in any window: the mode of a window is kept by its annotation
   * tools (Mirador ContextControls); this one is only the starting mode of new windows and of a
   * viewer rendered again.
   */
  private lastSemanticModeId?: string;
  private semanticModeHandlers = new Map<string, Function>();
  private slotsUpdatedSemanticHandler?: Function;
  private windowUpdatedSemanticHandler?: Function;
  /**
   * Regions hidden by the page (ShowRegion / HideRegion / ToggleRegion(s) events). Mirador redraws
   * every shape when the tool changes or the list is reloaded; it asks this set after each render
   * (state property isAnnotationHidden), so hidden regions stay hidden.
   */
  private hiddenRegionIris = new Set<string>();

  constructor(props: ImageRegionEditorProps, context: any) {
    super(props, context); 
    this.state = {
      loading: true,
      allImages: this.normalizeImageProps(props),
    };
    // regions the page passes as hidden
    this.state.allImages.forEach((resource) =>
      (resource.regions || []).forEach((region) => {
        if (region.visibility === false) {
          this.hiddenRegionIris.add(region.regionIri);
        }
      })
    );
  }

  private normalizeImageProps({ imageOrRegion }: ImageRegionEditorProps) {
    if (typeof imageOrRegion === 'string') {
      return [
        { resourceIri: imageOrRegion, images: [imageOrRegion] },
      ];
    } else if (Array.isArray(imageOrRegion)) {
      return imageOrRegion;
    } else {
      return toPairs(imageOrRegion).map(([resourceIri, images]) => ({ images, resourceIri }));
    }
  }

  componentDidMount() {
    this.queryAllImagesInfo();
  }

  private getRegionsForResource(resourceIri: string, allImages: IiifManifestResource[] = this.state.allImages) {
    const resource = allImages.find(r => r.resourceIri === resourceIri);
    if (!resource) {
      return undefined;
    }

    // the regions known so far, and those of the images a window shows now
    const regionIris = new Set((resource.regions || []).map(region => region.regionIri));
    const windows = this.miradorInstance?.viewer?.workspace?.windows || [];
    const resourceImages = new Set(resource.images || []);
    for (const window of windows) {
      if (resourceImages.has(window.canvasID) && Array.isArray(window.annotationsList)) {
        window.annotationsList.forEach(annotation => regionIris.add(annotation['@id']));
      }
    }

    const regions = Array.from(regionIris)
      .filter(Boolean)
      .map(regionIri => ({ regionIri, visibility: !this.hiddenRegionIris.has(regionIri) }));
    return regions.length > 0 ? regions : undefined;
  }

  componentDidUpdate(prevProps: ImageRegionEditorProps) {
    if (
      !isEqual(prevProps.imageOrRegion, this.props.imageOrRegion) ||
      prevProps.imageIdPattern !== this.props.imageIdPattern ||
      prevProps.iiifServerUrl !== this.props.iiifServerUrl
    ) {
      removeMirador(this.miradorInstance, this.miradorElement);
      this.miradorInstance = undefined;
      this.setState(
        {
          loading: true,
          allImages: this.normalizeImageProps(this.props),
          info: undefined,
          iiifImageId: undefined,
          errorMessage: undefined,
        },
        () => this.queryAllImagesInfo()
      );
    }
  }

  private triggerManifestUpdatedEvent = (resources: IiifManifestResource[]) => {
    const resourcesWithRegions = resources.map(resource => {
      const resourceRegions = this.getRegionsForResource(resource.resourceIri, resources);
      return {
        ...resource,
        regions: resourceRegions
      };
    });

    this.setState({ allImages: resourcesWithRegions });

    trigger({
      eventType: ManifestUpdatedEvent,
      source: this.props.id,
      data: { resources: resourcesWithRegions}
    });
  }

  private findResourceIriForRegion(regionIri: string): string | undefined {
    const resource = this.state.allImages.find(r => (r.regions || []).some(region => region.regionIri === regionIri));
    return resource && resource.resourceIri;
  }

  private findResourceIriForImage(imageIri: string): string | undefined {
    const resource = this.state.allImages.find(i => (i.images || []).includes(imageIri));
    return resource && resource.resourceIri;
  }

  private resolveImageIriForRegion(regionIri: string, preferredImageIri?: string): string | undefined {
    if (preferredImageIri) return preferredImageIri;
    if (!regionIri || !this.miradorInstance || !this.miradorInstance.viewer || !this.miradorInstance.viewer.workspace) {
      return undefined;
    }

    const windows = this.miradorInstance.viewer.workspace.windows || [];
    const windowMatch = windows.find(window =>
      Array.isArray(window.annotationsList) && window.annotationsList.some(annotation => annotation['@id'] === regionIri)
    );
    if (windowMatch && windowMatch.canvasID) {
      return windowMatch.canvasID;
    }

    const resourceMatch = this.state.allImages.find(resource =>
      Array.isArray(resource.regions) && resource.regions.some(region => region.regionIri === regionIri)
    );
    if (resourceMatch && Array.isArray(resourceMatch.images) && resourceMatch.images.length === 1) {
      return resourceMatch.images[0];
    }

    return undefined;
  }

  private triggerRegionVisibilityChangedEvent = (payload: { imageIri?: string; regionIri: string; visible: boolean; resourceIri?: string }) => {
    trigger({
      eventType: RegionVisibilityChangedEvent,
      source: this.props.id,
      data: {
        ...payload,
        resourceIri: payload.resourceIri || (payload.imageIri && this.findResourceIriForImage(payload.imageIri)),
      }
    });
  }

  private triggerRegionUpdatedEvent =
    (eventType: typeof RegionCreatedEvent | typeof RegionUpdatedEvent | typeof RegionRemovedEvent) =>
    (regionIri: Rdf.Iri, oa: OARegionAnnotation) => {
      const imageIri = oa.on[0].full;
      const resourceIri = this.state.allImages.find(i => i.images.includes(imageIri)).resourceIri;
      const regionLabel = getAnnotationTextResource(oa).chars;

      if (eventType === RegionRemovedEvent) {
        this.hiddenRegionIris.delete(regionIri.value);
      }

      const newImages = [...this.state.allImages];
      const resourceIndex = newImages.findIndex(r => r.resourceIri === resourceIri);
      let newRegions: IiifManifestResource['regions'] = [];

      if (resourceIndex !== -1) {
        const resource = newImages[resourceIndex];
        newRegions = this.getRegionsForResource(resourceIri, newImages) || [];

        if (eventType === RegionCreatedEvent) {
          if (!newRegions.some(r => r.regionIri === regionIri.value)) {
            newRegions.push({ regionIri: regionIri.value, visibility: true });
          }
        } else if (eventType === RegionRemovedEvent) {
          newRegions = newRegions.filter(r => r.regionIri !== regionIri.value);
        }

        newImages[resourceIndex] = { ...resource, regions: newRegions };
      }

      this.setState({ allImages: newImages });

      // No ManifestUpdated here: it re-renders the whole list of resources (tabs, scroll and selection
      // reset). The list refreshes only the resource of the region on these events, which carry the
      // regions with their visibility.
      trigger({
        eventType,
        source: this.props.id,
        data: {
          resourceIri, imageIri, regionIri: regionIri.value, regionLabel, regions: newRegions,
        }
      });
    }

  public shouldComponentUpdate(nextProps: ImageRegionEditorProps, nextState: ImageRegionEditorState) {
    return nextState.loading !== this.state.loading || !isEqual(nextProps, this.props);
  }

  private queryAllImagesInfo() {
    const { allImages } = this.state;
    this.queryImagesInfo(allImages).observe({
      value: ({ info, iiifImageId }) => {
        if (this.state.allImages !== allImages) {
          return;
        }
        this.setState({ loading: false, iiifImageId, info });
      },
      error: (error) => {
        if (this.state.allImages !== allImages) {
          return;
        }
        this.setState({ loading: false, errorMessage: error });
      },
    });
  }

  private queryImagesInfo(allImages: IiifManifestResource[]) {
    const { imageIdPattern } = this.props;

    const querying = allImages.map(({ images }) => {
      if (!images.length) {
        return Kefir.constant([]);
      }
      const infoQuerying = images
        .map(Rdf.iri)
        .map((imageOrRegionIri) =>
          queryIIIFImageOrRegion(imageOrRegionIri, imageIdPattern, this.getRepositories()).flatMapErrors<
            ImageOrRegionInfo
          >(() => Kefir.constant(undefined))
        );
      return Kefir.combine(infoQuerying);
    });

    this.infoQueryingCancellation = this.cancellation.deriveAndCancel(this.infoQueryingCancellation);
    return this.infoQueryingCancellation.map(Kefir.combine(querying)).map(
      (result) => {
        const info = new Map<string, ImageOrRegionInfo>();
        const iiifImageId = new Map<string, string>();
        result.forEach((imagesInfo) =>
          imagesInfo.forEach((imageInfo) => {
            if (!imageInfo) {
              return;
            }
            info.set(imageInfo.iri.value, imageInfo);
            iiifImageId.set(imageInfo.iri.value, imageInfo.imageId);
          })
        );
        return { info, iiifImageId };
      }
    );
  }


  private renderMirador(element: HTMLElement) {
    if (!this.state || !this.state.info || !element) {
      return;
    }

    this.cleanupSemanticModeListeners();
    removeMirador(this.miradorInstance, element);
    // until the new instance is initialized (or if no image is found), no listener acts on the old one
    this.eventsCancellation.cancelAll();
    this.miradorInstance = undefined;

    const iiifServerUrl = ImageApi.getIIIFServerUrl(this.props.iiifServerUrl);

    const manifestQuerying = this.state.allImages.map(({ resourceIri, images }) =>
      this.queryManifestParameters({
        infos: this.state.info,
        iiifImageIds: this.state.iiifImageId,
        iri: resourceIri, images, iiifServerUrl
      }).flatMap((allParams) => {
        const params = allParams.filter((param) => param !== undefined);
        if (params.length === 0) {
          addNotification({
            level: 'error',
            children: React.createElement(
              'p',
              {},
              'Images of the entity ',
              React.createElement(ResourceLinkComponent, { iri: resourceIri }),
              ' not found'
            ),
          });
          return Kefir.constant(undefined);
        }
        if (params.length < allParams.length) {
          addNotification({
            level: 'warning',
            children: React.createElement(
              'p',
              {},
              'Some images of the entity ',
              React.createElement(ResourceLinkComponent, { iri: resourceIri }),
              ' not found'
            ),
          });
        }
        return createManifest(params);
      })
    );

    this.manifestQueryingCancellation = this.cancellation.deriveAndCancel(this.manifestQueryingCancellation);
    this.manifestQueryingCancellation.map(Kefir.zip(manifestQuerying)).onValue((allManifests) => {
      const manifests = allManifests.filter((manifest) => manifest !== undefined);
      if (manifests.length === 0) {
        // no image could be found (already notified): nothing to show, and no window to configure
        return;
      }
      const miradorConfig = this.miradorConfigFromManifest(manifests);
      this.miradorInstance = renderMirador({
        targetElement: element,
        miradorConfig,
        onInitialized: this.onMiradorInitialized,
      });
    });
  }

  private onMiradorInitialized = (mirador: Mirador.Instance) => {
    scrollToRegions(mirador, ({ canvasId }) => {
      for (const [iri, image] of Array.from(this.state.info)) {
        if (canvasId === image.imageIRI.value) {
          return image.boundingBox;
        }
      }
      return undefined;
    });
    this.listenToEvents();
    this.bindSemanticModeListeners();
    this.triggerManifestUpdatedEvent(this.state.allImages);

    /**
     * If we have one than one object or one than one image for the object then show
     * image selection view in the mirador
     */
    const { allImages } = this.state;
    if (
      allImages.length > 1 || (allImages.length == 1 && size(allImages[0].images) > 1)
    ) {
      mirador.eventEmitter.publish('TOGGLE_LOAD_WINDOW');
    }


    if (this.props.onMiradorInitialized) {
      this.props.onMiradorInitialized(mirador);
    }
  }

  private listenToEvents = () => {
    this.eventsCancellation = this.cancellation.deriveAndCancel(this.eventsCancellation);
    const events = this.eventsCancellation;
    events
      .map(
        listen({
          eventType: AddResourceImagesEvent,
          target: this.props.id
        })
      )
      .observe({
        value: (event) => {
          const { allImages } = this.state;
          if (!some(allImages, im => im.resourceIri === event.data.resourceIri)) {
            // if we don't have object images loaded, then we need to fetch the manifest
            const newImage = { resourceIri: event.data.resourceIri, images: event.data.imageIris };
            allImages.unshift(newImage);
            this.setState({ allImages: this.state.allImages })

            const iiifServerUrl = ImageApi.getIIIFServerUrl(this.props.iiifServerUrl);
            this.queryImagesInfo([newImage])
              .flatMap(
                ({ info, iiifImageId }) => {
                  return this.queryManifestParameters({
                    infos: info, iiifImageIds: iiifImageId,
                    iri: event.data.resourceIri, images: event.data.imageIris, iiifServerUrl
                  })
                }
              )
              .flatMap(createManifest)
              .onValue((manifestJson) => {
                const manifest = new Mirador.Manifest(manifestJson['@id'], '', manifestJson);
                this.miradorInstance.eventEmitter.publish('manifestReceived', manifest, 'Test');
                this.triggerManifestUpdatedEvent(allImages);

                // add new window with new manifest, see handling of the ZoomToRegionEvent for the explanation of the logic behind this code
                const onSlotAdded = (e, { slots }: { slots: Mirador.Slot[] }) => {
                  this.miradorInstance.eventEmitter.publish(
                    'ADD_WINDOW', {
                      manifest,
                      slotAddress: last(slots).layoutAddress
                    }
                  );
                };
                this.miradorInstance.eventEmitter.one('slotsUpdated', onSlotAdded)
                this.miradorInstance.eventEmitter.publish(
                  'SPLIT_RIGHT_FROM_WINDOW',
                  this.miradorInstance.viewer.workspace.windows[0].id
                );
              });
          } else {
            // if object images are already loaded then just add new slot with the object
            const onSlotAdded = (e, { slots }: { slots: Mirador.Slot[] }) => {
              const objectImages = allImages.find(os => os.resourceIri === event.data.resourceIri);
              const manifest =
                this.miradorInstance.viewer.manifestsPanel.manifestListItems.find(
                  ({ manifest }) =>
                    manifest.jsonLd.sequences[0].canvases.some(
                      c => objectImages.images.includes(c['@id'])
                    )
                ).manifest;
              this.miradorInstance.eventEmitter.publish(
                'ADD_WINDOW', {
                  manifest,
                  slotAddress: last(slots).layoutAddress
                }
              );
            };
            this.miradorInstance.eventEmitter.one('slotsUpdated', onSlotAdded)
            this.miradorInstance.eventEmitter.publish(
              'SPLIT_RIGHT_FROM_WINDOW',
              this.miradorInstance.viewer.workspace.windows[0].id
            );
          }
        }
      });



    events
      .map(
        listen({
          eventType: RemoveRegion,
          target: this.props.id
        })
      )
      .observe({
        value: (event) => {
          const windows = this.miradorInstance.viewer.workspace.windows;
          const windowForImage = windows.find(w => w.canvasID === event.data.imageIri);

          if (windowForImage) {
            const annotation = windowForImage.annotationsList.find(a => a['@id'] === event.data.regionIri) as OARegionAnnotation;
            
            this.cancellation.map(
              this.annotationEndpoint.remove(annotation)
            )
            .onError(() => { 
              /* Errors are triggered when an image annotation has been created in the image graph authoring,
                 as the data it creates depends on the persistence model chosen in the ontodia configuration,
                 the AnnotationEndpoint will create LDP Resources for the image annotations i.e. regions
              */
              this.miradorInstance.eventEmitter.publish('updateAnnotationList.'+windowForImage.id);
              this.triggerManifestUpdatedEvent(this.state.allImages);
            })
            .observe({
              value: (event) => {
                this.miradorInstance.eventEmitter.publish('updateAnnotationList.'+windowForImage.id);
              }
            })
          } else {
            this.cancellation.map(
              this.annotationEndpoint
                .search(Rdf.iri(event.data.imageIri))
                .flatMap(
                  regions => {
                    const regionToRemove =
                      regions.find(region => region['@id'] === event.data.regionIri);
                    return this.annotationEndpoint.remove(regionToRemove);                   
                  }
                )
            ).observe({
              value: () => {/**/}
            })
          }
        }
      });

    events
      .map(
        listen({
          eventType: HighlightRegion,
          target: this.props.id
        })
      )
      .observe({
        value: (event) => {
          this.miradorInstance.eventEmitter.publish('highlightAnnotation', event.data.regionIri)
        }
      });

    events
      .map(
        listen({
          eventType: ShowRegionEvent,
          target: this.props.id
        })
      )
      .observe({
        value: (event) => {
          const data = event.data as any;
          const regionIri = data && data.regionIri;
          const imageIri = regionIri ? this.resolveImageIriForRegion(regionIri, data.imageIri) : undefined;
          // visibility is kept per region: an image not shown yet gets it when it is opened
          if (regionIri) {
            this.setRegionVisibility(imageIri, regionIri, true);
          }
        }
      });

    events
      .map(
        listen({
          eventType: HideRegionEvent,
          target: this.props.id
        })
      )
      .observe({
        value: (event) => {
          const data = event.data as any;
          const regionIri = data && data.regionIri;
          const imageIri = regionIri ? this.resolveImageIriForRegion(regionIri, data.imageIri) : undefined;
          // visibility is kept per region: an image not shown yet gets it when it is opened
          if (regionIri) {
            this.setRegionVisibility(imageIri, regionIri, false);
          }
        }
      });

    events
      .map(
        listen({
          eventType: ToggleRegionEvent,
          target: this.props.id
        })
      )
      .observe({
        value: (event) => {
          const data = event.data as any;
          const regionIri = data && data.regionIri;
          const imageIri = regionIri ? this.resolveImageIriForRegion(regionIri, data.imageIri) : undefined;
          // visibility is kept per region: an image not shown yet gets it when it is opened
          if (regionIri) {
            this.toggleRegionVisibility(imageIri, regionIri);
          }
        }
      });

    events
      .map(
        listen({
          eventType: ToggleRegionsEvent,
          target: this.props.id
        })
      )
      .observe({
        value: (event) => {
          const regionIris = Array.isArray(event.data && (event.data as any).regionIris)
            ? (event.data as any).regionIris
            : [];
          if (regionIris.length > 0) {
            this.toggleRegionsVisibility(regionIris);
          }
        }
      });


    events
      .map(
        listen({
          eventType: ZoomToRegionEvent,
          target: this.props.id
        })
      )
      .observe({
        value: (event) => {
          const windows = this.miradorInstance.viewer.workspace.windows;
          const windowForImage = windows.find(w => w.canvasID === event.data.imageIri);

          if (windowForImage) {
            this.scrollToImageRegion(event.data.imageIri, event.data.regionIri)
          } else {
            // Mirador handles events asynchronously, so here:
            //  1. we trigger "SPLIT_RIGHT_FROM_WINDOW" event to add new mirador window
            //  2. then when it is ready Mirador triggers "slotsUpdated" event
            //  3. and we load needed image into the new window
            //  4. when image with annotations is loaded Mirador triggers "ANNOTATIONS_LIST_UPDATED" event
            //  5. and then we scroll to the region

            const onSlotAdded = (e, { slots }: { slots: Mirador.Slot[] }) => {
              const onAnnotationsReady = () => {
                this.scrollToImageRegion(event.data.imageIri, event.data.regionIri)
              };
              this.miradorInstance.eventEmitter.one('ANNOTATIONS_LIST_UPDATED', onAnnotationsReady);

              const manifest =
                this.miradorInstance.viewer.manifestsPanel.manifestListItems.find(
                  ({ manifest }) => some(manifest.jsonLd.sequences[0].canvases, c => c['@id'] === event.data.imageIri)
                ).manifest;
              this.miradorInstance.eventEmitter.publish(
                'ADD_WINDOW', {
                manifest,
                canvasID: event.data.imageIri,
                slotAddress: last(slots).layoutAddress
              }
              );
            };

            this.miradorInstance.eventEmitter.one('slotsUpdated', onSlotAdded)
            this.miradorInstance.eventEmitter.publish('SPLIT_RIGHT_FROM_WINDOW', windows[0].id)
          }
        }
      })

      events
        .map(
        listen({
          eventType: LayoutChanged
        })
      )
      .observe({
        value: (event) => {
          setTimeout(() => {
            this.miradorInstance.viewer.workspace.calculateLayout()
          }, 100)
          
        }
      });
  }


  private getAvailableSemanticModes = (): SemanticAnnotationMode[] => {
    if (this.props.semanticAnnotationMode && this.props.semanticAnnotationMode.length > 0) {
      return this.props.semanticAnnotationMode;
    }
    return [
      {
        id: 'annotateImage',
        label: 'Image Region',
        iri: 'http://www.researchspace.org/ontology/EX_Digital_Image_Region',
      }
    ];
  };

  private getDefaultSemanticMode = (): SemanticAnnotationMode | undefined =>
    this.getAvailableSemanticModes()[0];

  private findSemanticMode = (modeId?: string): SemanticAnnotationMode | undefined =>
    modeId ? this.getAvailableSemanticModes().find(mode => mode.id === modeId) : undefined;

  private getWindowById = (windowId: string): Mirador.Window | undefined =>
    this.miradorInstance?.viewer?.workspace?.windows?.find(w => w.id === windowId);

  /** Keeps the mode chosen last, the starting mode of new windows and of a viewer rendered again. */
  private bindSemanticModeListeners = () => {
    if (!this.miradorInstance?.eventEmitter || !this.miradorInstance?.viewer?.workspace) {
      return;
    }

    const bindWindow = (win: Mirador.Window) => {
      if (!win || this.semanticModeHandlers.has(win.id)) {
        return;
      }
      const modeHandler = (_event: any, mode: { id?: string }) => {
        if (mode && mode.id) {
          this.lastSemanticModeId = mode.id;
          // windows opened later in this viewer read their starting mode from its live config
          const config = (this.miradorInstance?.saveController as any)?.currentConfig;
          if (config) {
            config.initialAnnotationModeId = mode.id;
          }
        }
      };
      this.miradorInstance.eventEmitter.subscribe(`semanticAnnotationModeChanged.${win.id}`, modeHandler);
      this.semanticModeHandlers.set(win.id, modeHandler);
    };

    this.miradorInstance.viewer.workspace.windows.forEach(bindWindow);

    if (!this.slotsUpdatedSemanticHandler) {
      this.slotsUpdatedSemanticHandler = () => {
        this.miradorInstance?.viewer?.workspace?.windows?.forEach(bindWindow);
      };
      this.miradorInstance.eventEmitter.subscribe('slotsUpdated', this.slotsUpdatedSemanticHandler);
    }

    if (!this.windowUpdatedSemanticHandler) {
      this.windowUpdatedSemanticHandler = (_event: any, payload?: { id?: string }) => {
        const win = payload?.id ? this.getWindowById(payload.id) : undefined;
        if (win) {
          bindWindow(win);
        } else {
          this.miradorInstance?.viewer?.workspace?.windows?.forEach(bindWindow);
        }
      };
      this.miradorInstance.eventEmitter.subscribe('windowUpdated', this.windowUpdatedSemanticHandler);
    }
  }

  private cleanupSemanticModeListeners = () => {
    const eventEmitter = this.miradorInstance?.eventEmitter;
    if (eventEmitter) {
      this.semanticModeHandlers.forEach((handler, windowId) => {
        eventEmitter.unsubscribe(`semanticAnnotationModeChanged.${windowId}`, handler);
      });
      if (this.slotsUpdatedSemanticHandler) {
        eventEmitter.unsubscribe('slotsUpdated', this.slotsUpdatedSemanticHandler);
      }
      if (this.windowUpdatedSemanticHandler) {
        eventEmitter.unsubscribe('windowUpdated', this.windowUpdatedSemanticHandler);
      }
    }

    this.semanticModeHandlers.clear();
    this.slotsUpdatedSemanticHandler = undefined;
    this.windowUpdatedSemanticHandler = undefined;
  }

  /**
   * The mode a new annotation of this image is created with: the one its window's annotation tools
   * show (Mirador ContextControls keeps it per window), so that what is saved is what is shown.
   */
  private getSemanticModeForCanvas = (canvasId?: string | null, windowId?: string): SemanticAnnotationMode | undefined => {
    const windows = this.miradorInstance?.viewer?.workspace?.windows || [];
    // the window the annotation was drawn in; else one showing its image
    const window = (windowId && windows.find(w => w.id === windowId))
      || (canvasId ? windows.find(w => w.canvasID === canvasId) : undefined);
    const contextControls = (window?.focusModules?.ImageView as any)?.hud?.contextControls;
    const shown = contextControls && typeof contextControls.getCurrentSemanticAnnotationMode === 'function'
      ? contextControls.getCurrentSemanticAnnotationMode()
      : undefined;
    return this.findSemanticMode(shown?.id)
      || this.findSemanticMode(this.lastSemanticModeId)
      || this.getDefaultSemanticMode();
  }

  private queryManifestParameters({
    iri,
    images,
    iiifServerUrl,
    infos,
    iiifImageIds
  }: {
    iri: string;
    images: Array<string>;
    iiifServerUrl: string;
    infos?: ReadonlyMap<string, ImageOrRegionInfo>;
    iiifImageIds?: ReadonlyMap<string, string>;
  }) {
    if (!images.length) {
      return Kefir.constant([]);
    }
    const queryingImagesInfo = images.map((imageIri) => {
      const imageInfo = infos.get(imageIri);
      const iiifImageId = iiifImageIds.get(imageIri);
      if (!imageInfo || !iiifImageId) {
        return Kefir.constant(undefined);
      }
      const imageServiceUri = ImageApi.constructServiceRequestUri(iiifServerUrl, iiifImageId);
      return ImageApi.queryImageBounds(iiifServerUrl, iiifImageId)
        .flatMap((canvasSize) =>
          Kefir.constant({
            baseIri: imageInfo.isRegion ? imageInfo.imageIRI : Rdf.iri(iri),
            imageIri: imageInfo.imageIRI,
            imageServiceUri,
            canvasSize,
          })
        )
        .flatMapErrors(() => Kefir.constant(undefined));
    });
    return Kefir.zip(queryingImagesInfo).toProperty();
  }

  private getRepositories = () =>
    Maybe.fromNullable(this.props.repositories)
      .orElse(() => Maybe.fromNullable(this.context.semanticContext).chain((c) => Maybe.fromNullable([c.repository])))
      .getOrElse(['default']);

  private miradorConfigFromManifest(manifests: Array<Manifest>): Mirador.Options {
    const {
      id, annotationEndpoint, useDetailsSidebar,
      annotationViewTooltipTemplate,
    } = this.props;
    const imagesInfo = this.state.info as ImagesInfoByIri;

    this.annotationEndpoint = new AnnotationEndpointProxy(
      annotationEndpoint || new LdpAnnotationEndpoint({ imagesInfo }),
      this.triggerRegionUpdatedEvent(RegionCreatedEvent),
      this.triggerRegionUpdatedEvent(RegionUpdatedEvent),
      this.triggerRegionUpdatedEvent(RegionRemovedEvent),
      (canvasId, windowId) => this.getSemanticModeForCanvas(canvasId, windowId),
      this.props.annotationDataContext,
    );

    const windowObjects: Mirador.WindowObject[] =
      manifests.length > 1 ? [] : [{
        loadedManifest: manifests[0]['@id'] as string,
        viewType: 'ImageView',
        sidePanel: false,
        canvasControls: {
          annotations: {
            annotationState: 'on',
            annotationRefresh: true,
          },
        },
      }];

    return {
      id: id, // The CSS ID selector for the containing element.
      useDetailsSidebar, annotationViewTooltipTemplate,
      windowSettings: {
        sidePanel: !useDetailsSidebar
      },
      saveSession: false,
      data: manifests.map((manifest) => ({
        manifestUri: manifest['@id'],
        location: '',
        manifestContent: manifest,
      })),
      annotationEndpoint: {
        name: 'ResearchSpace annotation endpoint',
        module: 'AdapterAnnotationEndpoint',
        options: {
          endpoint: this.annotationEndpoint,
        },
      },
      availableAnnotationModes: this.getAvailableSemanticModes(),
      initialAnnotationModeId: this.lastSemanticModeId,
      isAnnotationHidden: (annotationId: string) => this.hiddenRegionIris.has(annotationId),
      showAnnotationTextLabels: true,
      annotationTextLabelMaxLength: 120,
      annotationTextLabelPinOffsetX: -15,
      annotationTextLabelPinOffsetY: -20,
      availableAnnotationDrawingTools: ['Rectangle', 'Ellipse', 'Freehand', 'Polygon', 'Pin'],
      windowObjects,
      annotationBodyEditor: {
        module: 'researchspaceAnnotationBodyEditor',
        options: {},
      },
      jsonStorageEndpoint: {
        name: 'Dummy JSON Storage',
        module: 'DummyJSONStorage',
        options: {},
      },
    };
  }

  componentWillUnmount() {
    this.cancellation.cancelAll();
    this.cleanupSemanticModeListeners();
    removeMirador(this.miradorInstance, this.miradorElement);
  }

  render() {
    const { errorMessage } = this.state;
    return D.div(
      {
        className: 'mirador',
        style: { position: 'relative', width: '100%', height: '100%' }
      },
      errorMessage
        ? React.createElement(ErrorNotification, { errorMessage })
        : D.div({
          ref: (element) => {
            this.miradorElement = element;
            this.renderMirador(element);
          },
          id: this.props.id,
          className: 'researchspace-mirador',
          style: { width: '100%', height: '100%', position: 'relative' },
        })
    );
  }

  private scrollToImageRegion = (imageIri: string, regionIri: string) => {
    const windows = this.miradorInstance.viewer.workspace.windows;
    const windowForImage = windows.find(w => w.canvasID === imageIri);
    scrollToRegion(windowForImage, view => {
      const annotations = windowForImage.annotationsList;
      const annotation = find(annotations, a => a['@id'] === regionIri);
      const viewport = windowForImage.canvases[imageIri].bounds;
      const boundingBox =
        parseImageSubarea(annotation.on[0].selector.default.value).get();

      // a little context around the region, and some more around a point or a small region
      return computeDisplayedRegionWithMargin(
        boundingBox, viewport, 0.05, 0.1
      );
    }).onEnd(() => {
      // make observable active (hot)
    });
  }

  private isRegionVisible(regionIri: string): boolean {
    return !this.hiddenRegionIris.has(regionIri);
  }

  /** Records the visibility of these regions, and mirrors it in allImages (sent with the list events). */
  private updateRegionVisibilityState(
    updates: Array<{ imageIri?: string, regionIri: string, visible: boolean }>,
    onCommitted?: (newAllImages: IiifManifestResource[]) => void
  ): IiifManifestResource[] {
    updates.forEach(({ regionIri, visible }) => {
      if (visible) {
        this.hiddenRegionIris.delete(regionIri);
      } else {
        this.hiddenRegionIris.add(regionIri);
      }
    });

    const newAllImages = this.state.allImages.map(resource => {
      const resourceImages = resource.images || [];
      // the resource showing the image, or (no image given) the one that lists the region
      const relevantUpdates = updates.filter(update => update.imageIri
        ? resourceImages.includes(update.imageIri)
        : (resource.regions || []).some(region => region.regionIri === update.regionIri));
      if (relevantUpdates.length === 0) {
        return resource;
      }

      const regionsByIri = new Map((resource.regions || []).map(region => [region.regionIri, { ...region }]));
      relevantUpdates.forEach(update => {
        regionsByIri.set(update.regionIri, { regionIri: update.regionIri, visibility: update.visible });
      });
      return { ...resource, regions: Array.from(regionsByIri.values()) };
    });
    this.setState({ allImages: newAllImages }, () => {
      if (onCommitted) {
        onCommitted(newAllImages);
      }
    });
    return newAllImages;
  }

  private getAnnotationLayer(window: Mirador.Window) {
    const imageView = window && window.focusModules && window.focusModules.ImageView;
    return imageView && imageView.annotationsLayer ? (imageView.annotationsLayer as any) : null;
  }

  private getAnnotationShapesMap(layer: any) {
    if (!layer) return null;
    return layer.drawTool ? layer.drawTool.annotationsToShapesMap : (layer.annotationsToShapesMap || null);
  }

  private applyShapeVisibility(shape: any, visible: boolean) {
    if (!shape) return;

    if (typeof shape.setVisible === 'function') {
      shape.setVisible(visible);
    }

    shape.visible = visible;

    if ('_visible' in shape) {
      shape._visible = visible;
    }
  }

  private redrawAndSyncAnnotationLayer(layer: any) {
    if (!layer) return;

    const paperScope = (layer.drawTool && layer.drawTool.paperScope) ||
      (layer.drawTool && layer.drawTool.svgOverlay && layer.drawTool.svgOverlay.paperScope) ||
      (layer.svgOverlay && layer.svgOverlay.paperScope) ||
      layer.paperScope;

    if (paperScope && paperScope.view) {
      paperScope.view.draw();
    }

    if (layer.drawTool && typeof layer.drawTool.renderAnnotationTextLabels === 'function') {
      layer.drawTool.renderAnnotationTextLabels();
    } else if (layer.drawTool && typeof layer.drawTool.syncAnnotationTextLabels === 'function') {
      layer.drawTool.syncAnnotationTextLabels();
    }
  }

  private setRegionVisibility = (imageIri: string | undefined, regionIri: string, visible: boolean): IiifManifestResource[] => {
    const newImages = this.updateRegionVisibilityState([{ imageIri, regionIri, visible }]);
    const windows = this.miradorInstance?.viewer?.workspace?.windows || [];
    for (const window of windows) {
      this.setRegionVisibilityInWindow(window, imageIri, regionIri, visible);
    }
    this.triggerRegionVisibilityChangedEvent({
      imageIri,
      regionIri,
      visible,
      resourceIri: imageIri ? this.findResourceIriForImage(imageIri) : this.findResourceIriForRegion(regionIri),
    });
    return newImages;
  }

  private toggleRegionVisibility = (imageIri: string | undefined, regionIri: string): IiifManifestResource[] =>
    this.setRegionVisibility(imageIri, regionIri, !this.isRegionVisible(regionIri));

  /** Toggles each of the regions (selection action); the list is refreshed once, at the end. */
  private toggleRegionsVisibility(regionIris: string[]): IiifManifestResource[] {
    const wantedRegionIris = Array.from(new Set((regionIris || []).filter(Boolean)));
    const updates: Array<{ imageIri: string, regionIri: string, visible: boolean }> = [];
    const resourceIriByImage = new Map<string, string>();
    const windows = this.miradorInstance?.viewer?.workspace?.windows || [];

    wantedRegionIris.forEach(regionIri => {
      const visible = !this.isRegionVisible(regionIri);
      // a region known to the list is on one of the images of its resource
      const resource = this.state.allImages.find(r => (r.regions || []).some(region => region.regionIri === regionIri));
      if (resource) {
        (resource.images || []).forEach(imageIri => {
          resourceIriByImage.set(imageIri, resource.resourceIri);
          updates.push({ imageIri, regionIri, visible });
        });
        return;
      }
      const imageIri = this.resolveImageIriForRegion(regionIri);
      if (imageIri) {
        updates.push({ imageIri, regionIri, visible });
      }
    });

    updates.forEach(({ imageIri, regionIri, visible }) => {
      for (const window of windows) {
        this.setRegionVisibilityInWindow(window, imageIri, regionIri, visible);
      }
    });

    return this.updateRegionVisibilityState(updates, (committedImages) => {
      updates.forEach(({ imageIri, regionIri, visible }) => {
        this.triggerRegionVisibilityChangedEvent({
          imageIri,
          regionIri,
          visible,
          resourceIri: resourceIriByImage.get(imageIri) || this.findResourceIriForImage(imageIri),
        });
      });
      // the eye icons of the list are rendered from the regions of this event
      this.triggerManifestUpdatedEvent(committedImages);
    });
  }

  /** Shows or hides the region's shapes in a window, if it shows them. */
  private setRegionVisibilityInWindow = (window: Mirador.Window, _imageIri: string | undefined, regionIri: string, visible: boolean) => {
    if (!window) return;

    const layer = this.getAnnotationLayer(window);
    const shapesMap = this.getAnnotationShapesMap(layer);
    const shapes = shapesMap && shapesMap[regionIri];
    if (shapes) {
      shapes.forEach(shape => {
        this.applyShapeVisibility(shape, visible);
      });
      this.redrawAndSyncAnnotationLayer(layer);
    }
  }

}

class AnnotationEndpointProxy implements AnnotationEndpoint {
  constructor(
    private endpoint: AnnotationEndpoint,
    private onCreated: (regionIri: Rdf.Iri, oa: OARegionAnnotation) => void,
    private onUpdated: (regionIri: Rdf.Iri, oa: OARegionAnnotation) => void,
    private onRemoved: (regionIri: Rdf.Iri, oa: OARegionAnnotation) => void,
    private resolveSemanticModeForCanvas?: (canvasId?: string | null, windowId?: string) => SemanticAnnotationMode | undefined,
    private annotationDataContext?: any,
  ) {}

  private getCanvasIdFromAnnotation = (annotation: OARegionAnnotation): string | undefined => {
    const target = annotation?.on?.[0] as any;
    return target?.full || target?.['@id'] || target?.source || undefined;
  }

  init = this.endpoint.init ? () =>  {
    this.endpoint.init();
  } : undefined;

  search(canvasIri: Rdf.Iri) {
    return this.endpoint.search(canvasIri);
  }

  create(annotation: OARegionAnnotation) {
    const canvasId = this.getCanvasIdFromAnnotation(annotation);
    const mode = this.resolveSemanticModeForCanvas
      ? this.resolveSemanticModeForCanvas(canvasId, annotation.miradorWindowId)
      : undefined;
    if (mode) {
      // copies: the context is the component's props, shared by every annotation
      const context = { ...(this.annotationDataContext || {}) };
      annotation.semanticAnnotation = { mode: { ...mode }, context };
      if (semanticAnnotationKind(mode) === 'samplingSite' && !context.activityIri && !context.objectIri) {
        addNotification({
          level: 'warning',
          message: 'The region is saved without a sampling site: the viewer was given neither the activity nor the object sampled.',
        });
      }
    }

    return this.endpoint.create(annotation)
      .onValue(regionIri => this.onCreated(regionIri, annotation));
  }

  update(annotation: OARegionAnnotation) {
    return this.endpoint.update(annotation)
      .onValue(regionIri => this.onUpdated(regionIri, annotation));
  }

  remove(annotation: OARegionAnnotation) {
    return this.endpoint.remove(annotation)
      .onValue(() => {this.onRemoved(Rdf.iri(annotation['@id']), annotation); });
  }

  userAuthorize = this.endpoint.userAuthorize ? (action: any, annotation: OARegionAnnotation) => {
    return this.endpoint.userAuthorize(action, annotation);
  } : undefined;
}

export type c = ImageRegionEditorComponentMirador;
export const c = ImageRegionEditorComponentMirador;
export const f = React.createFactory(c);
export default c;