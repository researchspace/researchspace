# ResearchSpace IIIF manifest fixture collection

Prepared 15 October 2026, before Stage A implementation. 79 inputs: 74 synthetic cases and 5 unchanged published IIIF snapshots. No ResearchSpace application code is changed.

## Start here

1. Read INDEX.md to choose cases.
2. Use catalog.json as the authoritative test catalogue. Each synthetic case also has input.json and expected.json together.
3. Run `python3 verify_collection.py` to check package integrity. This is NOT a IIIF validator or parser test.
4. Implement a small adapter from the future parser to the result contract below. Save one result per case in a JSON array.
5. Run `python3 check_results.py results.json` to check required outcomes, diagnostics and semantic projections. Narrative assertions in catalog.json require additional tests/manual review; they are not evaluated by this checker.

## Input and expected-result contract

Give the parser the ORIGINAL raw input bytes and the case's options. Raw input is necessary to detect duplicate JSON keys; passing JSON.parse output makes that case impossible to diagnose. The `input.json` name is intentional even for HTML, truncated JSON and root null/array cases.

Expected status means:
- accepted: usable parse; warnings/informational diagnostics may still be present.
- partial: retain inspectable model and independent usable canvases, with impaired content clearly marked.
- deferred: external painting content remains unresolved; pure parsing must not fetch it.
- rejected: no usable manifest model required.
- not-manifest: recognised or classified non-manifest input; do not reinterpret Image API info as a Presentation manifest.

Expected `presentationVersion` is the selected source family (2 or 3), not the image service version. For rejected cases it records the intended fixture family and the checker deliberately does not require a detected version. `canvasCount` counts ordered entries, including impaired entries, in the selected sequence for v2 or items for v3. It does not count unique IDs. The default v2 sequence is the first; preserve other sequences in the actual model.

Result adapter output:

```json
[
  {
    "id": "v3-minimal-service",
    "status": "accepted",
    "presentationVersion": 3,
    "canvasCount": 1,
    "diagnostics": [],
    "networkDuringPureParse": [],
    "projection": {
      "canvasIds": ["https://fixtures.example.org/canvas/1"],
      "canvasDimensions": [{"width": 1000, "height": 800}],
      "imageDimensions": [{"width": 1000, "height": 800}],
      "serviceIds": ["https://fixtures.example.org/image"],
      "serviceVersions": [3]
    }
  }
]
```

`projection` is a test adapter view, NOT a prescribed production model. Only fields present in expected.projection are required. Array order and length matter. canvasIds/canvasDimensions follow selected canvas order; imageDimensions follows painting-body order; serviceIds/serviceVersions enumerate recognised image services in document order. choiceOptionCount counts alternatives in the single tested Choice; sequenceCount counts v2 sequences; paintingCount counts painting annotations in the selected canvas. targetRectangles lists [x,y,width,height] in painting order in canvas units. Keep semantic projection values independent of raw-input traversal in the test adapter: derive them from the parser output.

Diagnostics require code, RFC 6901 JSON-pointer path, severity (info/warning/error) and scope (document/canvas/painting). Missing-property pointers deliberately identify an absent property. Empty path means document root. Match the required subset, not exact diagnostic wording or order. Extra diagnostics are allowed; narrative constraints explicitly disallow treating legal extensions as fatal errors. All codes and compatibility rules are proposed ResearchSpace policy, not standardised IIIF codes.

Strict mode means no documented compatibility repair; it is NOT a promise to perform full specification validation. Compatibility repairs in this pack are narrowly scoped: missing context inferred from unambiguous structure, selected singleton arrays, decimal dimension strings and relative IDs with an explicit source URL. Do not generalise them to arbitrary fields.

## Offline operation and external resources

Synthetic URLs use reserved example.org names. They are identifiers, not functioning image servers. Block all real networking during unit tests. The manifests alone are intended for parser tests, NOT end-to-end image rendering.

Published snapshots are saved byte-for-byte in sources/; URL, timestamp, context and SHA-256 are in sources/provenance.json. Images and other linked assets are not included. A published example is not independently certified by this pack as fully conformant.

`mockResponses` entries supply fake HTTP status/body or JSON for a separate resolver test. Pure parser calls must issue zero requests. The external-page-404 case has deferred parse status; RESOURCE_FETCH_FAILED is a later resolver expectation, not a pure-parser expectation. Resolver requests must match exact mocked URLs; unmatched requests fail. No context document needs downloading for compact-IIIF parsing. Authentication/CORS/proxy behaviour needs subsequent integration testing.

## Annotation invariants

Preserve canvas identities independently of manifest, image, service and ResearchSpace resource IDs. Do not collapse two canvases which reuse one image service. Canvas coordinates are not image pixels: 1000 x 800 canvas and 5000 x 4000 image must remain distinct. Fragments and SpecificResource targets must remain regions. Choices are alternatives; multiple painting annotations can compose a canvas. Unknown selectors may be retained but cannot silently become whole-canvas geometry.

Annotation eligibility and Mirador rendering are intentionally not asserted as universal booleans here: parsing valid geometry does not demonstrate that the current viewer/storage adapter implements it. Narrative assertions mark cases that must block annotation until missing identity/geometry is resolved.

## Provenance and rights

Synthetic fixtures and the test utilities were authored for this task and are not museum records. Published files retain their original identifiers and any embedded rights/attribution. No rights to linked media are granted by this collection. Source metadata provenance is retained; consult the source providers before redistributing their imagery. The official Choice recipe credits Wellcome Collection imagery under CC BY-NC 4.0; no image bytes are included.

Primary references:
- https://iiif.io/api/presentation/2.1/
- https://iiif.io/api/presentation/3.0/
- https://iiif.io/api/image/3.0/
- https://iiif.io/api/presentation/2.1/example/fixtures/1/manifest.json
- https://iiif.io/api/cookbook/recipe/0001-mvm-image/
- https://iiif.io/api/cookbook/recipe/0005-image-service/
- https://iiif.io/api/cookbook/recipe/0033-choice/
- https://iiif.io/api/cookbook/recipe/0004-canvas-size/

## Scope and remaining gaps

This is a starting regression corpus, not exhaustive conformance certification. Stage A remains unimplemented. The diagnostic checker checks a proposed contract, not an existing implementation. The fixtures cover normal compact v2/v3 JSON, not arbitrary JSON-LD expansion or aliasing. Context redefinition is explicitly rejected. Full authentication workflows, redirects/SSRF policy, CORS, byte/depth limits, cyclic reference resolution, Range navigation, audio/video timelines, SVG clipping, image decoding, and browser annotation round trips need separate integration/extended fixtures. The 2000-canvas input is a moderate stress case, not a universal performance benchmark. No live availability assertion is made for upstream URLs after snapshot retrieval.
