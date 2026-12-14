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
} from 'lodash';
import * as Maybe from 'data.maybe';
import * as Kefir from 'kefir';

import { trigger, listen } from 'platform/api/events';
import { Cancellation } from 'platform/api/async';
import { Rdf } from 'platform/api/rdf';
import { SparqlClient } from 'platform/api/sparql';
import { addNotification, ErrorNotification } from 'platform/components/ui/notification';
import { Component } from 'platform/api/components';
import { ResourceLinkComponent } from 'platform/api/navigation/components';

import * as ImageApi from '../../data/iiif/ImageAPI';
import { queryIIIFImageOrRegion, ImageOrRegionInfo, parseImageSubarea } from '../../data/iiif/ImageAnnotationService';
import { Manifest, createManifest } from '../../data/iiif/ManifestBuilder';
import { resolveImageService, normalizeProxyMap, ProxyMap } from '../../data/iiif/ImageSource';
import { ManifestLayout } from '../../data/iiif/ManifestSummary';
import {
  GroupSource, GroupPart, GroupViewType, ComposedGroup, parseManifestList, sourcesFromBindings,
  loadExternalPart, loadServicePart, composeGroup, groupViewType,
} from '../../data/iiif/ManifestGroup';
import { resolveInternalPart } from '../../data/iiif/ManifestGroupInternal';
import { LdpAnnotationEndpoint, AnnotationEndpoint, ImagesInfoByIri } from '../../data/iiif/AnnotationEndpoint';
import { ManifestUpdatedEvent, ZoomToRegionEvent, IiifManifestResource, AddResourceImagesEvent, RegionCreatedEvent, RegionUpdatedEvent, RegionRemovedEvent, HighlightRegion, RemoveRegion } from './ImageRegionEditorEvents';

import { renderMirador, removeMirador, scrollToRegions, scrollToRegion } from './mirador/Mirador';
import { computeDisplayedRegionWithMargin } from './ImageThumbnail';
import { OARegionAnnotation, getAnnotationTextResource } from 'platform/data/iiif/LDPImageRegionService';
import { LayoutChanged } from '../dashboard/DashboardEvents';

export interface ImageRegionEditorConfig {
  id?: string;
  /** The images (or regions) to show and annotate. Not needed when `manifests` or `images-query` is given. */
  imageOrRegion?: string | { [iri: string]: Array<string> } | IiifManifestResource[];
  /**
   * Shows a group: IIIF manifests that are not imported, as a JSON array of URLs (or URLs separated
   * by spaces), in the order to show them. Their canvases are joined into one sequence, so the book,
   * scroll and gallery views run across them. Regions cannot be drawn on a group with external
   * manifests: it is shown read-only.
   */
  manifests?: string | string[];
  /**
   * Shows a group chosen by a SPARQL SELECT query. Each row gives an image in ResearchSpace as
   * ?image, an external manifest URL as ?manifest, or an external IIIF image service as ?service
   * (for collections that publish images but no manifests); ?order (a number) sets the order, ?label names
   * the source. No relation between the images is needed. An image made from a multi-page manifest
   * shows all its items. The sources of `manifests` come first, then those of the query.
   */
  imagesQuery?: string;
  /**
   * Layout of a group: 'paged' (facing pages, for the book view), 'continuous' (one strip, for the
   * scroll view) or 'individuals' (one at a time). Default: as the first source declares, else
   * 'individuals'.
   */
  layout?: ManifestLayout;
  /**
   * View a group opens in: 'image', 'book', 'scroll' or 'gallery'. Default: from the layout for a
   * read-only group (book for paged, scroll for continuous), else the image view, where regions
   * are drawn.
   */
  viewType?: GroupViewType;
  /** Name of a group, shown in the viewer. @default 'Images' */
  label?: string;
  imageIdPattern: string;
  iiifServerUrl: string;
  repositories?: Array<string>;
  /**
   * Routes external IIIF servers through ResearchSpace's reverse proxy (config/proxy.prop):
   * a map from external URL prefix to local proxy prefix, e.g.
   * '{"https://framemark.vam.ac.uk/": "/proxy/vam/"}' with
   * config.proxy.vam.targetUri=https://framemark.vam.ac.uk
   * Only info.json needs it: tiles are images, which browsers load across origins without CORS.
   */
  proxyMap?: ProxyMap | string;

