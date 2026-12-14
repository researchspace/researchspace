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

import { throttled } from './Throttle';
import * as request from 'superagent';
import * as URI from 'urijs';

export interface ImageRequestParams {
  imageId: string;
  region?: Region;
  size?: Size;
  rotation?: Rotation;
  quality?: Quality;
  format: string;
}

export abstract class Region {
  abstract toString(): string;
}
export namespace Region {
  export class Full extends Region {
    toString() {
      return 'full';
    }
  }
  abstract class Rectangular extends Region {
    constructor(public x: number, public y: number, public width: number, public height: number) {
      super();
    }
    toString() {
      return `${this.x},${this.y},${this.width},${this.height}`;
    }
  }
  export class Absolute extends Rectangular {}
  export class Percent extends Rectangular {
    toString() {
      return 'pct:' + super.toString();
    }
  }
  export const full = new Full();
}

export abstract class Size {
  abstract toString(): string;
}
export namespace Size {
  export class Full extends Size {
    toString() {
      return 'full';
    }
  }
  abstract class Rectangular extends Size {
    constructor(public width: number, public height: number) {
      super();
    }
    toString() {
      return `${this.width ? this.width : ''},${this.height ? this.height : ''}`;
    }
  }
  export class Absolute extends Rectangular {}
  export class BestFit extends Rectangular {
    toString() {
      // "!w,h" needs both sides; with one side only, scaling to it keeps the aspect ratio anyway,
      // and "w," / ",h" are valid in Image API 2 and 3 (servers answer 400 to "!,180").
      return this.width && this.height ? '!' + super.toString() : super.toString();
    }
  }
  export class Percent extends Size {
    constructor(public scale: number) {
      super();
    }
    toString() {
      return `pct:${this.scale}`;
    }
  }
  export const full = new Full();
}

export abstract class Rotation {
  abstract toString(): string;
}
export namespace Rotation {
  abstract class Degrees extends Rotation {
    constructor(public angle: number) {
      super();
    }
    toString() {
      return `${this.angle}`;
    }
  }
  export class Clockwise extends Degrees {}
  export class MirrorThenClockwise extends Degrees {
    toString() {
      return '!' + super.toString();
    }
  }
  export const zero = new Clockwise(0);
}

export enum Quality {
  Color,
  Gray,
  Bitonal,
  Default,
}

export function constructImageUri(serverAndPrefix: string, params: ImageRequestParams) {
  const region = params.region || Region.full;
  const size = params.size || Size.full;
  const rotation = params.rotation || Rotation.zero;
  const quality = Quality[params.quality || Quality.Default].toLowerCase();
  const format = params.format;
  let r = `${serverAndPrefix}/${params.imageId}/${region}/${size}/${rotation}/${quality}`;
  if (params.format !== 'auto') {
    r = r + '.' + format;
  }
  return r;
}

/** Image API version of an image service; 2 when it is not known. */
export type ImageApiVersion = 2 | 3;

/**
 * Image request on a complete image service base URI (server, prefix and encoded id). Image API 3
 * has no "full" size: the whole image at its largest allowed size is "max".
 */
export function constructImageUriAt(
  serviceUri: string,
  params: Omit<ImageRequestParams, 'imageId'>,
  version: ImageApiVersion = 2
) {
  const region = params.region || Region.full;
  const requested = params.size || Size.full;
  const size = version === 3 && requested instanceof Size.Full ? 'max' : requested;
  const rotation = params.rotation || Rotation.zero;
  const quality = Quality[params.quality || Quality.Default].toLowerCase();
  let r = `${serviceUri}/${region}/${size}/${rotation}/${quality}`;
  if (params.format !== 'auto') {
    r = r + '.' + params.format;
  }
  return r;
}

export function constructInformationRequestUri(serverAndPrefix: string, imageId: string) {
  return constructServiceRequestUri(serverAndPrefix, imageId) + '/info.json';
}

export function constructServiceRequestUri(serverAndPrefix: string, imageId: string) {
  return serverAndPrefix + '/' + encodeURIComponent(imageId);
}

export interface ImageBounds {
  width: number;
  height: number;
}

export function queryImageBounds(serverAndPrefix: string, imageId: string) {
  return queryImageBoundsAt(constructServiceRequestUri(serverAndPrefix, imageId));
}

/** Reads width and height from the info.json of an image service base URI. */
export function queryImageBoundsAt(serviceUri: string) {
  return queryImageInformationAt(serviceUri).map(({ bounds }) => bounds);
}

