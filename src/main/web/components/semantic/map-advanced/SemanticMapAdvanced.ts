/**
 * ResearchSpace
 * Copyright (C) 2020, © Trustees of the British Museum
 * Copyright (C) 2015-2019, metaphacts GmbH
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

import { Props, createElement } from 'react';
import * as React from 'react';
import * as D from 'react-dom-factories';
import { findDOMNode } from 'react-dom';
import * as _ from 'lodash';
import * as maybe from 'data.maybe';

import Map from 'ol/Map';
import View from 'ol/View';
import TileLayer from 'ol/layer/Tile';
import VectorLayer from 'ol/layer/Vector';
import VectorImageLayer from 'ol/layer/VectorImage';
import WebGLVectorLayer from 'ol/layer/WebGLVector';
import BaseLayer from 'ol/layer/Base';
import { EventsKey } from 'ol/events';
import { asArray as asColorArray } from 'ol/color';
import Vector from 'ol/source/Vector';
import Cluster from 'ol/source/Cluster';
import Style from 'ol/style/Style';
import Text from 'ol/style/Text';
import Fill from 'ol/style/Fill';
import Circle from 'ol/style/Circle';
import Stroke from 'ol/style/Stroke';
import Feature from 'ol/Feature';
import Geometry from 'ol/geom/Geometry';
import Point from 'ol/geom/Point';
import { Control } from 'ol/control';
import MultiPoint from 'ol/geom/MultiPoint';
import Polygon from 'ol/geom/Polygon';
import MultiPolygon from 'ol/geom/MultiPolygon';
import GeometryCollection from 'ol/geom/GeometryCollection';
import LineString from 'ol/geom/LineString';
import WKT from 'ol/format/WKT';
import { unByKey } from 'ol/Observable';
import Overlay from 'ol/Overlay';
import { getLength } from 'ol/sphere';
import { Draw, Modify, Snap } from 'ol/interaction';
import { transform, transformExtent } from 'ol/proj';
import { defaults as controlDefaults } from 'ol/control';
import { Interaction } from 'ol/interaction';
import { defaults as interactionDefaults } from 'ol/interaction';
import { Extent } from 'ol/extent';
import { extend, buffer, getWidth, containsExtent, isEmpty, createEmpty, getCenter } from 'ol/extent';
import { Coordinate } from 'ol/coordinate';
import OSM from 'ol/source/OSM';
import { getRenderPixel, getVectorContext } from 'ol/render';
import { easeOut } from 'ol/easing';
import AnimatedCluster from 'ol-ext/layer/AnimatedCluster';
import XYZ from 'ol/source/XYZ';

// Cesium Ion proxy path — the platform proxy appends the access token server-side.
// Configured in proxy.prop as config.proxy.cesium.*
const CESIUM_ION_PROXY_PATH = '/proxy/cesium';

// OLCesium is loaded lazily to ensure window.Cesium is set before the import
// See initOlCesium() method

import { BuiltInEvents, trigger } from 'platform/api/events';
import { SparqlClient, SparqlUtil } from 'platform/api/sparql';
import { Component, ComponentContext } from 'platform/api/components';

import { ErrorNotification } from 'platform/components/ui/notification';
import { Spinner } from 'platform/components/ui/spinner';
import { TemplateItem } from 'platform/components/ui/template';

import * as Popup from 'ol-popup';

import 'ol/ol.css';
import 'ol-popup/src/ol-popup.css';
import * as basemapStyles from './BasemapControl.scss';
import {
  SemanticMapBoundingBoxChanged,
  SemanticMapUpdateFeatureColor,
  SemanticMapSendSelectedFeature,
  SemanticMapRequestControlsRegistration,
  SemanticMapClearSelectedFeature,
} from './SemanticMapEvents';
import { SemanticMapControlsZoomToFeature } from './SemanticMapControlsEvents';
import { Dictionary } from 'platform/api/sparql/SparqlClient';
import QueryConstantParameter from '../search/web-components/QueryConstant';
import { Cancellation } from 'platform/api/async';
import { listen, Event } from 'platform/api/events';
import { WindowScroller } from 'react-virtualized';
import { zoomByDelta } from 'ol/interaction/Interaction';
import {
  SemanticMapControlsOverlayOpacity,
  SemanticMapControlsOverlaySwipe,
  SemanticMapControlsOverlayVisualization,
  SemanticMapControlsFeatureColor,
  SemanticMapToggleEditingMode,
  SemanticMapSendMapLayers,
  SemanticMapControlsSyncFromMap,
  SemanticMapControlsSendMapLayersToMap,
  SemanticMapControlsSendMaskIndexToMap,
  SemanticMapControlsSendFeaturesLabelToMap,
  SemanticMapControlsSendLabelBackgroundToMap,
  SemanticMapControlsSendFeaturesColorTaxonomyToMap,
  SemanticMapControlsSendGroupColorsAssociationsToMap,
  SemanticMapControlsSendToggle3d,
  SemanticMapControlsSendSunHeight,
  SemanticMapControlsSendSunDirection,
  SemanticMapControlsSendYear,
  SemanticMapControlsRegister,
  SemanticMapControlsUnregister,
  SemanticMapControlsSendVectorLevels,
  SemanticMapControlsToggleMeasurement,
  SemanticMapControlsHighlightFeatures,
  SemanticMapControlsHandleGeneralizedData,
  SemanticMapSendVisibleGroups,
  SemanticMapSendViewportExtent,
  SemanticMapSendViewportZoom,
  SemanticMapDataReady,
  SemanticMapSend3dEnabled,
} from './SemanticMapControlsEvents';
import {
  SharedStateComponent,
  SharedStateProps,
  SharedStateSyncOptions,
} from 'platform/components/semantic/app-state/SharedStateComponent';
import { ComponentState, StateTransition } from 'platform/components/semantic/app-state/AppStateEvents';
import { none } from 'ol/centerconstraint';
import VectorSource from 'ol/source/Vector';
import CircleStyle from 'ol/style/Circle';
import { options } from 'superagent';
import { __values } from 'tslib';
import { year } from 'platform/components/search/date/SimpleDateInput.scss';
import { attachMapPerfMonitor, isMapPerfEnabled } from './MapPerfMonitor';
import { AUXILIARY_LAYER, isFeatureLayer, isWebglSupported } from './FeatureLayerUtils';
import { createStableWebGLVectorLayer } from './StableWebGLVectorLayer';
import { isTileset3dSource, extractTileset3dSource, Tileset3dSourceModel } from './Tileset3dSource';
import {
  readManifest,
  mergeItems,
  buildModel,
  selectAt,
  parseYear,
  matchGroup,
  Tileset3dItem,
  Tileset3dModelState,
  Tileset3dRawItem,
} from './Tileset3dModel';
import { colorByValue } from './Tileset3dColorBy';
import { renderColorByControl } from './ColorByControl';
import {
  CanvasStyleCache,
  ColorContext,
  FeatureAppearanceResolver,
  LayerOpacityOverrides,
  buildWebglFeatureStyle,
  getFeatureColor,
  isPointFeature,
  isShownByGroup,
  isShownByYear,
  parseYearFilter,
  prepareFeatureYears,
  setFeatureColor,
  webglStyleVariables,
} from './FeatureStyling';

enum Source {
  OSM = 'osm',
}

/**
 * Configuration for a features-layer child component
 * Features layers allow loading vector data from separate SPARQL queries
 */
interface FeaturesLayerConfig {
  /** Required: Unique identifier for the layer */
  identifier: string;
  /** Required: Display name shown in controls */
  name: string;
  /** Optional: Type of geometry - 'geometry', 'markers', 'points' (default: 'geometry') */
  type: string;
  /** Optional: Stacking order, higher values appear on top (default: 1) */
  zIndex: number;
  /** Required: SPARQL query for this layer's data */
  query: string;
  /** Optional: Initial visibility state (default: true) */
  visible: boolean;
  /** Optional: Initial opacity 0-1 (default: 1) */
  opacity: number;
  /** Optional: Fill opacity 0-1 for polygon interiors (default: undefined = use color as-is) */
  fillOpacity?: number;
  /** Optional: Stroke opacity 0-1 for polygon borders (default: undefined = use color as-is) */
  strokeOpacity?: number;
}

interface ProviderOptions {
  endpoint: string;
  crs: string;
  style: string;
}

interface MapOptions {
  /**
   *
   */
  crs?: string;

  /**
   *
   */
  extent?: Array<number>;
}

interface Marker {
  link?: string;
  description?: string;
}

export interface SemanticMapAdvancedConfig {
  /**
   * SPARQL Select query. Query should project `lat` and `lng`, with the WKT point.
   * Or `wkt` letiable with WKT point literal.
   *
   * Also to use default marker template one need to project `link` with IRI of
   * the corresponding resource and `description` with some short textual
   * marker description text.
   *
   * One can customize color of the marker/polygon using `color` projection letiable
   */
  query: string;

  /**
   * <semantic-link uri='http://help.researchspace.org/resource/FrontendTemplating'>Template</semantic-link> for marker popup. By default shows `<semantic-link>` to the resource with a short textual description
   */
  tupleTemplate?: string;

  /**
   * <semantic-link uri='http://help.researchspace.org/resource/FrontendTemplating'>Template</semantic-link> which is applied when query returns no results
   */
  noResultTemplate?: string;

  /**
   * Optional numeric zoom between 0-18 (max zoom level may lety depending on the resolution)
   * to fix the inital map zoom.
   * If no fixed zoom level is provided, the zoom will be calculated on the max bounding box
   * of available markers.
   */
  fixZoomLevel?: number;

  fixCenter?: Array<number>;

  /**
   * Map Options
   */
  mapOptions?: MapOptions;

  /**
   * ID for issuing component events.
   */
  id?: string;

  /**
   * Optional enum for calling the selected OpenLayer source
   * ENUM { "mapbox", "osm"}
   */
  provider?: Source;

  /**
   * Optional JSON object containing letious user provided options
   */
  providerOptions?: ProviderOptions;

  /**
   * Optional array of strings containing IDs of SemanticMapControls component(s) the map should sync with.
   */
  targetControls?: Array<string>;

  /**
   * Optional array of strings containing IDs of targets for events of the features selection functionality (map as input)
   */
  featureSelectionTargets?: Array<string>;

  /**
   * False by default. Set true to activate the filter by parameter "year" to use it with controls
   */
  yearFiltering?: boolean;
  /**
   *  Lists the possible levels of features (geometries) in the map (Eg. terrain, buildings, waterways, etc.)
   */
  vectorLevels?: [];

  /**
   * Optional SPARQL query to dynamically load tile layers.
   * The query should return bindings with: url, identifier, name, level, author, location, year, thumbnail
   * Example:
   * ```sparql
   * SELECT ?url ?identifier ?name ?level ?author ?location ?year ?thumbnail
   * WHERE {
   *   ?source a youronto:SourcePrimary ;
   *     youronto:georeferencedUrl ?url ;
   *     youronto:identifier ?identifier ;
   *     ...
   * }
   * ```
   *
   * Optional additional bindings are stored on each resulting overlay tile layer and let the
   * companion `<semantic-map-controls>` filter which sources are listed in the sidebar
   * (its "filter by zoom" / "filter by time" checkboxes):
   * - `lat` + `lng`  : a point (in `spatialCoordinateCrs`) stored as `filterCoordinate`, used
   *                    by the spatial ("zoom") filter.
   * - `wkt`          : alternatively a geometry whose extent is stored as `filterExtent`.
   * - `year`         : numeric year stored as `filterYear`, used by the temporal ("time") filter.
   * - `group`        : grouping key stored as `filterGroup`, used by the `snapshot` temporal mode
   *                    (e.g. an island/place IRI). When absent each layer is its own group.
   */
  tilesLayersQuery?: string;

  /**
   * CRS of the `lat`/`lng` coordinates returned by `tilesLayersQuery` (used only to project the
   * spatial-filter point to the map's EPSG:3857 view). Defaults to 'EPSG:4326' (WGS-84 degrees).
   * The projected point is stored on each overlay tile layer as `filterCoordinate`; the controls
   * use it to decide which historical-map sources to list in the sidebar ("filter by zoom").
   */
  spatialCoordinateCrs?: string;

  /**
   * Optional style configuration for selected features.
   * Allows customization of how selected features appear on the map.
   */
  selectedFeatureStyle?: {
    color?: string;           // Fill color (e.g., 'rgba(255, 165, 0, 0.6)')
    borderColor?: string;     // Stroke color (e.g., '#FFFFFF')
    borderWidth?: number;     // Stroke width (e.g., 3)
    pointRadius?: number;     // Circle radius for points (e.g., 10)
    pointFontSize?: number;   // Font size for point markers (e.g., 26)
    labelFontSize?: number;   // Font size for labels (e.g., 14)
    labelColor?: string;      // Text color (e.g., '#000')
    labelStrokeColor?: string; // Text outline color (e.g., '#fff')
    labelStrokeWidth?: number; // Text outline width (e.g., 3)
  };

  /**
   * Optional default color for features (buildings, geometries) when no color taxonomy is applied.
   * Accepts any CSS color string: hex (#c2185b), rgb, or rgba format.
   * Default: 'rgba(128,128,128,0.5)' (semi-transparent grey)
   *
   * Example:
   * ```html
   * <semantic-map-advanced default-features-color="#c2185b" ...>
   * ```
   */
  defaultFeaturesColor?: string;

  /**
   * Optional zoom level above which feature labels (selected in the controls) are drawn.
   * Labels are rendered on the CPU, so with many features showing them only when zoomed in keeps
   * the map responsive. By default labels are drawn at every zoom level.
   *
   * Example:
   * ```html
   * <semantic-map-advanced labels-min-zoom="16" ...>
   * ```
   */
  labelsMinZoom?: number;

  /**
   * Optional fill / stroke opacity (0-1) of the features loaded by `query`, replacing the opacity
   * of their colors. `features-layer` children have their own `fill-opacity` / `stroke-opacity`.
   *
   * Example:
   * ```html
   * <semantic-map-advanced features-fill-opacity="1" ...>
   * ```
   */
  featuresFillOpacity?: number;
  featuresStrokeOpacity?: number;

  /**
   * Optional comma-separated list of Cesium Ion asset IDs to load as 3D tilesets
   * when 3D mode is enabled. The assets are fetched through the platform's proxy
   * system (configured in proxy.prop as config.proxy.cesium.*), so the Cesium Ion
   * access token never leaves the server.
   *
   * Example (single asset):
   * ```html
   * <semantic-map-advanced cesium-asset-ids="4422272" ...>
   * ```
   *
   * Example (multiple assets):
   * ```html
   * <semantic-map-advanced cesium-asset-ids="4422272,5533383" ...>
   * ```
   *
   * If omitted, no 3D tilesets are loaded (the 3D globe view still works).
   */
  cesiumAssetIds?: string;

  /**
   * @deprecated Ignored. Timeline-driven 3D content is declared with `<tileset-3d-source>`
   * children, which take the existence of each object from a query instead of a hand-written map.
   */
  cesiumAssetTemporal?: string;

  /**
   * Optional comma-separated list of self-hosted tileset.json URLs, loaded without Cesium Ion and
   * always shown. Can be combined with `cesium-asset-ids`.
   *
   * ```html
   * <semantic-map-advanced cesium-asset-urls="http://server/tiles/a/tileset.json,http://server/tiles/b/tileset.json" ...>
   * ```
   *
   * Manifests listing many tilesets over time are not read here: declare a `<tileset-3d-source>`
   * child, which groups them, follows the timeline and can draw footprints where no model exists.
   */
  cesiumAssetUrls?: string;

  /**
   * Optional: open in 3D as soon as the data is loaded, without the controls' 3D toggle.
   * Unlike `SemanticMapControls.SendToggle3d`, it affects this map only. Default `false`.
   */
  start3d?: boolean;

  /**
   * Optional tilt of the camera, in degrees from top-down (0) towards the horizon (90),
   * set the first time this map switches to 3D. If omitted, 3D starts top-down.
   */
  initial3dTilt?: number;
}

export type SemanticMapAdvancedProps = SemanticMapAdvancedConfig & SharedStateProps & Props<any>;

/**
 * Map view shared through app-state: center in the view projection (EPSG:3857),
 * zoom and rotation in radians.
 */
interface SharedView {
  center: number[];
  zoom: number;
  rotation?: number;
}

/**
 * State variables of the map that can be shared through `<app-state>`. The timeline year,
 * overlays and styling are shared by `semantic-map-controls`.
 */
const SHARED_STATE_VARS = ['view', 'basemap', 'selected', 'mode3d'];

/** Concurrent tileset loads. Content requests are throttled by Cesium anyway; this bounds root fetches. */
const TILESET_LOAD_CONCURRENCY = 6;
/** How long the models shown at the current year may take before the hidden ones start loading anyway. */
const TILESET_SHOWN_FIRST_MAX_WAIT = 10000;
/** Delay after the 3D camera stops before deciding what is in view, so a drag is evaluated once. */
const TILESET_SCOPE_DEBOUNCE = 200;

/**
 * Whether a manifest's extent touches the view, both [west, south, east, north] in degrees. The
 * extent is padded by a quarter of its size (at least ~100 m), so an island starts loading as it
 * enters the frame rather than once it is already in the middle. Unknown extents always match.
 */
function extentsIntersect(extent: number[] | null, view: number[] | null): boolean {
  if (!extent || !view) {
    return true;
  }
  const pad = Math.max(0.001, 0.25 * Math.max(extent[2] - extent[0], extent[3] - extent[1]));
  return (
    extent[0] - pad <= view[2] && extent[2] + pad >= view[0] && extent[1] - pad <= view[3] && extent[3] + pad >= view[1]
  );
}

/** One manifest of a `<tileset-3d-source>`: its tilesets load once its extent comes into view. */
interface Tileset3dManifestScope {
  url: string;
  itemIds: string[];
  /** [west, south, east, north] in degrees, from the footprints of its groups; null loads on zoom alone. */
  extent: number[] | null;
  /** Its tilesets have been queued; they stay in the scene afterwards. */
  loaded: boolean;
}

/** What one `<tileset-3d-source>` has put into the 3D scene. */
interface Tileset3dRuntime {
  source: Tileset3dSourceModel;
  /**
   * `idle` until the view first reaches the source's `min-zoom`: until then nothing is fetched.
   * `preparing` while manifests and temporal query load, then `ready` (or `failed`, for good).
   */
  status: 'idle' | 'preparing' | 'ready' | 'failed';
  /** Empty until the source is ready. */
  model: Tileset3dModelState;
  manifests: Tileset3dManifestScope[];
  /** Whether the view is at or above `min-zoom`. Below it the source shows nothing. */
  inZoom: boolean;
  /** Loaded (or loading) tilesets, by item id. */
  tilesets: { [itemId: string]: any };
  /** Ghost footprints, built lazily the first time they are needed, by placeholder key. */
  placeholders: { [key: string]: any };
  /** Items the current year shows; read by tilesets created after the last selection. */
  shownItems: { [itemId: string]: true };
  /** Items already queued for loading, so a geometry listed by two manifests loads once. */
  queued: { [itemId: string]: true };
  /** Height offset of each item, taken from the manifest it came from. */
  offsets: { [itemId: string]: number };
  /** `?colorValue` of each shown group's active interval at the current year (null: none). */
  colorValues: { [group: string]: number | null };
}
const DEFAULT_TRANSITION_DURATION = 1500;

interface MapState {
  tupleTemplate?: Data.Maybe<HandlebarsTemplateDelegate>;
  errorMessage: Data.Maybe<string>;
  noResults?: boolean;
  isLoading?: boolean;
  baseMapLoaded?: boolean;
  overlayVisualization?: string;
  featureColor?: string;
  mapLayers?: Array<any>;
  maskIndex?: number;
  featuresLabel: string;
  labelBackgroundEnabled: boolean;
  featuresColorTaxonomy: string;
  groupColorAssociations: {};
  year: string;
  yearFiltering: boolean;
  registeredControls: Array<any>;
  selectedFeature: Feature | null;
  vectorLevels: {};
  // Basemap control state
  basemapControlExpanded: boolean;
  selectedBasemapIdentifier: string | null;
  basemapLayers: Array<any>;
  // Visualization mask target
  maskTargetIdentifier: string | null;
  // Sun control state
  sunControlExpanded: boolean;
  // 3D models coloured by `color-by` instead of `model-color`
  colorByOn: boolean;
  // "2D extrusions" switch; null: each source's `placeholders-visible`
  placeholdersOn: boolean | null;
}

const MAP_REF = 'researchspace-map-widget';

/**
 * A data layer of features plus the helper layers that render what WebGL cannot:
 * - `main`: polygons and lines (WebGLVectorLayer, or a canvas VectorImageLayer without WebGL);
 * - `points`: canvas layer for point features, which keep the map-marker glyph (WebGL only);
 * - `labels`: canvas layer with decluttered labels of polygons and lines.
 * The helper layers mirror the visibility, opacity and stacking of `main`.
 */
interface FeatureLayerBundle {
  main: BaseLayer;
  source: VectorSource;
  isWebgl: boolean;
  overrides: LayerOpacityOverrides;
  points: VectorImageLayer<any> | null;
  labels: VectorImageLayer<any>;
  listenerKeys: EventsKey[];
  /** Copies visibility, opacity and stacking of `main` to the helper layers. */
  syncHelpers: () => void;
}

export class SemanticMapAdvanced extends SharedStateComponent<SemanticMapAdvancedProps, MapState> {
  /**
   * Deterministic layer bands (lower value = below):
   * basemaps < overlays/historical maps < vectors/features
   */
  private readonly BASEMAP_ZINDEX_START = 0;
  private readonly OVERLAY_ZINDEX_START = 100;
  private readonly VECTOR_ZINDEX_START = 1000;

  private layers: { [id: string]: any };
  private map: Map;
  private cancelation = new Cancellation();
  private mousePosition = null;
  private swipeValue: number;
  registrationIntervalId: number | null = null;
  private markerPopup: InstanceType<typeof Popup>;

  private source: VectorSource;
  private vector: VectorLayer<any>;
  private modify: Modify;

  private draw: Interaction;
  private snap: Interaction;
  private defaultFeaturesColor: string; // Set from prop or fallback to grey

  // Compass control properties
  private compassCanvas: HTMLCanvasElement | null = null;
  private compassDragging = false;
  private compassDragStartAngle = 0; // angle of pointer relative to center at drag start
  private compassViewStartRotation = 0; // view rotation at drag start
  private compassRedraw: (() => void) | null = null;

  // OLCesium 3D view properties (lazily loaded)
  private ol3d: any = null;
  /** Tilesets from `cesium-asset-urls`: direct tileset.json URLs, always shown. */
  private cesiumUrlTilesets: any[] = [];
  private tileset3dRuntimes: Tileset3dRuntime[] = [];
  /** Bumped on unmount, so a tileset finishing its load afterwards never touches the scene. */
  private tilesetGeneration = 0;
  private tilesetScopeTimer: number | undefined;
  private detachTilesetScopeListener: (() => void) | null = null;
  /** Picks models on click, for sources with `feature-field`. */
  private tileset3dClickHandler: any = null;
  /** One shader per model colour ('' keeps the models' own); Cesium caches programs by source. */
  private tilesetShaders: { [color: string]: any } = {};
  private is3dEnabled: boolean = false;
  private initial3dTiltApplied = false;
  private cesiumLib: any = null;
  private readonly tilesetMinAmbient: number = 0.18;
  private readonly tilesetLightContrast: number = 1.0;
  private readonly tilesetDebugHighContrast: boolean = false;
  private sunHeightDeg: number = 45;
  private sunDirectionDeg: number = 180;

  // Feature rendering (see FeatureStyling.ts)
  private canvasStyles = new CanvasStyleCache();
  private appearance = new FeatureAppearanceResolver();
  private featureBundles: FeatureLayerBundle[] = [];
  private highlightSource = new VectorSource();
  private highlightLayer: VectorLayer<any> | null = null;
  private highlightActive = false;
  private lastVisibleGroupsKey: string | null = null;
  private debouncedUpdateVisibleFeatures: any;
  private featureCache: any = {}; // Cache for features by ID
  /** Features of each subject IRI: a subject can have several geometries (e.g. one per epoch). */
  private featuresBySubject: { [subject: string]: Feature[] } = {};
  private detachPerfMonitor: (() => void) | null = null;
  private hoverPixel: number[] | null = null;
  private hoverCheckPending = false;

  // Shared state (see the APP STATE section)
  /** The map exists (it is created after a delay, see renderMap). */
  private mapReady = false;
  /** The features have been loaded and the initial view fitted. */
  private dataReady = false;
  private dataLoadedBeforeMap = false;
  /** State received from app-state that has not been applied yet. */
  private pendingShared: ComponentState | null = null;
  private pendingTransition: StateTransition | undefined;
  private applySharedTimer: number | undefined;
  /** True while a received state is being applied, so that it is not sent back. */
  private restoringShared = false;
  /** Extent the map fits to when no view is stored, used to reset the view. */
  private defaultExtent: number[] | null = null;
  private onWindowResize = () => {
    if (this.map) {
      this.map.updateSize();
    }
  };

