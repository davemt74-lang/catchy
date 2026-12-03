# VP3 Vision Lab

Motion capture, Hand training and Compare movements share a full-screen editor. Change workspaces from the header, and use the left tabs for tools. On phones, selecting Record or Play opens the preview; use a tool tab to reopen the sidebar.

## Recording countdown

Every Record and fresh test recording starts with a visible countdown. Set **Countdown (seconds)** beside the Record button to a whole number from 1 to 30; the default is 3. The setting is saved in this browser and shared by the editors. Cancel, Stop camera, switching away or leaving the page cancels a pending countdown. Nothing is recorded during the countdown.

If tracking is incomplete at zero, the editor explains what to show and waits up to 15 seconds for a clear track. It then starts automatically or cancels with nothing recorded. There are no separate in-app recording approval checkboxes. Start camera still uses the browser's camera permission prompt.

## Motion capture

In Capture, start the camera, name the motion and choose **Start recording**. Stand far enough away to show one person's head, shoulders, hands, hips and feet. After the countdown, record a complete movement for 2–15 seconds. Jumping jacks are the first supported body movement: start closed, open fully, then return closed.

Optional camera video is an output choice and has no audio. Review the full skeleton or video playback in Examples, then Save or Discard. Video retention is a separate save choice. Scrubbing or stepping through frames does not complete a full replay.

Prepare saved examples in Train, then record a fresh attempt in Test. Body recognition keeps its existing movement-specific preparation step. Evaluation attempts remain separate from teaching examples. Settings includes camera/display controls, diagnostics and labeled simulated practice.

## Hand training: Teach, then Try it

1. In **Teach**, choose or create a profile, select camera or simulated practice, and name a control or movement.
2. Start the camera, choose **Start recording**, wait for the countdown, perform one movement and Stop. A hand example lasts 1–8 seconds.
3. In Examples, watch the complete replay and choose Save. Saving automatically updates learning for this profile and source. Add 3–5 varied examples for more dependable recognition.
4. In **Try it**, select the expected movement and choose **Start test recording**. The countdown runs again before a separate fresh attempt. Only its result summary is saved; its skeleton does not become a teaching example.

Renaming, deleting or importing saved examples updates learning automatically. Saved learning is restored when you reopen the editor. Camera and simulated practice always use separate examples, models and results. Profiles organize local browser data; they do not identify a person automatically. Export a profile before clearing site data or changing devices.

## Capture coach

Before recording, the coach tells you what needs to be visible. During capture, it shows tracked frame count and time, and explains weak or interrupted tracking. A compact cue remains in the preview; the full advice is in the tools panel.

After recording, review **Clear capture** or **Needs another try** and its measured frame timing and visibility. Body teaching needs a complete jumping jack; steady hand poses can still be useful examples. These checks assess the original observed skeleton, not recognition accuracy or unmeasured lighting.

For a new local recording, **Retry recording** starts fresh with the same setup and countdown. It does not overwrite saved examples or models. Replay the new recording before Save. Quality warnings are advisory and add no extra approval step. Imported and saved originals remain available for inspection without a Retry overwrite action.

## Compare movements

Choose a previously reviewed reference, or import and replay a reference before accepting it. In Capture, start the camera and choose Start recording. After the countdown, record a separate attempt, replay and accept it, then Compare. Saving and exporting a comparison remain separate actions. Comparison never changes training examples or fires live canvas controls.

## Catch Lab: assisted toss

Keep the three-finger pickup: bring the thumb, index and middle finger together over the ball. Open the grip intentionally to toss. Even a stationary opening gets a gentle forward arc; comfortable hand movement adds power and limited steering toward Orbit. Tracking loss cannot release the ball. These are game mappings from observed movement, not measurements of physical depth or force.

## Data and verification

Existing profiles, examples, data formats, local model assets and reusable module versions are preserved. Starting the camera, recording, saving and importing are explicit user actions. Nothing is automatically uploaded or shared with VP3.

Automated browser checks use synthetic detector observations through the real editor adapters, recorders and browser storage. Physical camera recognition and comfort still need checking on the intended device.

## Accounts and venue workspaces

Open Accounts & venues from the existing header menu. For first-time hosting setup, open `install.php` and complete the owner form using the private setup code shown there. See [Accounts and installation](ACCOUNTS-v1.28.0.md) for the short cPanel workflow. Signed-in users have separate local teaching profiles and can review [saved practice sessions and movement progress](TRAINING-HISTORY-v1.29.0.md) from either editor. Guest examples remain available in guest mode. Trainer connections and venue memberships share account and membership details. Training examples and camera recordings remain local to this browser.
