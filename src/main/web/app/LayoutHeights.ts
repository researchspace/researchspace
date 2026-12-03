/**
 * Copyright (c) 2026 ResearchSpace contributors.
 *
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

export const HEADER_HEIGHT = '--rs-header-height';
export const FOOTER_HEIGHT = '--rs-footer-height';

/**
 * Keeps the header and footer heights on `root` as CSS variables, so the page
 * area can take the rest of the viewport. Heights follow the rendered size,
 * including wrapping, images loading and responsive changes.
 *
 * @returns a function that stops observing and removes the variables
 */
export function observeLayoutHeights(root: HTMLElement, header: HTMLElement, footer: HTMLElement): () => void {
  const update = () => {
    root.style.setProperty(HEADER_HEIGHT, `${Math.ceil(header.getBoundingClientRect().height)}px`);
    root.style.setProperty(FOOTER_HEIGHT, `${Math.ceil(footer.getBoundingClientRect().height)}px`);
  };
  const observer = new ResizeObserver(update);
  observer.observe(header);
  observer.observe(footer);
  update();
  return () => {
    observer.disconnect();
    root.style.removeProperty(HEADER_HEIGHT);
    root.style.removeProperty(FOOTER_HEIGHT);
  };
}
