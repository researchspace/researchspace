# Validation performed

- 79 unique catalogue entries; 74 synthetic and 5 published snapshots.
- Every listed input exists and matches its SHA-256 digest.
- Synthetic expected.json sidecars match the catalogue.
- JSON decoding succeeds except for the two deliberately invalid JSON/HTML cases.
- Diagnostic paths, severity and scope fields pass package checks.
- Published snapshots match the provenance hashes.
- Result checker accepts constructed matching records and rejects an intentionally incorrect canvas count. This is a checker self-test, not parser validation.
- 23 cases contain structured semantic projection expectations in addition to status/count/diagnostic assertions.

Not performed: full IIIF conformance validation, production parser tests (Stage A is not implemented), browser rendering, external image service checks or annotation persistence round trips.