  /**
   * File storage that holds IIIF manifests uploaded as image files (via the Manifest URL option
   * of the file input). Images whose id ends in .json are read from these manifests.
   * @default 'images'
   */
  manifestStorage?: string;
  /**
   * Use details sidebar instead of built-in mirador details view
   */
  useDetailsSidebar?: boolean;

  /**
   * These are special handlebars template passed to mirador, they don't work in the same
   * way as platform templates and can't be used with <template> tag
   */
  annotationViewTooltipTemplate?: string;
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
  /** Set when a group (`manifests` or `images-query`) is shown. */
  group?: ComposedGroup;
}

function describeError(error: any): string {
  return error && error.message ? error.message : String(error);
}

/** The message shown instead of the viewer when none of its images can be shown. */
function noImageMessage(problems: string[]): string {
  const reasons = Array.from(new Set(problems));
  return reasons.length
    ? `None of the images could be shown. ${reasons.join(' ')}`
    : 'None of the images could be shown: there is no image with a IIIF image service.';
}

/**
 * @example
 * <div style='height: 700px'>
 *   <rs-iiif-mirador image-or-region='http://example.com/AN00230/AN00230725_001_l.jpg'
 *     image-id-pattern='BIND(REPLACE(str(?imageIRI),
 *       "^.+/[A-Z0]*([1-9][0-9]*)_.*$", "$1") AS ?imageID)'
 *     iiif-server-url='http://example.com/IIIF'>
 *   </rs-iiif-mirador>
 * </div>
 *
 * Images created from an external IIIF manifest (their image id ends in .json) are shown from the
 * image service named in the stored manifest. If that server sends no CORS headers, route it
 * through a proxy.prop entry:
 * <div style='height: 700px'>
 *   <rs-iiif-mirador
 *     image-or-region='http://example.com/image/1'
 *     image-id-pattern='...'
 *     iiif-server-url='/proxy/iiif-server/iiif/2'
 *     proxy-map='{"https://framemark.vam.ac.uk/": "/proxy/vam/"}'>
 *   </rs-iiif-mirador>
 * </div>
 *
 */
export class ImageRegionEditorComponentMirador extends Component<ImageRegionEditorProps, ImageRegionEditorState> {
  static defaultProps: Partial<ImageRegionEditorProps> = {
    id: 'mirador',
  };

  private readonly cancellation = new Cancellation();
  private annotationEndpoint: AnnotationEndpoint;
  private infoQueryingCancellation = this.cancellation.derive();
  private manifestQueryingCancellation = this.cancellation.derive();

  static readonly propTypes: { [K in keyof ImageRegionEditorProps]?: any } = {
    imageOrRegion: PropTypes.any,
    imageIdPattern: PropTypes.string.isRequired,
    iiifServerUrl: PropTypes.string.isRequired,
  };

  private miradorElement: HTMLElement;
  private miradorInstance: Mirador.Instance;
  private visibility: IntersectionObserver | undefined;
  private visibleElement: HTMLElement | undefined;
  /**
   * Whether Mirador shows one manifest laid out as it declares (e.g. as a book), so it opens
   * straight on it instead of on the list of objects.
   */
  /** One manifest: its own thumbnail strip moves between its items, so no object list is needed. */
  private opensOneManifest = false;

  constructor(props: ImageRegionEditorProps, context: any) {
    super(props, context);
    this.state = {
      loading: true,
      allImages: this.normalizeImageProps(props),
    };
  }

  private normalizeImageProps({ imageOrRegion }: ImageRegionEditorProps): IiifManifestResource[] {
    if (!imageOrRegion) {
      return [];
    } else if (typeof imageOrRegion === 'string') {
      return [
        { resourceIri: imageOrRegion, images: [imageOrRegion] },
      ];
    } else if (Array.isArray(imageOrRegion)) {
      return imageOrRegion;
    } else {
      return toPairs(imageOrRegion).map(([resourceIri, images]) => ({ images, resourceIri }));
    }
  }

  /** Whether the viewer shows a group (`manifests` or `images-query`) instead of `image-or-region`. */
  private isGroup(props: ImageRegionEditorProps = this.props) {
    return Boolean(props.manifests || props.imagesQuery);
  }

