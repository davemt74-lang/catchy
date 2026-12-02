# Pinch Motion Lab v1.11.0 acceptance plan

This is an execution plan, not a completed test report. Record actual evidence
in `motion-physical-test-template-v1.11.0.json` and retain the exported model,
evaluation results and performance measurement with it. A complete **10/10**
requires every requirement in all ten rows below, including physical-camera
checks. Deterministic landmarks and browser fixtures do not establish webcam
accuracy.

## Additional optional-video checks for v1.11

Keep the original recognition freeze and holdout protocol unchanged. Record
short single-person clips with video explicitly enabled on the target PC.
Verify that the same camera stream is borrowed, no audio track is recorded, and
the video checkbox and separate retention checkbox both start unchecked.
Exercise Stop, consent withdrawal, focus/hidden interruption, cancellation while
starting/finalizing, replay at all four speeds, scrubbing and frame stepping.
Confirm that preparation for seeking cannot approve review and that an encoded
clip ending early keeps Save locked. Explicit skeleton-only recovery must retain
the exact original sample and require its own replay and Save.

Measure and report original-video/skeleton alignment near the beginning, middle
and end of each clip. The start-event clock is approximate; do not report
sensor-exposure synchronization. Run the actual MediaPipe video processor on a
WebGL2-capable browser. Check required-joint loss, a second participant and
occlusion at near/mid/far distances. Confirm missing evidence stays absent and
the quality timeline identifies affected intervals. Repeat cancel/restart and
confirm decoder, detector and object-URL cleanup.

Save reviewed clips only with the separate retention choice. Fully quit and
restart the same browser profile, restore five examples, relabel/delete, and
repeat the restart. Export/import a retained clip and compare exact original
landmarks, metadata, timing and video SHA-256. Deleting video must preserve its
original skeleton and saved analysis. Processing/replaying never changes the
frozen model, produces live-source events, or calls VP3.

The development browser lacks WebGL2. Its native encoder, decoder, media-clock
review and IndexedDB checks are software evidence; successful actual detector
execution, physical alignment and camera accuracy remain Pending.

## Record the test conditions first

Fill in test date/time with timezone, tester, designated PC make/model, CPU, GPU,
RAM, operating system, browser name and full version, graphics acceleration,
camera make/model and connection, camera resolution/frame rate, lighting,
viewport size and camera placement. Record the release version, source commit,
release SHA-256 and immutable reusable-module hashes from the release manifest.
Record the extractor name/version/model/adapter from the live frame metadata.

Use one participant. The temporary participant reference identifies a tracking
episode and must not be recorded as a verified account or face identity.
Measure three actual camera distances and write them down in metres or feet:
**near**, **mid** and **far**, each far enough to keep the full movement inside
the camera image. Do not substitute synthetic scaling for these trials.

Save evidence filenames or references, not just a checked box. Mark each area
**Pass**, **Fail** or **Pending**. Pending means required evidence was not
collected; it is not a fractional pass. Report deterministic/browser evidence
and physical-camera evidence separately.

## Ten acceptance areas

| # | Area | Required result and evidence |
| --- | --- | --- |
| 1 | Tracking and performance | Body and anatomical left/right hand overlays follow the correct limbs with Mirror display on and off. On the designated PC, sustain at least 15 unique pose updates/s for 60 seconds and p95 frame-to-overlay latency ≤200 ms. Preserve device, browser, tracker and measurement details. Check actual near/mid/far distances. |
| 2 | Camera and interruption handling | Initial load requests no camera. Ten start/stop cycles have at most one active stream and Stop ends all owned tracks within one second. A >600 ms gap, focus loss, hidden page or ambiguous participant change invalidates unfinished capture and resets a pending repetition. Preserve the background-camera preference. |
| 3 | Recording and review | Capture lasts 2–15 seconds; <2 seconds is rejected and the upper limit stops capture. Explicit recording consent and a separate reviewed Save are required. Record, Stop, Replay and Discard work. Discarded/interrupted captures save zero examples. |
| 4 | Persistent examples | Save five distinct examples for one motion. Confirm all after reload and browser restart. Relabel one and delete one, then confirm after another restart. Repeated Save clicks or retrying the same sample ID creates one record. |
| 5 | Recognition quality | Freeze training examples and thresholds before evaluation. At least 18 of 20 fresh positive attempts are recognized, and at most one false positive occurs across 20 fresh negatives covering stillness, walking, waving, squats and incomplete jacks. Report all counts and errors. |
| 6 | Repetition counting | Three new sets of ten complete jacks finish at exactly 10 each. No extra counts during 30 seconds still, ten partial repetitions, a ten-second open hold, or a tracking interruption. Recovery requires a new complete cycle. |
| 7 | Existing gesture regressions | Deterministic drawing and selection sequences pass; 20 grip → drag → drop operations succeed. Twenty below-energy swipes cause no action; twenty valid above-energy swipes cause exactly one action each. Left opens and right closes; swipe ownership survives the three-second hold boundary; calibration survives reload. |
| 8 | Contract and compatibility | Body export/import retains all landmarks, timestamps and metadata. Existing v1 hand fixtures load unchanged. Reject malformed topology, coordinates, timing, visibility/source or unsupported versions explicitly. VP3's v1 endpoint and immutable vendored recognizers remain unchanged. |
| 9 | Event preview and source separation | Every accepted live recognition has version, unique event reference, motion, timestamp, similarity score, source and temporary participant reference. Twenty replays generate zero live-source events/external actions. A participant change cannot carry unfinished motion into the next track. |
| 10 | Usable release | The UI works at 360×800 and 1366×768 with reachable controls, no horizontal overflow/new nested scrolling and no uncaught browser errors. Project checks pass. Deliver the runnable build, reusable module, source version/hash, fixtures, results and operating instructions. |

