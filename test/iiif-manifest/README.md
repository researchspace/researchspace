# Stage A: isolated IIIF manifest parsing

This change adds an inspection-oriented, synchronous parser for compact IIIF Presentation 2.x and 3 JSON. It does not change FileInput, ManifestBuilder, ImageRegionEditor, Mirador, RDF storage or annotation persistence.

## Run the tests

With the repository's development dependencies installed (TypeScript 5.4.5):

```sh
npm run test:iiif-manifest
```

The command compiles the parser with TypeScript strict checking, ES5 output and the DOM/ES2015 libraries used by ResearchSpace. Compilation uses an isolated temporary output directory, which is removed afterwards. No browser, application server, Java build or network service is required. Node 20 or newer is required, as in the repository package.json.

If installing the full legacy application dependency tree is inconvenient, install only the matching compiler outside the repository:

```sh
npm install --prefix /tmp/rs-iiif-tools --ignore-scripts --no-audit --no-fund typescript@5.4.5
IIIF_TEST_TYPESCRIPT=/tmp/rs-iiif-tools/node_modules/typescript/bin/tsc npm run test:iiif-manifest
```

`IIIF_TEST_RESULTS=/absolute/path/results.json` optionally saves the complete report. The report object contains `fixtureCount`, `additionalChecks`, `failures` and `results` (the array accepted by fixtures/check_results.py).

## Gap cases and known issues

`fixtures/gaps/catalog.json` holds cases added after review of this branch, kept apart from `catalog.json`
so the original expectations stay untouched. They use the same contract, plus `forbiddenDiagnostics`
(codes that must not appear) and the projection fields `targetUnits`, `manifestLabel` and `canvasEligibility`.

All gap cases pass now; each fixed one keeps its original description under `fixed`. A case with `knownIssue` states the intended behaviour and is expected to fail until the parser is fixed.
The runner lists these with the reason each one fails, and does not count them as failures. Once a known
issue passes, the run fails with `UNEXPECTED PASS` so the flag is removed. Cases without `knownIssue`
(for example `v3-duplicate-key-in-metadata-strict`) are guards that must keep passing.

Browser-level tests for fetching manifests and image information live in `src/test/web/iiif` and use the
fake IIIF server in `test/iiif-server`.

## What is tested

- All **79 original fixture inputs and expectations**, including five untouched official snapshots.
- **46 additional executable checks**, including semantic assertions originally recorded only in prose.
- Original text/source preservation, no network calls, geometry and identity separation, extension decoys, multilingual values, partial failure isolation, duplicate identity blocking, choices/composition, external references, sequence selection, service version conflicts, strict compatibility boundaries, unsafe URLs, escaped duplicate JSON keys and input bounds.
- The 2,000-canvas test records timing for observation without a machine-dependent threshold.

The runner computes projections from actual parser output. The parser never receives case IDs, filenames, expected results or mocked HTTP responses. Network APIs are replaced by throwing guards during execution. Missing expected diagnostics or different statuses/counts/projections fail the run. Extra diagnostics are allowed by the original fixture contract.

The original catalogue and per-case expected files were not weakened or rewritten to achieve passing results. fixtures/README.md describes the original pre-implementation catalogue; fixtures/VALIDATION.md records the earlier packaging checks, not current parser verification.

## API

```ts
import { parseManifest } from 'platform/data/iiif/manifest';

const result = parseManifest(jsonText, {
  mode: 'compatibility',
  sourceUrl: 'https://example.org/object/manifest.json',
});

if (result.manifest) {
  const inspection = result.manifest.canvases.map(canvas => ({
    id: canvas.id,
    width: canvas.width,
    height: canvas.height,
    paintingCount: canvas.paintings.length,
    annotationEligibility: canvas.annotationEligibility,
    blockers: canvas.annotationBlockers,
  }));
}
```

Supply original text, not a pre-parsed object: standard JSON.parse discards evidence of duplicate property names. The parser returns rawText exactly as supplied and the parsed original source. It constructs model fields explicitly; it never merges manifest extension objects into application configuration.

`status` distinguishes accepted, partial, deferred, rejected and not-manifest. Warnings do not automatically imply invalid JSON or invalid IIIF. Unknown content types/selectors remain available in `raw`; image-focused processing reports limitations. Generic inline non-image bodies need not have an ID.

`annotationEligibility: requires-viewer-check` is intentionally NOT permission to create annotations. Stage B/D must establish viewer and storage support. `blocked` indicates unresolved identity/geometry/content. Missing or duplicate IDs, invalid dimensions, unsupported target geometry, unavailable painting pages and unsupported bodies are conservatively blocked. Canvas dimensions never fall back to image-service dimensions.

## Important boundaries

- Strict mode rejects the explicitly documented compatibility repairs (missing context, structural singleton lists, numeric dimension strings, relative IDs, v3 labels given as plain strings, `pct:` fragment units, duplicate keys inside descriptive properties). It is not a full IIIF conformance validator; schema requirements outside the consumed subset are not certified.
- Labels/metadata are text values. **Render with React text interpolation or textContent, never innerHTML.** The UNSAFE_HTML diagnostic is a warning detector, not an HTML sanitizer. Raw content is preserved for inspection.
- All services are retained; recognised image services are distinguished from authentication and unknown services. Version signals are independent of Presentation version. Complete service URLs are retained without decoding or re-encoding.
- Inline context redefinitions of interpreted terms are rejected conservatively, including an equivalent explicit remapping. The keywords `@language`, `@direction`, `@version`, `@vocab` and `@protected` are allowed; `@base` and other keywords are not. Unknown context URLs are not dereferenced. Full JSON-LD expansion, custom aliases and interpretation of arbitrary remote context overrides are outside scope.
- External annotation pages/lists are retained; painting-page references produce deferred results. `resolveExternal` is accepted for catalogue compatibility but never triggers networking. No resolver is implemented in Stage A.
- HTTP(S) identifiers are supported. Raw identifiers remain in source even if transport/identity validation fails. Relative references require an explicit HTTP(S) source URL in compatibility mode; browser location and upload filename are never used as a base. URL validation is not a server-side SSRF policy.
- Input limits default to 16 Mi UTF-16 code units, nesting depth 128 and 200,000 object/array containers. Limits are configurable; the preflight scan is iterative. There are no byte-stream/network limits because loading belongs to a later stage.
- Multiple v2 sequences are retained. Select one using sequenceIndex (default 0). Duplicates within a sequence block annotation; the same canvas appearing in different sequences is not rejected solely for that reuse.
- SpecificResource painting bodies are read through their embedded source, with the selector kept on the body (`selector`); applying that selector is up to the viewer. Range navigation, SVG geometry, arbitrary audio/video presentation, image loading and persisted annotation round trips remain later work. Unsupported bodies and selectors are retained and reported.

## Verification performed for this patch

TypeScript 5.4.5 compilation succeeded with strict checking and the repository's ES5/library target. All 79 fixtures and 46 additional checks passed. The complete ResearchSpace build and browser/e2e suite were not run; this independent additive module is not yet wired into the application.
