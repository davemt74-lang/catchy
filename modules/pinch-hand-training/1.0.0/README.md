# Pinch personal hand training 1.0.0

This portable ES module comes from Pinch Canvas 1.13.0. It imports in a browser or a Node ES-module host. It has no camera, DOM, automatic action routing, account authentication or network access.

Import `index.js` to use `HandTrainingRecorder`, `prepareHandRecognizer`, `classifyHandAttempt`, strict sample/model validators and `PersonalHandStore`. The recorder accepts the existing Pinch HandTracker's mirrored x/y landmarks and converts them once into unmirrored normalized camera coordinates. Other detectors must supply a tested adapter; their z units and hand labels must not be assumed compatible.

The same canonical personal-hand-training.js implements recognition here and in the standalone app. Template similarities are uncalibrated. A local profile is manually selected and does not identify a person. Camera and simulated examples remain separate. Reviewed examples are saved only after explicit consent, recording, replay and a separate Save action. Fresh evaluation attempts never enter training. Saving or relabeling examples requires preparing a new recognizer.

The host owns camera lifecycle, focus/visibility interruption, replay clocks, participant ambiguity and capture controls. Interrupt unfinished capture for a tracking gap over 600 ms, profile/session changes, hidden page or focus loss. Neither replay nor recognition emits an external action.

The format is `pinch.hand-training.sample.v1`. It is separate from VP3's existing `vp3.motion.sample.v1` and the body candidate `vp3.motion.sample.v2`. Do not submit it to the current VP3 endpoint. See `../../../contracts/hand-training-v1/` and `../../../docs/hand-training-v1.md`.

SOURCE.json provides SHA-256 hashes for every package file and exact canonical runtime inputs. The enclosing BUILD-INFO.txt supplies the final source commit. A later runtime change requires a new reusable module version; existing published module directories remain immutable.
