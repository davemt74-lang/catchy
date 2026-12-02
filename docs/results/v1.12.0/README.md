# Pinch v1.12.0 verification evidence

- `node-tests.txt`: full project run, 1,139 passing Node tests; no failures/skips.
- `packaging-tests.txt`: 14 passing archive regression tests.
- `source-checks.txt`: syntax and generated release/module/contract parity gate.
- `browser-results.json`: native browser flow, IndexedDB restore, source separation, missing evidence, responsive geometry and observed fixes. No physical-camera accuracy claim.
- `compatibility-hashes.json`: baseline/current SHA-256 equality and reusable module/contract hash checks.

The deployment `BUILD-INFO.txt` gives the exact packaged source commit. The archive verification JSON accompanying the ZIP records exact bytes, CRC, Unix modes, clean extraction and mode-0600 overwrite under restrictive umask. Physical testing is tracked separately in the acceptance plan/template.