## Tracking and performance procedure

1. Open Motion Lab with the camera off. Confirm no browser camera permission
   request or active-camera indicator appears until **Start camera**.
2. Start the camera, wait for one stable body track, and move each anatomical arm
   and hand separately. Check the left and right channel labels. Turn **Mirror
   display** off, repeat, then turn it on and repeat. The image flips; anatomical
   names do not swap. Repeat the limb check at the measured near/mid/far positions.
3. Occlude one arm or move a wrist/ankle outside the image. The missing or
   low-visibility joint must not remain displayed as fresh evidence. Restore it.
4. Open **Tracking & performance checks**, fill **Test PC / camera**, and press
   **Measure 60 seconds**. Keep the page focused and the whole body visible while
   moving normally. Press **Export measurement** when complete.
5. The built-in measurement counts unique live body acquisition timestamps
   painted to the overlay. It reports 60 one-second bins, their minimum, average
   update rate and nearest-rank p95 latency from capture submission to completed
   canvas paint. Require every one-second bin ≥15, p95 ≤200 ms and zero
   interruptions. Record this method with the result. It does not measure sensor
   exposure-to-photon latency or establish limb-position accuracy.
6. If a run is interrupted, retain it as interrupted and perform a new complete
   60-second run. Do not combine fragments or simulation frames into a pass.

## Camera lifecycle and ownership procedure

Run **Start camera → stable tracking → Stop camera** ten times. Use actual stream
and track lifecycle instrumentation to record the maximum simultaneous streams
and the elapsed time from Stop to all owned tracks reaching `ended`; a camera
LED alone is not precise timing evidence. Record camera/browser errors too.

Test each interruption while recording an unsaved example and while a jack is
open but not yet returned closed:

- Occlude the body for longer than 600 ms, then recover.
- Switch browser tabs; separately move focus to another window.
- Stop and restart the camera.
- Introduce a second visible person or an abrupt ambiguous participant change.
- Withdraw the recording/evaluation consent checkbox while active.

Each interrupted recording must create zero saved examples. The unfinished
repetition must not complete on return. Reacquire a closed baseline, perform a
new full cycle, and verify the expected single new count. Record old/new
participant references and the interruption reason.

With **Keep camera connected in background** enabled, leaving the tab may keep
the stream connected, but capture and pending repetition must stop. With it
disabled, confirm the stream stops on page loss. Restore the user's original
preference and confirm it survives reload. A new page load still requests no
camera until explicitly started.

## Record, review and persistence procedure

Use **Motion name: Jumping jacks** consistently for five distinct camera
examples. Each example must be independently performed, contain at least one
closed–open–closed cycle and last 2–15 seconds. Check consent, press **Record
example**, then **Stop recording**, **Replay skeleton** to completion, and
**Save reviewed example**. Record the five sample UUIDs.

Also test a 1.5-second capture (reject), a valid ≥2-second capture, and an
attempt to exceed 15 seconds (automatic stop). Record the saved-example count
before and after Discard and interruption; it must not increase. Verify slow
replay, scrubbing, **Previous frame** and **Next frame** without changing the
stored sequence or producing live events.

Reload and verify all five IDs. Fully quit and restart the same browser/profile
on the same site origin, reopen, and verify them again. Relabel one using its
row's **Relabel** button and delete another using **Delete**. Quit/restart again;
four original IDs remain, the renamed label persists, and the deleted ID is
absent. Retry saving/importing an already saved sample with the same ID and
identical contents; confirm the duplicate receipt and no extra row. Keep this
persistence exercise separate from the final training freeze, because relabel
and deletion deliberately change the training set.

