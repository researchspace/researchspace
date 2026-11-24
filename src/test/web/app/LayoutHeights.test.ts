/**
 * Copyright (c) 2026 ResearchSpace contributors.
 *
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */
import { expect } from 'chai';
import { observeLayoutHeights, HEADER_HEIGHT, FOOTER_HEIGHT } from 'platform/app/LayoutHeights';
import { ConfigHolderClass } from 'platform/api/services/config-holder';

function block(parent: HTMLElement, height: number) {
  const element = document.createElement('div');
  element.style.height = `${height}px`;
  parent.appendChild(element);
  return element;
}

// ResizeObserver delivers after layout, before the next paint.
const nextFrames = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

describe('observeLayoutHeights', () => {
  let root: HTMLElement;

  beforeEach(() => {
    root = document.createElement('div');
    document.body.appendChild(root);
  });

  afterEach(() => root.remove());

  it('sets the header and footer heights immediately', () => {
    const stop = observeLayoutHeights(root, block(root, 64), block(root, 40));
    expect(root.style.getPropertyValue(HEADER_HEIGHT)).to.equal('64px');
    expect(root.style.getPropertyValue(FOOTER_HEIGHT)).to.equal('40px');
    stop();
  });

  it('follows changes in height and rounds fractions up', async () => {
    const header = block(root, 64);
    const footer = block(root, 40);
    const stop = observeLayoutHeights(root, header, footer);
    header.style.height = '120.4px';
    footer.style.height = '0px';
    await nextFrames();
    expect(root.style.getPropertyValue(HEADER_HEIGHT)).to.equal('121px');
    expect(root.style.getPropertyValue(FOOTER_HEIGHT)).to.equal('0px');
    stop();
  });

  it('removes the variables and stops following when stopped', async () => {
    const header = block(root, 64);
    const stop = observeLayoutHeights(root, header, block(root, 40));
    stop();
    expect(root.style.getPropertyValue(HEADER_HEIGHT)).to.equal('');
    expect(root.style.getPropertyValue(FOOTER_HEIGHT)).to.equal('');
    header.style.height = '100px';
    await nextFrames();
    expect(root.style.getPropertyValue(HEADER_HEIGHT)).to.equal('');
  });
});

describe('enableHeaderFooterLayout UI setting', () => {
  function uiConfig(ui: object) {
    const holder = new ConfigHolderClass();
    const label = { value: ['<http://www.w3.org/2000/01/rdf-schema#label>'] };
    holder.initializeConfig({
      environment: { resourceUrlMapping: { value: 'http://example.com/' } },
      ui: { preferredLabels: label, preferredThumbnails: label, ...ui },
      global: { dashboard: { value: '<http://www.researchspace.org/resource/ThinkingFrames>' } },
    } as any);
    return holder.getUIConfig();
  }

  it('is off unless set', () => {
    expect(uiConfig({}).enableHeaderFooterLayout).to.equal(false);
  });

  it('is read from ui.prop', () => {
    expect(uiConfig({ enableHeaderFooterLayout: { value: true } }).enableHeaderFooterLayout).to.equal(true);
  });
});