  private loadImages() {
    if (this.isGroup()) {
      this.loadGroup();
    } else {
      this.queryAllImagesInfo();
    }
  }

  componentDidMount() {
    this.loadImages();
  }

  componentDidUpdate(prevProps: ImageRegionEditorProps) {
    if (
      !isEqual(prevProps.imageOrRegion, this.props.imageOrRegion) ||
      prevProps.imageIdPattern !== this.props.imageIdPattern ||
      prevProps.iiifServerUrl !== this.props.iiifServerUrl ||
      !isEqual(prevProps.manifests, this.props.manifests) ||
      prevProps.imagesQuery !== this.props.imagesQuery ||
      prevProps.layout !== this.props.layout ||
      prevProps.viewType !== this.props.viewType ||
      prevProps.label !== this.props.label ||
      !isEqual(prevProps.proxyMap, this.props.proxyMap) ||
      prevProps.manifestStorage !== this.props.manifestStorage ||
      !isEqual(prevProps.repositories, this.props.repositories)
    ) {
      // Stop loads for the old props at once, so none of their results arrive while the new ones load.
      this.infoQueryingCancellation = this.cancellation.deriveAndCancel(this.infoQueryingCancellation);
      this.manifestQueryingCancellation = this.cancellation.deriveAndCancel(this.manifestQueryingCancellation);
      removeMirador(this.miradorInstance, this.miradorElement);
      this.miradorInstance = undefined;
      this.setState(
        {
          loading: true,
          allImages: this.normalizeImageProps(this.props),
          info: undefined,
          iiifImageId: undefined,
          errorMessage: undefined,
          group: undefined,
        },
        () => this.loadImages()
      );
    }
  }

  private triggerManifestUpdatedEvent = (resources: IiifManifestResource[]) => {
    trigger({
      eventType: ManifestUpdatedEvent,
      source: this.props.id,
      data: { resources }
    });
  }

  private triggerRegionUpdatedEvent =
    (eventType: typeof RegionCreatedEvent | typeof RegionUpdatedEvent | typeof RegionRemovedEvent) =>
    (regionIri: Rdf.Iri, oa: OARegionAnnotation) => {
      const imageIri = oa.on[0].full;
      const resourceIri = this.state.allImages.find(i => i.images.includes(imageIri)).resourceIri;
      const regionLabel = getAnnotationTextResource(oa).chars;
      trigger({
        eventType,
        source: this.props.id,
        data: {
          resourceIri, imageIri, regionIri: regionIri.value, regionLabel
        }
      });
    }

  public shouldComponentUpdate(nextProps: ImageRegionEditorProps, nextState: ImageRegionEditorState) {
    return (
      nextState.loading !== this.state.loading ||
      nextState.errorMessage !== this.state.errorMessage ||
      !isEqual(nextProps, this.props)
    );
  }

  /** The group's sources in order: those of `manifests`, then those `images-query` returns. */
  private querySources(): Kefir.Property<GroupSource[]> {
    const { manifests, imagesQuery } = this.props;
    let listed: GroupSource[];
    try {
      listed = parseManifestList(manifests).map((url): GroupSource => ({ kind: 'manifest', url }));
    } catch (e) {
      return Kefir.constantError<any>(e.message);
    }
    if (!imagesQuery) {
      return Kefir.constant(listed);
    }
    return SparqlClient.select(imagesQuery, { context: { repository: this.getRepositories()[0] } })
      .map((result) => listed.concat(sourcesFromBindings(result.results.bindings)))
      .mapErrors((error: any) => `The images query failed: ${error && error.message ? error.message : error}`);
  }