## Freeze before physical recognition evaluation

1. Select the intended motion name and prepare five reviewed examples for it.
   **Prepare recognizer** uses the exact current motion name. If necessary,
   record a fresh replacement for the deleted persistence-test example first.
2. Export **module model** and record its model ID, complete training sample ID/
   fingerprint list, algorithm and thresholds before any evaluation attempt.
3. Record a new evaluation-run ID. Use the supplied P01–P20 and N01–N20 plan as
   planned case references, then associate the actual generated attempt UUIDs.
   Choose each expected category and repetition target before **Begin fresh
   attempt**. Evaluation summaries stay separate from saved training examples.
4. Do not copy evaluation skeletons into training, change the examples, relabel,
   delete or tune thresholds while retaining the same reported run. If tuning
   is needed, export the old run with its errors, mark it superseded, prepare a
   new model and collect a wholly new evaluation set with new run/attempt IDs.
5. Record every unsuccessful recognition and false positive. Interrupted
   attempts remain in the record and are reported separately; perform fresh
   replacement attempts under the same frozen settings to complete 20 valid
   positives and 20 valid negatives. Do not silently drop ordinary mistakes.

### Planned positives

The JSON template assigns 20 new positive attempts: ten mirrored and ten
unmirrored, with six near, eight mid and six far. P01–P03 are three fresh ten-jack
sets at mid distance and also supply the main counting evidence. P04–P20 each
contain at least one independently performed complete jack. Choose **Maximum
test time: 30 or 60 seconds** for ten-jack sets so the 15-second default does not
truncate them. The example-recording limit remains 15 seconds; evaluation has
its own bounded duration control.

A positive is correctly recognized only when the predicted motion matches the
frozen personal motion label. Also record observed count, similarity and any
tracking/ownership diagnostics; recognition and exact counting are separate
checks. Target: **at least 18 correct / 20**, with the actual error cases listed.

### Planned negatives

Run four fresh attempts in each category: standing still, walking, waving,
squats and incomplete jumping jacks, for 20 negatives total. The JSON plan
varies mirroring and camera distance. Set expected full repetitions to zero.
Any accepted jack during a negative attempt is a false positive. Target:
**no more than one false positive / 20**, with actual offending cases listed.

## Additional counting checks

- P01, P02 and P03 must finish with counts **10, 10 and 10**. Do not carry a count
  between sets; use a new attempt each time.
- Stand still for **30 seconds**: zero new counts. This may also supply one
  standing-negative case if recorded under the frozen run.
- Perform **ten incomplete repetitions**: zero counts. Arms-only, legs-only and
  short opening bounces are useful variants; at least one specified ten-partial
  set must be logged. It may also supply one partial-negative case.
- Enter the open pose, hold **ten seconds**, then return closed: zero counts
  from the held/expired cycle. Opening on entry must not arm a count. Test a
  subsequent fresh closed–open–closed cycle separately; it should add one.
- Interrupt an unfinished open cycle for >600 ms, recover closed and verify no
  count. Then perform one fresh complete cycle and verify one count.

## Contract, event and UI checks

Keep the automated contract, replay, persistence and gesture logs with the
physical report. Export/import one body example and compare the parsed object
exactly, including every coordinate, visibility value, timestamp and metadata
field. Confirm the legacy hand fixture remains unchanged and inspect rejection
messages for each malformed/unsupported fixture. No body sample is sent to the
current VP3 v1 endpoint.

Capture one actual live event preview and its model/attempt association. Check
the unique event reference, timestamp, score kind `similarity`, source `camera`,
motion label and temporary participant reference. Confirm `identity_verified`
is false and the payload remains observation data. Replay a saved example
**twenty times**; live event count and external action count must not increase.
Check simulated practice separately; its source and database remain simulated.

At 360×800 and 1366×768, check all buttons, consent controls, review controls,
example editing, imports/exports, diagnostics and event preview. Use the single
page scroll; record horizontal or nested-scroll problems and uncaught console
errors. Accept a recording suggestion using **Use this motion name** and also
use the manual recording path. A suggestion may fill the name and focus the
consent control; it must not start a camera, check consent, record or save.
Dismissal must perform no capture action. Optional video recording is available in v1.11.0 through its separate checkbox;
a skeleton-only suggestion must not enable that choice automatically.

## Final scoring

For each area, write Pass, Fail or Pending and cite the exact evidence. A failed
or missing subrequirement prevents that row's point. Report the number of fully
passed areas out of ten, then separately list physical tests still pending and
automated/browser checks completed. Preserve failures and superseded evaluation
runs so the score can be independently assessed.
