# Pinch motion module 2.0.0

This portable ES module is built from Pinch Canvas 1.10.0. Import index.js in a browser or a Node ES-module host. It owns no camera, video, Agent identity or network connection.

The single recognition implementation is motion-recognition.js. It consumes canonical pose33 capture frames or reviewed vp3.motion.sample.v2 examples. Detector-specific conversion belongs in an adapter. The Human body adapter is deliberately unsupported until the VP3 integration is implemented and tested.

Record 2–15 second skeleton examples with MotionRecorder, explicitly review and save through MotionStore, freeze with prepareRecognizer, then use PersonalMotionSession for fresh attempts. MotionStore uses browser IndexedDB with separate camera and simulation databases. Camera hosts must interrupt on focus loss, hidden pages, camera reset and ambiguous participant ownership.

A score is personal-template similarity, not calibrated probability. A participant reference is temporary tracking continuity, not verified identity. Events and recording suggestions are observations/proposals only. Suggestions cannot start sensors or recording.

SOURCE.json contains SHA-256 hashes of every runtime file. The enclosing deployment BUILD-INFO.txt identifies the exact source commit. Full contract documentation and fixtures are in ../../../contracts/motion-training-v2/.
