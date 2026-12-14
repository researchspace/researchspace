/**
 * Copyright (c) 2026 ResearchSpace contributors.
 *
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * A group shown in the viewer: external manifests (not imported) and images in ResearchSpace, in a
 * set order, joined into one sequence.
 */
import { expect } from 'chai';
import * as Kefir from 'kefir';

import { Rdf } from 'platform/api/rdf';

import {
  parseManifestList, sourcesFromBindings, canvasesOfManifest, loadExternalPart, loadServicePart, composeGroup,
  groupViewType, escapeHtml, GroupPart, GroupCanvas,
} from 'platform/data/iiif/ManifestGroup';

const v3 = (id: string, canvases: Array<{ id: string; label?: string; service?: string; width?: number; height?: number }>, extra: any = {}) =>
  JSON.stringify({
    '@context': 'http://iiif.io/api/presentation/3/context.json',
    id,
    type: 'Manifest',
    label: { en: [`Manifest ${id}`] },
    items: canvases.map((c) => ({
      id: c.id,
      type: 'Canvas',
      ...(c.label ? { label: { none: [c.label] } } : {}),
      ...(c.width ? { width: c.width, height: c.height } : {}),
      items: [{
        id: `${c.id}/page`,
        type: 'AnnotationPage',
        items: c.service ? [{
          id: `${c.id}/anno`,
          type: 'Annotation',
          motivation: 'painting',
          target: c.id,
          body: {
            id: `${c.service}/full/max/0/default.jpg`,
            type: 'Image',
            format: 'image/jpeg',
            service: [{ id: c.service, type: 'ImageService2', profile: 'level2' }],
          },
        }] : [],
      }],
    })),
    ...extra,
  });

const valueOf = <T>(stream: Kefir.Observable<T>): Promise<T> =>
  new Promise((resolve, reject) => stream.take(1).observe({ value: resolve, error: reject }));

const external = (url: string, canvases: GroupCanvas[], extra: Partial<GroupPart> = {}): GroupPart => ({
  source: { kind: 'manifest', url },
  canvases,
  skipped: 0,
  ...extra,
});

const canvas = (id: string, internal = false): GroupCanvas => ({
  id, serviceUri: `https://iiif.example.org/${encodeURIComponent(id)}`, width: 100, height: 200, internal,
});

