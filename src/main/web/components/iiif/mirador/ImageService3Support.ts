/**
 * Copyright (c) 2026 ResearchSpace contributors.
 *
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Lets the OpenSeadragon 2.3 bundled with Mirador 2 open IIIF Image API 3 services.
 *
 * OpenSeadragon 2.3 recognises a v3 info.json (it has `protocol`) and builds request URLs that are
 * valid in v3 (size `max`, quality `default`), but it needs the service URI in `@id` and reads the
 * compliance level from a v2 profile array. In v3 the URI is in `id` and the profile is a string
 * such as `level1`. Without this, a v3 image service fails with "IIIF required parameters not
 * provided" and the viewer stays blank.
 *
 * OpenSeadragon also builds tile URLs from the service URI written inside info.json, not from where
 * info.json was fetched. A server may name itself by an internal host or over http:, and a proxy map
 * or the https: upgrade only changed where info.json was fetched, so the tiles would bypass both. When
 * the info.json URL is known, the service URI is taken from it.
 */
export function normalizeImageInformation<T>(data: T, url?: string): T {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return data;
  }
  const info = data as any;
  if (typeof url === 'string' && /\/info\.json$/.test(url)) {
    info['@id'] = url.slice(0, -'/info.json'.length);
  } else if (!info['@id'] && typeof info.id === 'string') {
    info['@id'] = info.id;
  }
  const level = typeof info.profile === 'string' ? /^level([012])$/.exec(info.profile) : null;
  if (level) {
    info.profile = [`http://iiif.io/api/image/2/level${level[1]}.json`];
  }
  return data;
}

/** Wraps `IIIFTileSource.configure` of an OpenSeadragon namespace once. */
export function installImageService3Support(openSeadragon: any) {
  const tileSource = openSeadragon && openSeadragon.IIIFTileSource;
  if (!tileSource || tileSource.prototype.__imageService3Support) {
    return;
  }
  const configure = tileSource.prototype.configure;
  tileSource.prototype.configure = function (data: unknown, url: string) {
    return configure.call(this, normalizeImageInformation(data, url), url);
  };
  tileSource.prototype.__imageService3Support = true;
}
