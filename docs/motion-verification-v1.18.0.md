# VP3 Vision Lab v1.18.0 verification

## Result and scope

Catch Lab retains the shared Pinch Canvas pointer and adds an explicit middle-finger loading sequence, a horizontal ball lane, a measured forward throw, a bounded palm-turn boost, cancellation and visible partner retrieval. The reported unintended-drop paths were reproduced and corrected. Camera-only input remains the only way to pick up, throw or catch; the left hand does not aim or control the ball.

The application passed **1,995 automated tests**, syntax and generated-release checks, **14 packaging unit tests**, and browser acceptance covering **13 scenarios, 55 checkpoints and 272 assertions**. The browser run uses real application modules with explicitly scripted sensor observations. It does not establish real-camera detection quality.

## Grip retention and release

The original pinch ratio divided fingertip gap by projected palm size. Palm foreshortening could therefore raise the ratio even though the fingertips did not separate. Catch now tracks index and middle contact independently, applies held-contact separation evidence, and uses qualified metric hand landmarks when available. Conflicting image/world evidence becomes unknown rather than a release.

The game previously discarded a held ball when it received an open-hand packet without a valid release report. That path now enters held-ball recovery. A brief loss of the active middle contact preserves only bounded nearby grip identity, requires fresh reconfirmation, and clears stored load and forward energy. A longer loss still requires reacquisition; this is not indefinite ownership or a guarantee that occluded fingertips can be observed.

The first qualified opening fixes the attachment point and throw report. Continued real opening confirms release. Later fingertip spreading, render frames, duplicate packets and tracking loss cannot add power or redirect that captured throw.

## Throw sequence and energy

Thumb–index picks up and holds. Adding middle while the right hand already owns the ball arms loading. The first actual middle-contact observation is retained only after confirmation, so a user can begin a backpull during that confirmation interval. The secondary contact uses the shared adaptive pointer filter and a continuity offset; the ball does not jump when the active contact changes.

Arming locks the ball's horizontal lane while the hand/body skeleton continues to track normally. Coherent net backpull sets a bounded load capacity. Actual movement opposite that backpull direction supplies forward throw power. Opening middle while index stays pinched cancels into ordinary hold and clears charge. An ordinary hold released without loading is a zero-power drop.

Palm-up-to-down turn uses a qualified 3D palm basis and removes whole-hand swing before measuring twist. Only actual MediaPipe Tasks world landmarks carry that provenance; image depth and the legacy fallback are not treated as metric world orientation. Missing rotation data contributes zero turn power while backpull and forward throwing remain available. A slow turn is allowed to accumulate small coherent steps rather than being repeatedly discarded as stillness.

The turn contribution is bounded by 25 percentage points and remaining power headroom. A turn alone cannot spend load: final review reproduced 91% false power from continued backswing plus roll before a directional gate; the same regression now produces 0% until actual forward motion is observed.

The shared synthetic trace produces **58%** without turn and **78%** with a measured **843.75°/s** roll. Its middle-contact onset is 340 ms, arming confirmation 420 ms, last forward capture 740 ms, first opening 780 ms and release confirmation 860 ms. These are reproducible fixture measurements, not a human performance or physical-force calibration. Inputs, per-capture phases, release reports and source hashes are in `results/v1.18.0/staged-motion.json`.

The engine records launch loft from its actual velocity vector. Zero-speed drops have no invented launch angle. Wrist, arm and shoulder values remain optional diagnostics; they do not pump throw power.

## Source timing and the release window

Capture time determines gesture and motion evidence; actual receipt time maintains bounded live/display presence. Both retain their 500 ms limits. The release envelope uses the upper median of up to three prior real closed-source intervals and is frozen when forward motion is observed:

- Full-power grace is the larger of 80 ms and observed cadence.
- Fade ends at `min(500 ms, max(350 ms, grace +150 ms))`.
- An unexpected 400 ms opening gap after 40 ms source intervals has zero retained power.
- A supported 483 ms source interval with 470 ms inference can release the preceding real stroke on its next capture.
- Opening, duplicate packets and render ticks cannot extend the source envelope.

Display easing runs on copies of the recorded metrics. It uses elapsed time since actual receipt to avoid flashing a slow-camera result for only a few milliseconds, within the existing delivery/capture retention bounds. That display clock never changes release evidence. Real uncertainty or cancellation clears displayed charge; expiry of finishing speed clears energy/turn while preserving an otherwise valid load/lane.

## Partner collection and return

Weak throws land at their actual ballistic positions. Wide throws remain visible through a damped court collision or landing. Orbit travels to that location, visibly lifts the same ball into a front cradle, carries it home, and waits for a fresh open right hand before returning it.

