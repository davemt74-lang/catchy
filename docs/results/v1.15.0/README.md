# VP3 Vision Lab v1.15.0 verification evidence

- `browser-verification.json` contains the actual-page measurements and observed workflows.
- `automated-tests.txt` records the complete Node regression suite.
- `release-check.txt` records syntax and generated-asset validation.
- `package-tests.txt` records the packaging unit suite.
- The three JPEGs show the actual motion, hand and comparison editors using explicitly labeled simulated samples. Phone geometry and playback measurements are retained in the browser verification JSON.

The browser checks used the managed local preview. All 15 initial viewport/workspace combinations and all 32 desktop/phone tool-panel combinations passed. The final compact rail was checked again across every panel; loaded-motion keyboard scrubbing and all transport control bounds were checked at 320 × 568. The deployed asset archive is built from the committed source after these checks.

These are interface and software-behavior results. No physical camera accuracy or throughput is claimed. VP3 integration and its navigation entry are deferred at the user's request.