describe('ManifestGroup', () => {
  describe('parseManifestList', () => {
    it('reads a JSON array, or URLs separated by spaces or commas', () => {
      expect(parseManifestList('["https://a.org/1.json", " https://b.org/2.json "]')).to.deep.equal([
        'https://a.org/1.json', 'https://b.org/2.json',
      ]);
      expect(parseManifestList('https://a.org/1.json,\n https://b.org/2.json')).to.deep.equal([
        'https://a.org/1.json', 'https://b.org/2.json',
      ]);
      expect(parseManifestList(['https://a.org/1.json'])).to.deep.equal(['https://a.org/1.json']);
      expect(parseManifestList(undefined)).to.deep.equal([]);
    });

    it('refuses a broken JSON array', () => {
      expect(() => parseManifestList('["https://a.org/1.json"')).to.throw(/not a valid JSON array/);
    });
  });

  describe('sourcesFromBindings', () => {
    it('orders by ?order, keeping the query order for ties and rows without one', () => {
      const rows = [
        { image: { value: 'http://rs/img/c' } },
        { image: { value: 'http://rs/img/b' }, order: { value: '2' } },
        { manifest: { value: 'https://a.org/m.json' }, order: { value: '1' }, label: { value: 'A' } },
        { image: { value: 'http://rs/img/d' }, order: { value: '2' } },
        { other: { value: 'ignored' } },
      ];
      expect(sourcesFromBindings(rows)).to.deep.equal([
        { kind: 'manifest', url: 'https://a.org/m.json', label: 'A' },
        { kind: 'image', iri: 'http://rs/img/b', label: undefined },
        { kind: 'image', iri: 'http://rs/img/d', label: undefined },
        { kind: 'image', iri: 'http://rs/img/c', label: undefined },
      ]);
    });

    it('takes only IRIs as images', () => {
      // As SparqlClient returns them (Rdf nodes), and as SPARQL JSON results give them.
      const rows = [
        { image: Rdf.literal('not an iri> } ') }, { image: Rdf.bnode('b1') }, { image: Rdf.iri('http://rs/img/1') },
        { image: { value: 'not an iri either', type: 'literal' } }, { image: { value: 'http://rs/img/2', type: 'uri' } },
      ];
      expect(sourcesFromBindings(rows)).to.deep.equal([
        { kind: 'image', iri: 'http://rs/img/1', label: undefined }, { kind: 'image', iri: 'http://rs/img/2', label: undefined },
      ]);
    });

    it('reads image services as ?service', () => {
      expect(sourcesFromBindings([{ service: { value: 'https://img.org/iiif/2/a' }, label: { value: 'A' } }])).to.deep.equal([
        { kind: 'service', url: 'https://img.org/iiif/2/a', label: 'A' },
      ]);
    });

    it('keeps the query order when no row has an order', () => {
      const rows = [{ image: { value: 'http://rs/img/2' } }, { image: { value: 'http://rs/img/1' } }];
      expect(sourcesFromBindings(rows).map((s: any) => s.iri)).to.deep.equal(['http://rs/img/2', 'http://rs/img/1']);
    });
  });

  describe('canvasesOfManifest', () => {
    it('takes the canvases with a IIIF image in the manifest order, sized as the canvas, and counts the others', () => {
      const text = v3('https://a.org/m.json', [
        { id: 'https://a.org/c2', label: 'second listed first', service: 'https://img.a.org/2', width: 300, height: 400 },
        { id: 'https://a.org/blank' },
        { id: 'https://a.org/c1', service: 'https://img.a.org/1' },
      ]);
      const { canvases, skipped, summary } = canvasesOfManifest(text, 'https://a.org/m.json');
      expect(canvases.map((c) => c.id)).to.deep.equal(['https://a.org/c2', 'https://a.org/c1']);
      expect(canvases[0]).to.include({ label: 'second listed first', serviceUri: 'https://img.a.org/2', width: 300, height: 400, internal: false });
      expect(canvases[1].width).to.equal(undefined);
      expect(skipped).to.equal(1);
      expect(summary.label).to.equal('Manifest https://a.org/m.json');
    });

    it('refuses what is not a manifest', () => {
      const collection = JSON.stringify({ '@context': 'http://iiif.io/api/presentation/3/context.json', id: 'x', type: 'Collection', items: [] });
      expect(() => canvasesOfManifest(collection, 'https://a.org/c.json')).to.throw(/not a manifest/);
    });
  });

  describe('loadExternalPart', () => {
    it('asks the image service for the size of a canvas the manifest gives none for', async () => {
      const asked: string[] = [];
      const part = await valueOf(loadExternalPart({ kind: 'manifest', url: 'https://a.org/m.json' }, {
        fetchText: () => Promise.resolve(v3('https://a.org/m.json', [{ id: 'https://a.org/c1', service: 'https://img.a.org/1' }])),
        queryInformation: (uri) => {
          asked.push(uri);
          return Kefir.constant({ bounds: { width: 1551, height: 2159 }, version: 2 as const });
        },
      }));
      expect(asked).to.deep.equal(['https://img.a.org/1']);
      expect(part.error).to.equal(undefined);
      expect(part.canvases[0]).to.include({ width: 1551, height: 2159 });
    });

    for (const [what, text, reason] of [
      ['an HTML page', '<html><body>Please sign in</body></html>', 'it could not be read as a IIIF manifest'],
      ['a IIIF collection', JSON.stringify({ '@context': 'http://iiif.io/api/presentation/3/context.json', id: 'https://a.org/c', type: 'Collection', items: [] }), 'not a manifest'],
      ['JSON that is not IIIF', '{"error": "not found"}', 'manifest'],
    ]) {
      it(`reports ${what} in the part, and finishes`, async () => {
        const part = await valueOf(loadExternalPart({ kind: 'manifest', url: 'https://a.org/x' }, {
          fetchText: () => Promise.resolve(text),
        }));
        expect(part.canvases).to.deep.equal([]);
        expect(part.error).to.contain('Manifest https://a.org/x: ').and.contain(reason);
      });
    }

    it('reports a manifest that cannot be fetched in the part, without failing', async () => {
      const part = await valueOf(loadExternalPart({ kind: 'manifest', url: 'https://down.org/m.json' }, {
        fetchText: () => Promise.reject(new Error('the server answered 404')),
      }));
      expect(part.canvases).to.deep.equal([]);
      expect(part.error).to.equal('Manifest https://down.org/m.json: the server answered 404');
    });
  });

  describe('loadServicePart', () => {
    it('makes one canvas of an image service, sized by its info.json, given with or without /info.json', async () => {
      const asked: string[] = [];
      const part = await valueOf(loadServicePart({ kind: 'service', url: 'https://img.org/iiif/2/SFF_D_1353/info.json', label: 'Blatt 2' }, {
        queryInformation: (uri) => {
          asked.push(uri);
          return Kefir.constant({ bounds: { width: 3000, height: 4000 }, version: 2 as const });
        },
      }));
      expect(asked).to.deep.equal(['https://img.org/iiif/2/SFF_D_1353']);
      expect(part.error).to.equal(undefined);
      expect(part.canvases).to.deep.equal([{
        id: 'https://img.org/iiif/2/SFF_D_1353', label: 'Blatt 2', serviceUri: 'https://img.org/iiif/2/SFF_D_1353',
        width: 3000, height: 4000, version: 2, internal: false,
      }]);
    });

    it('asks through the proxy map', async () => {
      const asked: string[] = [];
      await valueOf(loadServicePart({ kind: 'service', url: 'https://img.org/iiif/2/x' }, {
        proxyMap: { 'https://img.org/': '/proxy/img/' },
        queryInformation: (uri) => { asked.push(uri); return Kefir.constant({ bounds: { width: 1, height: 1 }, version: 3 as const }); },
      }));
      expect(asked).to.deep.equal(['/proxy/img/iiif/2/x']);
    });

    it('reports a service whose information cannot be read, or that is not an http(s) URL, in the part', async () => {
      const failing = await valueOf(loadServicePart({ kind: 'service', url: 'https://img.org/iiif/2/missing' }, {
        queryInformation: () => Kefir.constantError<any>(new Error('the server answered 404')),
      }));
      expect(failing.canvases).to.deep.equal([]);
      expect(failing.error).to.equal('Image service https://img.org/iiif/2/missing: the server answered 404');
      const odd = await valueOf(loadServicePart({ kind: 'service', url: 'not a url' }));
      expect(odd.error).to.contain('not an http(s) URL');
    });
  });

  describe('composeGroup', () => {
    const credited = (url: string, credit: string, rights?: string): Partial<GroupPart> => ({
      summary: { id: url, label: `Label of ${url}`, creditLine: credit, rights, canvases: [] },
      label: `Label of ${url}`,
    });

    it('joins the canvases of all sources in order into one read-only sequence', () => {
      const group = composeGroup({
        id: 'http://rs/group',
        label: 'RKD 216842',
        parts: [
          external('https://a.org/1.json', [canvas('https://a.org/c1')], credited('https://a.org/1.json', 'Provided by A', 'https://creativecommons.org/licenses/by/4.0/')),
          external('https://b.org/2.json', [canvas('https://b.org/c1'), canvas('https://b.org/c2')], credited('https://b.org/2.json', 'Provided by <B>')),
        ],
      });
      const manifest: any = group.manifest;
      const ids = manifest.sequences[0].canvases.map((c: any) => c['@id']);
      expect(ids).to.deep.equal(['https://a.org/c1', 'https://b.org/c1', 'https://b.org/c2']);
      expect(group.readOnly).to.equal(true);
      expect(group.canvasCount).to.equal(3);
      expect(group.layout).to.equal('individuals');
      // Each canvas keeps its own source's credit line, licence and link.
      expect(manifest.sequences[0].canvases[0]).to.include({
        attribution: 'Provided by A', license: 'https://creativecommons.org/licenses/by/4.0/', related: 'https://a.org/1.json',
      });
      expect(manifest.sequences[0].canvases[1].attribution).to.equal('Provided by &lt;B&gt;');
      // Licences differ, so the group itself has none; the info panel lists each source.
      expect(manifest.license).to.equal(undefined);
      expect(manifest.attribution).to.equal('Provided by A; Provided by &lt;B&gt;');
      expect(manifest.metadata.map((m: any) => m.label)).to.deep.equal(['Source 1', 'Source 2']);
      expect(manifest.metadata[1].value).to.contain('Provided by &lt;B&gt;').and.not.contain('<B>');
      expect(manifest.metadata[0].value).to.contain('<a href="https://a.org/1.json"');
    });

    it('keeps canvas ids unique when a source is listed twice', () => {
      const part = external('https://a.org/1.json', [canvas('https://a.org/c1')]);
      const manifest: any = composeGroup({ id: 'http://rs/group', label: 'Twice', parts: [part, part] }).manifest;
      expect(manifest.sequences[0].canvases.map((c: any) => c['@id'])).to.deep.equal([
        'https://a.org/c1', 'https://a.org/c1%23group-2',
      ]);
    });

    it('shows an image record listed twice once, and says so', () => {
      const internal: GroupPart = { source: { kind: 'image', iri: 'http://rs/img/1' }, label: 'Folio 1', canvases: [canvas('http://rs/img/1', true)], skipped: 0 };
      const group = composeGroup({ id: 'http://rs/g', label: 'G', parts: [internal, internal] });
      const manifest: any = group.manifest;
      expect(manifest.sequences[0].canvases.map((c: any) => c['@id'])).to.deep.equal(['http://rs/img/1']);
      expect(group.readOnly).to.equal(false);
      expect(group.problems).to.deep.equal(['Folio 1: 1 of its images is already in the group and shown once']);
    });

    it('gives Mirador canvas ids without a fragment, which it would read as a region', () => {
      const manifest: any = composeGroup({
        id: 'http://rs/g', label: 'G', parts: [external('https://a.org/1.json', [canvas('https://a.org/1.json#canvas-1'), canvas('https://a.org/1.json#canvas-2')])],
      }).manifest;
      const canvases = manifest.sequences[0].canvases;
      expect(canvases.map((c: any) => c['@id'])).to.deep.equal(['https://a.org/1.json%23canvas-1', 'https://a.org/1.json%23canvas-2']);
      expect(canvases[0].images[0].on).to.equal('https://a.org/1.json%23canvas-1');
    });

    it('lays the group out as asked, else as the first source declares', () => {
      const paged = external('https://a.org/1.json', [canvas('https://a.org/c1')], {
        summary: { canvases: [], layout: 'paged', viewingDirection: 'right-to-left' },
      });
      const declared: any = composeGroup({ id: 'http://rs/g', label: 'G', parts: [paged] });
      expect(declared.layout).to.equal('paged');
      expect(declared.manifest.sequences[0].viewingHint).to.equal('paged');
      expect(declared.manifest.viewingDirection).to.equal('right-to-left');
      expect(composeGroup({ id: 'http://rs/g', label: 'G', parts: [paged], layout: 'continuous' }).layout).to.equal('continuous');
    });

    it('is annotatable only when every canvas is an image in ResearchSpace', () => {
      const internal: GroupPart = { source: { kind: 'image', iri: 'http://rs/img/1' }, canvases: [canvas('http://rs/img/1', true)], skipped: 0 };
      expect(composeGroup({ id: 'http://rs/g', label: 'G', parts: [internal] }).readOnly).to.equal(false);
      expect(composeGroup({
        id: 'http://rs/g', label: 'G', parts: [internal, external('https://a.org/1.json', [canvas('https://a.org/c1')])],
      }).readOnly).to.equal(true);
    });

    it('lists the sources that could not be shown, and shows the rest', () => {
      const group = composeGroup({
        id: 'http://rs/g',
        label: 'G',
        parts: [
          external('https://down.org/m.json', [], { error: 'Manifest https://down.org/m.json: the server answered 404' }),
          external('https://a.org/1.json', [canvas('https://a.org/c1')], { skipped: 2, label: 'A' }),
        ],
      });
      expect(group.canvasCount).to.equal(1);
      expect(group.problems).to.deep.equal([
        'Manifest https://down.org/m.json: the server answered 404',
        'A: 2 of its images could not be shown',
      ]);
    });
  });

  describe('groupViewType', () => {
    it('opens in the view asked for, else the one the layout suggests for a read-only group, else the image view', () => {
      expect(groupViewType('gallery', 'paged', true)).to.equal('ThumbnailsView');
      expect(groupViewType(undefined, 'paged', true)).to.equal('BookView');
      expect(groupViewType(undefined, 'continuous', true)).to.equal('ScrollView');
      expect(groupViewType(undefined, 'paged', false)).to.equal('ImageView');
    });
  });

  it('escapes text for the info panel', () => {
    expect(escapeHtml('<img src=x onerror="a">&\'')).to.equal('&lt;img src=x onerror=&quot;a&quot;&gt;&amp;&#39;');
  });
});
