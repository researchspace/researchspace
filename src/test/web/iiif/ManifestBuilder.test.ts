/**
 * Copyright (c) 2026 ResearchSpace contributors.
 *
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * The viewer's manifest: one builder for every kind of image, laid out as the images' own
 * manifest declares.
 */
import { expect } from 'chai';

import {
  composeManifest, viewerLayoutOf, ViewerCanvas,
} from 'platform/data/iiif/ManifestBuilder';
import { ManifestSummary } from 'platform/data/iiif/ManifestSummary';

const canvas = (n: number, extra: Partial<ViewerCanvas> = {}): ViewerCanvas => ({
  id: `http://example.org/image/${n}`,
  label: `Page ${n}`,
  serviceUri: `https://iiif.example.org/p${n}`,
  width: 1000 + n,
  height: 800,
  ...extra,
});

const summary = (extra: Partial<ManifestSummary> = {}): ManifestSummary => ({
  id: 'https://example.org/manifest.json',
  canvases: [],
  ...extra,
});

const sequenceOf = (manifest: any) => manifest.sequences[0];

describe('ManifestBuilder', () => {
  describe('composeManifest', () => {
    it('writes a Presentation 2 manifest with the canvases in the order given', () => {
      const manifest: any = composeManifest({
        id: 'http://example.org/book', label: 'Book', canvases: [canvas(3), canvas(1), canvas(2)],
      });
      expect(manifest['@context']).to.equal('http://iiif.io/api/presentation/2/context.json');
      expect(manifest['@id']).to.equal('http://example.org/book/manifest.json');
      expect(manifest.label).to.equal('Book');
      expect(manifest.sequences).to.have.length(1);
      expect(sequenceOf(manifest).canvases.map((c: any) => c['@id'])).to.deep.equal(
        [3, 1, 2].map((n) => `http://example.org/image/${n}`)
      );
    });

    it('paints each canvas with its image service, at the full image size', () => {
      const [c]: any[] = sequenceOf(composeManifest({ id: 'urn:b', label: 'B', canvases: [canvas(1)] })).canvases;
      expect([c.label, c.width, c.height]).to.deep.equal(['Page 1', 1001, 800]);
      const [image] = c.images;
      expect([image.motivation, image.on]).to.deep.equal(['sc:painting', 'http://example.org/image/1']);
      expect(image.resource.service['@id']).to.equal('https://iiif.example.org/p1');
      expect(image.resource['@id']).to.equal('https://iiif.example.org/p1/full/full/0/default.jpg');
    });

    it('asks an Image API 3 service for "max", which replaced "full"', () => {
      const [c]: any[] = sequenceOf(
        composeManifest({ id: 'urn:b', label: 'B', canvases: [canvas(1, { version: 3 })] })
      ).canvases;
      expect(c.images[0].resource['@id']).to.equal('https://iiif.example.org/p1/full/max/0/default.jpg');
    });

    it('declares no layout unless given one', () => {
      const manifest: any = composeManifest({ id: 'urn:b', label: 'B', canvases: [canvas(1), canvas(2)] });
      expect([manifest.viewingHint, sequenceOf(manifest).viewingHint, manifest.viewingDirection]).to.deep.equal(
        [undefined, undefined, undefined]
      );
    });

    it('lays out facing pages with their reading direction, and marks the pages outside the sequence', () => {
      const manifest: any = composeManifest({
        id: 'urn:b', label: 'B', layout: 'paged', viewingDirection: 'right-to-left',
        canvases: [canvas(1, { nonPaged: true }), canvas(2), canvas(3)],
      });
      const sequence = sequenceOf(manifest);
      expect([sequence.viewingHint, sequence.viewingDirection, manifest.viewingDirection]).to.deep.equal(
        ['paged', 'right-to-left', 'right-to-left']
      );
      expect(sequence.canvases.map((c: any) => c.viewingHint)).to.deep.equal(['non-paged', undefined, undefined]);
    });

    it('marks no page as non-paged when the canvases are not shown as pages', () => {
      const manifest: any = composeManifest({
        id: 'urn:b', label: 'B', canvases: [canvas(1, { nonPaged: true }), canvas(2)],
      });
      expect(sequenceOf(manifest).canvases[0].viewingHint).to.equal(undefined);
    });

    it('declares a continuous or individuals layout as given', () => {
      const of = (layout: 'continuous' | 'individuals') =>
        sequenceOf(composeManifest({ id: 'urn:b', label: 'B', layout, canvases: [canvas(1), canvas(2)] })).viewingHint;
      expect([of('continuous'), of('individuals')]).to.deep.equal(['continuous', 'individuals']);
    });

    it('credits, licenses and links an imported manifest, and keeps the default attribution for local images', () => {
      const imported: any = composeManifest({
        id: 'urn:b', label: 'Record', canvases: [canvas(1)],
        source: summary({ summary: 'About', creditLine: 'Library', rights: 'http://creativecommons.org/licenses/by/4.0/' }),
      });
      expect([imported.description, imported.attribution, imported.license, imported.related]).to.deep.equal([
        'About', 'Library', 'http://creativecommons.org/licenses/by/4.0/', 'https://example.org/manifest.json',
      ]);
      const local: any = composeManifest({ id: 'urn:b', label: 'Record', canvases: [canvas(1)] });
      expect([local.description, local.attribution, local.license]).to.deep.equal(['Record', 'Provided by the ...', undefined]);
    });

    it("links ResearchSpace's stored copy of an imported manifest, and nothing for local images", () => {
      const imported: any = composeManifest({
        id: 'urn:b', label: 'Record', canvases: [canvas(1)], source: summary(),
        storedCopy: '/rest/data/file?fileName=m.json&storage=images',
      });
      expect(imported.seeAlso).to.deep.equal({
        '@id': '/rest/data/file?fileName=m.json&storage=images', format: 'application/ld+json',
        label: 'Stored copy of the IIIF manifest',
      });
      expect((composeManifest({ id: 'urn:b', label: 'Record', canvases: [canvas(1)] }) as any).seeAlso).to.equal(undefined);
    });
  });

  describe('viewerLayoutOf', () => {
    const page = (sourceKey: string | undefined, source?: ManifestSummary) => ({ sourceKey, source });
    const book = summary({ layout: 'paged', viewingDirection: 'right-to-left' });

    it('takes the layout and direction declared by the manifest the pages come from', () => {
      expect(viewerLayoutOf([page('a.json', book), page('a.json', book), page('a.json', book)])).to.deep.equal({
        layout: 'paged', viewingDirection: 'right-to-left',
      });
      expect(viewerLayoutOf([page('a.json', summary({ layout: 'continuous' })), page('a.json')])).to.deep.equal({
        layout: 'continuous',
      });
    });

    it('lays out nothing when the manifest declares no layout', () => {
      expect(viewerLayoutOf([page('a.json', summary()), page('a.json', summary())])).to.deep.equal({});
    });

    it('lays out nothing for a single image, images of several manifests, or images from no manifest', () => {
      expect(viewerLayoutOf([page('a.json', book)])).to.deep.equal({});
      expect(viewerLayoutOf([page('a.json', book), page('b.json', book)])).to.deep.equal({});
      expect(viewerLayoutOf([page('a.json', book), page(undefined)])).to.deep.equal({});
      expect(viewerLayoutOf([page(undefined), page(undefined)])).to.deep.equal({});
      expect(viewerLayoutOf([])).to.deep.equal({});
    });
  });
});
