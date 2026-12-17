/**
 * Copyright (c) 2026 ResearchSpace contributors.
 *
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { expect } from 'chai';

import { sanitizeRegionSvg } from 'platform/data/iiif/RegionSvg';
import { parseIIIFRegionRequest } from 'platform/components/ui/thumbnail/IIIFRegionThumbnail';

describe('region shapes and region thumbnails', () => {
  it('keeps a stored shape as the IIIF viewer saves it', () => {
    const stored =
      `<svg xmlns='http://www.w3.org/2000/svg'><path xmlns="http://www.w3.org/2000/svg" ` +
      `d="M40.7,941.5c0,-4.8 2.4,-9.6 7.2,-14.4z" data-paper-data="{&quot;strokeWidth&quot;:1}" id="rectangle_1" ` +
      `fill-opacity="0" fill="#00bfff" stroke="#00bfff" stroke-width="1" style="mix-blend-mode: normal"/></svg>`;
    const doc = new DOMParser().parseFromString(sanitizeRegionSvg(stored), 'image/svg+xml');
    const path = doc.querySelector('path');
    expect(doc.documentElement.localName).to.equal('svg');
    expect(path.getAttribute('d')).to.equal('M40.7,941.5c0,-4.8 2.4,-9.6 7.2,-14.4z');
    expect(path.getAttribute('stroke')).to.equal('#00bfff');
    expect(path.getAttribute('fill-opacity')).to.equal('0');
    expect(path.hasAttribute('style')).to.equal(false);
    expect(path.hasAttribute('data-paper-data')).to.equal(false);
  });

  it('drops event handlers, scripts, links and embedded content', () => {
    const crafted =
      `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" onload="alert(1)">` +
      `<image href="x" onerror="alert(2)"/><script>alert(3)</script>` +
      `<a xlink:href="javascript:alert(4)"><rect width="5" height="5"/></a>` +
      `<foreignObject><div xmlns="http://www.w3.org/1999/xhtml" onclick="alert(5)"/></foreignObject>` +
      `<g onmouseover="alert(6)"><rect width="1" height="1" onclick="alert(7)"/></g><!-- c --></svg>`;
    const clean = sanitizeRegionSvg(crafted);
    expect(clean).to.not.match(/alert|on[a-z]+=|script|image|foreignObject|href|<a[\s>]/i);
    const doc = new DOMParser().parseFromString(clean, 'image/svg+xml');
    expect(doc.querySelectorAll('g > rect').length).to.equal(1);
  });

  it('gives nothing for markup that is not an svg', () => {
    expect(sanitizeRegionSvg('<div onclick="alert(1)"></div>')).to.equal(undefined);
    expect(sanitizeRegionSvg('<svg xmlns="http://www.w3.org/2000/svg"><path')).to.equal(undefined);
    expect(sanitizeRegionSvg('')).to.equal(undefined);
  });

  it('recognises a region crop of the thumbnail rules', () => {
    const request = parseIIIFRegionRequest('/iiif/image%2Fa.tif/100,200,30.5,40/!640,480/0/default.jpg');
    expect(request.server).to.equal('/iiif');
    expect(request.imageId).to.equal('image%2Fa.tif');
    expect(request.regionText).to.equal('100,200,30.5,40');
    expect(request.region).to.deep.equal({ x: 100, y: 200, width: 30.5, height: 40 });
    expect(parseIIIFRegionRequest('/iiif/a.tif/full/!640,480/0/default.jpg')).to.equal(undefined);
    expect(parseIIIFRegionRequest('/iiif/a.tif/1,2,0,4/!640,480/0/default.jpg')).to.equal(undefined);
  });
});
