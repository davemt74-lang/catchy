# Pinch Motion Lab v1.10.0 — quick start

Open **Motion Lab** from Pinch Canvas, or open `motion.html` on the same website
where the full Pinch release is installed. Use a secure website or localhost
for camera access. The page starts with the camera off.

## Try the interface first

Under **Explore the flow without a camera**, choose **Load practice examples**.
This loads five synthetic examples in a separate practice database. Use **Play
10 simulated jacks**, **Play standing still**, or review a practice example to
check the controls. Practice results are simulated functional checks; they do
not establish camera accuracy. Choose **Return to camera mode** before recording
your own examples.

## Record five examples

1. Press **Start camera**. Keep one person's head, wrists, hips and ankles inside
   the image through the whole movement. Wait for clear body tracking.
   **Anatomical left/right** describe your body; **Mirror display** only flips
   the presentation.
2. In **Motion name**, enter **Jumping jacks**. Keep the exact same spelling for
   all five examples; **Prepare recognizer** selects saved examples matching
   this field exactly.
3. Check **I agree to record this skeleton example**, then press **Record
   example**. Start closed, raise both hands overhead while spreading your legs,
   then return closed. Keep the head reference visible and move both arms
   together. Record for **2–15 seconds**, then press **Stop recording**. Capture
   stops automatically at its upper limit.
4. Press **Replay skeleton** and review it from beginning to end. Use 0.25×,
   0.5×, 1× or 2× playback, the timeline, and **Previous frame / Next frame** for
   closer inspection. Then choose **Save reviewed example** or **Discard**.
   Recording does not automatically save an example.
5. Repeat with four new performances. Each saved example has its own ID.
   **Review**, **Relabel**, **Export** and **Delete** are available in each row.

A gap over 600 ms, focus loss, hidden page, camera restart or ambiguous person
interrupts unfinished capture. It must be recorded again; it is not saved.
**Keep camera connected in background** preserves the connection preference,
while recording still stops when the page loses focus.

## Freeze and test something new

Press **Prepare recognizer**, then inspect **Frozen settings & provenance** and
use **Export module model** to keep the exact model used for testing. This first
recognizer supports complete jumping-jack cycles; giving another motion a name
does not add a new exercise classifier.

In **Test a fresh attempt**, choose the expected movement and repetition count
before starting. Select 30 or 60 seconds for a ten-jack set, check evaluation
consent and press **Begin fresh attempt**. Perform something new, then press
**Finish attempt** or let the selected limit stop it. Evaluation summaries remain
separate from the saved training examples.

**Fresh attempt** shows the predicted label, similarity, state, movement phase
and accepted complete repetitions. A similarity of 0.90 is not a 90% calibrated
probability. Unknown and rejected results remain visible in the attempt record.
Use **Export results** to retain successes, errors and interruption details.

For an acceptance run, freeze the five examples and thresholds before the 20
positive and 20 negative attempts. Do not train on those attempts. If you add an
example, relabel, delete or tune settings, prepare a new model and collect a new
evaluation set. See the acceptance plan for the complete ten-area test.

## Back up or import examples

Examples are private to this browser profile and this site origin. They persist
locally; this is not a server account backup or cross-device synchronization.
Use a row's **Export** for one example or **Export examples** for the complete
current-source bundle before clearing browser/site data or changing origin.

**Import example** accepts an individual body example or an exported bundle.
Imported items enter a sequential review queue: replay each, then separately
Save or Discard it. Import does not save automatically. Use the matching camera
or practice mode for the file's source. A legacy v1 hand example can be loaded
unchanged for inspection; it is not added to body training.

## Suggestions, events and performance

An Agent or local diagnostics may suggest another skeleton example. **Use this
motion name** fills the manual name field; it does not start the camera or
recording. Check consent and press **Record example** when ready, or **Dismiss**
the suggestion. The manual recording controls remain available. Video capture
is a future feature; this release saves skeletons and metadata, without camera
video, photos or audio.

The **VP3 event preview** shows a local proposed observation with source,
timestamp, similarity and a temporary tracking reference. It does not verify
identity or send body samples/actions to VP3. Live camera observations,
recorded replay and simulated inputs remain separate.

For the device performance check, open **Tracking & performance checks**, enter
**Test PC / camera**, press **Measure 60 seconds** and keep the page focused with
the body visible. Export the measurement when complete. The target is at least
15 unique pose updates per second throughout the run and p95 capture-to-overlay
latency ≤200 ms. Actual webcam recognition and counting must still be evaluated
with fresh physical attempts.

Use **Stop camera** when finished. Return to **Canvas** for the existing drawing,
selection, grip/drag/drop, swipe demonstration and calibration controls.