  constructor(props: SemanticMapAdvancedProps, context: ComponentContext) {
    super(props, context);

    // Initialize default features color from prop or use grey fallback
    if (this.props.defaultFeaturesColor) {
      // Convert any CSS color format (hex, rgb, rgba) to rgba with 0.5 alpha
      const c = this.props.defaultFeaturesColor.trim();
      if (c.startsWith('rgba')) {
        this.defaultFeaturesColor = c;
      } else if (c.startsWith('rgb(')) {
        // rgb(r,g,b) -> rgba(r,g,b,0.5)
        this.defaultFeaturesColor = c.replace('rgb(', 'rgba(').replace(')', ', 0.5)');
      } else if (c.startsWith('#')) {
        const hex = c.substring(1);
        let r = 0, g = 0, b = 0;
        if (hex.length === 3) {
          r = parseInt(hex[0] + hex[0], 16); g = parseInt(hex[1] + hex[1], 16); b = parseInt(hex[2] + hex[2], 16);
        } else if (hex.length === 6) {
          r = parseInt(hex.substring(0, 2), 16); g = parseInt(hex.substring(2, 4), 16); b = parseInt(hex.substring(4, 6), 16);
        }
        this.defaultFeaturesColor = `rgba(${r}, ${g}, ${b}, 0.5)`;
      } else {
        this.defaultFeaturesColor = 'rgba(128,128,128,0.5)';
      }
    } else {
      this.defaultFeaturesColor = 'rgba(128,128,128,0.5)';
    }

    // Initialize debounced update function
    this.debouncedUpdateVisibleFeatures = _.debounce(() => {
      this.updateVisibleFeatures();
    }, 100);

    this.markerPopup = new Popup(); // Initialize the popup instance

    this.state = {
      tupleTemplate: maybe.Nothing<HandlebarsTemplateDelegate>(),
      noResults: false,
      isLoading: true,
      baseMapLoaded: false,
      errorMessage: maybe.Nothing<string>(),
      overlayVisualization: 'normal',
      featureColor: 'rgba(180,100,20,0.2)',
      mapLayers: [new TileLayer({ source: new OSM() })],
      maskIndex: 1,
      featuresLabel: '',
      labelBackgroundEnabled: false,
      featuresColorTaxonomy: '',
      groupColorAssociations: {},
      registeredControls: [],
      selectedFeature: null,
      year: '',
      yearFiltering: this.props.yearFiltering ? this.props.yearFiltering : false,
      vectorLevels: this.props.vectorLevels
        ? this.props.vectorLevels.reduce((acc, val, id) => ({ ...acc, [val]: { id, visible: true } }), {})
        : {},
      // Basemap control state
      basemapControlExpanded: false,
      selectedBasemapIdentifier: null,
      basemapLayers: [],
      maskTargetIdentifier: null,
      sunControlExpanded: false,
      colorByOn: false,
      placeholdersOn: null,
    };

    // this.initEditingModeInteractions();

    this.cancelation
      .map(
        listen({
          eventType: SemanticMapUpdateFeatureColor,
        })
      )
      .onValue(this.updateFeatureColor);

    this.cancelation
      .map(
        listen({
          eventType: SemanticMapControlsOverlaySwipe,
          target: this.props.id,
        })
      )
      .onValue(this.setOverlaySwipe);

    this.cancelation
      .map(
        listen({
          eventType: SemanticMapControlsOverlayVisualization,
          target: this.props.id,
        })
      )
      .onValue(this.setOverlayVisualizationFromEvent);

    this.cancelation
      .map(
        listen({
          eventType: SemanticMapControlsFeatureColor,
          target: this.props.id,
        })
      )
      .onValue(this.setFeatureColor);

    // this.cancelation
    //   .map(
    //     listen({
    //       eventType: SemanticMapToggleEditingMode,
    //     })
    //   )
    //   .onValue(this.handleEditingMode);

    // this.cancelation
    //   .map(
    //     listen({
    //       eventType: SemanticMapControlsSyncFromMap,
    //     })
    //   )
    //   .onValue(this.syncControlsFromEvent);

    this.cancelation
      .map(
        listen({
          eventType: SemanticMapControlsSendMapLayersToMap,
        })
      )
      .onValue(this.updateMapLayersFromControls);

    this.cancelation
      .map(
        listen({
          eventType: SemanticMapControlsSendMaskIndexToMap,
        })
      )
      .onValue(this.setMaskIndex);

    this.cancelation
      .map(
        listen({
          eventType: SemanticMapControlsSendFeaturesLabelToMap,
        })
      )
      .onValue(this.setFeaturesLabel);

    this.cancelation
      .map(
        listen({
          eventType: SemanticMapControlsSendLabelBackgroundToMap,
        })
      )
      .onValue(this.setLabelBackground);

    this.cancelation
      .map(
        listen({
          eventType: SemanticMapControlsSendFeaturesColorTaxonomyToMap,
        })
      )
      .onValue(this.setFeaturesColorTaxonomy);

    this.cancelation
      .map(
        listen({
          eventType: SemanticMapControlsSendGroupColorsAssociationsToMap,
        })
      )
      .onValue(this.triggerUpdateFeatureColorsByGroups);

    this.cancelation
      .map(
        listen({
          eventType: SemanticMapControlsSendToggle3d,
        })
      )
      .onValue(this.toggle3d);

    this.cancelation
      .map(
        listen({
          eventType: SemanticMapControlsSendSunHeight,
        })
      )
      .onValue(this.setSunHeightFromEvent);

    this.cancelation
      .map(
        listen({
          eventType: SemanticMapControlsSendSunDirection,
        })
      )
      .onValue(this.setSunDirectionFromEvent);

    this.cancelation
      .map(
        listen({
          eventType: SemanticMapControlsSendYear,
        })
      )
      .onValue(this.setYear);

    this.cancelation
      .map(
        listen({
          eventType: SemanticMapControlsSendVectorLevels,
        })
      )
      .onValue(this.setVectorLevels);

    this.cancelation
      .map(
        listen({
          eventType: SemanticMapControlsRegister,
        })
      )
      .onValue(this.registerControlsFromEvent);

    this.cancelation
      .map(
        listen({
          eventType: SemanticMapControlsUnregister,
        })
      )
      .onValue(this.unregisterControlsFromEvent);
      
    // Listen for the clear selected feature event
    this.cancelation
      .map(
        listen({
          eventType: SemanticMapClearSelectedFeature,
          target: this.props.id,
        })
      )
      .onValue(this.handleClearSelectedFeature);
      
    // Listen for measurement tool toggle event
    this.cancelation
      .map(
        listen({
          eventType: SemanticMapControlsToggleMeasurement,
          target: this.props.id,
        })
      )
      .onValue(this.handleMeasurementToggle);
      
    // Listen for highlight features event
    this.cancelation
      .map(
        listen({
          eventType: SemanticMapControlsHighlightFeatures,
          target: this.props.id,
        })
      )
      .onValue(this.handleHighlightFeatures);
      
    // Listen for zoom to feature event
    this.cancelation
      .map(
        listen({
          eventType: SemanticMapControlsZoomToFeature,
          target: this.props.id,
        })
      )
      .onValue(this.handleZoomToFeature);
  }

  /**
   * Handler for the zoom to feature event
   * Zooms to the feature specified in the event data
   */
  /** BASEMAP CONTROL METHODS */
  
  private toggleBasemapExpanded = () => {
    this.setState({ basemapControlExpanded: !this.state.basemapControlExpanded });
  };
  
  private selectBasemap = (identifier: string) => {
    console.log('Selecting basemap:', identifier);
    
    // Update all basemap layers visibility
    const newMapLayers = this.state.mapLayers.map(layer => {
      if (layer.get('level') === 'basemap') {
        layer.set('visible', layer.get('identifier') === identifier);
      }
      return layer;
    });
    
    this.setState({
      selectedBasemapIdentifier: identifier,
      basemapControlExpanded: false,
      mapLayers: newMapLayers,
    }, () => {
      this.enforceLayerStackingOrder();
      // Re-render map to apply changes
      if (this.map) {
        this.map.render();
      }
      // Send updated layers to controls
      this.sendLayersToControls();
      this.captureSharedState();
    });
  };
  
  private getBasemapLayers(): Array<any> {
    return this.state.mapLayers.filter(layer => layer.get('level') === 'basemap');
  };
  
  private getCurrentBasemap(): any {
    const basemaps = this.getBasemapLayers();
    // Find the currently visible basemap
    const visible = basemaps.find(layer => layer.get('visible'));
    // Return visible basemap or the first one
    return visible || basemaps[0];
  };
  
  /**
   * Returns layers eligible for mask visualization (overlay + feature, excludes basemap).
   */
  private getMaskableLayers(): Array<any> {
    return this.state.mapLayers.filter(layer => {
      const level = layer.get('level');
      return level === 'overlay' || isFeatureLayer(layer);
    });
  }

  /**
   * Smart default: first visible overlay, else first visible feature layer.
   */
  private getDefaultMaskTarget(): any {
    const maskable = this.getMaskableLayers();
    const visibleOverlay = maskable.find(l => l.get('level') === 'overlay' && l.get('visible'));
    if (visibleOverlay) return visibleOverlay;
    const visibleFeature = maskable.find(l => isFeatureLayer(l) && l.get('visible'));
    return visibleFeature || maskable[0] || null;
  }

  /**
   * Resolve the current mask target layer from state or default.
   */
  private resolveMaskTargetLayer(): any {
    if (this.state.maskTargetIdentifier) {
      const found = this.state.mapLayers.find(l => l.get('identifier') === this.state.maskTargetIdentifier);
      if (found) return found;
    }
    return this.getDefaultMaskTarget();
  }

  /**
   * Change the mask target layer while a visualization mode is active.
   */
  private changeMaskTarget = (identifier: string) => {
    const currentMode = this.state.overlayVisualization;
    if (currentMode !== 'spyglass' && currentMode !== 'swipe') return;

    this.resetAllVisualizations();

    const targetLayer = this.state.mapLayers.find(l => l.get('identifier') === identifier);
    if (!targetLayer) return;

    this.setState({ maskTargetIdentifier: identifier }, () => {
      this.attachMask(targetLayer);
      this.map.render();
    });
  };

  private renderMeasurementToolButton() {
    const isActive = this.state.overlayVisualization === 'measure';
    
    return D.div(
      { className: basemapStyles.measurementToolContainer },
      D.button(
        {
          className: `${basemapStyles.measurementToolButton} ${isActive ? basemapStyles.active : ''}`,
          onClick: () => this.toggleMeasurementTool(),
          title: isActive ? 'Deactivate measurement tool (ESC)' : 'Measure distance',
        },
        D.span({ className: 'material-icons-round', style: { fontSize: '18px' } }, 'straighten')
      )
    );
  }
  
  /**
   * Render the sun control panel on the right side of the map, above the ruler button.
   * Height = vertical slider, Direction = circular compass dial.
   */
  private renderSunControlPanel() {
    const self = this;
    const isExpanded = this.state.sunControlExpanded;
    const compassSize = 30;

    return D.div(
      {
        className: basemapStyles.sunControlContainer,
        onMouseEnter: () => this.setState({ sunControlExpanded: true }),
        onMouseLeave: () => this.setState({ sunControlExpanded: false }),
      },
      // Collapsed: just a sun button (same size as measurement button)
      !isExpanded && D.button(
        {
          className: basemapStyles.sunControlButton,
          title: 'Sun position controls',
        },
        '☀'
      ),
      // Expanded panel
      D.div(
        { className: `${basemapStyles.sunControlExpanded} ${isExpanded ? basemapStyles.visible : ''}` },
        // Sun icon at top
        D.div({ className: basemapStyles.sunControlIcon, title: 'Sun controls' }, '☀'),
        // Height: vertical slider
        D.div({ className: basemapStyles.sunHeightWrapper, style: { width: '30px', height: '160px', overflow: 'visible' } },
          D.input({
            type: 'range', min: '0', max: '90',
            value: String(Math.round(this.sunHeightDeg)),
            className: basemapStyles.sunHeightSlider,
            style: { width: '150px', height: '20px', transform: 'rotate(-90deg)', transformOrigin: 'center center', cursor: 'pointer', margin: '0' },
            title: 'Sun height: ' + Math.round(this.sunHeightDeg) + '°',
            onChange: function (e: any) {
              const v = parseInt(e.target.value, 10);
              self.applySunLighting(v, self.sunDirectionDeg);
              trigger({ eventType: SemanticMapControlsSendSunHeight, source: self.props.id, data: v });
              self.forceUpdate();
            },
          }),
        ),
        // Degree label BELOW the slider wrapper (not inside it, so it won't be clipped)
        D.div({ className: basemapStyles.sunDegreeLabel }, Math.round(this.sunHeightDeg) + '°'),
        // Direction: circular compass
        D.div({
          className: basemapStyles.sunCompassWrapper,
          ref: (el: any) => { if (el && !el._compassInit) { this.initCompassDial(el, compassSize); el._compassInit = true; } },
        }),
        D.div({ className: basemapStyles.sunDegreeLabel }, Math.round(this.sunDirectionDeg) + '°')
      )
    );
  }

  /**
   * Initialize a canvas-based circular compass dial for sun direction.
   * Attaches mouse/touch drag to rotate the needle.
   */
  private initCompassDial(container: HTMLElement, size: number) {
    const canvas = document.createElement('canvas');
    canvas.width = size * 2; // retina
    canvas.height = size * 2;
    canvas.style.width = size + 'px';
    canvas.style.height = size + 'px';
    canvas.style.borderRadius = '50%';
    canvas.style.cursor = 'pointer';
    container.appendChild(canvas);
    const ctx = canvas.getContext('2d');
    const self = this;
    const r = size; // half of canvas pixel size (retina)

    const draw = () => {
      const angleDeg = self.sunDirectionDeg;
      const angleRad = (angleDeg - 90) * Math.PI / 180; // 0°=North=top
      ctx.clearRect(0, 0, size * 2, size * 2);

      // Outer ring
      ctx.beginPath();
      ctx.arc(r, r, r - 2, 0, Math.PI * 2);
      ctx.strokeStyle = '#ccc';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Fill
      ctx.beginPath();
      ctx.arc(r, r, r - 3, 0, Math.PI * 2);
      ctx.fillStyle = '#f9f9f9';
      ctx.fill();

      // N marker
      ctx.fillStyle = '#999';
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('N', r, 12);

      // Needle line
      const needleLen = r - 8;
      ctx.beginPath();
      ctx.moveTo(r, r);
      ctx.lineTo(r + Math.cos(angleRad) * needleLen, r + Math.sin(angleRad) * needleLen);
      ctx.strokeStyle = '#e67e22';
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.stroke();

      // Center dot
      ctx.beginPath();
      ctx.arc(r, r, 3, 0, Math.PI * 2);
      ctx.fillStyle = '#e67e22';
      ctx.fill();
    };

    draw();

    const updateFromEvent = (clientX: number, clientY: number) => {
      const rect = canvas.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      let angle = Math.atan2(clientX - cx, -(clientY - cy)) * 180 / Math.PI;
      if (angle < 0) angle += 360;
      angle = Math.round(angle);
      if (angle === 0) angle = 360;
      self.applySunLighting(self.sunHeightDeg, angle);
      trigger({ eventType: SemanticMapControlsSendSunDirection, source: self.props.id, data: angle });
      draw();
      self.forceUpdate();
    };

    let dragging = false;
    canvas.addEventListener('mousedown', (e) => { dragging = true; updateFromEvent(e.clientX, e.clientY); });
    document.addEventListener('mousemove', (e) => { if (dragging) updateFromEvent(e.clientX, e.clientY); });
    document.addEventListener('mouseup', () => { dragging = false; });
    canvas.addEventListener('touchstart', (e) => { e.preventDefault(); dragging = true; updateFromEvent(e.touches[0].clientX, e.touches[0].clientY); }, { passive: false });
    canvas.addEventListener('touchmove', (e) => { if (dragging) { e.preventDefault(); updateFromEvent(e.touches[0].clientX, e.touches[0].clientY); } }, { passive: false });
    canvas.addEventListener('touchend', () => { dragging = false; });

    // Store draw fn so we can redraw on external updates
    (container as any)._redrawCompass = draw;
  }

  /** Placeholders of this source shown: the "2D extrusions" switch once used, else `placeholders-visible`. */
  private placeholdersShown(runtime: Tileset3dRuntime): boolean {
    return this.state.placeholdersOn !== null ? this.state.placeholdersOn : runtime.source.placeholdersVisible !== false;
  }

  /**
   * The 3D switches (top right): `color-by`, configured by the first <tileset-3d-source> that has one,
   * and "2D extrusions" when a source draws placeholders.
   */
  private renderColorByControl() {
    // shortcut: one switch for all sources, using the first source's scale; per-source switches if a map ever needs two scales
    const runtime = this.tileset3dRuntimes.find((r) => !!r.source.colorBy);
    // Only sources that set `placeholders-visible` get the switch: other maps look as they did.
    const withPlaceholders = this.tileset3dRuntimes.find(
      (r) =>
        r.source.placeholdersVisible !== undefined &&
        (r.source.rules.beforeFirstObservation === 'placeholder' || r.source.rules.unmatched === 'placeholder')
    );
    const switches = withPlaceholders
      ? [
          {
            label: '2D extrusions',
            on: this.placeholdersShown(withPlaceholders),
            onToggle: () =>
              this.setState({ placeholdersOn: !this.placeholdersShown(withPlaceholders) }, () =>
                this.apply3dTilesetTemporalFiltering()
              ),
          },
        ]
      : [];
    const on = this.state.colorByOn;
    return renderColorByControl(
      runtime ? runtime.source.colorBy : undefined,
      on,
      () => this.setState({ colorByOn: !on }, () => this.updateTileset3dHighlight()),
      switches
    );
  }

  /**
   * Render the compass control that shows orientation and allows rotation.
   * Click → animate back to north (rotation 0).
   * Press-and-drag → rotate the 2D view.
   */
  private renderCompassControl() {
    // Read current rotation (OL stores radians, 0 = north)
    const rotation = this.map ? this.map.getView().getRotation() : 0;
    const isRotated = Math.abs(rotation) > 0.01; // threshold to avoid flicker

    return D.div(
      { className: (basemapStyles as any).compassControlContainer },
      D.button(
        {
          className: `${(basemapStyles as any).compassControlButton} ${isRotated ? (basemapStyles as any).rotated : ''}`,
          title: isRotated ? 'Click to reset to north' : 'Press and drag to rotate the map',
          ref: (el: any) => {
            if (el && !el._compassControlInit) {
              this.initCompassControl(el);
              el._compassControlInit = true;
            }
          },
        }
      )
    );
  }

  /**
   * Initialise the compass control canvas inside the given button element.
   * - Single click (no drag) → animate view rotation back to 0 (north).
   * - Press-and-drag → rotate the OL 2D view interactively.
   * The canvas is redrawn whenever the view rotation changes.
   */
  private initCompassControl(button: HTMLElement) {
    const SIZE = 30; // CSS pixels (fits inside 36px button with padding)
    const RETINA = 2; // pixel ratio for crisp rendering
    const HALF = SIZE * RETINA / 2; // center of the canvas in canvas-pixels

    // Create retina canvas
    const canvas = document.createElement('canvas');
    canvas.width = SIZE * RETINA;
    canvas.height = SIZE * RETINA;
    canvas.style.width = SIZE + 'px';
    canvas.style.height = SIZE + 'px';
    canvas.style.pointerEvents = 'none'; // clicks go through to button
    button.appendChild(canvas);
    this.compassCanvas = canvas;

    const ctx = canvas.getContext('2d');

    // ── Draw helper ──────────────────────────────────────
    const draw = (rotationRad: number) => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.save();

      // Translate to center and rotate the whole dial so north points up
      ctx.translate(HALF, HALF);
      ctx.rotate(-rotationRad);

      const R = HALF - 4; // outer radius

      // Outer ring
      ctx.beginPath();
      ctx.arc(0, 0, R, 0, Math.PI * 2);
      ctx.strokeStyle = '#ccc';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Fill
      ctx.beginPath();
      ctx.arc(0, 0, R - 2, 0, Math.PI * 2);
      ctx.fillStyle = '#f9f9f9';
      ctx.fill();

      // Tick marks for E, S, W (small dots)
      const tickR = R - 6;
      for (let deg = 90; deg < 360; deg += 90) {
        const rad = (deg - 90) * Math.PI / 180;
        ctx.beginPath();
        ctx.arc(Math.cos(rad) * tickR, Math.sin(rad) * tickR, 1.5, 0, Math.PI * 2);
        ctx.fillStyle = '#bbb';
        ctx.fill();
      }

      // North needle (red triangle pointing up)
      const needleLen = R - 8;
      ctx.beginPath();
      ctx.moveTo(0, -needleLen);
      ctx.lineTo(-5, 4);
      ctx.lineTo(5, 4);
      ctx.closePath();
      ctx.fillStyle = '#c0392b';
      ctx.fill();

      // South needle (lighter, shorter)
      ctx.beginPath();
      ctx.moveTo(0, needleLen * 0.6);
      ctx.lineTo(-4, -2);
      ctx.lineTo(4, -2);
      ctx.closePath();
      ctx.fillStyle = '#ddd';
      ctx.fill();

      // Center dot
      ctx.beginPath();
      ctx.arc(0, 0, 3, 0, Math.PI * 2);
      ctx.fillStyle = '#666';
      ctx.fill();

      ctx.restore();
    };

    // Store redraw fn so we can call it externally
    this.compassRedraw = () => {
      if (this.map) {
        draw(this.map.getView().getRotation());
      }
    };

    // Initial draw
    draw(this.map ? this.map.getView().getRotation() : 0);

    // Listen to OL view rotation changes to keep the compass in sync
    if (this.map) {
      this.map.getView().on('change:rotation', () => {
        draw(this.map.getView().getRotation());
        this.forceUpdate(); // update the "rotated" CSS class
      });
    }

    // ── Interaction: click-to-north + drag-to-rotate ──────
    const self = this;
    let didDrag = false;

    const pointerAngle = (clientX: number, clientY: number): number => {
      const rect = button.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      return Math.atan2(clientX - cx, -(clientY - cy)); // radians, 0 = up
    };

    // mousedown / touchstart
    const onPointerDown = (clientX: number, clientY: number) => {
      didDrag = false;
      self.compassDragging = true;
      self.compassDragStartAngle = pointerAngle(clientX, clientY);
      self.compassViewStartRotation = self.map ? self.map.getView().getRotation() : 0;
    };

    // mousemove / touchmove
    const onPointerMove = (clientX: number, clientY: number) => {
      if (!self.compassDragging || !self.map) return;
      const currentAngle = pointerAngle(clientX, clientY);
      const delta = currentAngle - self.compassDragStartAngle;
      // Only count as a drag if the pointer moved a meaningful amount
      if (Math.abs(delta) > 0.02) {
        didDrag = true;
      }
      self.map.getView().setRotation(self.compassViewStartRotation - delta);
    };

    // mouseup / touchend
    const onPointerUp = () => {
      self.compassDragging = false;
      // If the user did NOT drag, treat it as a click → reset to north
      if (!didDrag && self.map) {
        self.map.getView().animate({ rotation: 0, duration: 350 });
      }
    };

    // Mouse events
    button.addEventListener('mousedown', (e: MouseEvent) => {
      e.preventDefault();
      onPointerDown(e.clientX, e.clientY);
    });
    document.addEventListener('mousemove', (e: MouseEvent) => {
      onPointerMove(e.clientX, e.clientY);
    });
    document.addEventListener('mouseup', () => {
      if (self.compassDragging) onPointerUp();
    });

