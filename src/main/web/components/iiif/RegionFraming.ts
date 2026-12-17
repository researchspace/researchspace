/**
 * Copyright (c) 2026 ResearchSpace contributors.
 * 
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import * as ImageApi from '../../data/iiif/ImageAPI';

type Rectangle = {
  x: number;
  y: number;
  width: number;
  height: number;
};

// how region thumbnails are framed (rs-iiif-image-thumbnail, and mp-resource-thumbnail for a
// resource shown by a region): a margin of the region's own size on each side (the region takes
// about a third of the thumbnail), and at least a tenth of the image's shorter side, so that a point
// or a small region still shows what is around it
export const REGION_THUMBNAIL_MARGIN_FRACTION = 1;
export const REGION_THUMBNAIL_MIN_MARGIN_FRACTION = 0.1;

/**
 * Draws a region's outline at newWidth screen pixels, whatever the size of the thumbnail and of the
 * region (non-scaling stroke), not in image pixels scaled down with the thumbnail.
 */
export function overrideOverlayStrokeWidth(overlay: Element, newWidth: string) {
  const paths = overlay.querySelectorAll('path');
  for (let i = 0; i < paths.length; i++) {
    paths[i].setAttribute('stroke-width', newWidth);
    paths[i].setAttribute('vector-effect', 'non-scaling-stroke');
  }
}

/**
 * The area to show for a region: the region with a margin of marginPercent of its larger side on
 * each side, at least minMarginPercent of the image's shorter side, within the image, in whole
 * pixels (as the Image API expects). A region outside the image shows the whole image.
 */
export function computeDisplayedRegionWithMargin(
  regionBounds: Rectangle,
  imageSize: ImageApi.ImageBounds,
  marginPercent: number,
  minMarginPercent = 0
) {
  const margin = Math.max(
    Math.max(regionBounds.width, regionBounds.height) * marginPercent,
    Math.min(imageSize.width, imageSize.height) * minMarginPercent
  );
  const left = Math.max(Math.floor(regionBounds.x - margin), 0);
  const top = Math.max(Math.floor(regionBounds.y - margin), 0);
  const right = Math.min(Math.ceil(regionBounds.x + regionBounds.width + margin), imageSize.width);
  const bottom = Math.min(Math.ceil(regionBounds.y + regionBounds.height + margin), imageSize.height);
  if (right <= left || bottom <= top) {
    return new ImageApi.Region.Absolute(0, 0, imageSize.width, imageSize.height);
  }
  return new ImageApi.Region.Absolute(left, top, right - left, bottom - top);
}
