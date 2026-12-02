# Pinch motion module 2.1.0

This portable ES module is built from Pinch Canvas 1.11.0. Import index.js in a browser or a Node ES-module host. It opens no camera, verifies no identity and creates no network connection.

The single recognition implementation is motion-recognition.js. It consumes canonical pose33 capture frames or reviewed vp3.motion.sample.v2 examples. Detector-specific conversion belongs in an adapter. The Human body adapter is deliberately unsupported until the VP3 integration is implemented and tested.

Record 2–15 second skeleton examples with MotionRecorder, explicitly review and save through MotionStore, freeze with prepareRecognizer, then use PersonalMotionSession for fresh attempts. MotionStore uses browser IndexedDB with separate camera and simulation databases. Camera hosts must interrupt on focus loss, hidden pages, camera reset and ambiguous participant ownership.

A score is personal-template similarity, not calibrated probability. A participant reference is temporary tracking continuity, not verified identity. Events and recording suggestions are observations/proposals only. Suggestions cannot start sensors or recording.

SOURCE.json contains SHA-256 hashes of every runtime file. The enclosing deployment BUILD-INFO.txt identifies the exact source commit. Full contract documentation and fixtures are in ../../../contracts/motion-training-v2/.

## Optional recorded video

MotionVideoCapture borrows an explicitly supplied video track; it never opens or stops the owning camera. MotionVideoReview uses media timestamps for synchronized replay. MotionVideoStore atomically stores original v2 skeletons, optional reviewed video and separate offline analysis. Video retention is opt-in. Import/export helpers bind retained bytes with SHA-256. Video contracts and fixtures are in ../../../contracts/motion-video-v1/.

The original recognition implementation and thresholds are unchanged from the 2.0.0 module. Reprocessing is review evidence, not additional classifier training or live observations. Detector-specific offline decoding and MediaPipe conversion remain in the host files motion-video-processing.js, motion-video-adapter.js and motion-video-worker.js; future hosts may provide their own detectorFactory without changing recognition. The host must own focus/capture consent, resource lifecycle and explicit Save.
