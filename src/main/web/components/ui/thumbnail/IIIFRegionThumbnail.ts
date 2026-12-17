/**
 * Copyright (c) 2026 ResearchSpace contributors.
 *
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { createElement, CSSProperties, ReactElement, SyntheticEvent } from 'react';
import * as D from 'react-dom-factories';
import * as Kefir from 'kefir';

import { Rdf } from 'platform/api/rdf';
import { Component } from 'platform/api/components';
import { SparqlClient, SparqlUtil } from 'platform/api/sparql';
import { Spinner } from 'platform/components/ui/spinner';
import * as ImageApi from 'platform/data/iiif/ImageAPI';
import { sanitizeRegionSvg } from 'platform/data/iiif/RegionSvg';
import {
  computeDisplayedRegionWithMargin,
  REGION_THUMBNAIL_MARGIN_FRACTION,
  REGION_THUMBNAIL_MIN_MARGIN_FRACTION,
  overrideOverlayStrokeWidth,
} from 'platform/components/iiif/RegionFraming';

/**
 * An Image API request for a region of an image, as the thumbnail rules build for a resource
 * shown by an image region (preferredThumbnails in ui.prop):
 * <server>/<image id>/<x,y,w,h>/<size>/0/<quality>.<format>
 */
export interface IIIFRegionRequest {
  server: string;
  imageId: string;
  region: { x: number; y: number; width: number; height: number };
  /** The region as written in the request (x,y,w,h), as the region's rs:boundingBox holds it. */
  regionText: string;
  qualityAndFormat: string;
}

const NUMBER = '(\\d+(?:\\.\\d+)?)';
const REGION_REQUEST = new RegExp(
  `^(.+)/([^/?#]+)/${NUMBER},${NUMBER},${NUMBER},${NUMBER}/[^/?#]+/0/((?:default|color|gray|grey|bitonal)(?:\\.[A-Za-z0-9]+)?)$`
);

export function parseIIIFRegionRequest(uri: string): IIIFRegionRequest | undefined {
  const match = typeof uri === 'string' ? REGION_REQUEST.exec(uri) : null;
  if (!match) {
    return undefined;
  }
  const [x, y, width, height] = match.slice(3, 7).map(Number);
  if (!(width > 0 && height > 0)) {
    return undefined;
  }
  return {
    server: match[1],
    imageId: match[2],
    region: { x, y, width, height },
    regionText: match.slice(3, 7).join(','),
    qualityAndFormat: match[7],
  };
}

// the largest image requested, as the thumbnail rules ask for (!640,480); a smaller area is asked
// for at its own size, so that the server does not enlarge it
const MAX_WIDTH = 640;
const MAX_HEIGHT = 480;
// as rs-iiif-image-thumbnail draws a region's shape
const REGION_STROKE_WIDTH = '2';

// the region the thumbnail shows (the one with the request's bounding box), and its shape as the
// IIIF viewer stored it (an svg in image coordinates), which rs-iiif-image-thumbnail draws too
const REGION_SHAPE_QUERY = SparqlUtil.parseQuery(`
  PREFIX rs: <http://www.researchspace.org/ontology/>
  PREFIX crm: <http://www.cidoc-crm.org/cidoc-crm/>
  SELECT ?svg WHERE {
    { ?__resource__ rs:PX_has_main_representation ?region . }
    UNION { ?__resource__ crm:P138i_has_representation ?region . }
    UNION { BIND(?__resource__ AS ?region) }
    ?region a rs:EX_Digital_Image_Region ;
      <http://www.w3.org/1999/02/22-rdf-syntax-ns#value> ?svg ;
      rs:boundingBox ?bbox .
    FILTER(STRAFTER(STR(?bbox), "xywh=") = ?__bbox__)
  } LIMIT 1
`);

interface Props {
  /** The region request, as the thumbnail rules return it; shown as it is if framing fails. */
  src: string;
  request: IIIFRegionRequest;
  /** The resource the thumbnail is for: its region's shape is looked up from it. */
  resourceIri: string;
  className?: string;
  style?: CSSProperties;
  title?: string;
  onError?: (event: SyntheticEvent<any>) => void;
}

interface Framed {
  uri: string;
  shown: ImageApi.Region.Absolute;
  width: number;
  height: number;
  svg: string;
}

interface State {
  framed?: Framed;
  failed?: boolean;
}