    // Touch events
    button.addEventListener('touchstart', (e: TouchEvent) => {
      e.preventDefault();
      if (e.touches.length === 1) {
        onPointerDown(e.touches[0].clientX, e.touches[0].clientY);
      }
    }, { passive: false });
    document.addEventListener('touchmove', (e: TouchEvent) => {
      if (self.compassDragging && e.touches.length === 1) {
        onPointerMove(e.touches[0].clientX, e.touches[0].clientY);
      }
    }, { passive: false });
    document.addEventListener('touchend', () => {
      if (self.compassDragging) onPointerUp();
    });
  }

  private toggleMeasurementTool = () => {
    if (this.state.overlayVisualization === 'measure') {
      // Deactivate
      this.deactivateMeasurementTool();
      this.setState({ overlayVisualization: 'normal' });
    } else {
      // First, clean up any other active visualization mode
      if (this.state.overlayVisualization !== 'normal') {
        this.cleanupVisualizationMode(this.state.overlayVisualization);
      }
      // Activate measurement tool
      this.activateMeasurementTool();
    }
  };

  private renderBasemapControl() {
    const basemaps = this.getBasemapLayers();
    if (basemaps.length === 0) return null;
    
    const currentBasemap = this.getCurrentBasemap();
    const isExpanded = this.state.basemapControlExpanded;
    
    return D.div(
      {
        className: basemapStyles.basemapControlContainer,
        onMouseLeave: () => this.setState({ basemapControlExpanded: false }),
      },
      D.div(
        { className: basemapStyles.basemapControlMain },
        // Current basemap thumbnail (always visible)
        D.div(
          {
            className: basemapStyles.basemapControlCurrent,
            onClick: this.toggleBasemapExpanded,
            onMouseEnter: () => this.setState({ basemapControlExpanded: true }),
          },
          currentBasemap?.get('thumbnail') 
            ? D.img({ src: currentBasemap.get('thumbnail'), alt: currentBasemap.get('name') || 'Basemap' })
            : D.div({ className: basemapStyles.basemapNoThumbnail }, D.i({ className: 'fa fa-map' })),
          D.div({ className: basemapStyles.basemapCurrentLabel }, currentBasemap?.get('name') || 'Basemap'),
          D.i({ className: `fa fa-caret-down ${basemapStyles.basemapExpandIcon}` })
        ),
        // Expanded grid of options (no header or close button - closes on mouse leave)
        D.div(
          { className: `${basemapStyles.basemapControlExpanded} ${isExpanded ? basemapStyles.visible : ''}` },
          basemaps.map((basemap) => {
            const identifier = basemap.get('identifier');
            const isSelected = currentBasemap?.get('identifier') === identifier;
            return D.div(
              {
                key: identifier,
                className: `${basemapStyles.basemapOption} ${isSelected ? basemapStyles.selected : ''}`,
                onClick: () => this.selectBasemap(identifier),
              },
              basemap.get('thumbnail')
                ? D.img({ src: basemap.get('thumbnail'), alt: basemap.get('name') || identifier })
                : D.div({ className: basemapStyles.basemapNoThumbnail }, D.i({ className: 'fa fa-map' })),
              D.div({ className: basemapStyles.basemapOptionLabel }, basemap.get('name') || identifier),
              isSelected && D.div({ className: basemapStyles.basemapSelectedCheck }, D.i({ className: 'fa fa-check' }))
            );
          })
        )
      )
    );
  }

  private handleZoomToFeature = (event: Event<any>) => {
    console.log('Received zoom to feature event:', event);
    
    if (!event.data || !this.map) {
      console.warn('No feature provided or map not initialized');
      return;
    }
    
    // The event data should be a feature or a feature ID
    if (event.data instanceof Feature) {
      // If it's a feature object, zoom to it directly
      this.zoomToFeature(event.data);
    } else if (typeof event.data === 'string') {
      const featureId = event.data;
      
      // Check if we have this feature in our cache
      if (this.featureCache[featureId]) {
        this.zoomToFeature(this.featureCache[featureId]);
        return;
      }
      
      // If not in cache, we need to find it
      // First, check only visible features for better performance
      const foundFeature = this.findFeatureById(featureId);
      
      if (foundFeature) {
        // Cache the feature for future use
        this.featureCache[featureId] = foundFeature;
        this.zoomToFeature(foundFeature);
      } else {
        console.warn(`Feature with ID ${featureId} not found in visible features`);
      }
    } else {
      console.warn('Invalid feature data provided, type:', typeof event.data);
    }
  };
  
  /**
   * Find a feature by its ID (subject IRI)
   * This optimized version first checks visible features, then falls back to all features if needed
   */
  private findFeatureById(featureId: string): Feature | null {
    if (!this.map) return null;

    // Ids sent by the controls are subject IRIs: prefer the geometry visible in the current year.
    const features = this.getFeaturesOfSubject(featureId);
    return features.find((f) => this.isFeatureShown(f as Feature<Geometry>)) || features[0] || null;
  }

  /** All features (one per geometry) of a subject IRI. */
  private getFeaturesOfSubject(subjectIri: string): Feature[] {
    return this.featuresBySubject[subjectIri] || [];
  }

  /** REACT COMPONENT FUNCTIONS **/

  public componentDidMount() {
    super.componentDidMount();
    // If tilesLayersQuery is provided, load tiles from query
    if (this.props.tilesLayersQuery) {
      this.loadTilesLayersFromQuery().then((dynamicTiles) => {
        const templateTiles = this.setTilesLayersFromTemplate();
        const allTiles = [...dynamicTiles, ...templateTiles];
        this.setState({
          mapLayers: allTiles,
        }, () => {
          requestAnimationFrame(() => {
            this.createMap();
          });
        });
      }).catch((error) => {
        console.error('Error loading tiles from query:', error);
        // Fallback to template tiles only
        this.setState({
          mapLayers: this.setTilesLayersFromTemplate(),
        }, () => {
          requestAnimationFrame(() => {
            this.createMap();
          });
        });
      });
    } else {
      // Original behavior: use template tiles
      requestAnimationFrame(() => {
        this.createMap();
      });
      this.setState({
        mapLayers: this.setTilesLayersFromTemplate(),
      });
    }
  }

  public componentWillUnmount() {
    if (this.registrationIntervalId !== null) {
      clearInterval(this.registrationIntervalId);
    }
    if (this.detachPerfMonitor) {
      this.detachPerfMonitor();
      this.detachPerfMonitor = null;
    }
    if (this.debouncedUpdateVisibleFeatures) {
      this.debouncedUpdateVisibleFeatures.cancel();
    }
    // The 3D view holds tilesets, placeholders and a WebGL context that outlive the component unless
    // released here; bumping the generation stops loads still in flight from touching the scene.
    this.tilesetGeneration++;
    window.clearTimeout(this.tilesetScopeTimer);
    if (this.detachTilesetScopeListener) {
      this.detachTilesetScopeListener();
      this.detachTilesetScopeListener = null;
    }
    if (this.tileset3dClickHandler) {
      this.tileset3dClickHandler.destroy();
      this.tileset3dClickHandler = null;
    }
    if (this.ol3d) {
      try {
        this.ol3d.getCesiumScene().primitives.removeAll();
        this.ol3d.setEnabled(false);
      } catch (err) {
        console.warn('[Cesium] 3D teardown failed:', err);
      }
    }
    this.tileset3dRuntimes = [];
    this.cesiumUrlTilesets = [];
    // WebGL layers hold a GPU context that is only released by an explicit dispose.
    if (this.map) {
      this.map.setTarget(undefined);
    }
    this.featureBundles.forEach((bundle) => {
      unByKey(bundle.listenerKeys);
      if (bundle.isWebgl) {
        bundle.main.dispose();
      }
    });
    this.featureBundles = [];
    window.clearTimeout(this.applySharedTimer);
    window.removeEventListener('resize', this.onWindowResize);
    this.cancelation.cancelAll();
    super.componentWillUnmount();
  }

  public componentWillReceiveProps(props: SemanticMapAdvancedProps, context: ComponentContext) {
    if (props.query !== this.props.query) {
      this.addMarkersFromQuery(props, context);
    }
  }

  public componentWillMount() {
    this.compileTemplatesInConfig(this.props);
  }

  public componentDidUpdate(prevProps, prevState) {
    if (this.state.selectedFeature !== prevState.selectedFeature) {
      console.log('Selected feature CHANGED. sending new');
      this.triggerSendSelectedFeature();
      this.captureSharedState();
      this.updateTileset3dHighlight();
    } else {
      //console.log("Groupcolors NOT changed.")
    }
  }

  public render() {
    if (!this.state.errorMessage.isNothing) {
      return D.div(
        { className: 'researchspace-map-widget' },
        createElement(ErrorNotification, { errorMessage: this.state.errorMessage.get() })
      );
    } else if (this.state.tupleTemplate === undefined) {
      return createElement(Spinner);
    } else if (this.state.noResults) {
      return createElement(TemplateItem, { template: { source: this.props.noResultTemplate } });
    }

    const isMapLoading = this.state.isLoading || !this.state.baseMapLoaded;

    return D.div(
      { style: { height: '100%', width: '100%', position: 'relative' } },
      // Visualization mode notification banner with layer selector
      this.state.overlayVisualization !== 'normal' && this.renderVisualizationBanner(),
      D.div(
        {
          ref: MAP_REF,
          // --3d lets pages style or wait for the 3D view.
          className: 'researchspace-map-widget' + (this.is3dEnabled ? ' researchspace-map-widget--3d' : ''),
          style: {
            height: '100%',
            width: '100%',
            visibility: this.state.noResults ? 'hidden' : 'visible',
          },
        },
        D.div({
          // this div is for testing purpose only
          className: 'researchspace-map-widget-elements',
          ref: 'ref-map-widget-elements',
          onClick: this.getMarkerFromMapAsElements.bind(this),
          style: { display: 'none' },
        })
      ),
      // Basemap control - Google Maps style selector in bottom-right corner
      !isMapLoading && this.renderBasemapControl(),
      // Compass control - top-right corner, only in 2D mode
      !isMapLoading && !this.is3dEnabled && this.renderCompassControl(),
      // Measurement tool button - above zoom controls
      !isMapLoading && !this.is3dEnabled && this.renderMeasurementToolButton(),
      // Sun controls panel - shown on the right when 3D is enabled
      !isMapLoading && this.is3dEnabled && this.renderSunControlPanel(),
      // `color-by` switch - top-right corner, 3D only
      !isMapLoading && this.is3dEnabled && this.renderColorByControl(),
      isMapLoading ? this.renderLoadingOverlay() : null
    );
  }

  private renderVisualizationBanner() {
    const mode = this.state.overlayVisualization;
    const isMaskMode = mode === 'spyglass' || mode === 'swipe';
    const isSpyglass = mode === 'spyglass';
    const maskableLayers = this.getMaskableLayers();
    const currentTarget = this.resolveMaskTargetLayer();
    const currentTargetId = currentTarget ? currentTarget.get('identifier') : null;
    const modeLabel = mode.charAt(0).toUpperCase() + mode.slice(1);
    const self = this;

    return D.div(
      {
        className: basemapStyles.vizBanner,
      },
      D.span({ className: basemapStyles.vizBannerMode }, modeLabel),
      isMaskMode && maskableLayers.length > 0 && D.select(
        {
          className: basemapStyles.vizBannerSelect,
          value: currentTargetId || '',
          onChange: (e: any) => this.changeMaskTarget(e.target.value),
        },
        maskableLayers.map(layer =>
          D.option(
            { key: layer.get('identifier'), value: layer.get('identifier') },
            layer.get('name') || layer.get('identifier')
          )
        )
      ),
      isSpyglass && D.div(
        { className: basemapStyles.vizBannerRadius },
        D.span({ className: basemapStyles.vizBannerRadiusIcon }, '◎'),
        D.input({
          type: 'range',
          min: '30',
          max: '300',
          value: String(Math.round(this.spyglassRadius)),
          onChange: function (e: any) {
            self.spyglassRadius = parseInt(e.target.value, 10);
            if (self.map) self.map.render();
            self.forceUpdate();
          },
        })
      ),
      D.button(
        {
          className: basemapStyles.vizBannerClose,
          onClick: () => this.setVisualizationMode('normal'),
          title: 'Exit visualization mode (ESC)',
        },
        '✕'
      )
    );
  }

  private renderLoadingOverlay() {
    return D.div(
      {
        className: 'semantic-map-loading-overlay',
        style: {
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: 'rgba(255, 255, 255, 0.7)',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          alignItems: 'center',
          zIndex: 1000,
          borderRadius: '4px',
        },
      },
      D.div(
        {
          className: 'semantic-map-loading-spinner',
          style: {
            marginBottom: '10px',
          },
        },
        createElement(Spinner)
      ),
      D.div(
        {
          className: 'semantic-map-loading-text',
          style: {
            fontSize: '14px',
            fontWeight: 'bold',
            color: '#333',
          },
        },
      )
    );
  }

  /**
   * Selects a feature: highlights it, sends it to the controls and, unless `zoom` is false,
   * zooms to it.
   */
  private selectFeature(feature: Feature, options: { zoom: boolean } = { zoom: true }) {
    this.setState({ selectedFeature: feature }, () => {
      const subjectIri = feature.get('subject') && feature.get('subject').value;
      if (subjectIri) {
        this.highlightFeaturesByIris([subjectIri], options.zoom);
      }
      if (this.props.featureSelectionTargets && this.props.featureSelectionTargets.length > 0) {
        trigger({
          eventType: SemanticMapControlsHandleGeneralizedData,
          data: {
            kind: 'selectedFeature',
            data: feature,
            highlightPattern: null,
          },
          source: this.props.id,
          targets: this.props.featureSelectionTargets,
        });
      }
      this.triggerSendSelectedFeature();
      if (options.zoom) {
        this.zoomToFeature(feature);
      }
    });
  }

  /** Clears the selected feature, if any, and removes its highlight. */
  private clearSelection() {
    if (this.state.selectedFeature === null) {
      return;
    }
    this.setState({ selectedFeature: null }, () => {
      if (this.props.featureSelectionTargets && this.props.featureSelectionTargets.length > 0) {
        trigger({
          eventType: SemanticMapControlsHandleGeneralizedData,
          data: {
            kind: 'selectedFeature',
            data: null,
            highlightPattern: null,
          },
          source: this.props.id,
          targets: this.props.featureSelectionTargets,
        });
      }
      this.triggerSendSelectedFeature();
      // Apply normal styles to all features (remove any highlight)
      this.applyFeaturesFilteringFromControls();
    });
  }

  private initializeMarkerPopup(map) {
    // this.markerPopup is already initialized in the constructor
    map.addOverlay(this.markerPopup);

    // Add the click handler to the map
    map.on('click', (evt) => {
      // Skip feature selection if measurement tool, spyglass or swipe mode is active
      if (this.state.overlayVisualization === 'measure' || 
          this.state.overlayVisualization === 'spyglass' || 
          this.state.overlayVisualization === 'swipe') {
        return; // Early return to prevent feature selection during special visualization modes
      }
      
      // Hide existing popup and reset it's offset
      this.markerPopup.hide();
      this.markerPopup.setOffset([0, 0]);

      // Attempt to find a feature in one of the visible vector layers
      const feature = map.forEachFeatureAtPixel(evt.pixel, function (f, layer) {
        return f;
      });

      // Check if we're clicking on the same feature that's already selected
      const isSameFeature = feature && this.state.selectedFeature && 
                           feature.get('subject') && this.state.selectedFeature.get('subject') &&
                           feature.get('subject').value === this.state.selectedFeature.get('subject').value;
      
      if (feature) {
        console.log('Clicked feature:', feature);
        
        // If we're clicking on a different feature than what's already selected
        // or if no feature is currently selected
        if (!isSameFeature) {
          console.log('Selecting new feature');
          this.selectFeature(feature);
        } else {
          console.log('Clicked on already selected feature - no state change needed');
        }

        // Offset the popup so it points at the middle of the marker not the tip
        this.showFeaturePopup(feature, getPopupCoordinate(feature.getGeometry(), evt.coordinate), [0, -22]);
      } else {
        // No feature was clicked, reset selectedFeature to null
        this.clearSelection();
      }
    });

    map.on('pointermove', (e) => {
      // Change cursor based on active visualization mode
      if (this.state.overlayVisualization === 'measure') {
        map.getTarget().style.cursor = 'crosshair';
      } else if (this.state.overlayVisualization === 'swipe') {
        // Use move cursor for swipe mode
        map.getTarget().style.cursor = 'move';
      } else if (this.state.overlayVisualization === 'spyglass') {
        // For spyglass mode, only show ns-resize cursor during resizing
        if (this.isResizingSpyglass) {
          map.getTarget().style.cursor = 'ns-resize';
        } else {
          map.getTarget().style.cursor = ''; // Default cursor when not resizing
        }
      } else {
        // Hit detection at most once per frame, never while dragging the map.
        if (e.dragging) return;
        this.hoverPixel = e.pixel;
        if (this.hoverCheckPending) return;
        this.hoverCheckPending = true;
        requestAnimationFrame(() => {
          this.hoverCheckPending = false;
          const mode = this.state.overlayVisualization;
          if (!this.hoverPixel || mode === 'measure' || mode === 'swipe' || mode === 'spyglass') return;
          const hasFeatureAtPixel = map.hasFeatureAtPixel(this.hoverPixel, {
            layerFilter: (layer) => layer !== this.measureVector,
          });
          (map.getTarget() as HTMLElement).style.cursor = hasFeatureAtPixel ? 'pointer' : '';
        });
      }
    });
  }

  /**
   * Opens the `tuple-template` popup of a feature, if the map has one, at `anchor` (a third
   * coordinate is its height in the 3D view).
   */
  private showFeaturePopup(feature: Feature, anchor: number[], offset: [number, number]) {
    if (!this.props.tupleTemplate) {
      return;
    }
    const { features = [feature] } = feature.getProperties();

    const popupContent = features.map((feature) => {
      const props = feature.getProperties();
      return `<div>${SemanticMapAdvanced.createPopupContent(props, this.state.tupleTemplate)}</div>`;
    });

    this.markerPopup.setOffset(offset);
    this.markerPopup.show(anchor, `<mp-template-item>${popupContent.join('')}</mp-template-item>`);
  }

  private static createPopupContent(props, tupleTemplate: Data.Maybe<HandlebarsTemplateDelegate>) {
    let defaultContent = '';

    if (_.isUndefined(props.link) === false) {
      defaultContent += `
        <semantic-link uri="${props.link}"></semantic-link>
        <p>${props.description}</p>
    `;
    }

    return tupleTemplate.map((template) => template(props)).getOrElse(defaultContent);
  }

  /** CONTROLS EVENTS **/

  startRegistrationProcess() {
    this.registrationIntervalId = (setInterval(() => {
      // console.log(this.props.id, "triggering loop for registration...")
      trigger({
        eventType: SemanticMapRequestControlsRegistration,
        data: this.props.id,
        source: this.props.id,
        targets: this.props.targetControls,
      });

      if (this.areArraysEqual(this.state.registeredControls, this.props.targetControls)) {
        console.log(this.props.id, 'all controls registered, closing registration loop.');
        clearInterval(this.registrationIntervalId);
      }
    }, 200) as unknown) as number;
  }

  // From Map

  private sendLayersToControls() {
    console.log(this.props.id, 'Syncing controls ', this.state.registeredControls);
    if (this.state.registeredControls.length > 0) {
      console.log('Sending layers: ', Array.from(_.values(this.state.mapLayers)), 'to', this.state.registeredControls);
      trigger({
        eventType: SemanticMapSendMapLayers,
        data: Array.from(_.values(this.state.mapLayers)),
        source: this.props.id,
        targets: this.state.registeredControls,
      });
    } else {
      console.warn('There are no controls registered yet.');
    }
  }

  // // Triggered from Controls events (but this won't get called for now)
  // private syncControlsFromEvent = (event: Event<any>) => {
  //   console.log(this.props.id, " map received sync request from controls ", event.source)
  //   this.sendLayersToControls();
  // };

  private unregisterControl(control): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      if (this.state.registeredControls.includes(control)) {
        // Use filter to remove the control from the array
        var newRegisteredControls = this.state.registeredControls.filter((c) => c !== control);
        this.setState(
          {
            registeredControls: newRegisteredControls,
          },
          () => {
            console.log(
              this.props.id,
              'Unregistered a control. Now registered Controls are:',
              this.state.registeredControls
            );
            resolve(); // Resolve the promise when setState callback is executed
          }
        );
      } else {
        console.warn(control + ' Control asked for unregistration, but was not registered.');
        resolve(); // Resolve the promise even if control is not registered
      }
    });
  }

  private registerControl(control): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      if (!this.state.registeredControls.includes(control)) {
        var newRegisteredControls = this.state.registeredControls.concat(control);
        this.setState(
          {
            registeredControls: newRegisteredControls,
          },
          () => {
            console.log(
              this.props.id,
              'Registered a new control. Now registered Controls are:',
              this.state.registeredControls
            );
            resolve(); // Resolve the promise when setState callback is executed
          }
        );
      } else {
        console.log(control + ' Control is already registered.');
        resolve(); // Resolve the promise even if control is already registered
      }
    });
  }

  // Modified registerAllControls to use Promise.all
  private registerAllControls() {
    console.log('Registering all controls for', this.props.id);
    let promises = this.props.targetControls.map((control) => {
      if (!this.state.registeredControls.includes(control)) {
        return this.registerControl(control);
      }
      return Promise.resolve(); // Immediately resolve if control is already registered
    });

    return Promise.all(promises);
  }

  private registerControlsFromEvent = (event: Event<any>) => {
    this.registerControl(event.source).then(() => {
      // A newly registered control has not received the visible groups yet.
      this.lastVisibleGroupsKey = null;
      console.log('Layers updated and map view fitted to extents');
      this.sendLayersToControls();
      // Send the current viewport so the controls can apply their "filter by zoom" list filter.
      this.sendViewportExtentToControls();
      if (this.dataReady) {
        this.sendDataReady([event.source]);
      }
    });
    console.log('MapControls ' + event.source + ' Mounted and registered to', this.props.id);
  };

  private unregisterControlsFromEvent = (event: Event<any>) => {
    this.unregisterControl(event.source).then(() => {
      console.log('Confirmed unregistered control:', event.source);
    });
  };

  private setYear = (event: Event<any>) => {
    if (this.state.yearFiltering) {
      this.setState(
        {
          year: event.data,
        },
        () => {
          this.applyFeaturesFilteringFromControls();
          // Also apply temporal filtering to 3D tilesets (Cesium primitives)
          this.apply3dTilesetTemporalFiltering();
        }
      );
    } else {
      //TODO: add possibility for levels too
      console.log('Yearfiltering is set to false.');
    }
  };

  /**
   * Broadcasts the current map viewport extent (EPSG:3857 [minX, minY, maxX, maxY]) to the
   * registered controls. The controls use it to filter which historical-map sources are listed
   * in the sidebar ("filter by zoom"). The map itself never changes tile visibility for filtering.
   */
  private sendViewportExtentToControls(): void {
    if (!this.map || this.state.registeredControls.length === 0) return;
    const view = this.map.getView();
    const extent = view.calculateExtent(this.map.getSize());
    trigger({
      eventType: SemanticMapSendViewportExtent,
      data: extent as number[],
      source: this.props.id,
      targets: this.state.registeredControls,
    });
    // Sent alongside the extent, as its own event so the existing payload shape stays untouched.
    // An extent alone cannot be turned into a zoom level without knowing the map's pixel size,
    // and controls that want a "only below this zoom" threshold need the level itself.
    const zoom = view.getZoom();
    if (typeof zoom === 'number') {
      trigger({
        eventType: SemanticMapSendViewportZoom,
        data: zoom,
        source: this.props.id,
        targets: this.state.registeredControls,
      });
    }
  }

  /**
   * Shows, for every group of every `<tileset-3d-source>`, the geometry the timeline year calls
   * for, plus the extruded footprints that stand in for groups with no geometry at that year.
   * Tilesets from `cesium-asset-urls` carry no time and are left alone. A source whose `min-zoom`
   * the view is below shows nothing, and its hidden tilesets stop preloading.
   */
  private apply3dTilesetTemporalFiltering(): void {
    if (this.tileset3dRuntimes.length === 0) {
      return;
    }
    const year = this.state.yearFiltering ? parseYear(this.state.year) : null;
    this.tileset3dRuntimes.forEach((runtime) => {
      if (!runtime.inZoom) {
        Object.keys(runtime.tilesets).forEach((itemId) => {
          runtime.tilesets[itemId].show = false;
          runtime.tilesets[itemId].preloadWhenHidden = false;
        });
        Object.keys(runtime.placeholders).forEach((key) => {
          if (runtime.placeholders[key]) {
            runtime.placeholders[key].show = false;
          }
        });
        return;
      }
      const result = selectAt(year, runtime.model, runtime.source.rules);
      const shownItems: { [itemId: string]: true } = {};
      const shownPlaceholders: { [key: string]: string } = {};
      const collect = (selection) => {
        if (selection.kind === 'tileset') {
          shownItems[selection.itemId] = true;
        } else {
          shownPlaceholders[selection.key] = selection.footprint;
        }
      };
      Object.keys(result.groups).forEach((group) => collect(result.groups[group]));
      result.unmatched.forEach(collect);

      const colorValues: { [group: string]: number | null } = {};
      Object.keys(result.groups).forEach((group) => {
        const selection = result.groups[group];
        if (selection.kind === 'tileset') {
          colorValues[group] = selection.colorValue ?? null;
        }
      });
      runtime.colorValues = colorValues;
      runtime.shownItems = shownItems;
      Object.keys(runtime.tilesets).forEach((itemId) => {
        const tileset = runtime.tilesets[itemId];
        tileset.show = Boolean(shownItems[itemId]);
        // Hidden geometries preload, so the timeline never waits on the network (restored after a
        // zoom-out turned it off).
        tileset.preloadWhenHidden = true;
      });
      const placeholdersOn = this.placeholdersShown(runtime);
      Object.keys(shownPlaceholders).forEach((key) => {
        // Built lazily: none while the "2D extrusions" switch is off.
        if (placeholdersOn && !(key in runtime.placeholders) && this.cesiumLib && this.ol3d) {
          runtime.placeholders[key] = this.createFootprintPlaceholder(this.cesiumLib, runtime, shownPlaceholders[key]);
        }
      });
      Object.keys(runtime.placeholders).forEach((key) => {
        const primitive = runtime.placeholders[key];
        if (primitive) {
          primitive.show = placeholdersOn && Boolean(shownPlaceholders[key]);
        }
      });
    });
    // The `color-by` colour follows each group's active interval, so a year change can recolour it.
    this.updateTileset3dHighlight();
    const scene = this.getCesiumSceneSafely();
    if (scene && scene.requestRender) {
      scene.requestRender();
    }
  }

  /** Polygons of a footprint WKT, in lon/lat degrees. */
  private readFootprintPolygons(wkt: string, footprintCrs: string): number[][][][] {
    const geometry: any = new WKT().readGeometry(wkt, {
      dataProjection: footprintCrs,
      featureProjection: 'EPSG:4326',
    });
    const type = geometry.getType();
    return type === 'Polygon' ? [geometry.getCoordinates()] : type === 'MultiPolygon' ? geometry.getCoordinates() : [];
  }

  /**
   * A "ghost" of the footprint of a group that existed at the timeline year but has no 3D geometry
   * for it: open walls, no roof, whose opacity fades from `placeholder-color` at the ground to
   * `placeholder-top-opacity` at `placeholder-height`. The height is unknown, so the shape should
   * read as a presence rather than as a volume. Built once and then only shown or hidden. Returns
   * null when the footprint cannot be read, and that null is remembered so a bad WKT is not
   * re-parsed every tick.
   */
  private createFootprintPlaceholder(Cesium: any, runtime: Tileset3dRuntime, wkt: string): any {
    try {
      const polygons = this.readFootprintPolygons(wkt, runtime.source.footprintCrs);
      // Cesium removes repeated positions itself, but a ring closed on its first point is cleaner without it.
      const toPositions = (ring: number[][]) => {
        const last = ring.length - 1;
        const closed = last > 0 && ring[0][0] === ring[last][0] && ring[0][1] === ring[last][1];
        const flat: number[] = [];
        for (let i = 0; i < (closed ? last : ring.length); i++) {
          flat.push(ring[i][0], ring[i][1]);
        }
        return Cesium.Cartesian3.fromDegreesArray(flat);
      };
      const color =
        Cesium.Color.fromCssColorString(runtime.source.placeholderColor) || Cesium.Color.GRAY.withAlpha(0.5);
      const height = runtime.source.placeholderHeight;
      const topAlpha = runtime.source.placeholderTopOpacity;
      const rgb = [color.red, color.green, color.blue].map((c) => Cesium.Color.floatToByte(c));
      const position = new Cesium.Cartesian3();
      const cartographic = new Cesium.Cartographic();
      const instances = [];
      polygons
        .filter((rings) => rings.length > 0 && rings[0].length >= 4)
        .forEach((rings) => {
          // Walls only: a roof would claim a height nobody recorded.
          const geometry = Cesium.PolygonGeometry.createGeometry(
            new Cesium.PolygonGeometry({
              polygonHierarchy: new Cesium.PolygonHierarchy(
                toPositions(rings[0]),
                rings.slice(1).map((hole) => new Cesium.PolygonHierarchy(toPositions(hole)))
              ),
              height: 0,
              extrudedHeight: height,
              closeTop: false,
              closeBottom: false,
              vertexFormat: Cesium.PerInstanceColorAppearance.FLAT_VERTEX_FORMAT,
            })
          );
          if (!geometry) {
            return;
          }
          // The fade is a per-vertex colour: wall texture coordinates are a planar projection, the
          // same at the foot and the top of a wall, so the height is read off each vertex instead.
          // Without a per-instance colour the appearance's `color` attribute comes from here.
          const values = geometry.attributes.position.values;
          const count = values.length / 3;
          const colors = new Uint8Array(count * 4);
          for (let i = 0; i < count; i++) {
            position.x = values[3 * i];
            position.y = values[3 * i + 1];
            position.z = values[3 * i + 2];
            const carto = Cesium.Ellipsoid.WGS84.cartesianToCartographic(position, cartographic);
            const t = carto && height > 0 ? Math.min(1, Math.max(0, carto.height / height)) : 0;
            colors[4 * i] = rgb[0];
            colors[4 * i + 1] = rgb[1];
            colors[4 * i + 2] = rgb[2];
            colors[4 * i + 3] = Cesium.Color.floatToByte(color.alpha + (topAlpha - color.alpha) * t);
          }
          geometry.attributes.color = new Cesium.GeometryAttribute({
            componentDatatype: Cesium.ComponentDatatype.UNSIGNED_BYTE,
            componentsPerAttribute: 4,
            normalize: true,
            values: colors,
          });
          instances.push(new Cesium.GeometryInstance({ geometry }));
        });
      if (!instances.length) {
        return null;
      }
      const primitive = new Cesium.Primitive({
        geometryInstances: instances,
        // Open walls are seen from both sides, so no back-face culling (`closed: false`).
        appearance: new Cesium.PerInstanceColorAppearance({ flat: true, translucent: true, closed: false }),
        // a few polygons: built on the main thread, without depending on Cesium's worker scripts
        asynchronous: false,
        show: false,
      });
      this.ol3d.getCesiumScene().primitives.add(primitive);
      return primitive;
    } catch (err) {
      console.warn('[Cesium] Could not build a footprint placeholder:', err);
      return null;
    }
  }

  private setVectorLevels = (event: Event<any>) => {
    this.setState(
      {
        vectorLevels: event.data,
      },
      () => {
        this.applyFeaturesFilteringFromControls();
      }
    );
  };

  private triggerUpdateFeatureColorsByGroups = (event: Event<any>) => {
    const groupColorsAssociationsNew = event.data;
    console.log('Map received groupcolorsassociations:');
    console.log(event.data);
    if (this.map) {
      this.updateFeatureColorsByGroups(groupColorsAssociationsNew);
    } else {
      console.log('Map is not yeat ready for ', this.props.id, '. Will not update feature colors.');
    }
  };

  private setFeaturesColorTaxonomy = (event: Event<any>) => {
    this.setState(
      {
        featuresColorTaxonomy: event.data,
      },
      () => {
        this.applyFeaturesFilteringFromControls();
      }
    );
  };

  private setFeaturesLabel = (event: Event<any>) => {
    this.setState(
      {
        featuresLabel: event.data,
      },
      () => {
        this.applyFeaturesFilteringFromControls();
      }
    );
  };

  private setLabelBackground = (event: Event<any>) => {
    this.setState(
      {
        labelBackgroundEnabled: event.data,
      },
      () => {
        this.applyFeaturesFilteringFromControls();
      }
    );
  };

  // This sets the visualizations mask index correctly
  private setMaskIndex = (event: Event<any>) => {
    this.setState({ maskIndex: event.data });
  };

  // This applies changes for all layers from the controls to the map
  private updateMapLayersFromControls = (event: Event<any>) => {
    const incomingLayers = event.data;

    this.setState(
      {
        mapLayers: incomingLayers,
      },
      () => {
        incomingLayers.forEach((value) => {
          let layer = this.getMapLayerByIdentifier(value.get('identifier'));
          if (!layer) {
            console.warn(`[SemanticMapAdvanced] Layer with identifier "${value.get('identifier')}" not found in map`);
            return;
          }
          
          // Ensure layer visibility and opacity are properly synced
          // The controls now use setVisible() and setOpacity() directly,
          // but we add this as a safety measure to ensure consistency
          const visible = value.getVisible();
          const opacity = value.getOpacity();

          if (layer.getVisible() !== visible) {
            layer.setVisible(visible);
            console.log(`[SemanticMapAdvanced] Synced layer "${value.get('identifier')}" visible: ${visible}`);
          }

          if (layer.getOpacity() !== opacity) {
            layer.setOpacity(opacity);
            console.log(`[SemanticMapAdvanced] Synced layer "${value.get('identifier')}" opacity: ${opacity}`);
          }
        });

        // Enforce deterministic ordering bands:
        // vectors (buildings, islands) > historical maps > basemaps
        this.enforceLayerStackingOrder();

        // Force a re-render to apply the changes
        if (this.map) {
          this.map.render();
        }
      }
    );
  };

  // Local functions

  private toNumericZIndex(value: any): number {
    const parsed = parseFloat(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  /**
   * Explicit vector precedence required by product rules:
   * buildings must be above islands.
   */
  private getVectorLayerPriority(layer: any): number {
    const identifier = String(layer?.get('identifier') || '').toLowerCase();
    const name = String(layer?.get('name') || '').toLowerCase();
    const token = `${identifier} ${name}`;

    if (token.includes('building')) return 2000;
    if (token.includes('island')) return 1000;
    return 0;
  }

  private isFeatureLayer(layer: any): boolean {
    return isFeatureLayer(layer);
  }

  /**
   * Enforces deterministic layer stacking regardless of drag order or template order:
   * 1) vectors/features at top (respecting vector zIndex, e.g. buildings above islands)
   * 2) overlay/historical maps in the middle (respecting overlay UI order)
   * 3) basemaps always at the bottom
   */
  private enforceLayerStackingOrder(): void {
    if (!this.state.mapLayers || this.state.mapLayers.length === 0) return;

    const allManagedLayers = this.state.mapLayers;

    const basemapLayers = allManagedLayers.filter((layer) => layer.get('level') === 'basemap');
    const overlayLayers = allManagedLayers.filter((layer) => layer.get('level') === 'overlay');
    const featureLayers = allManagedLayers.filter((layer) => this.isFeatureLayer(layer));

    // Basemaps: keep them at the very bottom
    basemapLayers.forEach((layer, idx) => {
      layer.setZIndex(this.BASEMAP_ZINDEX_START + idx);
    });

    // Overlays/historical maps: middle band, preserving current array order
    // (first overlay in array is treated as visually above the following ones)
    overlayLayers.forEach((layer, idx) => {
      const rankFromTop = overlayLayers.length - idx;
      layer.setZIndex(this.OVERLAY_ZINDEX_START + rankFromTop);
    });

    // Vectors/features: top band.
    // First enforce explicit business precedence (buildings > islands),
    // then use configured zIndex, then stable layer order.
    const vectorLayersSorted = [...featureLayers].sort((a, b) => {
      const ap = this.getVectorLayerPriority(a);
      const bp = this.getVectorLayerPriority(b);
      if (ap !== bp) return ap - bp;

      const az = this.toNumericZIndex(a.get('zIndex'));
      const bz = this.toNumericZIndex(b.get('zIndex'));
      if (az !== bz) return az - bz;
      return allManagedLayers.indexOf(a) - allManagedLayers.indexOf(b);
    });

    vectorLayersSorted.forEach((layer, idx) => {
      layer.setZIndex(this.VECTOR_ZINDEX_START + idx + 1);
    });
  }

  /** FEATURE RENDERING **/

  /** Opacity attribute (0-1) as a number, undefined when not set or invalid. */
  private parseOpacityProp(value: any): number | undefined {
    const opacity = parseFloat(value);
    return Number.isFinite(opacity) ? Math.min(1, Math.max(0, opacity)) : undefined;
  }

  private getColorContext(): ColorContext {
    const hasControls = this.state.registeredControls.length > 0;
    const taxonomy = this.state.featuresColorTaxonomy;
    return {
      defaultColor: this.defaultFeaturesColor,
      hideTaxonomy: hasControls && taxonomy ? taxonomy : null,
      colorTaxonomy: hasControls && taxonomy && taxonomy !== 'default' ? taxonomy : null,
      associations: this.state.groupColorAssociations || {},
    };
  }

  private getYearFilter() {
    return parseYearFilter(this.state.yearFiltering, this.state.year);
  }

  /** Label text of a feature for the label taxonomy selected in the controls ('' when none). */
  private getFeatureLabel(feature: Feature<Geometry>): string {
    const labelProperty = this.state.featuresLabel;
    if (!labelProperty || labelProperty === 'none') {
      return '';
    }
    const value = feature.get(labelProperty);
    return value && value.value !== undefined ? String(value.value) : '';
  }

  private labelsEnabled(): boolean {
    return !!this.state.featuresLabel && this.state.featuresLabel !== 'none';
  }

  /** True when the feature passes the year and group filters. */
  private isFeatureShown(feature: Feature<Geometry>): boolean {
    return isShownByGroup(feature) && isShownByYear(feature, this.getYearFilter());
  }

  /** Canvas style of a data feature (point markers, and polygons when WebGL is not available). */
  private canvasFeatureStyle(feature: Feature<Geometry>, overrides: LayerOpacityOverrides): Style | null {
    const label = isPointFeature(feature) ? this.getFeatureLabel(feature) : '';
    return this.canvasStyles.featureStyle(feature, this.getYearFilter(), this.highlightActive, overrides, label);
  }

  private canvasLabelStyle(feature: Feature<Geometry>): Style | null {
    return this.canvasStyles.labelStyle(
      feature,
      this.getYearFilter(),
      this.getFeatureLabel(feature),
      this.state.labelBackgroundEnabled
    );
  }

  /**
   * Creates a features layer and its helper layers (see FeatureLayerBundle) and returns the main
   * layer, which is the one listed in the controls. The helper layers are added to the map, the
   * main layer is added by the caller.
   */
  private createFeatureBundle(
    features: Feature<Geometry>[],
    options: { zIndex: number; visible?: boolean; opacity?: number; overrides?: LayerOpacityOverrides }
  ): BaseLayer {
    const overrides = options.overrides || {};
    const source = new VectorSource({ features });
    if (this.appearance.update(this.getColorContext())) {
      // Colors changed since the existing layers were last refreshed: bring them up to date too.
      this.featureBundles.forEach((bundle) => {
        this.appearance.applyTo(bundle.source.getFeatures());
        bundle.source.changed();
        if (bundle.points) {
          bundle.points.changed();
        }
      });
    }
    this.appearance.applyTo(features);

    const useWebgl = isWebglSupported();
    const layerOptions = {
      source,
      zIndex: options.zIndex,
      visible: options.visible !== undefined ? options.visible : true,
      opacity: options.opacity !== undefined ? options.opacity : 1,
    };
    const main: BaseLayer = useWebgl
      ? createStableWebGLVectorLayer({
          ...layerOptions,
          style: buildWebglFeatureStyle(overrides),
          variables: webglStyleVariables(this.getYearFilter(), this.highlightActive),
        })
      : new VectorImageLayer({
          ...layerOptions,
          imageRatio: 1.5,
          style: (feature: Feature<Geometry>) => this.canvasFeatureStyle(feature, overrides),
        });

    let points: VectorImageLayer<any> | null = null;
    if (useWebgl) {
      const pointFeatures = features.filter(isPointFeature);
      if (pointFeatures.length > 0) {
        points = new VectorImageLayer({
          source: new VectorSource({ features: pointFeatures }),
          imageRatio: 1.5,
          style: (feature: Feature<Geometry>) => this.canvasFeatureStyle(feature, overrides),
        });
      }
    }

    const labelsMinZoom = parseFloat(this.props.labelsMinZoom as any);
    const labels = new VectorImageLayer({
      source,
      imageRatio: 1.5,
      declutter: true,
      minZoom: Number.isFinite(labelsMinZoom) ? labelsMinZoom : undefined,
      style: (feature: Feature<Geometry>) => this.canvasLabelStyle(feature),
    });

    const bundle: FeatureLayerBundle = {
      main,
      source,
      isWebgl: useWebgl,
      overrides,
      points,
      labels,
      listenerKeys: [],
      syncHelpers: () => undefined,
    };

    const helpers: Array<[BaseLayer, number, () => boolean]> = [[labels, 0.2, () => this.labelsEnabled()]];
    if (points) {
      helpers.push([points, 0.1, () => true]);
    }
    const syncHelpers = () => {
      helpers.forEach(([helper, zOffset, enabled]) => {
        helper.setVisible(main.getVisible() && enabled());
        helper.setOpacity(main.getOpacity());
        helper.setZIndex((main.getZIndex() || 0) + zOffset);
      });
    };
    helpers.forEach(([helper]) => {
      helper.set(AUXILIARY_LAYER, true);
      if (this.map) {
        this.map.addLayer(helper);
      }
    });
    bundle.listenerKeys.push(main.on('propertychange', syncHelpers) as EventsKey);
    bundle.syncHelpers = syncHelpers;
    syncHelpers();

    this.featureBundles.push(bundle);
    return main;
  }

  /**
   * Brings every features layer up to date with the current filters, colors, labels and selection.
   * Year filter and dimming are GPU variables; colors and group visibility are rewritten on the
   * features only when they actually changed.
   */
  private refreshFeatureRendering(): void {
    const colorsChanged = this.appearance.update(this.getColorContext());
    const variables = webglStyleVariables(this.getYearFilter(), this.highlightActive);

    this.featureBundles.forEach((bundle) => {
      if (colorsChanged) {
        this.appearance.applyTo(bundle.source.getFeatures());
        // Rebuilds the WebGL buffers from the new attributes and redraws the canvas layers of this source.
        bundle.source.changed();
      } else {
        bundle.labels.changed();
        if (!bundle.isWebgl) {
          bundle.main.changed();
        }
      }
      if (bundle.points) {
        bundle.points.changed();
      }
      if (bundle.isWebgl) {
        (bundle.main as WebGLVectorLayer<any>).updateStyleVariables(variables);
      }
      bundle.syncHelpers();
    });

    if (this.highlightLayer) {
      this.highlightLayer.changed();
    }
  }

  private applyFeaturesFilteringFromControls() {
    if (!this.map) return;

    // Any change of filters or styling removes the selection highlight, as it always did.
    this.clearHighlight(false);
    this.refreshFeatureRendering();
    this.updateVisibleFeatures();

    // After applying filters, hide the popup of the selected feature if it is now filtered out.
    if (this.markerPopup && this.state.selectedFeature && !this.isFeatureShown(this.state.selectedFeature)) {
      this.markerPopup.hide();
    }
  }

  private updateFeatureColorsByGroups(groupColorsAssociationsNew) {
    console.log('Updating feature colors by groups');

    this.setState(
      {
        groupColorAssociations: groupColorsAssociationsNew,
      },
      () => {
        // Apply the new styles using our optimized method
        this.applyFeaturesFilteringFromControls();
      }
    );
  }

  /*** UTILITIES */
  private dateInclusion(bob, eob, boe, eoe, year) {
    let bob_year = parseInt(bob);
    let eoe_year = parseInt(eoe);
    let eob_year = parseInt(eob);
    let boe_year = parseInt(boe);
    year = parseInt(year);
    return eob_year <= year && year <= boe_year;
  }

  private transformToMercator(lng: number, lat: number): Coordinate {
    return transform([lng, lat], this.getInputCrs(), 'EPSG:3857');
  }

  private readWKT(wkt: string) {
    const format = new WKT();
    let geometry = format.readGeometry(wkt, {
      dataProjection: this.getInputCrs(),
      featureProjection: 'EPSG:3857',
    });

    return geometry;
  }

  private areArraysEqual(arr1: string[], arr2: string[]): boolean {
    return arr1.every((item) => arr2.includes(item)) && arr2.every((item) => arr1.includes(item));
  }

  private createGeometries = (markersData: any[]) => {
    const geometries: { [type: string]: Feature[] } = {};
    // A layer source keeps only the first feature of each id: skip later rows up front
    // (e.g. one row per extra label of the same geometry).
    const seenIds = new Set<string>();

    markersData.forEach((marker) => {
      const rowId = (marker['id'] && marker['id'].value) || (marker['subject'] && marker['subject'].value);
      if (rowId) {
        if (seenIds.has(rowId)) return;
        seenIds.add(rowId);
      }
      const f = new Feature(marker);
      let geo: Geometry = undefined;
      if (!_.isUndefined(marker['lat']) && !_.isUndefined(marker['lng'])) {
        geo = new Point(this.transformToMercator(parseFloat(marker['lng'].value), parseFloat(marker['lat'].value)));
      } else if (!_.isUndefined(marker['wkt']) && _.isUndefined(geo)) {
        geo = this.readWKT(marker['wkt'].value);
      }

      if (_.isUndefined(geo)) {
        const msg = `Result of SPARQL Select query does have neither
                    lat,lng nor wkt projection letiable. `;
        this.setState({ errorMessage: maybe.Just(msg) });
      } else {
        f.setGeometry(geo);
        prepareFeatureYears(f);

        // Feature id: the optional `?id` binding when a subject has several geometries (e.g. one
        // per epoch), otherwise the subject IRI. Features sharing an id are dropped by the source,
        // so `?id` must be unique per geometry. Lookups by subject go through featuresBySubject.
        const subjectIri = marker['subject'] && marker['subject'].value;
        if (marker['id'] && marker['id'].value) {
          f.setId(marker['id'].value);
        } else if (subjectIri) {
          f.setId(subjectIri);
        } else {
          // If 'subject' or 'subject.value' is not available, log a warning.
          // This helps in debugging if the expected ID field is missing from query results.
          console.warn('Feature created without a subject-based ID. Marker data:', marker);
          // As a fallback, a unique ID could be generated here if necessary,
          // e.g., f.setId(_.uniqueId('feature_'));
          // However, for consistency with how features are looked up elsewhere (using 'subject'),
          // ensuring 'subject.value' is present and used is the preferred approach.
        }

        if (subjectIri) {
          (this.featuresBySubject[subjectIri] || (this.featuresBySubject[subjectIri] = [])).push(f);
        }

        const type = geo.getType();
        (geometries[type] || (geometries[type] = [])).push(f);
      }
    });

    return geometries;
  };

  private getClusterDistance(zoom: number): number {
    if (zoom < 6) return 100; // Far zoom: Large clusters
    if (zoom < 10) return 60;
    if (zoom < 14) return 40;
    return 20; // Close zoom: Minimal clustering
  }

  private getClusterStyle(feature: Feature): Style {
    const size = feature.get('features').length;

    return new Style({
      image: new CircleStyle({
        radius: size > 1 ? 10 + Math.min(size, 20) : 6, // Scale based on cluster size
        fill: new Fill({ color: size > 1 ? 'rgba(255, 140, 0, 0.8)' : 'rgba(0, 255, 0, 0.6)' }),
        stroke: new Stroke({ color: 'white', width: 2 }),
      }),
      text:
        size > 1
          ? new Text({
              text: size.toString(),
              fill: new Fill({ color: '#fff' }),
              stroke: new Stroke({ color: '#000', width: 2 }),
            })
          : null,
    });
  }

  /**
   * Zooms to a feature on the map with a pulsing animation effect
   * @param feature The feature to zoom to
   */
  private zoomToFeature(feature: Feature) {
    if (!feature || !this.map) return;

    // Get the geometry of the feature
    const geometry = feature.getGeometry();
    if (!geometry) return;

    // Start the flash animation
    this.flashFeature(feature);

    // Check if this is a point feature
    const isPoint = geometry instanceof Point || geometry instanceof MultiPoint;
    
    if (isPoint) {
      // For point features, use a fixed higher zoom level
      const coordinates = (geometry as Point).getCoordinates();
      
      // Animate to the point with a higher zoom level
      this.map.getView().animate({
        center: coordinates,
        zoom: 18, // Higher zoom for points
        duration: 500, // Animation duration in milliseconds
      });
    } else {
      // For other geometries, fit the extent with smaller padding
      const extent = geometry.getExtent();
      
      // Use smaller padding for a closer zoom
      const padding = [20, 20, 20, 20]; // [top, right, bottom, left] padding in pixels
      
      // Animate to the feature with a smooth transition and zoom
      this.map.getView().fit(extent, {
        padding: padding,
        duration: 500, // Animation duration in milliseconds
        maxZoom: 19, // Higher maximum zoom level
      });
    }
  }
  
  /**
   * Zooms to a specified extent with animation
   * @param extent The extent to zoom to
   */
  private zoomToExtent(extent: Extent) {
    if (!this.map || !extent) return;
    
    // Check if the extent is valid (not empty)
    if (extent[0] === Infinity || extent[1] === Infinity || 
        extent[2] === -Infinity || extent[3] === -Infinity) {
      console.warn('Invalid extent for zooming:', extent);
      return;
    }
    
    // Use padding for a better view
    const padding = [50, 50, 50, 50]; // [top, right, bottom, left] padding in pixels
    
    // Animate to the extent with a smooth transition
    this.map.getView().fit(extent, {
      padding: padding,
      duration: 800, // Animation duration in milliseconds
      maxZoom: 19, // Higher maximum zoom level
    });
  }

  /**
   * Creates a pulsing animation effect around a feature
   * @param feature The feature to animate
   */
  private flashFeature(feature: Feature) {
    if (!this.map) return;

    // Draw the animation on the canvas highlight overlay (WebGL layers have no vector context)
    const animationLayer = this.ensureHighlightLayer();
    
    // Clone the geometry to avoid modifying the original
    const flashGeom = feature.getGeometry().clone();
    
    // Animation duration in milliseconds
    const duration = 1500;
    
    // Animation start time
    const start = Date.now();
    
    // Register a postrender listener for the animation
    const listenerKey = animationLayer.on('postrender', (event) => {
      const frameState = event.frameState;
      const elapsed = frameState.time - start;
      
      // Stop the animation when duration is reached
      if (elapsed >= duration) {
        unByKey(listenerKey);
        return;
      }
      
      // Get the vector context for drawing
      const vectorContext = getVectorContext(event);
      
      // Calculate the animation progress ratio
      const elapsedRatio = elapsed / duration;
      
      // Use easeOut for a smooth animation curve
      const easeOutPct = easeOut(elapsedRatio);
      
      // Determine the appropriate style based on geometry type
      let style: Style;
      
      if (flashGeom instanceof Point || flashGeom instanceof MultiPoint) {
        // For point geometries, animate the radius and stroke
        const radius = easeOutPct * 15 + 5;
        const opacity = easeOut(1 - elapsedRatio);
        
        style = new Style({
          image: new CircleStyle({
            radius: radius,
            stroke: new Stroke({
              color: `rgba(255, 255, 255, ${opacity})`,
              width: 2 + opacity * 2,
            }),
          }),
        });
      } else {
        // For line and polygon geometries, animate the stroke
        const opacity = easeOut(1 - elapsedRatio);
        const width = 1 + easeOutPct * 4;
        
        style = new Style({
          stroke: new Stroke({
            color: `rgba(255, 255, 255, ${opacity})`,
          }),
          // For polygons, add a subtle fill
          fill: flashGeom instanceof Polygon || flashGeom instanceof MultiPolygon ? 
            new Fill({
              color: `rgba(255, 255, 255, ${opacity * 0.2})`,
            }) : undefined,
        });
      }
      
      // Apply the style to the vector context
      vectorContext.setStyle(style);
      
      // Draw the geometry
      vectorContext.drawGeometry(flashGeom);
      
      // Request a render on the next animation frame
      this.map.render();
    });
  }

  /**
   * Creates a highlighted style for the selected feature
   * @param geometry The geometry of the feature
   * @param color The base color to use
   */
  /**
   * Creates a highlighted style for the selected feature
   * @param geometry The geometry of the feature
   * @param color The base color to use
   */
  private createHighlightedFeatureStyle(geometry: Geometry, color: string): Style {
    // Get custom style from props if available
    const customStyle = this.props.selectedFeatureStyle || {};
    
    if (geometry instanceof Point || geometry instanceof MultiPoint) {
      return new Style({
        geometry,
        image: new CircleStyle({
          radius: customStyle.pointRadius || 10, // Default: 10
          fill: new Fill({ color: customStyle.color || color }),
          stroke: new Stroke({
            color: customStyle.borderColor || '#FFFFFF',
            width: customStyle.borderWidth || 3,
          }),
        }),
        text: new Text({
          text: '\uf041',
          font: `normal ${customStyle.pointFontSize || 26}px FontAwesome`, // Default: 26px
          textBaseline: 'bottom',
          fill: new Fill({ color: customStyle.borderColor || '#FFFFFF' }),
          stroke: new Stroke({
            color: '#000000',
            width: customStyle.labelStrokeWidth || 2,
          }),
        }),
      });
    } else if (geometry instanceof GeometryCollection) {
      // For geometry collections, we'll use the first geometry's style
      // This is a simplification - in a real app you might want to handle this differently
      const geometries = geometry.getGeometries();
      if (geometries.length > 0) {
        return this.createHighlightedFeatureStyle(geometries[0], color);
      }
      // Fallback if no geometries
      return new Style({
        fill: new Fill({ color: customStyle.color || 'rgba(255, 165, 0, 0.6)' }),
        stroke: new Stroke({ 
          color: customStyle.borderColor || '#FFFFFF', 
          width: customStyle.borderWidth || 3 
        }),
      });
    }

    // For polygons and other geometries
    return new Style({
      geometry,
      fill: new Fill({
        color: customStyle.color || 'rgba(255, 165, 0, 0.6)', // Default: orange with opacity
      }),
      stroke: new Stroke({
        color: customStyle.borderColor || '#FFFFFF', // Default: white border
        width: customStyle.borderWidth || 3, // Default: 3px width
      }),
      text: new Text({
        font: `${customStyle.labelFontSize || 14}px Calibri,sans-serif`, // Default: 14px
        overflow: true,
        fill: new Fill({
          color: customStyle.labelColor || '#000',
        }),
        stroke: new Stroke({
          color: customStyle.labelStrokeColor || '#fff',
          width: customStyle.labelStrokeWidth || 3,
        }),
      }),
    });
  }

  private createLayer = (features: Feature[], type: string): BaseLayer => {
    console.log('Create Layer');

    if (type === 'Point') {
      // Create a Cluster Source with Dynamic Zoom Adjustment
      const clusterSource = new Cluster({
        distance: this.getClusterDistance(this.map.getView().getZoom()), // Initial clustering distance
        source: new Vector({ features }),
      });

      const clusteredLayer = new AnimatedCluster({
        distance: 80, // Default distance
        minDistance: 40, // Ensures spacing between clusters
        source: clusterSource,
        style: (feature) => this.getClusterStyle(feature),
        zIndex: 1, // Keep clusters on top
      });

      // Adapt the clustering distance to the zoom once the view settles (re-clustering on every
      // animation frame of a zoom is O(points) per frame).
      this.map.on('moveend', () => {
        const distance = this.getClusterDistance(this.map.getView().getZoom());
        if (clusterSource.getDistance() !== distance) {
          clusterSource.setDistance(distance);
        }
      });

      return clusteredLayer;
    }

    // Extract the z-index and type from the first feature for layer properties
    let layerZIndex = 0;
    let layerName = 'Geometries';
    let layerType = type;
    
    if (features.length > 0) {
      const firstFeature = features[0];
      // Get z-index from feature data (stored as 'z' property)
      const zProperty = firstFeature.get('z');
      if (zProperty && zProperty.value) {
        layerZIndex = parseInt(zProperty.value, 10) || 0;
      }
      // Get type/name from feature data (stored as 't' property)
      const tProperty = firstFeature.get('t');
      if (tProperty && tProperty.value) {
        layerName = tProperty.value;
        layerType = tProperty.value;
      }
    }
    
    const vectorLayer = this.createFeatureBundle(features, {
      zIndex: layerZIndex,
      overrides: {
        fillOpacity: this.parseOpacityProp(this.props.featuresFillOpacity),
        strokeOpacity: this.parseOpacityProp(this.props.featuresStrokeOpacity),
      },
    });
    // Set level property to ensure it appears in controls
    vectorLayer.set('level', 'feature');
    vectorLayer.set('name', layerName);
    vectorLayer.set('author', layerName);
    vectorLayer.set('identifier', layerType);
    vectorLayer.set('zIndex', layerZIndex);
    return vectorLayer;
  };

  private setTilesLayersFromTemplate() {
    let tilesLayers = [];
    React.Children.forEach(this.props.children, (child: any) => {
      // Check for both React component (TilesLayer) and web component (tiles-layer)
      if (child && child.type && 
          (child.type.name === 'TilesLayer' || child.type === 'tiles-layer')) {
        const tileslayer = new TileLayer({
          source: new XYZ({ url: child.props.url }),
        });
        tileslayer.set('level', child.props.level);
        tileslayer.set('name', child.props.name);
        tileslayer.set('year', child.props.year);
        tileslayer.set('location', child.props.location);
        tileslayer.set('author', child.props.author);
        tileslayer.set('identifier', child.props.identifier);
        tileslayer.set('thumbnail', child.props.thumbnail);
        // Same timeline metadata as the layers of tilesLayersQuery: the numeric year drives the
        // timeline markers / "filter by time" / "sync with time"; `group` (falling back to
        // location, then identifier) groups the maps of the same place for the snapshot mode.
        const parsedYear = child.props.year ? parseInt(String(child.props.year).split('-')[0], 10) : NaN;
        tileslayer.set('filterYear', Number.isFinite(parsedYear) ? parsedYear : null);
        tileslayer.set('filterGroup', child.props.group || child.props.location || child.props.identifier);
        tilesLayers.push(tileslayer);
      }
    });
    console.log('Map ', this.props.id, ' loaded tileslayers from template: ', tilesLayers);
    return tilesLayers;
  }

  /**
   * Extracts features-layer child components from the template
   * Returns an array of FeaturesLayerConfig objects
   */
  private getFeaturesLayersFromTemplate(): FeaturesLayerConfig[] {
    console.log('%c[FEATURES-LAYER] === Scanning for features-layer children ===', 'color: orange; font-weight: bold');
    console.log('[FEATURES-LAYER] this.props.children:', this.props.children);
    console.log('[FEATURES-LAYER] Children count:', React.Children.count(this.props.children));
    
    const featuresLayers: FeaturesLayerConfig[] = [];
    React.Children.forEach(this.props.children, (child: any, index: number) => {
      console.log(`[FEATURES-LAYER] Child ${index}:`, child);
      if (child) {
        console.log(`[FEATURES-LAYER]   - type:`, child.type);
        console.log(`[FEATURES-LAYER]   - type.name:`, child.type?.name);
        console.log(`[FEATURES-LAYER]   - props:`, child.props);
      }
      
      // Check for both React component (FeaturesLayer) and web component (features-layer)
      const isMatch = child && child.type && 
          (child.type.name === 'FeaturesLayer' || 
           child.type === 'features-layer' ||
           (typeof child.type === 'string' && child.type.toLowerCase() === 'features-layer'));
      
      console.log(`[FEATURES-LAYER]   - isMatch:`, isMatch);
      
      if (isMatch) {
        const rawFillOpacity = child.props['fill-opacity'] || child.props.fillOpacity;
        const rawStrokeOpacity = child.props['stroke-opacity'] || child.props.strokeOpacity;
        const config: FeaturesLayerConfig = {
          identifier: child.props.identifier,
          name: child.props.name,
          type: child.props.type || 'geometry',
          zIndex: parseInt(child.props['z-index'] || child.props.zIndex || '1', 10),
          query: child.props.query,
          visible: child.props.visible !== 'false' && child.props.visible !== false,
          opacity: parseFloat(child.props.opacity || '1'),
          fillOpacity: rawFillOpacity !== undefined ? parseFloat(rawFillOpacity) : undefined,
          strokeOpacity: rawStrokeOpacity !== undefined ? parseFloat(rawStrokeOpacity) : undefined,
        };
        console.log(`[FEATURES-LAYER]   - Config created:`, config.identifier);
        featuresLayers.push(config);
      }
    });
    console.log('%c[FEATURES-LAYER] Found features layers:', 'color: orange', featuresLayers.length);
    console.log('[FEATURES-LAYER] Layer identifiers:', featuresLayers.map(l => l.identifier));
    return featuresLayers;
  }

  // Track pending queries for loading state management
  private pendingFeaturesLayerQueries: Set<string> = new Set();

  /**
   * Executes a SPARQL query for a specific features layer and creates the vector layer
   * @param layerConfig The configuration for the features layer
   */
  private executeFeaturesLayerQuery(layerConfig: FeaturesLayerConfig): void {
    console.log(`%c[FEATURES-LAYER] ========== Starting query for layer: ${layerConfig.identifier} ==========`, 'color: blue; font-weight: bold');
    console.log(`[FEATURES-LAYER] Layer config:`, JSON.stringify({
      identifier: layerConfig.identifier,
      name: layerConfig.name,
      type: layerConfig.type,
      zIndex: layerConfig.zIndex,
      visible: layerConfig.visible,
      opacity: layerConfig.opacity,
    }, null, 2));
    console.log(`[FEATURES-LAYER] Query (first 500 chars):`, layerConfig.query.substring(0, 500));
    console.log(`[FEATURES-LAYER] Full query length: ${layerConfig.query.length} characters`);

    // Track this query as pending
    this.pendingFeaturesLayerQueries.add(layerConfig.identifier);
    console.log(`[FEATURES-LAYER] Pending queries:`, Array.from(this.pendingFeaturesLayerQueries));

    const startTime = performance.now();
    console.log(`[FEATURES-LAYER] Creating SPARQL stream at ${new Date().toISOString()}`);
    
    let stream;
    try {
      stream = SparqlClient.select(layerConfig.query, { context: this.context.semanticContext });
      console.log(`[FEATURES-LAYER] Stream created successfully for ${layerConfig.identifier}`);
    } catch (error) {
      console.error(`%c[FEATURES-LAYER] ERROR creating stream for ${layerConfig.identifier}:`, 'color: red; font-weight: bold', error);
      this.markLayerQueryComplete(layerConfig.identifier);
      return;
    }

    stream.onValue((res) => {
      const endTime = performance.now();
      console.log(`%c[FEATURES-LAYER] ✓ Query COMPLETED for ${layerConfig.identifier} in ${(endTime - startTime).toFixed(2)}ms`, 'color: green; font-weight: bold');
      console.log(`[FEATURES-LAYER] Response received at ${new Date().toISOString()}`);

      if (SparqlUtil.isSelectResultEmpty(res)) {
        console.warn(`[FEATURES-LAYER] No results found for layer: ${layerConfig.identifier}`);
        this.markLayerQueryComplete(layerConfig.identifier);
        return;
      }

      const results = _.map(res.results.bindings, (v) => _.mapValues(v, (x) => x) as any);
      console.log(`[FEATURES-LAYER] Found ${results.length} features for layer: ${layerConfig.identifier}`);
      
      // Log first 2 results as sample
      if (results.length > 0) {
        console.log(`[FEATURES-LAYER] Sample results (first 2):`, results.slice(0, 2));
      }

      // Create geometries from the query results
      console.log(`[FEATURES-LAYER] Creating geometries for ${layerConfig.identifier}...`);
      const geometries = this.createGeometries(results);
      console.log(`[FEATURES-LAYER] Geometries created:`, Object.keys(geometries).map(k => `${k}: ${geometries[k].length}`));
      
      // Create a vector layer for this features layer
      console.log(`[FEATURES-LAYER] Creating vector layer for ${layerConfig.identifier}...`);
      this.createFeaturesLayerFromConfig(geometries, layerConfig);
      
      // Mark query as complete
      this.markLayerQueryComplete(layerConfig.identifier);
    });

    stream.onError((error) => {
      console.error(`%c[FEATURES-LAYER] ✗ Query ERROR for ${layerConfig.identifier}:`, 'color: red; font-weight: bold', error);
      console.error(`[FEATURES-LAYER] Error details:`, error.message || error);
      this.markLayerQueryComplete(layerConfig.identifier);
    });

    stream.onEnd(() => {
      console.log(`[FEATURES-LAYER] Stream ended for ${layerConfig.identifier}`);
    });

    console.log(`[FEATURES-LAYER] Stream listeners attached for ${layerConfig.identifier}, waiting for response...`);
  }

  /**
   * Mark a features layer query as complete and update loading state if all done
   */
  private markLayerQueryComplete(identifier: string): void {
    this.pendingFeaturesLayerQueries.delete(identifier);
    console.log(`[FEATURES-LAYER] Query complete for ${identifier}. Remaining pending:`, Array.from(this.pendingFeaturesLayerQueries));
    
    // If all queries are complete, set loading to false
    if (this.pendingFeaturesLayerQueries.size === 0) {
      console.log(`%c[FEATURES-LAYER] All features layer queries complete!`, 'color: green; font-weight: bold');
      this.setState({ isLoading: false }, () => this.markDataReady());
    }
  }

  /**
   * Creates a VectorLayer from geometries and layer configuration
   * @param geometries Object mapping geometry types to features
   * @param layerConfig The configuration for the features layer
   */
  private createFeaturesLayerFromConfig(
    geometries: { [type: string]: Feature[] },
    layerConfig: FeaturesLayerConfig
  ): void {
    // Combine all features from different geometry types
    let allFeatures: Feature[] = [];
    _.forEach(geometries, (features) => {
      allFeatures = allFeatures.concat(features);
    });

    if (allFeatures.length === 0) {
      console.warn(`No features to create layer for: ${layerConfig.identifier}`);
      return;
    }

    const layerFillOpacity = layerConfig.fillOpacity;
    const layerStrokeOpacity = layerConfig.strokeOpacity;

    const vectorLayer = this.createFeatureBundle(allFeatures, {
      zIndex: layerConfig.zIndex,
      visible: layerConfig.visible,
      opacity: layerConfig.opacity,
      overrides: { fillOpacity: layerFillOpacity, strokeOpacity: layerStrokeOpacity },
    });

    // Set metadata for controls
    vectorLayer.set('level', 'feature');
    vectorLayer.set('identifier', layerConfig.identifier);
    vectorLayer.set('name', layerConfig.name);
    vectorLayer.set('type', layerConfig.type);
    vectorLayer.set('zIndex', layerConfig.zIndex);
    // Store per-layer fill/stroke opacity (optional, may be undefined)
    if (layerFillOpacity !== undefined) {
      vectorLayer.set('fillOpacity', layerFillOpacity);
    }
    if (layerStrokeOpacity !== undefined) {
      vectorLayer.set('strokeOpacity', layerStrokeOpacity);
    }

    // Add the layer to the map and update state
    if (this.map) {
      this.map.addLayer(vectorLayer);
      
      const mapLayersClone = [...this.state.mapLayers];
      mapLayersClone.push(vectorLayer);
      
      this.setState(
        {
          mapLayers: mapLayersClone,
        },
        () => {
          this.enforceLayerStackingOrder();
          console.log(`[DEBUG] Added features layer: ${layerConfig.identifier}`);
          this.sendLayersToControls();
          this.updateVisibleFeatures();
        }
      );
    }
  }

  /**
   * Loads all features layers from template children
   * This is an alternative to using the single query prop
   */
  private loadFeaturesLayersFromTemplate(): void {
    const featuresLayers = this.getFeaturesLayersFromTemplate();
    
    if (featuresLayers.length === 0) {
      console.log('[DEBUG] No features-layer children found, will use legacy query prop');
      return;
    }

    console.log(`[DEBUG] Loading ${featuresLayers.length} features layers from template`);
    
    // Execute each layer's query independently
    featuresLayers.forEach((layerConfig) => {
      this.executeFeaturesLayerQuery(layerConfig);
    });
  }

  /**
   * Loads tiles layers from a SPARQL query
   * Returns a Promise that resolves to an array of TileLayer instances
   */
  private loadTilesLayersFromQuery(): Promise<Array<any>> {
    return new Promise((resolve, reject) => {
      if (!this.props.tilesLayersQuery) {
        resolve([]);
        return;
      }

      console.log('[DEBUG] Executing tilesLayersQuery:', this.props.tilesLayersQuery);

      const stream = SparqlClient.select(this.props.tilesLayersQuery, { context: this.context.semanticContext });

      stream.onValue((res) => {
        if (SparqlUtil.isSelectResultEmpty(res)) {
          console.warn('[DEBUG] No tiles layers found from query');
          resolve([]);
          return;
        }

        const results = res.results.bindings;
        console.log(`[DEBUG] Found ${results.length} tiles layers from query`);

        const tilesLayers = results.map((binding) => {
          const tileslayer = new TileLayer({
            source: new XYZ({ url: binding.url.value }),
          });
          tileslayer.set('level', binding.level.value);
          tileslayer.set('name', binding.name.value);
          tileslayer.set('year', binding.year ? binding.year.value : '');
          tileslayer.set('location', binding.location ? binding.location.value : '');
          tileslayer.set('author', binding.author ? binding.author.value : '');
          tileslayer.set('identifier', binding.identifier.value);
          tileslayer.set('thumbnail', binding.thumbnail ? binding.thumbnail.value : '');

          // Optional filtering metadata (all generic — supplied by the query, no domain knowledge here).
          // Spatial reference for the "filter by zoom" feature: a point (lat/lng) or a geometry (wkt).
          if (binding.lat && binding.lng) {
            const lon = parseFloat(binding.lng.value);
            const lat = parseFloat(binding.lat.value);
            if (Number.isFinite(lon) && Number.isFinite(lat)) {
              const crs = this.props.spatialCoordinateCrs || 'EPSG:4326';
              try {
                tileslayer.set('filterCoordinate', transform([lon, lat], crs, 'EPSG:3857'));
              } catch (e) {
                console.warn('[TileFilter] Could not project tile layer coordinate', e);
              }
            }
          } else if (binding.wkt) {
            try {
              tileslayer.set('filterExtent', this.readWKT(binding.wkt.value).getExtent());
            } catch (e) {
              console.warn('[TileFilter] Could not parse tile layer wkt', e);
            }
          }
          // Numeric year for the "filter by time" feature.
          const parsedYear = binding.year ? parseInt(String(binding.year.value).split('-')[0], 10) : NaN;
          tileslayer.set('filterYear', Number.isFinite(parsedYear) ? parsedYear : null);
          // Grouping key for the "snapshot" temporal mode (falls back to location, then identifier).
          tileslayer.set(
            'filterGroup',
            binding.group ? binding.group.value
              : binding.location ? binding.location.value
              : binding.identifier.value
          );
          return tileslayer;
        });

        console.log('Map ', this.props.id, ' loaded ', tilesLayers.length, ' tileslayers from query');
        resolve(tilesLayers);
      });

      stream.onError((error) => {
        console.error('[DEBUG] Error executing tilesLayersQuery:', error);
        reject(error);
      });
    });
  }

  private renderMap(node, center, markers) {
    window.setTimeout(() => {
      const geometries = this.createGeometries(markers);
      let layers = _.mapValues(geometries, this.createLayer);

      let basemapLayers = [];
      const overlayLayers = [];
      let newMapLayers = [];

      if (this.state.mapLayers.length) {
        this.state.mapLayers.forEach(function (tileslayer) {
          if (tileslayer.get('level') === 'basemap') {
            basemapLayers.push(tileslayer);
          } else if (tileslayer.get('level') === 'overlay') {
            overlayLayers.push(tileslayer);
          }
          tileslayer.set('visible', false);
        });

        if (basemapLayers.length > 0) {
          basemapLayers[0].set('visible', true);
        }


        let mapLayersClone = this.state.mapLayers;
        newMapLayers = _.values(mapLayersClone).concat(_.values(layers));
      } else {
        newMapLayers = _.values(layers);
        newMapLayers.unshift(
          new TileLayer({
            source: new OSM(),
          })
        );
      }

      this.setState(
        {
          mapLayers: newMapLayers,
        },
        () => {
          const map = new Map({
            controls: controlDefaults({
              attributionOptions: {
                collapsible: false,
              },
            }).extend([createAnnotateControl()]),
            // TODO: If we want to allow templating to disable interactions with map, we could read a prop and enable this:
            // interactions: interaction.defaults({ mouseWheelZoom: false }),
            interactions: interactionDefaults({}),

            //TODO: Extent property management
            layers: Object.values(this.state.mapLayers),
            target: node,
            view: new View({
              center: this.transformToMercator(parseFloat(center.lng), parseFloat(center.lat)),
              zoom: 3,
              extent: this.getInputExtent(),
            }),
          });
          console.log('Map ', this.props.id, ' setting layers', layers, ' and map ', map);
          this.layers = layers;
          this.map = map;

          // Enforce deterministic layering as soon as map is created.
          this.enforceLayerStackingOrder();

          if (isMapPerfEnabled()) {
            this.detachPerfMonitor = attachMapPerfMonitor(map, this.props.id || 'map');
          }

          // OLCesium (3D view) is created on the first switch to 3D, see toggle3d.

          // Set up viewport change listeners
          map.on('moveend', () => {
            if (this.debouncedUpdateVisibleFeatures) {
              this.debouncedUpdateVisibleFeatures();
            }
            // Broadcast the new viewport so the controls can update the "filter by zoom" list.
            this.sendViewportExtentToControls();
            this.captureSharedState();
          });

          // Initial update of visible features
          this.updateVisibleFeatures();
          // Broadcast the initial viewport extent to any already-registered controls.
          this.sendViewportExtentToControls();

          // Set baseMapLoaded to true immediately after map initialization
          // The map is functional once it's created, regardless of tile loading status
          console.log('[DEBUG] Map initialized, setting baseMapLoaded: true');
          this.setState({ baseMapLoaded: true });

          this.startRegistrationProcess();

          /* Layer Spy functionality */
          node.addEventListener('mousemove', (event) => {
            // Update mouse position for spyglass to follow cursor when not resizing
            if (!this.isResizingSpyglass) {
              this.mousePosition = map.getEventPixel(event);
            }
            
            // Handle spyglass resizing if active
            if (this.isResizingSpyglass) {
              // Calculate Y-axis movement
              const deltaY = event.clientY - this.spyglassResizeStartY;
              
              // Adjust radius based on Y movement (negative deltaY means moving up, which increases radius)
              // Use a scaling factor to make the adjustment more natural
              const newRadius = Math.max(30, this.spyglassResizeStartRadius - deltaY * 0.5);
              
              // Update the radius
              this.spyglassRadius = newRadius;
            }
            
            // Only the spyglass depends on the mouse position: re-render just in that mode
            if (this.state.overlayVisualization === 'spyglass' || this.isResizingSpyglass) {
              this.map.render();
            }
          });

          node.addEventListener('mouseout', () => {
            this.mousePosition = null;
            if (this.state.overlayVisualization === 'spyglass') {
              this.map.render();
            }
          });
          
          // Add event listener for right-click or ctrl+click to start resizing spyglass
          node.addEventListener('mousedown', (event) => {
            // Only handle if we're in spyglass mode
            if (this.state.overlayVisualization !== 'spyglass') {
              return;
            }
            
            // Check if it's a right-click (button 2) or ctrl+click
            if (event.button === 2 || (event.button === 0 && event.ctrlKey)) {
              event.preventDefault(); // Prevent context menu
              
              // Start resizing
              this.isResizingSpyglass = true;
              this.spyglassResizeStartY = event.clientY;
              this.spyglassResizeStartRadius = this.spyglassRadius;
              
              // Change cursor to indicate resizing
              node.style.cursor = 'ns-resize';
            }
          });
          
          // Add event listener to stop resizing on mouse up
          document.addEventListener('mouseup', () => {
            if (this.isResizingSpyglass) {
              this.isResizingSpyglass = false;
              
              // Reset cursor
              if (this.state.overlayVisualization === 'spyglass') {
                node.style.cursor = 'move';
              }
            }
          });
          
          // Prevent context menu when in spyglass mode
          node.addEventListener('contextmenu', (event) => {
            if (this.state.overlayVisualization === 'spyglass') {
              event.preventDefault();
            }
          });

          // Check if we have features-layer children; if so, use them
          // Otherwise, fall back to legacy query prop
          const featuresLayers = this.getFeaturesLayersFromTemplate();
          if (featuresLayers.length > 0) {
            console.log('%c[DEBUG] Using features-layer children instead of query prop', 'color: purple; font-weight: bold');
            console.log(`[DEBUG] Found ${featuresLayers.length} features-layer children`);
            // Don't set isLoading: false here - markLayerQueryComplete() will handle it
            // when all pending queries are complete
            this.loadFeaturesLayersFromTemplate();
          } else {
            console.log('[DEBUG] No features-layer children found, using legacy query prop');
            // asynch execute query and add markers (legacy behavior)
            this.addMarkersFromQuery(this.props, this.context);
            if (!this.props.query) {
              this.markDataReady();
            }
          }

          this.initializeMarkerPopup(map);
          //map.getView().fit(props.mapOptions.extent);

          window.addEventListener('resize', this.onWindowResize);

          /*
          this.map.on('moveend', () => {
            // Pass the bounding box as data in the event called when bounding box is changed
            const coordinates = this.map.getView().calculateExtent(this.map.getSize());
            this.BoundingBoxChanged({
              southWestLat: {
                value: String(coordinates[0]),
              },
              southWestLon: {
                value: String(coordinates[1]),
              },
              northEstLat: {
                value: String(coordinates[2]),
              },
              northEstLon: {
                value: String(coordinates[3]),
              },
            });
          });
          */

          const zoom = this.props.fixZoomLevel ? this.props.fixZoomLevel : 12;
          const view = this.map.getView();

          if (this.props.fixCenter) {
            view.setCenter(this.props.fixCenter);
          }
          view.setZoom(zoom);

          // this.map.addInteraction(this.modify);
          this.map.updateSize();
          this.onMapReady();
        }
      );
    }, 1000);
  }

  private queryExecutionCount = 0;

  public BoundingBoxChanged(boundingBox: Dictionary<QueryConstantParameter>) {
    trigger({ eventType: SemanticMapBoundingBoxChanged, source: this.props.id, data: boundingBox });
  }

  addMarkersFromQuery = (props: SemanticMapAdvancedProps, context: ComponentContext) => {
    const { query } = props;

    if (!query) return;

    console.log(`[DEBUG] SemanticMapAdvanced Executing Query: ${query}`);
    console.log(`[DEBUG] Query Fired - Timestamp: ${Date.now()}`);

    // Track multiple calls
    if (!this.queryExecutionCount) {
      this.queryExecutionCount = 0;
    }
    this.queryExecutionCount++;
    this.featuresBySubject = {};
    this.featureCache = {};

    const startTime = performance.now();
    const stream = SparqlClient.select(query, { context: context.semanticContext });

    stream.onValue((res) => {
      const endTime = performance.now();
      console.log(`[DEBUG] Query execution time: ${endTime - startTime}ms`);
      console.log(`Response: ${res}`);

      const result = _.map(res.results.bindings, (v) => _.mapValues(v, (x) => x) as any);

      if (SparqlUtil.isSelectResultEmpty(res)) {
        console.warn(`[DEBUG] No results found.`);
        this.setState({
          noResults: true,
          errorMessage: maybe.Nothing<string>(),
          isLoading: false,
        });
        this.markDataReady();
      } else {
        console.log(`[DEBUG] Processing ${result.length} features`);
        this.setState({
          noResults: false,
          errorMessage: maybe.Nothing<string>(),
          isLoading: false,
        });

        // Process features in batches for better performance with large datasets
        const processFeaturesInBatches = async (data) => {
          const geometries = this.createGeometries(data);
          await this.updateLayers(geometries);
          console.log(`[DEBUG] Layers updated.`);
          this.sendLayersToControls();

          // Update visible features after adding new data
          this.updateVisibleFeatures();
          this.markDataReady();
        };

        processFeaturesInBatches(result);
      }

      if (this.props.id) {
        trigger({ eventType: BuiltInEvents.ComponentLoaded, source: this.props.id, data: { results: result } });
      }
    });

    stream.onError((error) => {
      console.error(`[DEBUG] Query Error: `, error);
      this.setState({
        errorMessage: maybe.Just(error),
        isLoading: false,
      });
      this.markDataReady();
    });

    if (this.props.id) {
      trigger({
        eventType: BuiltInEvents.ComponentLoading,
        source: this.props.id,
        data: stream,
      });
    }
  };

  public combineExtentsFromLayers(layers) {
    var extent = createEmpty();
    layers.forEach(function (layer) {
      extend(extent, layer.getSource().getExtent());
    });
    return extent;
  }

  private isEmptyObject(obj: any): boolean {
    return typeof obj === 'object' && obj !== null && Object.keys(obj).length === 0;
  }

  private updateLayers = (geometries: { [type: string]: Feature[] }): Promise<void> => {
    return new Promise<void>((resolve, reject) => {
      const currentExtent = this.map.getView().calculateExtent();

      console.log('Map', this.map, 'Updating Layers with geometries: ', geometries);

      const mapLayersClone = this.state.mapLayers;

      _.forEach(geometries, (features, type) => {
        let layer = this.getVectorLayerByType(type);
        if (layer) {
          let source = layer.getSource();
          if (source instanceof Cluster) {
            source = source.getSource();
          }
          source.refresh();
        } else {
          layer = this.createLayer(features, type);
          layer.set('type', type);
          mapLayersClone.unshift(layer);
          this.map.addLayer(layer);
        }
      });

      let newMapLayers = Object.values(mapLayersClone);
      console.log(this.props.id, 'setting new map layers: ', newMapLayers);
      this.setState(
        {
          mapLayers: newMapLayers,
        },
        () => {
          this.enforceLayerStackingOrder();
          let vectorLayers = this.getVectorLayersFromMap();
          let combinedExtents = this.combineExtentsFromLayers(vectorLayers);
          console.log('Calculated extents for fitting: ', combinedExtents);

          if (isEmpty(combinedExtents) ||
              !combinedExtents.every(isFinite) ||
              combinedExtents[0] >= combinedExtents[2] ||
              combinedExtents[1] >= combinedExtents[3]) {
            console.warn('SemanticMapAdvanced: Attempted to fit map to an invalid or empty extent. Extent was:', combinedExtents, '. Skipping fit(). The map will use its current or default view.');
            // Optionally, fit to a default extent or the current view's extent if it's valid
            // For example:
            // if (this.props.mapOptions && this.props.mapOptions.extent && !isEmpty(this.props.mapOptions.extent) && this.props.mapOptions.extent.every(isFinite)) {
            //   try {
            //    this.map.getView().fit(this.props.mapOptions.extent, { padding: [100, 100, 100, 100], duration: 0, constrainResolution: false });
            //   } catch (e) {
            //     console.warn('SemanticMapAdvanced: Fallback fit to props.mapOptions.extent also failed.', e);
            //   }
            // } else if (this.map.getView().calculateExtent && !isEmpty(this.map.getView().calculateExtent())) {
            //    try {
            //      this.map.getView().fit(this.map.getView().calculateExtent(), { padding: [100,100,100,100], duration: 0, constrainResolution: false});
            //    } catch (e) {
            //      console.warn('SemanticMapAdvanced: Fallback fit to current view extent also failed.', e);
            //    }
            // }
          } else if (this.pendingShared && this.pendingShared.view && !this.dataReady) {
            // a stored view is applied when the data is ready, do not fit first
            this.defaultExtent = combinedExtents;
          } else {
            console.log('SemanticMapAdvanced: Fitting map to valid extent:', combinedExtents);
            this.defaultExtent = combinedExtents;
            try {
              this.map.getView().fit(combinedExtents, { padding: [100, 100, 100, 100] });
            } catch (e) {
              console.error('SemanticMapAdvanced: Error during map.getView().fit even after extent checks. Extent:', combinedExtents, 'Error:', e);
            }
          }
          resolve(); // Resolve the promise once the state is set and the map view is updated
        }
      );
    });
  };

  private getAllVectorLayers() {
    return this.state.mapLayers.filter((layer) => isFeatureLayer(layer));
  }

  private calculateExtent() {
    const viewExtent = createEmpty();
    _.forEach(this.layers, (layer) => {
      let source = layer.getSource();
      console.log(source);
      if (source instanceof Cluster) {
        source = source.getSource();
      }
      extend(viewExtent, source.getExtent());
    });

    return viewExtent;
  }

  private createMap = () => {
    this.renderMap(
      findDOMNode(this.refs[MAP_REF]),
      {
        lng: parseFloat('0'),
        lat: parseFloat('0'),
      },
      []
    );
  };

  private getMarkerFromMapAsElements = () => {
    if (!_.isUndefined(this.layers)) {
      _.forEach(this.layers, (layer) => {
        const elementDiv = this.refs['ref-map-widget-elements'];
        let source = layer.getSource();
        if (source instanceof Cluster) {
          source = source.getSource();
        }
        const features = source.getFeaturesInExtent(source.getExtent());
        const d = findDOMNode(elementDiv);
        const template = this.state.tupleTemplate;

        _.forEach(features, (f) => {
          const html = SemanticMapAdvanced.createPopupContent(f.getProperties(), template);
          const doc = new DOMParser().parseFromString(html, 'text/html');
          d.appendChild(doc.body.firstChild);
        });
      });
    }
  };

  private compileTemplatesInConfig = (config: SemanticMapAdvancedConfig): void => {
    const defaultTemplate = `
        <semantic-link class="map-resource-link" data-uri="{{link.value}}">
        </semantic-link>
        <p>{{description.value}}</p>
    `;

    const template = maybe
      .fromNullable(this.handleDeprecatedLayout(config))
      .chain((tupleTemplate) => maybe.fromNullable(tupleTemplate))
      .getOrElse(defaultTemplate);

    this.appliedTemplateScope
      .compile(template)
      .then((tupleTemplate) => {
        this.setState({
          tupleTemplate: maybe.Just(tupleTemplate),
          errorMessage: maybe.Nothing<string>(),
        });
      })
      .catch((error) => {
        this.setState({ errorMessage: maybe.Just(error) });
      });
  };

  private handleDeprecatedLayout(props: SemanticMapAdvancedConfig): string {
    if (_.has(props, 'layout')) {
      console.warn('layout property in semantic-map is deprecated, please use flat properties instead');
      return props['layout']['tupleTemplate'];
    } else {
      return props.tupleTemplate;
    }
  }

  /** FORM MODE **/
  // This function sends selected feature
  private triggerSendSelectedFeature() {
    let targets = this.props.featureSelectionTargets;
    let feature = this.state.selectedFeature;
    console.log('Sending feature to', targets);

    // Always send the event, even if feature is null
    // This ensures the controls component is notified when no feature is selected
    if (targets && targets.length > 0) {
      trigger({
        eventType: SemanticMapSendSelectedFeature,
        data: feature, // This can be null
        source: this.props.id,
        targets: targets,
      });
    }
  }

  /*** SINGLE FEATURE COLORING */
  private setFeatureColor = (event: Event<any>) => {
    const newColor: string = event.data;
    this.setState(
      {
        featureColor: newColor,
      },
      () => {
        //this.updateVectorLayersStyle();
      }
    );
  };

  private updateFeatureColor = (event: Event<any>) => {
    /**
     *
     *
     * The event data is structured as follows:
     * {
     *    "features": [
     *      {
     *        "subject":"SS_BLDG_052",
     *         "color":"rgba(143, 29, 33, .4)"
     *       }, ...
     *    ]
     * }
     *
     */
    // Recolor the given features wherever they are. Colors are rendering attributes of the
    // features, so the change is a single buffer rebuild per affected layer.
    const touched = new Set<FeatureLayerBundle>();
    event.data['features'].forEach((entry) => {
      this.getFeaturesOfSubject(entry.subject).forEach((feature: Feature<Geometry>) => {
        const bundle = this.featureBundles.find((b) => b.source.hasFeature(feature));
        if (!bundle) return;
        // The event color is used as-is (no opacity boost), as before.
        let c: number[];
        try {
          c = asColorArray(entry.color);
        } catch (e) {
          console.warn('Invalid feature color', entry.color);
          return;
        }
        setFeatureColor(feature, c);
        touched.add(bundle);
      });
    });
    touched.forEach((bundle) => {
      bundle.source.changed();
      if (bundle.points) {
        bundle.points.changed();
      }
    });
  };

  /* This function was used only in Single feature coloring */
  // private updateVectorLayersStyle() {
  //   let vectorLayers = this.getVectorLayersFromMap();
  //   vectorLayers.forEach((vectorLayer) => {
  //     vectorLayer
  //       .getSource()
  //       .getFeatures()
  //       .forEach((feature) => {
  //         feature.setStyle();
  //       });
  //   });
  // }

  /** GETTERS */
  private getInputCrs() {
    return this.props.mapOptions === undefined || this.props.mapOptions.crs === undefined
      ? 'EPSG:3857'
      : this.props.mapOptions.crs;
  }

  private getInputExtent() {
    if (this.props.mapOptions === undefined || this.props.mapOptions.extent === undefined) {
      // no constraint: an empty extent ([Infinity, Infinity, -Infinity, -Infinity]) makes the
      // OpenLayers 10 view unable to render
      return undefined;
    } else {
      this.props.mapOptions.extent;
    }
  }

  private GetExtent() {
    return this.props.mapOptions.extent;
  }

  private getIndexBySubject(subject: string, features: any) {
    let i = 0;
    for (const feature of features) {
      if (feature.values_.subject.value == subject) {
        return i;
      }
      i++;
    }
    return -1;
  }

  private getVectorLayerByType(type: string) {
    let foundVectorLayer;
    _.forEach(this.getAllVectorLayers(), (vectorLayer) => {
      if (vectorLayer.get('type') === type) {
        foundVectorLayer = vectorLayer;
      }
    });
    return foundVectorLayer;
  }

  private getMapLayerByIdentifier(identifier) {
    let result;
    this.map
      .getLayers()
      .getArray()
      .forEach(function (mapLayer) {
        if (mapLayer.get('identifier') === identifier) {
          result = mapLayer;
        }
      });
    return result;
  }

  private getVectorLayersFromMap(): any[] {
    if (!this.map) {
      return [];
    }
    return this.map
      .getLayers()
      .getArray()
      .filter((layer) => isFeatureLayer(layer));
  }

  /** Vector source holding the original features of a features layer (unwraps clusters). */
  private getFeatureSource(layer: any): VectorSource | null {
    let source = layer.getSource ? layer.getSource() : null;
    if (source instanceof Cluster) {
      source = source.getSource();
    }
    return source instanceof VectorSource ? source : null;
  }

  // Performance optimization methods
  private updateVisibleFeatures() {
    if (!this.map) return;

    try {
      // Current viewport extent with a buffer
      const extent = this.map.getView().calculateExtent(this.map.getSize());
      const bufferedExtent = buffer(extent, getWidth(extent) * 0.3);

      // Compute and send visible taxonomy groups to controls
      this.computeAndSendVisibleGroups(bufferedExtent);
    } catch (error) {
      console.error('Error updating visible features:', error);
    }
  }

  /**
   * Computes which taxonomy groups are visible in the current viewport
   * and sends them to registered controls via the SemanticMapSendVisibleGroups event.
   * This allows the legend in controls to show only groups with features
   * currently visible on the map.
   */
  private computeAndSendVisibleGroups(extent: Extent) {
    if (!this.map || !this.state.featuresColorTaxonomy || this.state.registeredControls.length === 0) return;

    const taxonomy = this.state.featuresColorTaxonomy;
    if (!taxonomy || taxonomy === '' || taxonomy === 'default') return;

    const yearFilter = this.getYearFilter();
    const visibleGroups: Set<string> = new Set();

    this.getVectorLayersFromMap().forEach((vectorLayer) => {
      const source = this.getFeatureSource(vectorLayer);
      if (!source) return;
      // Spatial index lookup; visibility comes from the precomputed filter values, no styles involved.
      source.forEachFeatureInExtent(extent, (feature: Feature<Geometry>) => {
        const taxonomyValue = feature.get(taxonomy);
        if (taxonomyValue && taxonomyValue.value && isShownByGroup(feature) && isShownByYear(feature, yearFilter)) {
          visibleGroups.add(taxonomyValue.value);
        }
      });
    });

    const groups = Array.from(visibleGroups);
    const key = taxonomy + '\u0001' + groups.slice().sort().join('\u0001');
    if (key === this.lastVisibleGroupsKey) return;
    this.lastVisibleGroupsKey = key;

    // Send to controls
    trigger({
      eventType: SemanticMapSendVisibleGroups,
      source: this.props.id,
      data: groups,
      targets: this.state.registeredControls,
    });
  }

  /*** APP STATE */

  protected getSupportedSharedStateVars() {
    return SHARED_STATE_VARS;
  }

  protected isAutoSyncEnabled() {
    // the shared state is pushed explicitly, after user actions (captureSharedState)
    return false;
  }

  protected getInitialSharedState(): ComponentState {
    // the view is known only after the data has been fitted
    return {};
  }

  protected handleSharedStateSync(state: ComponentState, options: SharedStateSyncOptions) {
    const received: ComponentState = {};
    this.getSharedStateVars().forEach((name) => {
      if (state[name] !== undefined) {
        received[name] = state[name];
      } else if (options.mode === 'replace') {
        // back to the default: null is the "default" marker for every variable
        received[name] = null;
      }
    });
    this.pendingShared = { ...(this.pendingShared || {}), ...received };
    this.pendingTransition = options.transition;
    if (this.dataReady) {
      this.scheduleApplySharedState();
    }
  }

  /** Called when the map has been created. */
  private onMapReady() {
    this.mapReady = true;
    const pending = this.pendingShared;
    if (pending && pending.basemap) {
      this.applyBasemapState(pending.basemap);
    }
    if (this.dataLoadedBeforeMap) {
      this.markDataReady();
    }
  }

  /**
   * Called once the data has been loaded and fitted: applies the stored state, if any, and
   * tells the controls, which then apply their own stored state.
   */
  private markDataReady() {
    if (this.dataReady) {
      return;
    }
    if (!this.mapReady) {
      this.dataLoadedBeforeMap = true;
      return;
    }
    this.dataReady = true;
    this.sendDataReady(this.state.registeredControls);
    if (this.props.start3d) {
      this.setEnabled3d(true);
    }
    if (this.pendingShared) {
      this.scheduleApplySharedState();
    } else {
      this.setSharedStateBaseline(this.getSharedSnapshot());
    }
  }

  private sendDataReady(targets: string[]) {
    if (targets && targets.length > 0) {
      trigger({ eventType: SemanticMapDataReady, source: this.props.id, targets, data: this.props.id });
    }
  }

  /**
   * Applies the pending state after the current event: the controls apply their part of a
   * state synchronously, and their updates (year, styling) must reach the map first.
   */
  private scheduleApplySharedState() {
    window.clearTimeout(this.applySharedTimer);
    this.applySharedTimer = window.setTimeout(() => this.applyPendingSharedState(), 0);
  }

  private applyPendingSharedState() {
    const state = this.pendingShared;
    const transition = this.pendingTransition;
    this.pendingShared = null;
    this.pendingTransition = undefined;
    if (!state || !this.map) {
      return;
    }
    this.restoringShared = true;
    if (state.basemap !== undefined) {
      this.applyBasemapState(state.basemap);
    }
    if (state.mode3d !== undefined) {
      this.setEnabled3d(Boolean(state.mode3d && state.mode3d.enabled));
    }
    const finish = () => {
      if (state.selected !== undefined) {
        this.applySelectionState(state.selected);
      }
      this.restoringShared = false;
      this.setSharedStateBaseline(this.getSharedSnapshot());
    };
    if (state.view !== undefined) {
      this.applyViewState(state.view, transition, finish);
    } else {
      finish();
    }
  }

  private applyBasemapState(identifier: string | null) {
    const basemaps = this.getBasemapLayers();
    const target = identifier
      ? basemaps.find((layer) => layer.get('identifier') === identifier)
      : basemaps[0];
    const current = this.getCurrentBasemap();
    if (target && target !== current) {
      this.selectBasemap(target.get('identifier'));
    }
  }

  /**
   * Moves the view, animated when a transition is requested. `null` goes back to the extent of
   * the data.
   */
  private applyViewState(sharedView: SharedView | null, transition: StateTransition | undefined, done: () => void) {
    const view = this.map.getView();
    const duration = transition && transition.animate ? transition.duration || DEFAULT_TRANSITION_DURATION : 0;
    view.cancelAnimations();
    if (!sharedView) {
      if (this.defaultExtent) {
        view.fit(this.defaultExtent, { padding: [100, 100, 100, 100], duration, callback: () => done() });
        if (!duration) {
          done();
        }
      } else {
        done();
      }
      return;
    }
    if (!isValidSharedView(sharedView)) {
      console.warn(`semantic-map-advanced "${this.props.id}": ignoring an invalid shared view`, sharedView);
      done();
      return;
    }
    const target = {
      center: sharedView.center,
      zoom: sharedView.zoom,
      rotation: sharedView.rotation || 0,
    };
    if (duration) {
      view.animate({ ...target, duration }, () => done());
    } else {
      view.setCenter(target.center);
      view.setZoom(target.zoom);
      view.setRotation(target.rotation);
      done();
    }
  }

  /**
   * Selects the feature of a subject IRI without zooming; prefers a geometry shown in the
   * current year, since a subject can have one geometry per epoch.
   */
  private applySelectionState(subjectIri: string | null) {
    if (!subjectIri) {
      this.clearSelection();
      return;
    }
    const current = this.state.selectedFeature;
    if (current && current.get('subject') && current.get('subject').value === subjectIri) {
      return;
    }
    const features = this.getFeaturesOfSubject(subjectIri);
    const feature = features.find((f) => this.isFeatureShown(f as Feature<Geometry>)) || features[0];
    if (feature) {
      this.selectFeature(feature, { zoom: false });
    }
  }

  /** Current value of the shared state variables. */
  private getSharedSnapshot(): ComponentState {
    const view = this.map.getView();
    const center = view.getCenter() || [0, 0];
    const basemap = this.getCurrentBasemap();
    const selected = this.state.selectedFeature;
    return {
      view: {
        center: [Math.round(center[0] * 10) / 10, Math.round(center[1] * 10) / 10],
        zoom: Math.round(view.getZoom() * 100) / 100,
        rotation: Math.round(view.getRotation() * 1000) / 1000,
      },
      basemap: basemap ? basemap.get('identifier') : null,
      selected: selected && selected.get('subject') ? selected.get('subject').value : null,
      mode3d: { enabled: this.is3dEnabled },
    };
  }

  /**
   * Sends the shared state variables that changed. Called after user actions; ignored while the
   * data loads and while a received state is applied.
   */
  private captureSharedState() {
    if (!this.sharedStateManager || !this.dataReady || this.restoringShared || !this.map) {
      return;
    }
    this.updateSharedState(this.getSharedSnapshot());
  }

  /*** VISUALIZATIONS  */

  /**
   * Initialize OLCesium for 3D view
   * This must be called lazily AFTER the map is created to ensure window.Cesium is set first
   */
  private olCesiumInit: Promise<void> | null = null;

  /** Creates OLCesium once; resolves when the 3D scene can be enabled (tilesets keep loading). */
  private ensureOlCesium(): Promise<void> {
    if (!this.olCesiumInit) {
      this.olCesiumInit = this.initOlCesium();
    }
    return this.olCesiumInit;
  }

  private async initOlCesium(): Promise<void> {
    try {
      // Set up Cesium globals FIRST, before importing OLCesium
      const Cesium = await import('cesium');
      this.cesiumLib = Cesium;
      (window as any).Cesium = Cesium;
      (window as any).CESIUM_BASE_URL = '/assets/no_auth/';

      // NOTE: We do NOT set Cesium.Ion.defaultAccessToken here.
      // All Cesium Ion API calls go through the platform proxy (/proxy/cesium)
      // which appends the access token server-side. See proxy.prop.

      // Enable ModelExperimental globally — required for CustomShader to work
      // with 3DTiles 1.0 content (b3dm). The per-tileset flag alone may not be
      // sufficient because the content loader checks the global flag.
      if (Cesium.ExperimentalFeatures) {
        Cesium.ExperimentalFeatures.enableModelExperimental = true;
      }

      // NOW import OLCesium (after Cesium is on window)
      const [{ default: OLCesium }, { default: RasterSynchronizer }, { default: OverlaySynchronizer }] =
        await Promise.all([
          import('olcs/OLCesium.js'),
          import('olcs/RasterSynchronizer.js'),
          import('olcs/OverlaySynchronizer.js'),
        ]);

      // Create the OLCesium instance.
      // olcs >= 2.2x already multiplies its resolution scale by window.devicePixelRatio.
      // No VectorSynchronizer: it would mirror every 2D feature into Cesium primitives (and redo it
      // on every feature change) even while the 2D map is shown; the 3D view shows the tilesets.
      this.ol3d = new OLCesium({
        map: this.map,
        createSynchronizers: (map, scene) => [
          new RasterSynchronizer(map, scene),
          new OverlaySynchronizer(map, scene) as any,
        ],
      });
      console.log('OLCesium initialized successfully');

      // Configure scene for better 3D visualization
      const scene = this.ol3d.getCesiumScene();
      
      // Enable lighting on the globe (shades polygon faces based on light direction)
      // This gives darker/lighter faces without cast shadows
      scene.globe.enableLighting = true;
      scene.shadows = false;
      
      // Prefer MSAA when available
      if (scene.msaaSupported) {
        scene.msaaSamples = 4;
      }

      // Keep dynamic lighting, but disable shadow rendering
      scene.shadowMap.enabled = false;

      // Keep FXAA optional; avoid forcing it when MSAA is active
      if (scene.postProcessStages && scene.postProcessStages.fxaa) {
        scene.postProcessStages.fxaa.enabled = !(scene.msaaSupported && scene.msaaSamples > 1);
      }

      // Apply initial user-controlled sun light values
      this.applySunLighting(this.sunHeightDeg, this.sunDirectionDeg);
      
      console.log('Cesium scene configured with lighting');

      // Timeline-driven tilesets (<tileset-3d-source> children): read now, but nothing is fetched
      // until the camera reaches them — see updateTileset3dScope.
      this.initTileset3dSources(scene);

      // Load 3D Tilesets in the background: the scene can be shown meanwhile.
      (async () => {
        // Load 3D Tilesets from Cesium Ion (cesium-asset-ids prop)
        await this.load3DTileset(Cesium);
        // Load 3D Tilesets from direct URLs (cesium-asset-urls prop)
        await this.loadUrlTilesets(Cesium);
      })().catch((err) => console.error('Failed to load 3D tilesets:', err));
    } catch (err) {
      console.error('Failed to initialize OLCesium:', err);
    }
  }

  /**
   * Parse the cesiumAssetUrls prop into an array of URL strings.
   * Returns an empty array if the prop is not set or empty.
   */
  private parseCesiumAssetUrls(): string[] {
    if (!this.props.cesiumAssetUrls) return [];
    return String(this.props.cesiumAssetUrls)
      .split(',')
      .map(s => s.trim())
      .filter(s => s.length > 0);
  }

  /**
   * Parse the cesiumAssetIds prop into an array of numeric IDs.
   * Returns an empty array if the prop is not set or invalid.
   */
  private parseCesiumAssetIds(): number[] {
    if (!this.props.cesiumAssetIds) return [];
    return String(this.props.cesiumAssetIds)
      .split(',')
      .map(s => parseInt(s.trim(), 10))
      .filter(n => !Number.isNaN(n));
  }

  /**
   * Load 3D Tilesets from Cesium Ion via the platform proxy.
   * Iterates over every asset ID specified in the `cesium-asset-ids` prop.
   * Each asset is resolved through /proxy/cesium (server-side token injection),
   * then loaded as a Cesium3DTileset with a per-session access token.
   */
  private async load3DTileset(Cesium: any): Promise<void> {
    const assetIds = this.parseCesiumAssetIds();
    if (assetIds.length === 0) {
      console.log('[Cesium] No cesium-asset-ids specified — skipping 3D tileset loading');
      return;
    }

    const scene = this.ol3d.getCesiumScene();

    for (const assetId of assetIds) {
      try {
        // Resolve the asset endpoint through the platform proxy.
        // The proxy appends `?access_token=<token>` server-side.
        const endpointUrl = `${CESIUM_ION_PROXY_PATH}/v1/assets/${assetId}/endpoint`;
        console.log(`[Cesium] Resolving asset ${assetId} via proxy: ${endpointUrl}`);
        const response = await fetch(endpointUrl);
        if (!response.ok) {
          throw new Error(`Proxy returned ${response.status} for asset ${assetId}`);
        }
        const endpointData = await response.json();
        // endpointData: { type, url, accessToken, attributions[] }

        // Build a Cesium.Resource that carries the per-session Bearer token
        // returned by the Ion endpoint (NOT the main API key).
        const resource = new Cesium.Resource({
          url: endpointData.url,
          headers: { Authorization: `Bearer ${endpointData.accessToken}` },
        });

        // Cesium 1.90-compatible: use the constructor, NOT Cesium3DTileset.fromUrl
        const tileset = new Cesium.Cesium3DTileset({
          url: resource,
          enableModelExperimental: true,
        });

        scene.primitives.add(tileset);
        await tileset.readyPromise;

        // Disable cast/receive shadows
        tileset.shadows = Cesium.ShadowMode.DISABLED;

        // Custom shader for IFC-converted tilesets that lack vertex normals
        const shader = this.getTilesetShader(Cesium);
        if (shader) {
          tileset.customShader = shader;
        }

        // Apply sun lighting immediately
        this.applySunLighting(this.sunHeightDeg, this.sunDirectionDeg);

        console.log(`[Cesium] 3D Tileset loaded successfully from Ion asset ${assetId} via proxy`);
      } catch (err) {
        console.error(`[Cesium] Failed to load 3D Tileset for asset ${assetId}:`, err);
      }
    }
  }

  /**
   * Loads `cesium-asset-urls`: direct tileset.json URLs, always shown. Manifests are not expanded
   * here any more — they carry time and grouping this attribute cannot describe — and are skipped
   * with a pointer to `<tileset-3d-source>`.
   */
  private async loadUrlTilesets(Cesium: any): Promise<void> {
    const urls = this.parseCesiumAssetUrls();
    const generation = this.tilesetGeneration;
    for (const url of urls) {
      try {
        const response = await fetch(url);
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
        const json = await response.json();
        if (!json || !json.asset) {
          console.warn(
            `[Cesium] ${url} is not a tileset.json. cesium-asset-urls no longer expands manifests; ` +
              'declare a <tileset-3d-source> for it.'
          );
          continue;
        }
        const tileset = await this.addTileset(Cesium, url, true, 0, generation);
        if (tileset) {
          this.cesiumUrlTilesets.push(tileset);
        }
      } catch (err) {
        console.error(`[Cesium] Failed to load tileset ${url}:`, err);
      }
    }
  }

  /**
   * Adds one tileset to the scene and resolves once it is ready — or with null if it failed, or the
   * component went away meanwhile. A failed tileset is removed again: left in the scene it would
   * stay there, dead, for the life of the view.
   */
  private async addTileset(
    Cesium: any,
    url: string,
    show: boolean,
    heightOffset: number,
    generation: number,
    onCreated?: (tileset: any) => void,
    preloadWhenHidden = true,
    modelColor?: string
  ): Promise<any> {
    const scene = this.ol3d.getCesiumScene();
    const tileset = new Cesium.Cesium3DTileset({
      url,
      show,
      enableModelExperimental: true,
      // A hidden tileset otherwise loads nothing, and would pop in late the first time the
      // timeline asks for it — visible as holes during autoplay.
      preloadWhenHidden,
    });
    scene.primitives.add(tileset);
    if (onCreated) {
      onCreated(tileset);
    }
    try {
      await tileset.readyPromise;
    } catch (err) {
      if (generation === this.tilesetGeneration && !tileset.isDestroyed()) {
        scene.primitives.remove(tileset);
      }
      console.error(`[Cesium] Failed to load tileset ${url}:`, err);
      return null;
    }
    if (generation !== this.tilesetGeneration || tileset.isDestroyed()) {
      return null;
    }
    tileset.shadows = Cesium.ShadowMode.DISABLED;
    const shader = this.getTilesetShader(Cesium, modelColor);
    if (shader) {
      tileset.customShader = shader;
    }
    if (heightOffset) {
      // modelMatrix multiplies the root transform from the left, i.e. it acts in ECEF: translate
      // along the geodetic normal at the tileset's centre. boundingSphere only exists once ready.
      const up = Cesium.Ellipsoid.WGS84.geodeticSurfaceNormal(tileset.boundingSphere.center, new Cesium.Cartesian3());
      tileset.modelMatrix = Cesium.Matrix4.fromTranslation(Cesium.Cartesian3.multiplyByScalar(up, heightOffset, up));
    }
    return tileset;
  }

  /**
   * Flat-shades IFC-converted geometry that has no vertex normals. With `modelColor` (a CSS colour)
   * the models' own colours are replaced by it before shading.
   */
  private getTilesetShader(Cesium: any, modelColor?: string): any {
    const key = modelColor || '';
    if (!this.tilesetShaders[key] && Cesium.CustomShader && Cesium.LightingModel) {
      const color = modelColor ? Cesium.Color.fromCssColorString(modelColor) : undefined;
      if (modelColor && !color) {
        console.warn(`[Cesium] Ignoring invalid model-color "${modelColor}"`);
      }
      const base = color ? `material.diffuse = vec3(${color.red}, ${color.green}, ${color.blue});` : '';
      this.tilesetShaders[key] = new Cesium.CustomShader({
        mode: Cesium.CustomShaderMode ? Cesium.CustomShaderMode.MODIFY_MATERIAL : undefined,
        lightingModel: Cesium.LightingModel.UNLIT,
        fragmentShaderText: `
          void fragmentMain(FragmentInput fsInput, inout czm_modelMaterial material)
          {
            vec3 dpdx = dFdx(fsInput.attributes.positionEC);
            vec3 dpdy = dFdy(fsInput.attributes.positionEC);
            vec3 n = normalize(cross(dpdx, dpdy));
            float ndotl = max(dot(n, czm_lightDirectionEC), 0.0);
            float lit = 0.15 + 0.85 * ndotl;
            ${base}
            material.diffuse *= lit;
          }
        `,
      });
    }
    return this.tilesetShaders[key];
  }

  /**
   * Reads the `<tileset-3d-source>` children when the 3D view is created. Nothing is fetched here:
   * each source is prepared the first time the view reaches its `min-zoom`, and each of its
   * manifests loads once its extent comes into view (updateTileset3dScope), re-evaluated whenever
   * the 3D camera stops moving.
   */
  private initTileset3dSources(scene: any): void {
    React.Children.forEach(this.props.children, (child) => {
      if (!isTileset3dSource(child)) {
        return;
      }
      try {
        this.tileset3dRuntimes.push({
          source: extractTileset3dSource(child),
          status: 'idle',
          model: { items: [], intervalsByGroup: {}, unmatchedByIdentifier: {} },
          manifests: [],
          inZoom: false,
          tilesets: {},
          placeholders: {},
          shownItems: {},
          queued: {},
          offsets: {},
          colorValues: {},
        });
      } catch (err) {
        console.error('[Cesium] ' + (err && err.message ? err.message : err));
      }
    });
    if (this.tileset3dRuntimes.length && scene.camera && scene.camera.moveEnd) {
      this.detachTilesetScopeListener = scene.camera.moveEnd.addEventListener(this.scheduleTileset3dScope);
    }
    const Cesium = this.cesiumLib;
    if (this.tileset3dRuntimes.some((runtime) => runtime.source.featureField)) {
      this.tileset3dClickHandler = new Cesium.ScreenSpaceEventHandler(scene.canvas);
      this.tileset3dClickHandler.setInputAction(
        (click) => this.onTileset3dClick(scene, click.position),
        Cesium.ScreenSpaceEventType.LEFT_CLICK
      );
    }
  }

  /**
   * A click in the 3D view: a model of a source with `feature-field` selects the map feature of its
   * group and opens its popup, as a click on that feature does in 2D; anywhere else clears it.
   */
  private onTileset3dClick(scene: any, position: any): void {
    this.markerPopup.hide();
    this.markerPopup.setOffset([0, 0]);
    const picked = scene.pick(position);
    // Both Cesium3DTileFeature and content without a batch table expose the tileset as `primitive`.
    const tileset = picked && picked.primitive;
    let feature: Feature | null = null;
    this.tileset3dRuntimes.forEach((runtime) => {
      if (feature || !tileset || !runtime.source.featureField) {
        return;
      }
      const itemId = Object.keys(runtime.tilesets).find((id) => runtime.tilesets[id] === tileset);
      const item = itemId && runtime.model.items.find((candidate) => candidate.id === itemId);
      if (item) {
        feature = this.findTileset3dFeature(runtime, item.group);
      }
    });
    if (!feature) {
      this.clearSelection();
      return;
    }
    this.selectFeature(feature, { zoom: false });
    const Cesium = this.cesiumLib;
    const world = scene.pickPositionSupported ? scene.pickPosition(position) : undefined;
    let anchor: number[];
    if (world) {
      // The clicked point on the model, height included, so the popup sits on the building.
      const carto = Cesium.Cartographic.fromCartesian(world);
      const [x, y] = transform(
        [Cesium.Math.toDegrees(carto.longitude), Cesium.Math.toDegrees(carto.latitude)],
        'EPSG:4326',
        this.map.getView().getProjection()
      );
      anchor = [x, y, carto.height];
    } else {
      const geometry = feature.getGeometry();
      anchor = getPopupCoordinate(geometry, getCenter(geometry.getExtent()) as [number, number]);
    }
    this.showFeaturePopup(feature, anchor, [0, 0]);
  }

  /** The feature shown at the current year whose `feature-field` matches `group`, if any. */
  private findTileset3dFeature(runtime: Tileset3dRuntime, group: string): Feature | null {
    for (const subject of Object.keys(this.featuresBySubject)) {
      for (const feature of this.featuresBySubject[subject]) {
        if (isFeatureOfGroup(feature, runtime, group) && this.isFeatureShown(feature as Feature<Geometry>)) {
          return feature;
        }
      }
    }
    return null;
  }

  /** Model colour of a group: the selected feature's colour when it is that group's feature. */
  private tileset3dModelColor(runtime: Tileset3dRuntime, group: string): string | undefined {
    const selected = this.state.selectedFeature;
    if (selected && isFeatureOfGroup(selected, runtime, group)) {
      const [r, g, b] = getFeatureColor(selected as Feature<Geometry>);
      return `rgb(${r}, ${g}, ${b})`;
    }
    if (this.state.colorByOn && runtime.source.colorBy) {
      return colorByValue(runtime.colorValues[group], runtime.source.colorBy);
    }
    return runtime.source.modelColor;
  }

  /** Recolours the loaded models after the selection changed. */
  private updateTileset3dHighlight(): void {
    const Cesium = this.cesiumLib;
    if (!Cesium) {
      return;
    }
    this.tileset3dRuntimes.forEach((runtime) => {
      runtime.model.items.forEach((item) => {
        const tileset = runtime.tilesets[item.id];
        // Still loading: gets the colour of the selection when its load started.
        // shortcut: a selection changed mid-load is missed until the next change, fine for a few-second load.
        if (!tileset || tileset.isDestroyed() || !tileset.customShader) {
          return;
        }
        const shader = this.getTilesetShader(Cesium, this.tileset3dModelColor(runtime, item.group));
        if (shader && tileset.customShader !== shader) {
          tileset.customShader = shader;
        }
      });
    });
    const scene = this.getCesiumSceneSafely();
    if (scene && scene.requestRender) {
      scene.requestRender();
    }
  }

  private scheduleTileset3dScope = () => {
    window.clearTimeout(this.tilesetScopeTimer);
    this.tilesetScopeTimer = window.setTimeout(() => this.updateTileset3dScope(), TILESET_SCOPE_DEBOUNCE);
  };

  /**
   * Decides, for the current 3D camera, what each `<tileset-3d-source>` may fetch and show:
   * below `min-zoom` nothing (and what was loaded is hidden); at or above it the source is
   * prepared once, and every manifest whose extent intersects the view loads its tilesets.
   * The OL view follows the Cesium camera, so its zoom is the same scale the 2D map uses.
   */
  private updateTileset3dScope(): void {
    if (!this.ol3d || !this.is3dEnabled || !this.cesiumLib || !this.map || !this.tileset3dRuntimes.length) {
      return;
    }
    const zoom = this.map.getView().getZoom();
    const viewExtent = this.getTileset3dViewExtent();
    const generation = this.tilesetGeneration;
    let zoomChanged = false;
    this.tileset3dRuntimes.forEach((runtime) => {
      const minZoom = runtime.source.minZoom;
      const inZoom = minZoom === null || (typeof zoom === 'number' && zoom >= minZoom);
      if (inZoom !== runtime.inZoom) {
        runtime.inZoom = inZoom;
        zoomChanged = true;
      }
      if (!inZoom) {
        return;
      }
      if (runtime.status === 'idle') {
        runtime.status = 'preparing';
        this.prepareTileset3dSource(runtime).then(() => {
          if (generation === this.tilesetGeneration && runtime.status === 'ready') {
            // Draws the placeholders and fixes what each tileset will be created as, then loads
            // the manifests in view.
            this.apply3dTilesetTemporalFiltering();
            this.updateTileset3dScope();
          }
        });
        return;
      }
      if (runtime.status !== 'ready') {
        return;
      }
      runtime.manifests.forEach((manifest) => {
        if (manifest.loaded || !extentsIntersect(manifest.extent, viewExtent)) {
          return;
        }
        manifest.loaded = true;
        this.loadTileset3dItems(this.cesiumLib, runtime, manifest, generation)
          .then(() => {
            if (generation === this.tilesetGeneration) {
              this.applySunLighting(this.sunHeightDeg, this.sunDirectionDeg);
            }
          })
          .catch((err) => console.error(`[Cesium] Failed to load the tilesets of ${manifest.url}:`, err));
      });
    });
    if (zoomChanged) {
      this.apply3dTilesetTemporalFiltering();
    }
  }

  /**
   * The part of the globe the 3D camera sees, as [west, south, east, north] in degrees, or null if
   * unknown (then every manifest counts as in view). Falls back on the OL view, which follows the
   * camera, when the camera sees no globe (e.g. pointed at the sky).
   */
  private getTileset3dViewExtent(): number[] | null {
    const Cesium = this.cesiumLib;
    try {
      const scene = this.ol3d.getCesiumScene();
      const rectangle = scene.camera.computeViewRectangle(scene.globe.ellipsoid);
      if (rectangle) {
        const deg = Cesium.Math.toDegrees;
        return rectangle.west <= rectangle.east
          ? [deg(rectangle.west), deg(rectangle.south), deg(rectangle.east), deg(rectangle.north)]
          : [-180, deg(rectangle.south), 180, deg(rectangle.north)];
      }
    } catch (err) {
      // fall through to the 2D view
    }
    const size = this.map.getSize();
    if (!size) {
      return null;
    }
    const view = this.map.getView();
    return transformExtent(view.calculateExtent(size), view.getProjection(), 'EPSG:4326');
  }

  /**
   * Fetches a source's manifests and runs its temporal query, then builds the model and the
   * extent of each manifest. Only reached once the view is at or above the source's `min-zoom`.
   */
  private async prepareTileset3dSource(runtime: Tileset3dRuntime): Promise<void> {
    const source = runtime.source;
    try {
      const listed = source.manifestUrls.length
        ? source.manifestUrls
        : (await this.selectBindings(source.manifestQuery))
            .map((binding) => (binding.url ? binding.url.value : null))
            .filter((url) => Boolean(url));
      // Resolved against the page, so a template can use host-relative URLs (e.g. a proxy path) that
      // work on whichever server renders it, and item URLs can in turn be relative to the manifest.
      const manifestUrls = listed.map((url) => new URL(url, window.location.href).toString());

      const manifests: Array<{ url: string; entries: Tileset3dRawItem[] }> = [];
      const offsetByUrl: { [url: string]: number } = {};
      // A manifest that cannot be read is skipped, not fatal: one missing set of models must not
      // take the others down with it.
      await Promise.all(
        manifestUrls.map(async (manifestUrl) => {
          try {
            const response = await fetch(manifestUrl);
            if (!response.ok) {
              console.warn(`[Cesium] Manifest ${manifestUrl}: HTTP ${response.status}, skipped`);
              return;
            }
            const json = await response.json();
            const entries = readManifest(json, source.mapping, manifestUrl);
            const fieldOffset = source.heightOffsetField ? json[source.heightOffsetField] : undefined;
            const offset = typeof fieldOffset === 'number' ? fieldOffset : source.heightOffset;
            entries.forEach((entry) => (offsetByUrl[entry.url] = offset));
            manifests.push({ url: manifestUrl, entries });
          } catch (err) {
            console.warn(`[Cesium] Manifest ${manifestUrl} could not be read, skipped:`, err);
          }
        })
      );
      const raw: Tileset3dRawItem[] = [];
      manifests.forEach((manifest) => raw.push(...manifest.entries));
      const items = mergeItems(raw);
      if (!items.length) {
        console.warn('[Cesium] <tileset-3d-source> found no tilesets in', manifestUrls);
        runtime.status = 'failed';
        return;
      }

      let rows = [];
      if (source.temporalQuery) {
        try {
          rows = (await this.selectBindings(source.temporalQuery)).map((binding) => ({
            identifier: binding.identifier ? binding.identifier.value : null,
            start: binding.start ? binding.start.value : undefined,
            end: binding.end ? binding.end.value : undefined,
            footprint: binding.footprint ? binding.footprint.value : undefined,
            tileset: binding.tileset ? binding.tileset.value : undefined,
            colorValue: binding.colorValue ? parseFloat(binding.colorValue.value) : null,
          }));
        } catch (err) {
          // Without existence intervals every group falls back to the manifest alone.
          console.error('[Cesium] temporal-query failed; showing the manifest alone:', err);
        }
      }

      const offsets: { [itemId: string]: number } = {};
      items.forEach((item) => (offsets[item.id] = offsetByUrl[item.url] || 0));
      runtime.model = buildModel(items, rows, source.rules);
      runtime.offsets = offsets;
      runtime.manifests = manifests.map((manifest) =>
        this.scopeTileset3dManifest(manifest.url, manifest.entries, runtime)
      );
      runtime.status = 'ready';
      console.log(
        `[Cesium] <tileset-3d-source>: ${raw.length} manifest entries, ${items.length} tilesets, ` +
          `${rows.length} temporal rows, ${manifests.length} manifest(s)`
      );
    } catch (err) {
      runtime.status = 'failed';
      console.error('[Cesium] Failed to prepare a <tileset-3d-source>:', err);
    }
  }

  /**
   * The items of one manifest and its extent: the union of the footprints the temporal query gives
   * for its groups. With no footprint at all the extent is unknown, and the manifest loads as soon
   * as the zoom allows.
   */
  private scopeTileset3dManifest(url: string, entries: Tileset3dRawItem[], runtime: Tileset3dRuntime) {
    const itemIds: string[] = [];
    const groups: { [group: string]: true } = {};
    entries.forEach((entry) => {
      if (itemIds.indexOf(entry.id) === -1) {
        itemIds.push(entry.id);
      }
      groups[entry.group] = true;
    });
    let extent: number[] | null = null;
    Object.keys(groups).forEach((group) =>
      (runtime.model.intervalsByGroup[group] || []).forEach((interval) => {
        if (!interval.footprint) {
          return;
        }
        try {
          this.readFootprintPolygons(interval.footprint, runtime.source.footprintCrs).forEach((rings) =>
            (rings[0] || []).forEach((point) => {
              extent = extent
                ? [
                    Math.min(extent[0], point[0]),
                    Math.min(extent[1], point[1]),
                    Math.max(extent[2], point[0]),
                    Math.max(extent[3], point[1]),
                  ]
                : [point[0], point[1], point[0], point[1]];
            })
          );
        } catch (err) {
          // an unreadable footprint only narrows nothing; createFootprintPlaceholder reports it
        }
      })
    );
    return { url, itemIds, extent, loaded: false };
  }

  /**
   * Loads one manifest's tilesets. The ones the current year shows come first, and the hidden ones
   * — which preload, so the timeline never waits on the network — are only created once those are
   * on screen (or after a few seconds): the first view of an island is not held up by geometries
   * it does not show.
   */
  private async loadTileset3dItems(
    Cesium: any,
    runtime: Tileset3dRuntime,
    manifest: Tileset3dManifestScope,
    generation: number
  ): Promise<void> {
    const byId: { [itemId: string]: Tileset3dItem } = {};
    runtime.model.items.forEach((item) => (byId[item.id] = item));
    const items = manifest.itemIds
      .filter((itemId) => byId[itemId] && !runtime.queued[itemId])
      .map((itemId) => byId[itemId]);
    items.forEach((item) => (runtime.queued[item.id] = true));

    const first = items.filter((item) => runtime.shownItems[item.id]);
    const later = items.filter((item) => !runtime.shownItems[item.id]);
    const shown = await this.addTileset3dItems(Cesium, runtime, first, generation);
    await this.whenTilesetsLoaded(shown, generation);
    if (generation === this.tilesetGeneration) {
      await this.addTileset3dItems(Cesium, runtime, later, generation);
    }
  }

  /** Adds tilesets a few at a time, each created already shown or hidden as the year requires. */
  private async addTileset3dItems(
    Cesium: any,
    runtime: Tileset3dRuntime,
    items: Tileset3dItem[],
    generation: number
  ): Promise<any[]> {
    const queue = items.slice();
    const added: any[] = [];
    const worker = async () => {
      while (queue.length && generation === this.tilesetGeneration) {
        // The year may have moved since the queue was built: what it shows now goes first.
        const next = queue.findIndex((candidate) => Boolean(runtime.shownItems[candidate.id]));
        const item = queue.splice(Math.max(0, next), 1)[0];
        const tileset = await this.addTileset(
          Cesium,
          item.url,
          runtime.inZoom && Boolean(runtime.shownItems[item.id]),
          runtime.offsets[item.id] || 0,
          generation,
          // registered at once, so a year change during the load already reaches it
          (created) => (runtime.tilesets[item.id] = created),
          runtime.inZoom,
          this.tileset3dModelColor(runtime, item.group)
        );
        if (tileset) {
          added.push(tileset);
        } else if (runtime.tilesets[item.id]) {
          delete runtime.tilesets[item.id];
        }
      }
    };
    const workers = [];
    for (let i = 0; i < Math.min(TILESET_LOAD_CONCURRENCY, queue.length); i++) {
      workers.push(worker());
    }
    await Promise.all(workers);
    return added;
  }

  /** Resolves once every shown tileset has the tiles the current view needs, or after a timeout. */
  private whenTilesetsLoaded(tilesets: any[], generation: number): Promise<void> {
    const started = Date.now();
    return new Promise((resolve) => {
      const check = () => {
        const done =
          generation !== this.tilesetGeneration ||
          Date.now() - started > TILESET_SHOWN_FIRST_MAX_WAIT ||
          tilesets.every((tileset) => tileset.isDestroyed() || !tileset.show || tileset.tilesLoaded);
        if (done) {
          resolve();
        } else {
          window.setTimeout(check, 300);
        }
      };
      check();
    });
  }

  /** Runs a SELECT in the page's semantic context, resolving with its bindings. */
  private selectBindings(query: string): Promise<any[]> {
    return new Promise((resolve, reject) => {
      this.cancelation
        .map(SparqlClient.select(query, { context: this.context.semanticContext }))
        .observe({
          value: (result) => resolve(result.results.bindings),
          error: (error) => reject(error),
        });
    });
  }


  /**
   * Toggle 3D view using OLCesium
   */
  /** Handles `SemanticMapControls.SendToggle3d`: `'toggle'` switches the 3D view, a boolean sets it. */
  private toggle3d = (event: Event<any>) => {
    const enabled = typeof event.data === 'boolean' ? event.data : !this.is3dEnabled;
    this.setEnabled3d(enabled);
  };

  /**
   * Switches the 3D view (OLCesium) on or off. OLCesium is created on the first switch to 3D.
   */
  private setEnabled3d(enabled: boolean) {
    if (enabled === this.is3dEnabled) {
      return;
    }
    if (!this.ol3d) {
      if (!enabled) {
        return;
      }
      if (!this.map) {
        console.warn('Map not initialized yet');
        return;
      }
      this.ensureOlCesium().then(() => {
        if (this.ol3d) {
          this.setEnabled3d(enabled);
        } else {
          console.warn('OLCesium could not be initialized');
        }
      });
      return;
    }
    this.ol3d.setEnabled(enabled);
    this.is3dEnabled = this.ol3d.getEnabled();
    if (this.is3dEnabled && !this.initial3dTiltApplied && this.props.initial3dTilt) {
      this.initial3dTiltApplied = true;
      this.ol3d.getCamera().setTilt((Number(this.props.initial3dTilt) * Math.PI) / 180);
    }
    if (this.is3dEnabled) {
      // The camera may already be over a source's area: no camera move would tell us.
      this.scheduleTileset3dScope();
    }

    if (this.is3dEnabled) {
      if (this.state.overlayVisualization === 'measure') {
        this.deactivateMeasurementTool();
        this.setState({ overlayVisualization: 'normal' });
      }
      this.applySunLighting(this.sunHeightDeg, this.sunDirectionDeg);
    }
    trigger({
      eventType: SemanticMapSend3dEnabled,
      source: this.props.id,
      targets: this.state.registeredControls,
      data: this.is3dEnabled,
    });
    // Force re-render so the sun control panel appears/disappears
    this.forceUpdate();
    this.captureSharedState();
  }

  private setSunHeightFromEvent = (event: Event<any>) => {
    const value = Number(event.data);
    if (Number.isNaN(value)) return;
    this.applySunLighting(Math.max(0, Math.min(90, value)), this.sunDirectionDeg);
  };

  private setSunDirectionFromEvent = (event: Event<any>) => {
    const value = Number(event.data);
    if (Number.isNaN(value)) return;
    const normalized = ((value % 360) + 360) % 360;
    this.applySunLighting(this.sunHeightDeg, normalized === 0 ? 360 : normalized);
  };

  private getCesiumSceneSafely(): any {
    if (!this.ol3d) return null;
    try {
      return this.ol3d.getCesiumScene();
    } catch (e) {
      return null;
    }
  }

  private applySunLighting(heightDeg: number, dirDeg: number): void {
    this.sunHeightDeg = heightDeg;
    this.sunDirectionDeg = dirDeg;

    const scene = this.getCesiumSceneSafely();
    const Cesium = this.cesiumLib || (window as any).Cesium;

    if (!scene || !Cesium || !scene.camera || !scene.camera.positionWC) {
      return;
    }

    this.applySunFromSliders(scene, heightDeg, dirDeg, Cesium);
  }

  private applySunFromSliders(scene: any, heightDeg: number, dirDeg: number, Cesium: any): void {
    const alt = Cesium.Math.toRadians(heightDeg);
    const az = Cesium.Math.toRadians(dirDeg % 360);

    const sunLocalEnu = new Cesium.Cartesian3(
      Math.sin(az) * Math.cos(alt),
      Math.cos(az) * Math.cos(alt),
      Math.sin(alt)
    );

    const origin = scene.camera.positionWC;
    const enuToFixed = Cesium.Transforms.eastNorthUpToFixedFrame(origin);
    const sunWorld = Cesium.Matrix4.multiplyByPointAsVector(
      enuToFixed,
      sunLocalEnu,
      new Cesium.Cartesian3()
    );

    Cesium.Cartesian3.normalize(sunWorld, sunWorld);
    const lightDir = Cesium.Cartesian3.negate(sunWorld, new Cesium.Cartesian3());
    scene.light = new Cesium.DirectionalLight({ direction: lightDir });

    // No custom uniform updates needed — Cesium's built-in PBR lighting
    // automatically uses czm_lightDirectionEC which syncs from scene.light.

    if (scene.requestRender) {
      scene.requestRender();
    }
  }
  
  /**
   * Handler for the measurement tool toggle event
   * Activates or deactivates the measurement tool
   */
  private handleMeasurementToggle = (event: Event<any>) => {
    console.log('Measurement tool toggled:', event.data);
    
    if (event.data === 'deactivated' || this.state.overlayVisualization === 'measure') {
      // Deactivate measurement tool
      this.deactivateMeasurementTool();
      
      // Update the controls to show the button as inactive
      trigger({
        eventType: SemanticMapControlsToggleMeasurement,
        source: this.props.id,
        data: 'deactivated',
        targets: this.state.registeredControls,
      });
    } else {
      // Activate measurement tool
      this.activateMeasurementTool();
    }
  };
  
  // Variables for measurement tool
  private measureSource: VectorSource;
  private measureVector: VectorLayer<any>;
  private measureDraw: Draw;
  private measureTooltipElement: HTMLElement;
  private measureTooltip: Overlay;
  private helpTooltipElement: HTMLElement;
  private helpTooltip: Overlay;
  private measureSketch: Feature;
  private measureListener: any;
  private escKeyListener: any;
  
  /**
   * Activates the measurement tool
   */
  private activateMeasurementTool() {
    if (!this.map) return;
    
    // Set state to indicate measurement mode is active
    this.setState({ overlayVisualization: 'measure' });
    
    // Create vector source and layer for measurements if they don't exist
    if (!this.measureSource) {
      this.measureSource = new VectorSource();
      this.measureVector = new VectorLayer({
        source: this.measureSource,
        style: new Style({
          fill: new Fill({
            color: 'rgba(255, 255, 255, 0.2)',
          }),
          stroke: new Stroke({
            color: '#ffcc33',
            width: 2,
          }),
          image: new CircleStyle({
            radius: 7,
            fill: new Fill({
              color: '#ffcc33',
            }),
          }),
        }),
        zIndex: 1000, // Ensure it's on top
      });
      this.measureVector.set(AUXILIARY_LAYER, true);
      this.map.addLayer(this.measureVector);
    }
    
    // Create tooltips
    this.createMeasureTooltip();
    this.createHelpTooltip();
    
    // Add pointer move handler
    this.map.on('pointermove', this.measurePointerMoveHandler);
    
    // Add mouseout handler
    this.map.getViewport().addEventListener('mouseout', () => {
      if (this.helpTooltipElement) {
        this.helpTooltipElement.classList.add('hidden');
      }
    });
    
    // Create draw interaction with improved styling for both active and completed lines
    this.measureDraw = new Draw({
      source: this.measureSource,
      type: 'LineString',
      style: new Style({
        fill: new Fill({
          color: 'rgba(255, 255, 255, 0.2)',
        }),
        stroke: new Stroke({
          color: 'rgba(0, 0, 0, 0.5)',
          lineDash: [10, 10],
          width: 2,
        }),
        image: new CircleStyle({
          radius: 5,
          stroke: new Stroke({
            color: 'rgba(0, 0, 0, 0.7)',
          }),
          fill: new Fill({
            color: 'rgba(255, 255, 255, 0.2)',
          }),
        }),
      }),
    });
    
    // Apply a style to the vector layer for completed measurements
    this.measureVector.setStyle(new Style({
      stroke: new Stroke({
        color: '#ffcc33',
        width: 3,
      }),
      image: new CircleStyle({
        radius: 7,
        fill: new Fill({
          color: '#ffcc33',
        }),
      }),
    }));
    
    this.map.addInteraction(this.measureDraw);
    
    // Add keyboard event listener for Escape key
    this.addEscapeKeyListener();
    
    // Add keyboard event listener for Enter key to finish measurement
    this.addEnterKeyListener();
    
    // Set up draw start event
    this.measureDraw.on('drawstart', (evt: any) => {
      // Set sketch
      this.measureSketch = evt.feature;
      
      // Get the coordinate from the event
      let tooltipCoord = evt.coordinate || this.map.getView().getCenter();
      
      // Add listener to update tooltip while drawing
      this.measureListener = this.measureSketch.getGeometry().on('change', (e) => {
        const geom = e.target;
        let output;
        if (geom instanceof LineString) {
          output = this.formatLength(geom);
          tooltipCoord = geom.getLastCoordinate();
        }
        
        if (this.measureTooltipElement) {
          this.measureTooltipElement.innerHTML = output;
          this.measureTooltip.setPosition(tooltipCoord);
        }
      });
    });
    
    // Set up draw end event
    this.measureDraw.on('drawend', () => {
      if (this.measureTooltipElement) {
        this.measureTooltipElement.className = 'ol-tooltip ol-tooltip-static';
        this.measureTooltip.setOffset([0, -7]);
      }
      
      // Unset sketch
      this.measureSketch = null;
      
      // Unset tooltip so that a new one can be created
      this.measureTooltipElement = null;
      this.createMeasureTooltip();
      
      // Remove listener
      if (this.measureListener) {
        unByKey(this.measureListener);
      }
    });
  }
  
  /**
   * Add keyboard event listener for Escape key to cancel measurement or any visualization mode
   */
  private addEscapeKeyListener() {
    // Store the original document keydown handler
    const handleKeyDown = (e: KeyboardEvent) => {
      // If Escape is pressed and we're in any special visualization mode
      if (e.key === 'Escape' && this.state.overlayVisualization !== 'normal') {
        const previousMode = this.state.overlayVisualization;
        
        // First, clean up the current visualization mode
        this.cleanupVisualizationMode(previousMode);
        
        // Reset to normal mode
        this.setState({ overlayVisualization: 'normal' }, () => {
          // Reset all visualizations to ensure clean state
          this.resetAllVisualizations();
          
          // Force a re-render of the map
          this.map.render();
          
          // Notify controls that we've returned to normal mode
          // This will update all visualization buttons in the sidebar
          trigger({
            eventType: SemanticMapControlsOverlayVisualization,
            source: this.props.id,
            data: 'normal',
            targets: this.state.registeredControls,
          });
        });
      }
    };
    
    // Add the event listener
    document.addEventListener('keydown', handleKeyDown);
    
    // Store the handler so we can remove it later
    this.escKeyListener = handleKeyDown;
  }
  
  /**
   * Add keyboard event listener for Enter key to finish measurement
   */
  private addEnterKeyListener() {
    // Create a handler for the Enter key
    const handleKeyDown = (e: KeyboardEvent) => {
      // If Enter is pressed and we're in measurement mode with an active sketch
      if (e.key === 'Enter' && 
          this.state.overlayVisualization === 'measure' && 
          this.measureSketch) {
        
        console.log('Enter key pressed - finishing measurement');
        
        // Finish the current drawing
        if (this.measureDraw) {
          // This simulates a double-click to finish the measurement
          this.measureDraw.finishDrawing();
        }
      }
    };
    
    // Add the event listener
    document.addEventListener('keydown', handleKeyDown);
    
    // We don't need to store this handler separately since it will be removed
    // when the measurement tool is deactivated along with the escape key listener
  }
  
  /**
   * Deactivates the measurement tool
   */
  private deactivateMeasurementTool() {
    // Remove draw interaction
    if (this.measureDraw) {
      this.map.removeInteraction(this.measureDraw);
      this.measureDraw = null;
    }
    
    // Remove tooltips
    if (this.helpTooltip) {
      this.map.removeOverlay(this.helpTooltip);
      if (this.helpTooltipElement && this.helpTooltipElement.parentNode) {
        this.helpTooltipElement.parentNode.removeChild(this.helpTooltipElement);
      }
      this.helpTooltipElement = null;
      this.helpTooltip = null;
    }
    
    if (this.measureTooltip) {
      this.map.removeOverlay(this.measureTooltip);
      if (this.measureTooltipElement && this.measureTooltipElement.parentNode) {
        this.measureTooltipElement.parentNode.removeChild(this.measureTooltipElement);
      }
      this.measureTooltipElement = null;
      this.measureTooltip = null;
    }
    
    // Remove pointer move handler
    this.map.un('pointermove', this.measurePointerMoveHandler);
    
    // Note: We don't remove the ESC key listener here anymore
    // It will be removed only when going back to normal mode
    
    // Clear measurement layer
    if (this.measureSource) {
      this.measureSource.clear();
    }
    
    // Remove all static tooltips from the DOM
    const mapElement = findDOMNode(this.refs[MAP_REF]) as HTMLElement;
    if (mapElement) {
      // Find and remove all tooltip elements
      const tooltips = mapElement.querySelectorAll('.ol-tooltip-static');
      tooltips.forEach(tooltip => {
        if (tooltip.parentNode) {
          tooltip.parentNode.removeChild(tooltip);
        }
      });
    }
    
    // Remove the measurement vector layer from the map
    if (this.measureVector) {
      this.map.removeLayer(this.measureVector);
      this.measureVector = null;
      this.measureSource = null;
    }
  }
  
  /**
   * Handle pointer move for measurement tool
   */
  private measurePointerMoveHandler = (evt) => {
    if (evt.dragging || !this.helpTooltipElement) {
      return;
    }
    
    let helpMsg = 'Click to start measuring';
    
    if (this.measureSketch) {
      const geom = this.measureSketch.getGeometry();
      if (geom instanceof LineString) {
        helpMsg = 'Click to continue measuring the line';
      }
    }
    
    this.helpTooltipElement.innerHTML = helpMsg;
    this.helpTooltip.setPosition(evt.coordinate);
    
    this.helpTooltipElement.classList.remove('hidden');
  };
  
  /**
   * Creates a new help tooltip
   */
  private createHelpTooltip() {
    if (this.helpTooltipElement && this.helpTooltipElement.parentNode) {
      this.helpTooltipElement.parentNode.removeChild(this.helpTooltipElement);
    }
    
    this.helpTooltipElement = document.createElement('div');
    this.helpTooltipElement.className = 'ol-tooltip hidden';
    
    this.helpTooltip = new Overlay({
      element: this.helpTooltipElement,
      offset: [15, 0],
      positioning: 'center-left',
    });
    
    this.map.addOverlay(this.helpTooltip);
  }
  
  /**
   * Creates a new measure tooltip
   */
  private createMeasureTooltip() {
    if (this.measureTooltipElement && this.measureTooltipElement.parentNode) {
      this.measureTooltipElement.parentNode.removeChild(this.measureTooltipElement);
    }
    
    this.measureTooltipElement = document.createElement('div');
    this.measureTooltipElement.className = 'ol-tooltip ol-tooltip-measure';
    
    this.measureTooltip = new Overlay({
      element: this.measureTooltipElement,
      offset: [0, -15],
      positioning: 'bottom-center',
      stopEvent: false,
      insertFirst: false,
    });
    
    this.map.addOverlay(this.measureTooltip);
  }
  
  /**
   * Format length output
   * @param {LineString} line The line
   * @return {string} The formatted length
   */
  private formatLength(line) {
    const length = getLength(line);
    let output;
    
    if (length > 100) {
      output = Math.round((length / 1000) * 100) / 100 + ' km';
    } else {
      output = Math.round(length * 100) / 100 + ' m';
    }
    
    return output;
  }
  
  /**
   * Handler for the SemanticMapClearSelectedFeature event
   * Clears the selected feature and resets the styles
   */
  private handleClearSelectedFeature = (event: Event<any>) => {
    console.log('Received clear selected feature event');
    // Reset the selected feature to null
    this.setState({ selectedFeature: null }, () => {
      // Apply normal styles to all features (remove any highlight)
      this.applyFeaturesFilteringFromControls();
    });
  };
  
  /**
   * Handler for the highlight features event
   * Executes a SPARQL query to find features matching the pattern and highlights them
   */
  private handleHighlightFeatures = (event: Event<any>) => {
    console.log('Received highlight features event with pattern:', event.data);
    
    if (!event.data || !this.map) {
      console.warn('No highlight pattern provided or map not initialized');
      return;
    }
    
    const pattern = event.data;
    
    // Construct a SPARQL query using the provided pattern
    const query = `
      PREFIX rs_sql_sail: <http://www.researchspace.org/resource/system/sql#>
      PREFIX crm: <http://www.cidoc-crm.org/cidoc-crm/>
      PREFIX xsd: <http://www.w3.org/2001/XMLSchema#>
      PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
      PREFIX florentiaIllustrata_sql: <http://www.researchspace.org/resource/system/service/florentiaIllustrata_sql#>
      PREFIX geosparql: <http://www.opengis.net/ont/geosparql#>

      SELECT ?subject
      WHERE {
        ${pattern}
      }
    `;
    
    console.log('Executing highlight query:', query);
    
    // Execute the SPARQL query
    const stream = SparqlClient.select(query, { context: this.context.semanticContext });
    
    stream.onValue((res) => {
      if (SparqlUtil.isSelectResultEmpty(res)) {
        console.warn('No features found matching the highlight pattern');
        return;
      }
      
      // Extract subject IRIs from the query results
      const subjectIris = res.results.bindings.map(binding => binding.subject.value);
      console.log('Found features to highlight:', subjectIris);
      
      // Find and highlight the matching features
      this.highlightFeaturesByIris(subjectIris);
    });
    
    stream.onError((error) => {
      console.error('Error executing highlight query:', error);
    });
  };
  
  /**
   * Canvas layer on top of the features that draws the highlighted (selected) features and the
   * flash animation. It only ever holds a handful of features.
   */
  private ensureHighlightLayer(): VectorLayer<any> {
    if (!this.highlightLayer) {
      this.highlightLayer = new VectorLayer({
        source: this.highlightSource,
        zIndex: this.VECTOR_ZINDEX_START + 5000,
        style: (feature: Feature<Geometry>) =>
          this.isFeatureShown(feature)
            ? this.canvasStyles.highlightStyle(feature, isPointFeature(feature) ? this.getFeatureLabel(feature) : '')
            : null,
      });
      this.highlightLayer.set(AUXILIARY_LAYER, true);
      this.map.addLayer(this.highlightLayer);
    }
    return this.highlightLayer;
  }

  /**
   * Removes the selection highlight.
   * @param refresh false when the caller refreshes the feature rendering itself
   */
  private clearHighlight(refresh: boolean = true) {
    const hadHighlight = this.highlightActive || this.highlightSource.getFeatures().length > 0;
    this.highlightActive = false;
    this.highlightSource.clear(true);
    if (this.highlightLayer) {
      this.highlightLayer.changed();
    }
    if (hadHighlight && refresh) {
      this.refreshFeatureRendering();
    }
  }

  /**
   * Highlights features by their subject IRIs
   */
  private highlightFeaturesByIris(subjectIris: string[], zoom: boolean = true) {
    if (!this.map || subjectIris.length === 0) return;

    const iris = new Set(subjectIris);
    const combinedExtent = createEmpty();
    const highlightedFeatures: Feature[] = [];

    iris.forEach((iri) => {
      this.getFeaturesOfSubject(iri).forEach((feature) => highlightedFeatures.push(feature));
    });

    if (highlightedFeatures.length === 0) {
      console.warn('No features found on the map matching the highlight IRIs');
      return;
    }

    this.ensureHighlightLayer();
    this.highlightSource.clear(true);
    this.highlightSource.addFeatures(highlightedFeatures);
    // Every other feature is dimmed: a single style variable for the WebGL layers.
    this.highlightActive = true;
    this.refreshFeatureRendering();

    if (!zoom) {
      return;
    }
    highlightedFeatures.forEach((feature) => {
      const geometry = feature.getGeometry();
      // Only the geometries visible in the current year (a subject may have one per epoch)
      if (!geometry || !this.isFeatureShown(feature as Feature<Geometry>)) return;
      extend(combinedExtent, geometry.getExtent());
      // Zoom to the matching feature(s)
      if (!this.state.selectedFeature) {
        this.zoomToFeature(feature);
      }
    });

    console.log('Zooming to combined extent of highlighted features');
    this.zoomToExtent(combinedExtent);
  }

  private setOverlaySwipe = (event: Event<any>) => {
    const newSwipeValue = event.data;
    this.swipeValue = newSwipeValue;
    this.map.render();
  };

  /**
   * Sets the visualization mode for the map
   * @param mode The visualization mode to set: 'normal', 'spyglass', 'measure', or 'swipe'
   */
  private setVisualizationMode = (mode: string): void => {
    const currentMode = this.state.overlayVisualization;
    
    console.log(`Changing visualization mode from ${currentMode} to ${mode}`);
    
    // If we're already in this mode, do nothing
    if (currentMode === mode) {
      return;
    }
    
    // First, clean up the current mode
    this.cleanupVisualizationMode(currentMode);
    
    // Then set the new mode
    this.setOverlayVisualization(mode, this.state.maskIndex);
    
    // Notify controls about the mode change
    if (this.state.registeredControls.length > 0) {
      trigger({
        eventType: SemanticMapControlsOverlayVisualization,
        source: this.props.id,
        data: mode,
        targets: this.state.registeredControls,
      });
    }
  };
  
  private setOverlayVisualizationFromEvent = (event: Event<any>) => {
    const newMode = event.data;
    this.setVisualizationMode(newMode);
  };
  
  /**
   * Clean up a specific visualization mode
   */
  private cleanupVisualizationMode(mode: string) {
    console.log(`Cleaning up visualization mode: ${mode}`);
    
    // Clean up based on the mode
    switch (mode) {
      case 'measure':
        this.deactivateMeasurementTool();
        break;
      case 'swipe':
        this.removeSwipeControls();
        break;
      case 'spyglass':
        // No specific cleanup needed for spyglass beyond resetAllVisualizations
        break;
    }
    
    // Reset all visualizations to ensure clean state
    this.resetAllVisualizations();
  }

  /** Layers clipped by the spyglass/swipe mask: the target and, for features layers, its helper layers. */
  private maskedLayers: BaseLayer[] = [];
  /** Layer that draws the spyglass ring (the first canvas layer of the masked ones). */
  private maskRingLayer: BaseLayer | null = null;
  /** Canvases of WebGL layers clipped with CSS, to be released when the mask is removed. */
  private maskedWebglCanvases: Set<HTMLCanvasElement> = new Set();

  private getHelperLayers(layer: BaseLayer): BaseLayer[] {
    const bundle = this.featureBundles.find((b) => b.main === layer);
    if (!bundle) return [];
    return bundle.points ? [bundle.points, bundle.labels] : [bundle.labels];
  }

  private attachMask(targetLayer: BaseLayer) {
    this.detachMask();
    const helpers = this.getHelperLayers(targetLayer);
    this.maskedLayers = [targetLayer, ...helpers];
    this.maskRingLayer = targetLayer instanceof WebGLVectorLayer ? helpers[0] || null : targetLayer;
    this.maskedLayers.forEach((layer) => {
      layer.on('prerender' as any, this.maskPrerender);
      layer.on('postrender' as any, this.maskPostrender);
    });
  }

  private detachMask() {
    this.maskedLayers.forEach((layer) => {
      layer.un('prerender' as any, this.maskPrerender);
      layer.un('postrender' as any, this.maskPostrender);
    });
    this.maskedLayers = [];
    this.maskRingLayer = null;
    this.maskedWebglCanvases.forEach((canvas) => {
      canvas.style.clipPath = '';
    });
    this.maskedWebglCanvases.clear();
  }

  private maskPrerender = (event) => {
    const mode = this.state.overlayVisualization;
    const ctx = event.context;
    if (typeof CanvasRenderingContext2D !== 'undefined' && ctx instanceof CanvasRenderingContext2D) {
      if (mode === 'spyglass') {
        this.spyglassFunction(event, event.target === this.maskRingLayer);
      } else if (mode === 'swipe') {
        this.swipeFunction(event);
      }
    } else if (ctx && ctx.canvas) {
      // WebGL layer: clip its own canvas element with CSS (map viewport pixels).
      const canvas = ctx.canvas as HTMLCanvasElement;
      this.maskedWebglCanvases.add(canvas);
      if (mode === 'spyglass') {
        canvas.style.clipPath = this.mousePosition
          ? `circle(${this.spyglassRadius}px at ${this.mousePosition[0]}px ${this.mousePosition[1]}px)`
          : 'circle(0px at 0px 0px)';
      } else if (mode === 'swipe') {
        const mapSize = this.map.getSize();
        const width = mapSize[0] * (this.swipeValue / 100);
        canvas.style.clipPath = `inset(0px ${Math.max(0, mapSize[0] - width)}px 0px 0px)`;
        this.createOrUpdateSwipeButton(width);
      }
    }
  };

  private maskPostrender = (event) => {
    const ctx = event.context;
    if (typeof CanvasRenderingContext2D !== 'undefined' && ctx instanceof CanvasRenderingContext2D) {
      ctx.restore();
    }
  };

  private resetAllVisualizations() {
    this.detachMask();

    // Remove swipe button and line when changing visualization mode
    this.removeSwipeControls();
  }
  
  private removeSwipeControls() {
    const mapElement = findDOMNode(this.refs[MAP_REF]) as HTMLElement;
    if (!mapElement) return;
    
    // Remove swipe button if it exists
    const swipeButton = mapElement.querySelector('.swipe-button');
    if (swipeButton) {
      swipeButton.remove();
    }
    
    // Remove swipe line if it exists
    const swipeLine = mapElement.querySelector('.swipe-line');
    if (swipeLine) {
      swipeLine.remove();
    }
    
    // Reset swipe value to default
    this.swipeValue = 50;
  }

  private setOverlayVisualization(overlayVisualization: string, layerIndex: number) {
    const targetLayer = this.resolveMaskTargetLayer();

    if (!targetLayer && overlayVisualization !== 'normal' && overlayVisualization !== 'measure') {
      console.warn('No maskable layer available for visualization mode');
      return;
    }

    if (overlayVisualization === 'normal' && this.escKeyListener) {
      document.removeEventListener('keydown', this.escKeyListener);
      this.escKeyListener = null;
    }

    const targetId = targetLayer ? targetLayer.get('identifier') : null;

    this.setState(
      {
        overlayVisualization: overlayVisualization,
        maskTargetIdentifier: targetId,
      },
      () => {
        switch (overlayVisualization) {
          case 'normal': {
            this.resetAllVisualizations();
            this.map.render();
            break;
          }
          case 'spyglass': {
            this.resetAllVisualizations();
            this.attachMask(targetLayer);
            if (!this.escKeyListener) {
              this.addEscapeKeyListener();
            }
            this.map.render();
            break;
          }
          case 'swipe': {
            this.resetAllVisualizations();
            this.attachMask(targetLayer);
            if (!this.escKeyListener) {
              this.addEscapeKeyListener();
            }
            this.map.render();
            break;
          }
        }
      }
    );
  }

  // Variables for spyglass functionality
  private spyglassRadius = 120; // Default radius
  private isResizingSpyglass = false;
  private spyglassResizeStartY = 0;
  private spyglassResizeStartRadius = 0;
  private spyglassFixedPosition = null; // Store fixed position during resize
  
  private spyglassFunction = (event, drawRing: boolean = true) => {
    const ctx = event.context;
    ctx.save();
    ctx.beginPath();
    if (this.mousePosition) {
      const pixel = getRenderPixel(event, this.mousePosition);
      const offset = getRenderPixel(event, [this.mousePosition[0] + this.spyglassRadius, this.mousePosition[1]]);
      const canvasRadius = Math.sqrt(Math.pow(offset[0] - pixel[0], 2) + Math.pow(offset[1] - pixel[1], 2));
      ctx.arc(pixel[0], pixel[1], canvasRadius, 0, 2 * Math.PI);
      if (drawRing) {
        ctx.lineWidth = (2 * canvasRadius) / this.spyglassRadius;
        ctx.strokeStyle = 'rgba(102,0,0,0.5)';
        ctx.stroke();
      }
    }
    ctx.clip();
  };

  private swipeFunction = (event) => {
    const ctx = event.context;
    const mapSize = this.map.getSize();
    const width = mapSize[0] * (this.swipeValue / 100);
    const tl = getRenderPixel(event, [0, 0]);
    const tr = getRenderPixel(event, [width, 0]);
    const bl = getRenderPixel(event, [0, mapSize[1]]);
    const br = getRenderPixel(event, [width, mapSize[1]]);

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(tl[0], tl[1]);
    ctx.lineTo(bl[0], bl[1]);
    ctx.lineTo(br[0], br[1]);
    ctx.lineTo(tr[0], tr[1]);
    ctx.closePath();
    ctx.clip();
    
    // Create or update swipe button if it doesn't exist
    this.createOrUpdateSwipeButton(width);
  };
  
  // Create or update the swipe button
  private createOrUpdateSwipeButton(xPosition: number) {
    const mapElement = findDOMNode(this.refs[MAP_REF]) as HTMLElement;
    if (!mapElement) return;
    
    // Check if button already exists
    let swipeButton = mapElement.querySelector('.swipe-button') as HTMLDivElement;
    let swipeLine = mapElement.querySelector('.swipe-line') as HTMLDivElement;
    
    // Create button if it doesn't exist
    if (!swipeButton) {
      // Create vertical line first (so it appears behind the button)
      swipeLine = document.createElement('div');
      swipeLine.className = 'swipe-line';
      swipeLine.style.position = 'absolute';
      swipeLine.style.width = '1px';
      swipeLine.style.height = '100%';
      swipeLine.style.top = '0';
      swipeLine.style.backgroundColor = '#999';
      swipeLine.style.zIndex = '999';
      mapElement.appendChild(swipeLine);
      
      // Create the button
      swipeButton = document.createElement('div');
      swipeButton.className = 'swipe-button';
      swipeButton.style.position = 'absolute';
      swipeButton.style.width = '30px';
      swipeButton.style.height = '30px';
      swipeButton.style.backgroundColor = 'white';
      swipeButton.style.borderRadius = '50%';
      swipeButton.style.boxShadow = '0 2px 5px rgba(0, 0, 0, 0.3)';
      swipeButton.style.cursor = 'grab';
      swipeButton.style.zIndex = '1000';
      swipeButton.style.display = 'flex';
      swipeButton.style.alignItems = 'center';
      swipeButton.style.justifyContent = 'center';
      swipeButton.style.userSelect = 'none';
      swipeButton.style.touchAction = 'none';
      swipeButton.style.border = '2px solid #3498db';
      
      // Add inner circle
      const innerCircle = document.createElement('div');
      innerCircle.style.width = '10px';
      innerCircle.style.height = '10px';
      innerCircle.style.backgroundColor = '#3498db';
      innerCircle.style.borderRadius = '50%';
      swipeButton.appendChild(innerCircle);
      
      // Add event listeners for dragging
      swipeButton.addEventListener('mousedown', this.handleSwipeButtonMouseDown);
      swipeButton.addEventListener('touchstart', this.handleSwipeButtonTouchStart, { passive: false });
      
      // Add to map
      mapElement.appendChild(swipeButton);
    }
    
    // Position the button and line at the swipe position
    swipeButton.style.left = `${xPosition}px`;
    swipeButton.style.top = '50%';
    swipeButton.style.transform = 'translate(-50%, -50%)';
    
    // Update line position
    if (swipeLine) {
      swipeLine.style.left = `${xPosition}px`;
      swipeLine.style.transform = 'translateX(-50%)';
    }
  }
  
  // Mouse event handlers for swipe button
  private handleSwipeButtonMouseDown = (e: MouseEvent) => {
    e.preventDefault();
    
    const handleMouseMove = (moveEvent: MouseEvent) => {
      moveEvent.preventDefault();
      
      const mapElement = findDOMNode(this.refs[MAP_REF]) as HTMLElement;
      if (!mapElement) return;
      
      const mapRect = mapElement.getBoundingClientRect();
      const mapWidth = mapRect.width;
      
      // Calculate new position relative to map
      let newX = moveEvent.clientX - mapRect.left;
      
      // Constrain to map bounds
      newX = Math.max(0, Math.min(mapWidth, newX));
      
      // Calculate new swipe value (0-100)
      const newSwipeValue = (newX / mapWidth) * 100;
      
      // Update swipe value directly
      this.swipeValue = newSwipeValue;
      this.map.render();
    };
    
    const handleMouseUp = () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
    
    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
  };
  
  // Touch event handlers for swipe button
  private handleSwipeButtonTouchStart = (e: TouchEvent) => {
    if (e.touches.length !== 1) return;
    e.preventDefault();
    
    const handleTouchMove = (moveEvent: TouchEvent) => {
      if (moveEvent.touches.length !== 1) return;
      moveEvent.preventDefault();
      
      const mapElement = findDOMNode(this.refs[MAP_REF]) as HTMLElement;
      if (!mapElement) return;
      
      const mapRect = mapElement.getBoundingClientRect();
      const mapWidth = mapRect.width;
      
      // Calculate new position relative to map
      let newX = moveEvent.touches[0].clientX - mapRect.left;
      
      // Constrain to map bounds
      newX = Math.max(0, Math.min(mapWidth, newX));
      
      // Calculate new swipe value (0-100)
      const newSwipeValue = (newX / mapWidth) * 100;
      
      // Update swipe value directly
      this.swipeValue = newSwipeValue;
      this.map.render();
    };
    
    const handleTouchEnd = () => {
      document.removeEventListener('touchmove', handleTouchMove);
      document.removeEventListener('touchend', handleTouchEnd);
    };
    
    document.addEventListener('touchmove', handleTouchMove, { passive: false });
    document.addEventListener('touchend', handleTouchEnd);
  };

  // /** EDITING MODE */

  // initEditingModeInteractions = () => {
  //   this.source = new VectorSource();
  //   this.vector = new VectorLayer({
  //     source: this.source,
  //     style: new Style({
  //       fill: new Fill({
  //         color: 'rgba(255, 255, 255, 0.2)',
  //       }),
  //       stroke: new Stroke({
  //         color: '#ffcc33',
  //         width: 2,
  //       }),
  //       image: new CircleStyle({
  //         radius: 7,
  //         fill: new Fill({
  //           color: '#ffcc33',
  //         }),
  //       }),
  //     }),
  //   });

  //   this.modify = new Modify({ source: this.source });

  //   this.draw = new Draw({
  //     source: this.source,
  //     type: GeometryType.POLYGON,
  //   });

  //   this.snap = new Snap({ source: this.source });
  // };

  // private handleEditingMode = (event: Event<any>) => {
  //   if (event.data) this.setEditingMode();
  //   else this.revokeEditingMode();
  // };

  // private setEditingMode = () => {
  //   this.map.addInteraction(this.draw);
  //   this.map.addInteraction(this.snap);

  //   // Get feature just drawn
  //   this.draw.on('drawend', (event) => {
  //     console.log(event.feature);
  //   });
  // };

  // private revokeEditingMode = () => {
  //   this.map.removeInteraction(this.draw);
  //   this.map.removeInteraction(this.snap);
  // };
}

/**
 * Placeholder control for the (disabled) annotation button.
 * Built as a plain Control instance rather than a subclass: OpenLayers ships native ES classes and
 * this project compiles TypeScript to ES5, where `class X extends Control` cannot call `super`.
 */
export function createAnnotateControl(): Control {
  // Create edit button
  //const button = document.createElement('button');
  //button.type = 'button';
  //button.className = 'ol-control editButton';
  //button.innerHTML = 'E';
  //button.addEventListener('click', () => click());

  const element = document.createElement('div');
  element.className = 'ol-feature ol-control';
  //element.appendChild(button);
  return new Control({ element });

  /*
  click() {
    this.editingMode = !this.editingMode;

    trigger({
      eventType: SemanticMapToggleEditingMode,
      source: 'Annotate-button',
      data: this.editingMode,
    });
  }
  */
}

/** Whether a map feature's `feature-field` names `group` (features keep query bindings as RDF terms). */
function isFeatureOfGroup(feature: Feature, runtime: Tileset3dRuntime, group: string): boolean {
  const field = runtime.source.featureField;
  const term = field ? feature.get(field) : null;
  const value = term && typeof term === 'object' ? term.value : term;
  return (
    value !== undefined &&
    value !== null &&
    matchGroup(String(value), { [group]: true }, runtime.source.rules.identifierSeparator) === group
  );
}

function getPopupCoordinate(geometry: Geometry, coordinate: [number, number]) {
  if (geometry instanceof Point) {
    return geometry.getCoordinates();
  }
  if (geometry instanceof Polygon) {
    return geometry.getInteriorPoint().getCoordinates();
  } else if (geometry instanceof MultiPolygon) {
    const polygons = geometry.getPolygons();
    for (let i = 0; i < polygons.length; i++) {
      const polygon = polygons[i];
      if (polygon.intersectsCoordinate(coordinate)) {
        return getPopupCoordinate(polygon, coordinate);
      }
    }
  } else if (geometry instanceof GeometryCollection) {
    const geometries = geometry.getGeometries();
    for (let i = 0; i < geometries.length; i++) {
      const geometry = geometries[i];
      if (geometry.intersectsCoordinate(coordinate)) {
        return getPopupCoordinate(geometry, coordinate);
      }
    }
  }
  return geometry.getClosestPoint(coordinate);
}

export default SemanticMapAdvanced;

function isValidSharedView(view: any): view is SharedView {
  return (
    view &&
    Array.isArray(view.center) &&
    view.center.length === 2 &&
    view.center.every((c) => typeof c === 'number' && isFinite(c)) &&
    typeof view.zoom === 'number' &&
    isFinite(view.zoom)
  );
}
