# Fixture index

Expected diagnostics are proposed ResearchSpace policy, not IIIF standard error codes.

| Case | Origin/category | Expected result | Canvases | Required diagnostics |
|---|---|---|---:|---|
| v2-minimal-service | synthetic/valid | accepted | 1 | — |
| v2-direct-image | synthetic/valid | accepted | 1 | — |
| v2-canvas-image-size-difference | synthetic/valid | accepted | 1 | — |
| v2-extensions-and-decoys | synthetic/valid | accepted | 1 | — |
| v2-multilingual-label | synthetic/valid | accepted | 1 | — |
| v2-two-canvases | synthetic/valid | accepted | 2 | — |
| v2-missing-label | synthetic/recoverable | accepted | 1 | MISSING_LABEL |
| v2-missing-context | synthetic/recoverable | accepted | 1 | VERSION_INFERRED |
| v2-context-version-conflict | synthetic/invalid | rejected | None | VERSION_CONFLICT |
| v2-missing-canvas-id | synthetic/invalid | partial | 1 | MISSING_CANVAS_ID |
| v2-duplicate-canvas-id | synthetic/invalid | partial | 2 | DUPLICATE_CANVAS_ID |
| v2-invalid-canvas-dimensions | synthetic/invalid | partial | 1 | INVALID_DIMENSION, INVALID_DIMENSION |
| v2-missing-canvas-dimensions | synthetic/invalid | partial | 1 | MISSING_CANVAS_DIMENSIONS |
| v2-unknown-service | synthetic/unsupported | accepted | 1 | UNRECOGNISED_SERVICE |
| v2-wrong-target | synthetic/invalid | partial | 1 | TARGET_CANVAS_MISMATCH |
| v2-one-broken-one-good-canvas | synthetic/invalid | partial | 2 | MISSING_PAINTING_BODY |
| v2-fragment-target | synthetic/valid | accepted | 1 | — |
| v2-unsafe-metadata-html | synthetic/security | accepted | 1 | UNSAFE_HTML |
| v2-service-lookup-offline | synthetic/valid | accepted | 1 | — |
| v3-minimal-service | synthetic/valid | accepted | 1 | — |
| v3-direct-image | synthetic/valid | accepted | 1 | — |
| v3-canvas-image-size-difference | synthetic/valid | accepted | 1 | — |
| v3-extensions-and-decoys | synthetic/valid | accepted | 1 | — |
| v3-multilingual-label | synthetic/valid | accepted | 1 | — |
| v3-two-canvases | synthetic/valid | accepted | 2 | — |
| v3-missing-label | synthetic/recoverable | accepted | 1 | MISSING_LABEL |
| v3-missing-context | synthetic/recoverable | accepted | 1 | VERSION_INFERRED |
| v3-context-version-conflict | synthetic/invalid | rejected | None | VERSION_CONFLICT |
| v3-missing-canvas-id | synthetic/invalid | partial | 1 | MISSING_CANVAS_ID |
| v3-duplicate-canvas-id | synthetic/invalid | partial | 2 | DUPLICATE_CANVAS_ID |
| v3-invalid-canvas-dimensions | synthetic/invalid | partial | 1 | INVALID_DIMENSION, INVALID_DIMENSION |
| v3-missing-canvas-dimensions | synthetic/invalid | partial | 1 | MISSING_CANVAS_DIMENSIONS |
| v3-unknown-service | synthetic/unsupported | accepted | 1 | UNRECOGNISED_SERVICE |
| v3-wrong-target | synthetic/invalid | partial | 1 | TARGET_CANVAS_MISMATCH |
| v3-one-broken-one-good-canvas | synthetic/invalid | partial | 2 | MISSING_PAINTING_BODY |
| v3-fragment-target | synthetic/valid | accepted | 1 | — |
| v3-unsafe-metadata-html | synthetic/security | accepted | 1 | UNSAFE_HTML |
| v3-service-lookup-offline | synthetic/valid | accepted | 1 | — |
| v2-multiple-sequences | synthetic/valid | accepted | 2 | — |
| v2-choice | synthetic/valid | accepted | 1 | — |
| v2-image-service-3 | synthetic/compatibility | accepted | 1 | — |
| v3-image-service-2 | synthetic/valid | accepted | 1 | — |
| v3-services-auth-before-image | synthetic/valid | accepted | 1 | — |
| v3-choice | synthetic/valid | accepted | 1 | — |
| v3-composite-two-images | synthetic/valid | accepted | 1 | — |
| v3-specific-resource-target | synthetic/valid | accepted | 1 | — |
| v3-unknown-selector | synthetic/unsupported | accepted | 1 | UNSUPPORTED_SELECTOR |
| v3-body-array | synthetic/valid | accepted | 1 | — |
| v3-non-image-painting | synthetic/unsupported | accepted | 1 | UNSUPPORTED_PAINTING_BODY |
| v3-empty-canvas | synthetic/unsupported | accepted | 1 | NO_PAINTING_CONTENT |
| v3-empty-manifest | synthetic/unsupported | accepted | 0 | NO_CANVASES |
| v3-singleton-items | synthetic/recoverable | accepted | 1 | SINGLETON_COERCED |
| v3-singleton-items-strict | synthetic/invalid | rejected | None | INVALID_ARRAY |
| v3-numeric-string-dimensions | synthetic/recoverable | accepted | 1 | NUMERIC_STRING_COERCED, NUMERIC_STRING_COERCED |
| v3-missing-context-strict | synthetic/invalid | rejected | None | MISSING_CONTEXT |
| v3-relative-id-no-base | synthetic/invalid | partial | 1 | UNRESOLVED_RELATIVE_ID |
| v3-relative-id-with-base | synthetic/recoverable | accepted | 1 | RELATIVE_ID_RESOLVED, RELATIVE_ID_RESOLVED |
| v3-encoded-service-id | synthetic/valid | accepted | 1 | — |
| v3-prototype-keys | synthetic/security | accepted | 1 | — |
| v3-context-redefinition | synthetic/invalid | rejected | None | CORE_TERM_REDEFINED |
| v2-external-supplementary-annotations | synthetic/valid | accepted | 1 | — |
| v3-external-supplementary-annotations | synthetic/valid | accepted | 1 | — |
| v3-external-painting-page | synthetic/deferred | deferred | 1 | EXTERNAL_RESOURCE_REQUIRED |
| v3-external-page-404 | synthetic/deferred | deferred | 1 | EXTERNAL_RESOURCE_REQUIRED |
| v3-unsafe-image-url | synthetic/security | partial | 1 | UNSAFE_RESOURCE_URL |
| nonmanifest-collection | synthetic/classification | not-manifest | None | NOT_A_MANIFEST |
| nonmanifest-image-info | synthetic/classification | not-manifest | None | NOT_A_MANIFEST |
| nonmanifest-annotation-page | synthetic/classification | not-manifest | None | NOT_A_MANIFEST |
| truncated-json | synthetic/invalid | rejected | None | INVALID_JSON |
| html-error-response | synthetic/invalid | rejected | None | INVALID_JSON |
| root-array | synthetic/invalid | rejected | None | INVALID_ROOT |
| root-null | synthetic/invalid | rejected | None | INVALID_ROOT |
| duplicate-json-key | synthetic/invalid | rejected | None | DUPLICATE_JSON_KEY |
| v3-large-2000-canvases | synthetic/stress | accepted | 2000 | — |
| official-v2 | published-snapshot/reference | accepted | 1 | — |
| official-v3-simple | published-snapshot/reference | accepted | 1 | — |
| official-v3-service | published-snapshot/reference | accepted | 1 | — |
| official-v3-choice | published-snapshot/reference | accepted | 1 | — |
| official-v3-dimensions | published-snapshot/reference | accepted | 1 | — |
