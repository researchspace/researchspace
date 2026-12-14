/**
 * Normalising IIIF Image API 3 information for the OpenSeadragon bundled with Mirador 2.
 */
import { expect } from 'chai';

import {
  normalizeImageInformation, installImageService3Support,
} from 'platform/components/iiif/mirador/ImageService3Support';

describe('Image API 3 support for Mirador', () => {
  it('copies the v3 id to @id and turns the profile level into a v2 profile array', () => {
    const info = normalizeImageInformation({
      '@context': 'http://iiif.io/api/image/3/context.json', id: 'https://iiif.example.org/a',
      type: 'ImageService3', protocol: 'http://iiif.io/api/image', profile: 'level0', width: 10, height: 8,
    });
    expect(info['@id']).to.equal('https://iiif.example.org/a');
    expect(info.profile).to.deep.equal(['http://iiif.io/api/image/2/level0.json']);
  });

  it('leaves v2 information unchanged', () => {
    const v2 = {
      '@context': 'http://iiif.io/api/image/2/context.json', '@id': 'https://iiif.example.org/b',
      profile: ['http://iiif.io/api/image/2/level2.json'], width: 10, height: 8,
    };
    expect(normalizeImageInformation(JSON.parse(JSON.stringify(v2)))).to.deep.equal(v2);
  });

  it('asks for tiles where info.json was fetched, not at the service URI written inside it', () => {
    // A server that names itself by an internal host over http:, fetched through a proxy map.
    const info = normalizeImageInformation(
      { '@context': 'http://iiif.io/api/image/2/context.json', '@id': 'http://iiif-internal:8182/iiif/2/a', width: 10, height: 10 },
      '/proxy/example/iiif/2/a/info.json'
    ) as any;
    expect(info['@id']).to.equal('/proxy/example/iiif/2/a');
    // Upgraded to https: by ResearchSpace, written as http: by the server.
    const v3 = normalizeImageInformation({ id: 'http://iiif.example.org/b', protocol: 'http://iiif.io/api/image', profile: 'level1' }, 'https://iiif.example.org/b/info.json') as any;
    expect(v3['@id']).to.equal('https://iiif.example.org/b');
  });

  it('wraps IIIFTileSource.configure once', () => {
    const seen: unknown[] = [];
    const osd = { IIIFTileSource: function () {} } as any;
    osd.IIIFTileSource.prototype.configure = (data: unknown) => { seen.push(data); return data; };
    installImageService3Support(osd);
    installImageService3Support(osd);
    const result = osd.IIIFTileSource.prototype.configure({ id: 'https://iiif.example.org/c' }, 'u');
    expect(result['@id']).to.equal('https://iiif.example.org/c');
    expect(seen).to.have.length(1);
  });
});