/**
 * Shows an image region as rs-iiif-image-thumbnail does (image annotations panel, image annotation
 * form): the region with some of the image around it, its stored shape drawn over it, at the image's
 * own proportions and never enlarged by the image server. Used by mp-resource-thumbnail when a resource's thumbnail is an image region,
 * in place of the bare crop, which the server enlarged to 640x480 and the page stretched further.
 * A crop that is not an image region with a stored shape (e.g. an external IIIF crop chosen as a
 * thumbnail), or whose image size cannot be read, is shown as it is.
 */
export class IIIFRegionThumbnail extends Component<Props, State> {
  private subscription: Kefir.Subscription | undefined;

  constructor(props: Props, context) {
    super(props, context);
    this.state = {};
  }

  componentDidMount() {
    const { server, imageId, region, qualityAndFormat } = this.props.request;
    let id = imageId;
    try {
      // queryImageBounds encodes the id again
      id = decodeURIComponent(imageId);
    } catch (e) {
      id = imageId;
    }
    const repository = this.context.semanticContext ? this.context.semanticContext.repository : undefined;
    // the shape first: the image size is asked for only for a region with a stored shape
    const framing = SparqlClient.select(
      SparqlClient.setBindings(REGION_SHAPE_QUERY, {
        __resource__: Rdf.iri(this.props.resourceIri),
        __bbox__: Rdf.literal(this.props.request.regionText),
      }),
      repository ? { context: { repository } } : undefined
    )
      .map(({ results }) =>
        results.bindings.length && results.bindings[0].svg ? sanitizeRegionSvg(results.bindings[0].svg.value) : undefined
      )
      .flatMap((svg) =>
        svg
          ? ImageApi.queryImageBounds(server, id).map((bounds) => ({ bounds, svg }))
          : Kefir.constant<{ bounds: ImageApi.ImageBounds; svg: string } | undefined>(undefined)
      );

    this.subscription = framing.observe({
      value: (found) => {
        const bounds = found ? found.bounds : undefined;
        if (!bounds || !(bounds.width > 0 && bounds.height > 0)) {
          this.setState({ failed: true });
          return;
        }
        const shown = computeDisplayedRegionWithMargin(
          region, bounds, REGION_THUMBNAIL_MARGIN_FRACTION, REGION_THUMBNAIL_MIN_MARGIN_FRACTION
        );
        const scale = Math.min(1, MAX_WIDTH / shown.width, MAX_HEIGHT / shown.height);
        const width = Math.max(1, Math.round(shown.width * scale));
        const height = Math.max(1, Math.round(shown.height * scale));
        const uri = `${server}/${imageId}/${shown}/${width},/0/${qualityAndFormat}`;
        this.setState({ framed: { uri, shown, width, height, svg: found.svg } });
      },
      error: () => this.setState({ failed: true }),
    });
  }

  componentWillUnmount() {
    if (this.subscription) {
      this.subscription.unsubscribe();
    }
  }

  render(): ReactElement<any> {
    const { src, className, style, title, onError } = this.props;
    const { framed, failed } = this.state;

    if (failed) {
      return D.img({ className, src, style, title, onError });
    }
    if (!framed) {
      return createElement(Spinner, { className });
    }

    const { shown, width, height } = framed;
    return D.svg(
      {
        className: `${className || ''} resource-thumbnail--region`,
        style,
        width,
        height,
        viewBox: `0 0 ${shown.width} ${shown.height}`,
        preserveAspectRatio: 'xMidYMid meet',
        role: 'img',
        'aria-label': title,
      },
      title ? D.title({}, title) : null,
      D.image({
        xlinkHref: framed.uri,
        x: 0,
        y: 0,
        width: shown.width,
        height: shown.height,
        preserveAspectRatio: 'none',
        onError: () => this.setState({ failed: true }),
      }),
      // sanitized (sanitizeRegionSvg): shape elements and their attributes only
      D.g({
        dangerouslySetInnerHTML: { __html: framed.svg },
        ref: (parent: SVGGElement) => this.placeShape(parent, framed),
      })
    );
  }

  /** Places the stored shape over the area shown, as rs-iiif-image-thumbnail does. */
  private placeShape(parent: SVGGElement | null, framed: Framed) {
    const shape = parent ? parent.firstElementChild : null;
    if (!shape) {
      return;
    }
    const { shown } = framed;
    shape.setAttribute('viewBox', `${shown.x} ${shown.y} ${shown.width} ${shown.height}`);
    shape.setAttribute('width', String(shown.width));
    shape.setAttribute('height', String(shown.height));
    overrideOverlayStrokeWidth(shape, REGION_STROKE_WIDTH);
  }
}

export default IIIFRegionThumbnail;
