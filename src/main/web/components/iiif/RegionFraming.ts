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