A retrieval increments its counter once at actual pickup. The original short/wide/drop outcome remains in the throw record. Pause, Stop, Reset and long render stalls cancel pending collection or return work without delayed events. Real-host tests stop the camera during approach, pickup and carrying and advance another 8 seconds with no late pickup, return or statistic change.

The browser's weak-throw trace released 9% power and landed at approximately `z=4.2314` in game coordinates. Orbit collected it and completed a return and timed player catch. Another browser scenario completed a staged throw, partner catch, return and player catch with zero misses.

## Optional personal response and skeleton review

Three distinct completed camera throws may be labeled Gentle, Normal and Fast from the paused Motion drawer. Valid load samples establish a comfortable reference. Turn anchors remain absent unless three qualified speeds are strictly increasing; defaults remain available during partial calibration. Profiles are validated and stored only in their dedicated browser key, independently of Canvas settings. Relabeling one capture cannot manufacture three samples.

Review is optional and copies only numeric skeleton observations into a bounded in-memory buffer of at most 180 frames/six seconds. It includes loading preparation and a separate marker for first opening, retains original source/receipt timing and camera aspect, and does not interpolate missing poses. The verified clip contains 15 captured frames over 670 ms; opening is 590 ms into the clip and confirmation follows 80 ms later. Replay and scrubbing cannot resume sensors, alter scores or supply game input. Disabling review, Reset, disposal and leaving the page clear the clip; opening Settings preserves the completed clip while clearing live capture history. No video, audio or upload is involved.

## Scored software acceptance

Each section has ten explicit checks in `motion-acceptance-plan-v1.18.0.md`. Scores count evidenced software checks; they do not rate detector accuracy or user comfort.

| Section | Software score | Physical camera |
| --- | --- | --- |
| Grip and release |10/10|Pending|
| Loaded throwing |10/10|Pending|
| Palm turn and energy |10/10|Pending|
| Partner retrieval and return |10/10|Pending|
| Timing and lifecycle |10/10|Pending|
| Feedback, calibration and review |10/10|Pending|

The complete standalone release has a separate ten-check artifact gate. Its final CRC, extraction, committed-byte, file-permission and public-download verification is recorded in the archive verification JSON produced after the application commit. A ZIP cannot contain its own final hash.

## Automated and browser evidence

- Full Node suite: **1,995 passed, 0 failed, 0 skipped**.
- Focused direct/staged motion, 3D geometry and real camera-to-game pipeline: **83 passed**.
- Host lifecycle and UI-input isolation: **38 passed**, including all retrieval Stop stages, profile persistence, replay controls and page-exit cleanup.
- Packaging unit suite: **14 passed**.
- Syntax and the generated graph: **88 current browser release assets verified**.
- Protected vendor, reusable module and contract files: **122 checked; 0 changed** from baseline commit `3a56bb141068d4dcae494ed4234cd08c38864ec4`.
- Browser: **13 scenarios, 55 checkpoints, 272 assertions; 0 failures and 0 application console errors**.

Desktop at 1363 × 936, phone at 390 × 844 and short landscape at 760 × 480 documents fit their viewports. Motion panels scroll internally without horizontal overflow. A final CSS-only short-height revision removes 46.5 px of upper HUD intrusion so the cue text no longer crosses the held ball; the three affected checkpoints and five UI checks passed, with all non-CSS source hashes unchanged. Phone/short checks are browser iframe layout checks, not physical-device results. The yellow simulated-camera banner and QA controls in screenshots belong only to the excluded browser fixture.

Raw logs, source hashes, numerical traces, structured checkpoint results and screenshots are retained in `docs/results/v1.18.0/` and copied into the installation's documentation. The original Canvas pointer filter is unchanged. The hand pipeline adds optional validated world coordinates without changing pointer output. VP3 platform/nav files were not modified.

## Installation and repository workflow

Use the complete Full Deployment ZIP, including its tracking models. Extract into the existing HTTPS application directory with overwrite enabled; `index.html` belongs directly in that directory. Open `launch-v1.18.0.html` for Home or `catch-v1.18.0.html` for Catch. The versioned filenames avoid an older cached entry. `BUILD-INFO.txt` identifies the packaged application commit and `FILES.sha256` records included file bytes. The separate archive verification JSON contains the exact final ZIP size/hash and extraction results.

The source is saved in the existing private Sites Git repository. Its installation remains available through the existing public download-only Site. The standalone GitHub repository URL was not found in the connected repositories or prior project context. **No GitHub PR was submitted and no GitHub merge was performed.** The PR text is prepared in `docs/results/v1.18.0/pull-request-draft.md`; the standalone repository URL is needed to carry out those actions. No unrelated repository is used as a substitute.

**Physical-camera acceptance remains Pending.** The next device test is sustained pinched holds through palm rotation, canceled loads, gentle/normal/fast forward throws, short misses with collection, and repeated timed catches under the user's actual lighting and camera cadence.
