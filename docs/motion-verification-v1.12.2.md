# Pinch v1.12.2 — screen-edge and low-light verification

## Behavior

Comfortable reach maps the inner camera image to the full navigation area, independently of body camera-fit cropping. The new default is 12%, adjustable from 0–25%, with an 18px screen inset. Grip centers use the same map. Raw camera landmarks, body display coordinates and swipe-energy measurements are unchanged.

Correctly labeled fast single-hand movement stays in its existing channel. A briefly missing observation is still null for every recognizer. Only a noninteractive, dashed TRACKING PAUSED marker may remain for at most 180 ms from the last fresh observation. Mapping changes, resize, stop, hidden page and participant blocks clear it immediately. Visible portions of partly clipped footer/sidebar controls remain eligible targets; covered targets do not.

Lighting feedback samples a 40×30 thumbnail at most twice/second. The optional detector-input brightness assist is off by default and capped at 1.6×. It does not change camera exposure, original preview/body frames, detector thresholds or recording consent. Unsupported filtering uses the original input. Real night-light recognition improvement is not established by synthetic image tests.

## Results

| Check | Result | Evidence |
| --- | --- | --- |
| Full deterministic suite | Pass | 1,244 tests, zero failures;76 new tracking/navigation tests |
| Packaging unit suite | Pass | 14 tests, zero failures |
| Browser UI | Pass | Real versioned entry, settings reload, footer target presentation, phone corner label,360×800 and1366×768 responsive frames |
| Browser console | Pass | Zero application-origin errors; extension metadata errors excluded and disclosed |
| Immutable compatibility | Pass | 111 module/contract/vendor files and24 canonical motion files unchanged |
| Source/generated assets | Pass | All canonical syntax, documentation/module copies and59 release assets verified |
| Complete release archives | Pass | Committed candidate passed CRC, exact contents, Unix modes, fresh/overwrite/restrictive-umask extraction; final ZIPs repeat this gate before delivery |
| Physical camera accuracy/performance | Pending | Real night lighting, distances, both hands, edge targets and designated-PC measurements |

Detailed results are in motion-release-results-v1.12.2.json and results/v1.12.2/. A scheduling-sensitive video test was corrected to await actual detector entry after asynchronous hashing, with a bounded timeout and cleanup; production video code is unchanged. No assertions about cancellation, late results or resource release were removed.

## Compatibility

Existing drawing, selection, grip/drag/drop, resize/rotation, swipe-versus-hold priority, energy thresholds and calibration remain regression gates. Compare movements and Motion Lab retain their prior features. The hand tracker adapter is shared with the camera host, but the reusable motion module remains 2.2.0 and the recognition implementation, contracts, immutable vendor files and VP3 connection are unchanged. No body sample is sent to the v1 VP3 endpoint.

The previous comparison milestone remains 9 Pass / 0 Fail / 1 Pending. The original body milestone remains 5 Pass / 0 Fail / 5 Pending. This patch does not upgrade physical accuracy, counting, latency or full browser-process restart acceptance to 10/10.

## Install and try

Extract the complete Full Deployment ZIP with overwrite enabled in the same HTTPS app folder. Open launch-v1.12.2.html and confirm v1.12.2. No older installation is needed. Open Calibration → Reach & lighting. Start with the 12% reach default; use brightness assist as an optional night-light experiment. The complete guide is motion-quickstart-v1.12.2.md; BUILD-INFO.txt identifies the exact source commit and FILES.sha256 the payload hashes.
