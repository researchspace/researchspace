/**
 * Copyright (c) 2026 ResearchSpace contributors.
 *
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

// what a region's shape needs: the shapes the IIIF viewer stores and how they are drawn
const ALLOWED_ELEMENTS = new Set(['svg', 'g', 'path', 'rect', 'circle', 'ellipse', 'polygon', 'polyline', 'line']);
const ALLOWED_ATTRIBUTES = new Set([
  'xmlns', 'id', 'class', 'viewBox', 'preserveAspectRatio', 'transform',
  'd', 'x', 'y', 'width', 'height', 'cx', 'cy', 'r', 'rx', 'ry', 'points', 'x1', 'y1', 'x2', 'y2',
  'fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-linecap',
  'stroke-linejoin', 'stroke-miterlimit', 'stroke-dasharray', 'stroke-dashoffset', 'opacity', 'vector-effect',
]);

/**
 * A region's stored shape (rdf:value, an svg in image coordinates) reduced to shape elements and
 * their geometry and presentation attributes, so that it can be put into the page as markup: event
 * handlers, scripts, links, embedded content and styles are dropped. Undefined when it is not an svg.
 */
export function sanitizeRegionSvg(svg: string): string | undefined {
  if (typeof svg !== 'string' || !svg.trim()) {
    return undefined;
  }
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  const root = doc.documentElement;
  if (!root || root.namespaceURI !== SVG_NS || root.localName !== 'svg' || doc.getElementsByTagName('parsererror').length) {
    return undefined;
  }
  cleanElement(root);
  return new XMLSerializer().serializeToString(root);
}

function cleanElement(element: Element) {
  for (const attribute of Array.from(element.attributes)) {
    if (!ALLOWED_ATTRIBUTES.has(attribute.name)) {
      element.removeAttribute(attribute.name);
    }
  }
  for (const child of Array.from(element.childNodes)) {
    if (child.nodeType === Node.ELEMENT_NODE) {
      const childElement = child as Element;
      if (childElement.namespaceURI === SVG_NS && ALLOWED_ELEMENTS.has(childElement.localName)) {
        cleanElement(childElement);
      } else {
        element.removeChild(child);
      }
    } else if (child.nodeType !== Node.TEXT_NODE) {
      // comments, processing instructions, CDATA
      element.removeChild(child);
    }
  }
}