  /** Resolves the group's sources to canvases and composes its manifest. */
  private loadGroup() {
    const { id, label, layout, imageIdPattern, iiifServerUrl, proxyMap, manifestStorage } = this.props;
    const options = {
      proxyMap: normalizeProxyMap(proxyMap),
      manifestStorage,
      imageIdPattern,
      iiifServerUrl: iiifServerUrl ? ImageApi.getIIIFServerUrl(iiifServerUrl) : '',
      repositories: this.getRepositories(),
    };
    this.infoQueryingCancellation = this.cancellation.deriveAndCancel(this.infoQueryingCancellation);
    this.infoQueryingCancellation
      .map(
        this.querySources().flatMap((sources) => {
          if (!sources.length) {
            return Kefir.constantError<any>('No images or manifests to show');
          }
          const resolving = sources.map((source): Kefir.Property<GroupPart> =>
            source.kind === 'manifest'
              ? loadExternalPart(source, options)
              : source.kind === 'service'
              ? loadServicePart(source, options)
              : resolveInternalPart(source, options)
          );
          return Kefir.zip(resolving);
        })
      )
      .observe({
        // A newer load (props changed) or unmounting cancels this one through infoQueryingCancellation,
        // so whatever arrives here is current.
        value: (parts: GroupPart[]) => {
          const group = composeGroup({
            id: `http://www.researchspace.org/resource/viewer-group/${encodeURIComponent(id)}`,
            label: label || 'Images',
            parts,
            layout,
          });
          if (group.problems.length) {
            addNotification({
              level: group.canvasCount ? 'warning' : 'error',
              children: React.createElement(
                'div',
                {},
                React.createElement('p', {}, group.canvasCount ? 'Some sources could not be shown:' : 'Nothing to show:'),
                React.createElement('ul', {}, group.problems.map((p, i) => React.createElement('li', { key: i }, p)))
              ),
            });
          }
          if (!group.canvasCount) {
            this.setState({ loading: false, errorMessage: 'None of the images or manifests could be shown' });
            return;
          }
          const info = new Map<string, ImageOrRegionInfo>();
          const iiifImageId = new Map<string, string>();
          group.infos.forEach((imageInfo) => {
            info.set(imageInfo.iri.value, imageInfo);
            iiifImageId.set(imageInfo.iri.value, imageInfo.imageId);
          });
          this.setState({
            loading: false,
            group,
            info,
            iiifImageId,
            allImages: [{ resourceIri: (group.manifest as any)['@id'], images: group.infos.map((i) => i.iri.value) }],
          });
        },
        error: (error) => {
          this.setState({ loading: false, errorMessage: String(error) });
        },
      });
  }

