# Pinch v1.12.1 — hover selection verification

## Delivered behavior

Choose **Select**. While no item is selected, either tracked hand pointer or an idle mouse/pen pointer selects the first visible item it touches or passes over. No pinch, click or dwell is required. Selection stays latched when the pointer moves away or over another item. Explicit click, touch, layer selection and the existing grip controls remain available. Clicking empty canvas clears the current selection and allows a subsequent hover to select again.

Hover resolves the topmost visible item using existing shape hit testing, including rotated geometry. It does not change geometry, create an undo entry, begin a transform, reset an ordinary three-second hold or take over a captured button, grip, swipe, fist, drawing or resize gesture. Hand selection requires current tracked input over exposed canvas. Covered panels, stale tracking, hidden/backgrounded pages and camera startup are excluded.

A related pointer bookkeeping defect is fixed: a click on empty canvas now clears its pointer ID before releasing capture, so the next idle hover can select normally.

## Results

| Check | Result | Evidence |
| --- | --- | --- |
| Full project suite | Pass | 1,168 tests, zero failures; 29 new focused selection tests |
| Source/generated asset checks | Pass | Canonical syntax plus all 57 release assets and portable-module/document copies |
| Packaging unit checks | Pass | 14 tests, zero failures |
| Existing gesture regressions | Pass | Drawing, selection, 20 grip → drag → drop operations, 20 below-threshold swipes, 20 above-threshold swipes, hold priority and resize |
| Native browser practice | Pass | Current `launch-v1.12.1.html`: right hand selected Demo square, left hand selected Demo circle, and moving over another item retained the existing selection |
| App console | Pass | Zero app-origin errors; browser-extension metadata errors excluded and disclosed in the raw browser report |
| Immutable compatibility | Pass | Existing modules, contracts and vendor assets match baseline byte-for-byte; canonical host changes classified in the hash report |
| Complete release archives | Pass | Committed candidate passed CRC, exact contents, 0644/0755 modes, fresh extraction, overwrite of 0600 files, restrictive umask and generated asset checks. The final archives run the same gate before publication |
| Physical webcam selection | Pending | Both real hands, distances and camera conditions need designated-PC testing |

`results/v1.12.1/` contains the raw test outputs, browser observations and compatibility hashes. The browser hand practice uses simulated input through the production gesture pipeline; it does not establish physical-camera accuracy. Mouse and touch behavior is covered by tests of the actual production pointer handlers, not claimed as a new native hardware evaluation.

## Scope and previous acceptance

This patch changes canvas selection only. Compare movements, Motion Lab, recording, video processing, recognition and their contracts retain their prior behavior. The reusable motion module remains **2.2.0**, byte-identical to its published v1.12.0 copy. No VP3 endpoint or vendored recognizer is changed.

The previous comparison milestone remains **9 Pass / 0 Fail / 1 Pending**. The original body milestone remains **5 Pass / 0 Fail / 5 Pending**. Physical comparison quality, camera lifecycle/performance, real recognition/counting and full browser-process restart acceptance are not upgraded by this patch. A complete physical 10/10 is not claimed.

## Install and try

Use the complete v1.12.1 Full Deployment ZIP and extract all contents into the existing app folder with overwrite enabled. Open `launch-v1.12.1.html` and confirm the version. No earlier ZIP is required. Choose Select, clear any current selection by clicking empty canvas, then move a hand pointer or mouse onto an item. For camera-free testing, open Help → Practice without camera and move the L/R handles over demo layers.

The archive `BUILD-INFO.txt` gives the exact source commit; `FILES.sha256` lists payload checksums. The separate verification JSON describes the final archive bytes and extraction gates. See `motion-quickstart-v1.12.1.md` for the full retained feature instructions.