/** Image API version an info.json declares (its @context, type or protocol); 2 when it does not say. */
export function imageApiVersionOf(info: unknown): ImageApiVersion {
  if (!info || typeof info !== 'object') {
    return 2;
  }
  const json = info as { [key: string]: unknown };
  const contexts = Array.isArray(json['@context']) ? json['@context'] : [json['@context']];
  if (contexts.some((c) => typeof c === 'string' && /iiif\.io\/api\/image\/3\//.test(c))) {
    return 3;
  }
  return json.type === 'ImageService3' || json['@type'] === 'ImageService3' ? 3 : 2;
}

/** IIIF Image API compliance level: 0 serves only the sizes and tiles it lists, 1 and 2 any size. */
export type ComplianceLevel = 0 | 1 | 2;

/**
 * The compliance level a service profile declares: "level0", ".../level0.json",
 * ".../compliance.html#level0", or an array whose first entry is one of these.
 */
export function complianceLevelOf(profile: unknown): ComplianceLevel | undefined {
  const first = Array.isArray(profile) ? profile[0] : profile;
  const match = typeof first === 'string' ? /level([012])(?:\.json)?$/.exec(first) : null;
  return match ? (Number(match[1]) as ComplianceLevel) : undefined;
}

/** How long an info.json may take before it is given up. */
export const IMAGE_INFORMATION_TIMEOUT_MS = 30000;

/**
 * Reads the size and Image API version from the info.json of an image service base URI. Requests
 * are throttled (see Throttle) and given up after IMAGE_INFORMATION_TIMEOUT_MS.
 */
export function queryImageInformationAt(serviceUri: string) {
  const uri = serviceUri + '/info.json';
  return throttled(() => Kefir.fromNodeCallback<{ bounds: ImageBounds; version: ImageApiVersion; level?: ComplianceLevel }>((cb) => {
    request
      .get(uri)
      .accept('application/ld+json')
      .timeout(IMAGE_INFORMATION_TIMEOUT_MS)
      .end((err, res) => {
        if (err) {
          cb(
            (err as any).timeout
              ? new Error(`Image information at ${uri}: there was no answer within ${IMAGE_INFORMATION_TIMEOUT_MS / 1000} s`)
              : err
          );
          return;
        }
        let json: unknown;
        try {
          json = JSON.parse(res.text);
        } catch (e) {
          cb(new Error(`Image information at ${uri} is not JSON`));
          return;
        }
        const bounds = json as Partial<ImageBounds>;
        if (!bounds || !(typeof bounds.width === 'number' && bounds.width > 0) || !(typeof bounds.height === 'number' && bounds.height > 0)) {
          cb(new Error(`Image information at ${uri} has no width and height`));
          return;
        }
        cb(null, {
          bounds: { width: bounds.width, height: bounds.height },
          version: imageApiVersionOf(json),
          level: complianceLevelOf((json as { profile?: unknown }).profile),
        });
      });
  }));
}

/*
 * Incoming config.iiifServerUrl could be absolute or relative
 * (due to no client-side configuration and ease of deployment).
 * When generating manifests we need to use absolute URI,
 * so we're ensuring to have absolute URL after this point.
 */
export function getIIIFServerUrl(relativeOrAbsoluteUrl: string): string {
  return URI(relativeOrAbsoluteUrl).absoluteTo(window.location.href).toString();
}

/** A region around regionBounds with a margin (a fraction of its larger side), for thumbnails. */
export function computeDisplayedRegionWithMargin(
  regionBounds: { x: number; y: number; width: number; height: number },
  imageSize: ImageBounds,
  marginPercent: number
) {
  const margin = Math.max(regionBounds.width * marginPercent, regionBounds.height * marginPercent);
  // The Image API takes whole pixels only (servers answer 400 to "2875.5,..."): widen the region
  // with its margin outwards to whole pixels, then clamp it to the image.
  const left = Math.max(Math.floor(regionBounds.x - margin), 0);
  const top = Math.max(Math.floor(regionBounds.y - margin), 0);
  const right = Math.min(Math.ceil(regionBounds.x + regionBounds.width + margin), imageSize.width);
  const bottom = Math.min(Math.ceil(regionBounds.y + regionBounds.height + margin), imageSize.height);
  return new Region.Absolute(left, top, Math.max(right - left, 1), Math.max(bottom - top, 1));
}
