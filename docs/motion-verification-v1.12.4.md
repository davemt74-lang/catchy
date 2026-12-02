# Pinch v1.12.4 — gesture conflict correction

## Confirmed failure

The canvas uses one HandTracker instance, one GestureEngine for debounced pinch state, and separate pose/grip/swipe recognizers with distinct responsibilities. The fault was in routing their results: raw grip/fist candidates could permanently cancel the swipe recognizer’s previously observed opening before any item or button action occurred. A supported pinch + three fingers up could then be recognized correctly but remain unable to swipe. Projected tip proximity could also keep a contradictory provisional grip lock set.

The status made this harder to diagnose. The pose label was written first, then another feedback path replaced it with Open to reset. The user could therefore see an apparent recognition failure even when the pose recognizer reported supported three-up.

Six production-routing sequences reproduce this fault on the v1.12.3 source: both hands, each with a transient grip, an ambiguous extended-middle contact, and a transient contact fist. All six failed on the previous source and all six pass with the correction. These are deterministic synthetic-landmark tests, not physical-camera accuracy measurements.

## Focused correction

Temporary reservations still prevent competing clicks while a hand settles. They no longer consume swipe arming. Current positive three-finger evidence clears contradicted provisional grip/fist flags and prevents a delayed grip snapshot from acquiring an item. Actual captured buttons, consumed holds, committed grabs, drawings/selections and hard interruptions retain their existing control rules. An initial opening is still required; there is no forced rearming or reset bypass.

A feedback-only fist or a grip over empty canvas may change into a supported swipe using an earlier observed opening, because it has not acted on an item or button. Wrist movement starts counting only when the supported swipe starts; motion from the earlier pose is excluded.

The top hand label and calibration hand label now use one presentation result. Recognized Pinch + 3 up remains visible while separate swipe status explains an unavailable action or required opening. Active swipe energy, actual grabs, body pauses and actual action results still have their intended priority. Ordinary three-second holds retain their countdown.

No detector, finger classifier, swipe recognizer, geometric threshold or gesture timer was added or retuned. The 250 ms swipe grace, existing calibration, button priority, body recovery, drawing, selection, drag/drop, Motion Lab and Compare movements remain included.

## Evidence and limits

The release results and logs in results/v1.12.4/ record final automated, browser and archive gates. regression-before.txt and regression-after.txt retain the six-case before/after result. compatibility-hashes.json verifies 111 immutable module/contract/vendor files, 24 canonical motion files and the six unchanged gesture-detection files against the preceding release.

The complete deterministic suite passes 1,336/1,336 tests; packaging unit tests pass 14/14. Browser startup, the separated pose/readiness labels, and 360×800 and 1366×768 layouts pass. Both layouts have no document overflow and only the existing calibration scroll container. No application-origin browser errors were observed.

The remote browser paused the animated swipe script beyond its existing 250 ms frame-gap limit. The bounded retries ended with an explicit paused-animation message and zero actions. Live browser opening/closing via that animated demo remains Pending; the production simulation runner and action behavior pass deterministic tests. No interruption threshold was loosened for this check.

Physical-camera accuracy, low-light behavior, representative camera distances and the original designated-PC recognition/counting/performance criteria remain Pending. The earlier comparison milestone remains 9 Pass / 0 Fail / 1 Pending; the body milestone remains 5 Pass / 0 Fail / 5 Pending. Passing deterministic cases does not make physical tracking 10/10.

## Delivery

The full installation includes every application file and needs no prior release. Extract all files with overwrite enabled into the existing HTTPS application folder, then open launch-v1.12.4.html and confirm v1.12.4. The release preserves the immutable reusable motion module 2.2.0 and does not change VP3’s current integration.

BUILD-INFO.txt records the exact application source commit. FILES.sha256 records payload hashes. The archive receipt covers CRCs, exact bytes, Unix permissions, fresh extraction, overwrite of 0600 files, extraction under umask 0077 and the versioned asset graph. Candidate archive evidence is included; final archive verification accompanies the delivered release.

For the focused physical check, start the camera, show an open hand, then form pinch + three fingers up naturally. A brief curl while forming it should no longer leave the hand stuck behind a grip/fist reservation. Wait for the ready status, then swipe. Repeat with both hands; separately confirm that a genuine button press and an active item grab still require their normal release. Record results in the supplied physical test template.
