# Pinch Motion Lab v1.11.0 — operating guide

This standalone release adds optional recorded video and local movement review.
The complete deployment contains the canvas, tracking models, Motion Lab,
reusable motion module, contracts, fixtures, regression evidence and these
instructions. No earlier Pinch ZIP is required.

## Open the build

Extract the Full Deployment ZIP into the application folder on an HTTPS host.
Open `launch-v1.11.0.html` for the canvas or `motion-v1.11.0.html` for Motion Lab.
For local testing, run `python3 -m http.server 8000` from that folder and open
`http://localhost:8000/motion-v1.11.0.html`. Opening the HTML as a local file is
unsupported. The source ZIP includes the reproducible project and tests.

The page requests no camera on load. Start camera explicitly. Keep one person’s
whole movement in view. Anatomical left and right retain their meaning when the
display mirror is toggled. A temporary participant reference is a tracking
reference, not a verified identity.

## Record, review and save

1. Choose a motion name. The first personal recognizer supports complete jumping
   jacks: closed baseline, fully open overhead, then return closed.
2. Confirm skeleton recording consent. **Video is off by default.** For a closer
   review, optionally check **Also record video for this example**.
3. Press **Record example**. The optional recorder borrows the existing camera
   video track; it does not open another camera or record audio. Begin the
   movement after recording starts. Record 2–15 seconds, then Stop. A recording
   shorter than two seconds is rejected. The upper bound stops capture.
4. Replay from beginning to end. Choose 0.25×, 0.5×, 1× or 2×. The timeline and
   frame-step buttons inspect recorded skeleton samples; they do not assert that
   every encoded camera frame has been analyzed. Scrubbing alone cannot approve
   a recording for Save.
5. Optionally process the clip as described below. Review any newly processed
   analysis from beginning to end before saving it.
6. Press **Save reviewed example** separately. **Keep this video when I save**
   is off by default. If unchecked, only the original skeleton and any reviewed
   analysis are saved. Discard saves nothing.

Consent can be withdrawn during capture. A body-tracking gap over 600 ms, focus
loss, a hidden page, camera interruption or ambiguous participant invalidates
unfinished capture. No partial example is silently saved. The camera’s existing
background-connection preference is preserved; it does not allow background
recording. Optional video start and finalization are also cancelled on an
interruption. A floating Stop/Cancel control remains reachable while work runs.

## Slow review and local processing

When a recording contains video, **Replay video + skeleton** uses the actual
media playback clock. Changing speed does not change stored timestamps. The
capture attachment records the host-clock start-event synchronization method;
it is approximate and is not a sensor-exposure timestamp. Exact physical
video/skeleton alignment still requires measurement on the target camera.

Some browsers must briefly prepare a recorded WebM timeline before seeking.
This muted, bounded preparation is not user review and cannot unlock Save. If
an optional video is incomplete or cannot decode, **Use original skeleton only**
explicitly discards its video and processed review; replay the original skeleton
before deciding to save it. No shortened video silently approves a full example.

Press **Process recorded video** to rerun the supplied MediaPipe detectors over
the clip. Live tracking stops first so it cannot compete with offline inference.
The pipeline samples sequentially at a target of 20 samples/s and permits only
one frame in flight. It uses decoded media timestamps where available, otherwise
explicitly labels the seek-position fallback. Processing speed does not alter
the recorded movement’s original time scale. Progress and Cancel are visible.
Focus loss or leaving the page cancels processing and releases its decoder and
detectors. A graphics/decoder limitation produces an actionable error rather
than a fabricated skeleton.

Choose **Original captured skeleton** or **Processed video skeleton**. Review
marked intervals for missing joints, multiple participants or interrupted
tracking. The quality panel describes what the sampled frames support. A clean
timeline does not prove motion-recognition accuracy. Use **Suggest a fresh
recording** when another example would help. A suggestion prepares a proposal;
it never starts a camera, checks consent, records or saves for you.

Reprocessing produces **separate recorded-video review evidence**. It does not
replace the original v2 training landmarks, change the frozen recognizer,
increment repetitions, emit a live recognition event or perform an external
action. For an already-saved record, replay new analysis and press **Save
reviewed analysis**. **Discard new analysis** leaves saved evidence unchanged.

## Private storage, backup and deletion

Reviewed examples use private IndexedDB storage in the current browser profile
and site origin. Optional media, its skeleton and analysis commit atomically.
Repeated Save clicks with the same sample ID cannot create duplicates. The
original hand/body stores are unchanged; simulated examples use separate
practice stores. The video store bounds each clip at 32 MiB and its aggregate
retained media at the documented storage limit. Browser quota errors are shown
without claiming a successful save.

Each video example’s **Export** button (or **Export recording backup** during
review) creates one JSON backup containing its original skeleton, analysis and
any retained video bytes. A SHA-256 hash binds the bytes to the attachment. Use
**Import video backup** to restore, replay and explicitly Save it. Restore never
automatically adds examples. **Export skeletons** exports the original v2
examples only; it deliberately excludes media and processed analysis.

Relabel and Delete are available on every saved row. **Delete retained video**
removes the clip while retaining the original skeleton and saved analysis.
Deleting the entire example removes its media too. Changing the original
training examples invalidates the prepared model; saving new review analysis
does not. Export before clearing site data or changing hosts. Page-reload
persistence has automated/browser checks; full browser-process restart testing
on David’s profile remains an explicit acceptance step.

## Prepare and evaluate recognition

Save five distinct original camera examples with the same label, then press
**Prepare recognizer**. This freezes examples and thresholds. Begin a fresh
evaluation, with the expected movement selected beforehand. Evaluation summaries
are separate from training and are never copied into the example set.

The v1.10 recognition implementation and thresholds remain unchanged. Scores
describe personal-template similarity from 0 to 1, not calibrated probability.
Partial movements, held poses, tracking interruptions and participant changes
must not add repetitions. Use the acceptance plan for 20 unseen positives,
20 negatives and the three fresh sets of ten. If thresholds or examples change,
collect a new evaluation set. Simulated practice is useful for exploring controls
and never counts as physical-camera accuracy evidence.

## Future VP3 connection

The canvas and Motion Lab share one recognition implementation. Portable modules
are under `modules/pinch-motion/2.1.0/`; `SOURCE.json` hashes every runtime file.
The original 2.0.0 module remains intact. Body documentation is under
`contracts/motion-training-v2/`; video attachments, processed analysis and backup
fixtures are under `contracts/motion-video-v1/`. The full ZIP’s `BUILD-INFO.txt`
identifies the exact source commit.

The Agent recording-suggestion hook remains
`pinchcanvas:suggest-recording` with a validated label, reason, source and request
reference. Accepting a suggestion only selects a motion name. The proposed VP3
event preview is local and identifies source and temporary track provenance.
No body sample, recorded video, analysis, replay event or command is sent to the
existing hand-only VP3 endpoint. Human 3.3.6 conversion and server support remain
future adapter work. Face enrollment, shared contributions, group recording
consent and token rewards are outside this release.
