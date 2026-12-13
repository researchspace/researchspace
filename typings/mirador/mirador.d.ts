import * as OpenSeadragon from 'openseadragon';

declare global {
  namespace Mirador {
    var OpenSeadragon: (options: OpenSeadragon.ViewerOptions) => OpenSeadragon.Viewer;

    const Manifest: any;

    const Handlebars: any;
    const DEFAULT_SETTINGS: {
      windowSettings?: WindowSettings;
      showAddFromURLBox?: boolean;
    }

    const Window: any;

    interface Instance {
      eventEmitter: EventEmitter;
      saveController: SaveController;
      viewer: Viewer;
      hackTimer: any
    }

    class EventEmitter {
      static debug: boolean;
      emitterId: number;
      debug: boolean;
      subscribe(event: string, handler: Function): void;

      /**
       * There is no such function in original mirador event bus, but we add it here so we can
       * easily have event listeners that are fired only once and then automatically unsubscribed
       */
      one(event: string, handler: Function): void;
      unsubscribe(event: string, handler?: Function): void;
      publish(event: string, ...args: any[]): void;
    }

    class SaveController {}

    class AnnotationTooltip {
      viewerTemplate: any;
      editorTemplate: any;
    }

    interface AnnotationSemanticMode {
      id: string;
      label: string;
      iri: string;
      p2TypeIri?: string;
      iconClass?: string | null;
    }

    interface SemanticAnnotationModeChangedPayload extends AnnotationSemanticMode {
      displayLabel?: string;
      windowId?: string;
    }

    interface Options {
      id: string;

      // these are ResearchSpace specific option, it is not actually used by mirador,
      // see Mirador.ts for usage
      useDetailsSidebar?: boolean;
      
      annotationViewTooltipTemplate?: string;
      showAnnotationTextLabels?: boolean;
      annotationTextLabelClassName?: string;
      annotationTextLabelMaxLength?: number;
      annotationTextLabelPinOffsetX?: number;
      annotationTextLabelPinOffsetY?: number;

      // end of ResearchSpace specific options

      workspaceType?: string;
      workspaces?: any;
      layout?: string | LayoutDescription;
      saveSession?: boolean;

      manifests?: any[];
      data?: Array<{
        manifestUri: string;
        location: string;
        manifestContent?: any;
      }>;

      openManifestsPage?: boolean;
      preserveManifestOrder?: boolean;

      windowSettings?: WindowSettings;
      windowObjects?: WindowObject[];

      autoHideControls?: boolean;
      fadeDuration?: number;
      timeoutDuration?: number;

      availableAnnotationModes?: AnnotationSemanticMode[];
      annotationModeDebugShowIri?: boolean;
      /** ResearchSpace: the semantic mode new windows start with (the first one by default) */
      initialAnnotationModeId?: string;
      /** ResearchSpace: true for the annotations the page hid; applied after every render */
      isAnnotationHidden?: (annotationId: string) => boolean;
      availableAnnotationDrawingTools?: AnnotationDrawingTool[];
      availableAnnotationStylePickers?: AnnotationStylePicker[];

      drawingToolsSettings?: any;
      availableExternalCommentsPanel?: boolean;
      shapeHandleSize?: number;

      availableCanvasTools?: any[];

      mainMenuSettings?: {
        show: boolean;
        buttons?: {
          bookmark?: boolean;
          layout?: boolean;
          options?: boolean;
          fullScreenViewer?: boolean;
        };
      };

      workspacePanelSettings?: {
        maxRows?: number;
        maxColumns?: number;
        preserveWindows?: boolean;
      };

      showAddFromURLBox?: boolean;

      buildPath?: string;
      i18nPath?: string;
      imagesPath?: string;

      annotationEndpoint?: {
        name: string;
        module: string;
        options: any;
      };
      annotationBodyEditor?: {
        module: string;
        options: any;
      };
      jsonStorageEndpoint?: {
        name: string;
        module: string;
        options: any;
      };
      sharingEndpoint?: any;
      lockController?: any;
    }

    interface WindowSettings {
      // this is ResearchSpace specific option, it is not actually used by mirador,
      // see Mirador.ts for usage
      useDetailsSidebar?: boolean;

      availableViews?: WindowView[];
      viewType?: WindowView;
      bottomPanel?: boolean;
      bottomPanelVisible?: true;
      sidePanel?: boolean;
      sidePanelOptions?: {
        toc?: boolean;
        annotations?: boolean;
      };
      sidePanelVisible?: boolean;
      overlay?: boolean;
      canvasControls?: {
        annotations?: {
          annotationLayer?: boolean;
          annotationCreation?: boolean;
          /**
           * Persisted annotation-layer visibility state.
           * Must be only 'on' or 'off'; transient HUD submodes such as pointer/shape
           * must not be persisted here.
           */
          annotationState?: 'on' | 'off';
          annotationRefresh?: boolean;
        };
        imageManipulation?: {
          manipulationLayer?: boolean;
          controls?: {
            rotate?: boolean;
            brightness?: boolean;
            contrast?: boolean;
            saturate?: boolean;
            grayscale?: boolean;
            invert?: boolean;
          };
        };
      }
      fullScreen?: boolean;
      displayLayout?: boolean;
      layoutOptions?: {
        newObject?: boolean;
        close?: boolean;
        slotRight?: boolean;
        slotLeft?: boolean;
        slotAbove?: boolean;
        slotBelow?: boolean;
      }
    }

    type WindowView = 'ThumbnailsView' | 'ImageView' | 'ScrollView' | 'BookView';

    interface WindowObject extends WindowSettings {
      id?: string;
      loadedManifest?: string;
      canvasID?: boolean;
      windowOptions?: any;
    }

    interface LayoutDescription {
      type: 'row' | 'column';
      children?: LayoutDescription[];
    }

    type AnnotationDrawingTool = 'Rectangle' | 'Ellipse' | 'Freehand' | 'Polygon' | 'Pin';
    type AnnotationStylePicker = 'StrokeColor' | 'FillColor' | 'StrokeType';

    /* implementation details */
    interface Viewer {
      workspace: Workspace;
      manifestsPanel: ManifestPanel;
      id: string
    }

    interface ManifestPanel {
      manifestListItems: ManifestListItem[];
    }

    interface ManifestListItem {
      manifest: Manifest
    }

    /* implementation details */
    interface Workspace {
      windows: Window[];
      slots: Slot[]
      calculateLayout(): void;
    }

    /* implementation details */
    interface Window {
      id: string;
      eventEmitter: EventEmitter;
      focusModules: {
        ImageView: ImageViewModule;
      };
      canvasID: string;
      canvases: {[canvasId: string]: Canvas};
      annotationsList: {'@id': string, on: any}[]
      destroy: () => void
    }

    interface Canvas {
      bounds: Bonunds
    }

    interface Bounds {
      x: number;
      y: number;
      width: number;
      height: number;
    }

    interface Slot {
      window: Window
      layoutAddress: string
    }

    interface PaperScopeLike {
      view?: {
        draw(): void;
      };
    }

    interface AnnotationShapePoint {
      x: number;
      y: number;
    }

    interface AnnotationShapeSegment {
      point?: AnnotationShapePoint;
    }

    interface AnnotationShape {
      visible?: boolean;
      _visible?: boolean;
      opacity?: number;
      _opacity?: number;
      bounds?: Bounds;
      data?: any;
      segments?: AnnotationShapeSegment[];
      _name?: string;
      name?: string;
    }

    interface AnnotationShapesMap {
      [annotationId: string]: AnnotationShape[];
    }

    /* implementation details */
    interface ImageViewModule {
      // hud: ImageViewHud;
      osd: OpenSeadragon.Viewer;
      annotationsLayer: AnnotationsLayer;
    }

    /* implementation details */
    interface AnnotationsLayer {
      drawTool?: OsdRegionDrawTool;
      annotationsToShapesMap?: AnnotationShapesMap;
      svgOverlay?: Overlay;
      paperScope?: PaperScopeLike;
    }

    /* implementation details */
    interface OsdRegionDrawTool {
      svgOverlay: Overlay;
      annotationsToShapesMap?: AnnotationShapesMap;
      paperScope?: PaperScopeLike;
      annotationTextLabelsMap?: { [annotationId: string]: any };
      syncAnnotationTextLabels?(): void;
      renderAnnotationTextLabels?(): void;
    }

    /* implementation details */
    class Overlay {
      init(): void;
      hitOptions: {
        tolerance: number;
      };
      canvas?: HTMLElement;
      paperScope?: PaperScopeLike;
    }

    /* implementation details */
    class MiradorDualStrategy {
      /** @returns OAnnotation */
      buildAnnotation(options: any): any;
    }
  }

  function Mirador(options: Mirador.Options): Mirador.Instance;
}