  private queryAllImagesInfo() {
    const { allImages } = this.state;
    this.queryImagesInfo(allImages).observe({
      value: ({ info, iiifImageId, problems }) => {
        if (this.state.allImages !== allImages) {
          return;
        }
        if (info.size === 0) {
          // Nothing to show: say why, rather than open an empty viewer.
          this.setState({ loading: false, errorMessage: noImageMessage(problems) });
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
    const problems: string[] = [];

    const querying = allImages.map(({ images }) => {
      if (!images.length) {
        return Kefir.constant([]);
      }
      const infoQuerying = images
        .map(Rdf.iri)
        .map((imageOrRegionIri) =>
          queryIIIFImageOrRegion(imageOrRegionIri, imageIdPattern, this.getRepositories()).flatMapErrors<
            ImageOrRegionInfo
          >((error) => {
            problems.push(describeError(error));
            return Kefir.constant(undefined);
          })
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
        return { info, iiifImageId, problems };
      }
    );
  }


  private renderMirador(element: HTMLElement) {
    if (!this.state || !this.state.info || !element) {
      return;
    }

    removeMirador(this.miradorInstance, element);
    // Whatever is shown now replaces any viewer still being prepared for earlier props: its manifests
    // must not arrive and replace this one.
    this.manifestQueryingCancellation = this.cancellation.deriveAndCancel(this.manifestQueryingCancellation);

    const { group } = this.state;
    if (group) {
      this.opensOneManifest = true;
      this.miradorInstance = renderMirador({
        targetElement: element,
        miradorConfig: this.miradorConfigFromManifest([group.manifest], {
          readOnly: group.readOnly,
          viewType: groupViewType(this.props.viewType, group.layout, group.readOnly),
        }),
        onInitialized: this.onMiradorInitialized,
      });
      return;
    }

    const iiifServerUrl = ImageApi.getIIIFServerUrl(this.props.iiifServerUrl);
    const problems: string[] = [];
    const manifestQuerying = this.state.allImages.map(({ resourceIri, images }) =>
      this.queryManifestParameters({
        infos: this.state.info,
        iiifImageIds: this.state.iiifImageId,
        iri: resourceIri, images, iiifServerUrl, problems,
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

    this.manifestQueryingCancellation.map(Kefir.zip(manifestQuerying)).onValue((allManifests) => {
      const manifests = allManifests.filter((manifest) => manifest !== undefined);
      if (manifests.length === 0) {
        this.setState({ errorMessage: noImageMessage(problems) });
        return;
      }
      this.opensOneManifest = manifests.length === 1;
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
    this.triggerManifestUpdatedEvent(this.state.allImages);

    /**
     * If we have one than one object or one than one image for the object then show
     * image selection view in the mirador
     */
    const { allImages } = this.state;
    if (
      !this.opensOneManifest &&
      (allImages.length > 1 || (allImages.length == 1 && size(allImages[0].images) > 1))
    ) {
      mirador.eventEmitter.publish('TOGGLE_LOAD_WINDOW');
    }


    if (this.props.onMiradorInitialized) {
      this.props.onMiradorInitialized(mirador);
    }
  }

  private listenToEvents = () => {
    this.cancellation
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
                  }).flatMap((params) => createManifest(params.filter((param) => param !== undefined)))
                }
              )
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



    this.cancellation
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

    this.cancellation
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


    this.cancellation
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

          // A window showing another item of the same manifest moves to the item of the region.
          const windowWithCanvas = windowForImage ? undefined : windows.find((w: any) => {
            const sequences = w.manifest && w.manifest.jsonLd && w.manifest.jsonLd.sequences;
            return sequences && some(sequences[0].canvases, (c: any) => c['@id'] === event.data.imageIri);
          });

          if (windowForImage) {
            this.scrollToImageRegion(event.data.imageIri, event.data.regionIri)
          } else if (windowWithCanvas) {
            this.moveToRegion(windowWithCanvas, event.data.imageIri, event.data.regionIri);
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

      this.cancellation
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

  private queryManifestParameters({
    iri,
    images,
    iiifServerUrl,
    infos,
    iiifImageIds,
    problems,
  }: {
    iri: string;
    images: Array<string>;
    iiifServerUrl: string;
    infos?: ReadonlyMap<string, ImageOrRegionInfo>;
    iiifImageIds?: ReadonlyMap<string, string>;
    /** Collects why images could not be resolved. */
    problems?: string[];
  }) {
    const resolveOptions = {
      proxyMap: normalizeProxyMap(this.props.proxyMap),
      manifestStorage: this.props.manifestStorage,
    };
    if (!images.length) {
      return Kefir.constant([]);
    }
    const queryingImagesInfo = images.map((imageIri) => {
      const imageInfo = infos.get(imageIri);
      const iiifImageId = iiifImageIds.get(imageIri);
      if (!imageInfo || !iiifImageId) {
        return Kefir.constant(undefined);
      }
      return resolveImageService(iiifServerUrl, iiifImageId, resolveOptions)
        .map(({ serviceUri, bounds, version, level, manifest }) => ({
          source: manifest ? manifest.summary : undefined,
          page: manifest ? manifest.page : undefined,
          sourceKey: manifest ? manifest.file : undefined,
          storedCopy: manifest ? manifest.storedUrl : undefined,
          version,
          level,
          baseIri: imageInfo.isRegion ? imageInfo.imageIRI : Rdf.iri(iri),
          imageIri: imageInfo.imageIRI,
          imageServiceUri: serviceUri,
          canvasSize: bounds,
        }))
        .flatMapErrors((error) => {
          console.warn(`Image ${imageIri} could not be resolved:`, error);
          if (problems) {
            problems.push(`Image ${imageIri}: ${describeError(error)}`);
          }
          return Kefir.constant(undefined);
        });
    });
    return Kefir.zip(queryingImagesInfo).toProperty();
  }

  private getRepositories = () =>
    Maybe.fromNullable(this.props.repositories)
      .orElse(() => Maybe.fromNullable(this.context.semanticContext).chain((c) => Maybe.fromNullable([c.repository])))
      .getOrElse(['default']);

  private miradorConfigFromManifest(
    manifests: Array<Manifest>,
    group?: { readOnly: boolean; viewType: Mirador.WindowView }
  ): Mirador.Options {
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
    );

    const readOnly = Boolean(group && group.readOnly);
    // A read-only group has no annotation layer: no drawing tools, and no regions are looked up.
    const annotations: Mirador.WindowSettings['canvasControls']['annotations'] = readOnly
      ? { annotationLayer: false, annotationCreation: false, annotationState: 'off' }
      : { annotationState: 'on', annotationRefresh: true };
    const windowObjects: Mirador.WindowObject[] =
      manifests.length > 1 ? [] : [{
        loadedManifest: (manifests[0]?.['@id'] || manifests[0]?.['id']) as string,
        // The single image view, unless a group asks for another: Mirador draws and edits regions
        // only there (its book and scroll views have no annotation layer). The layout the manifest
        // declares (paged, with its reading direction) stays in the manifest, for the book view in
        // the view menu.
        viewType: group ? group.viewType : 'ImageView',
        sidePanel: false,
        canvasControls: { annotations },
      }];

    return {
      id: id, // The CSS ID selector for the containing element.
      useDetailsSidebar, annotationViewTooltipTemplate,
      windowSettings: {
        sidePanel: !useDetailsSidebar,
        ...(readOnly ? { canvasControls: { annotations } } : {}),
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
    if (this.visibility) {
      this.visibility.disconnect();
    }
    removeMirador(this.miradorInstance, this.miradorElement);
  }

  /**
   * Mirador loads thumbnails (gallery view, thumbnail strip) only when they are inside the browser
   * window as it opens, and checks again only when the viewer itself scrolls or resizes. A viewer
   * further down the page would never load them: tell Mirador to check again when it comes into view.
   */
  private watchVisibility(element: HTMLElement) {
    if (typeof IntersectionObserver === 'undefined' || this.visibleElement === element) {
      return;
    }
    if (this.visibility) {
      this.visibility.disconnect();
    }
    this.visibleElement = element;
    this.visibility = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting) && this.miradorInstance) {
        this.miradorInstance.eventEmitter.publish('windowResize');
      }
    });
    this.visibility.observe(element);
  }

  render() {
    const { errorMessage } = this.state;
    return D.div(
      {
        className: 'mirador',
        style: { position: 'relative', width: '100%', height: '100%' }
      },
      errorMessage
        ? React.createElement(ErrorNotification, { errorMessage, defaultExpanded: true })
        : D.div({
          ref: (element) => {
            this.miradorElement = element;
            this.renderMirador(element);
            if (element) {
              this.watchVisibility(element);
            }
          },
          id: this.props.id,
          className: 'researchspace-mirador',
          style: { width: '100%', height: '100%', position: 'relative' },
        })
    );
  }

  /**
   * Moves a window to another canvas of its manifest and zooms to a region there once the canvas
   * annotations, the region among them, have loaded.
   */
  private moveToRegion(window: Mirador.Window, imageIri: string, regionIri: string) {
    const emitter = this.miradorInstance.eventEmitter;
    const zoomWhenLoaded = () => {
      if ((window as any).canvasID === imageIri && some((window as any).annotationsList, (a: any) => a['@id'] === regionIri)) {
        this.scrollToImageRegion(imageIri, regionIri);
      } else {
        emitter.one('ANNOTATIONS_LIST_UPDATED', zoomWhenLoaded);
      }
    };
    emitter.publish('SET_CURRENT_CANVAS_ID.' + window.id, imageIri);
    zoomWhenLoaded();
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

      return computeDisplayedRegionWithMargin(
        boundingBox, viewport, 0.05
      );
    }).onEnd(() => {
      // make observable active (hot)
    });
  }
}

class AnnotationEndpointProxy implements AnnotationEndpoint {
  constructor(
    private endpoint: AnnotationEndpoint,
    private onCreated: (regionIri: Rdf.Iri, oa: OARegionAnnotation) => void,
    private onUpdated: (regionIri: Rdf.Iri, oa: OARegionAnnotation) => void,
    private onRemoved: (regionIri: Rdf.Iri, oa: OARegionAnnotation) => void,
  ) {}

  init = this.endpoint.init ? () =>  {
    this.endpoint.init();
  } : undefined;

  search(canvasIri: Rdf.Iri) {
    return this.endpoint.search(canvasIri);
  }

  create(annotation: OARegionAnnotation) {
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
