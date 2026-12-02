# VP3 Vision Lab v1.15.0 verification

## Result

The standalone Motion capture, Hand training and Compare movements pages now share the approved VP3 Vision Lab editor shell. The document remains fixed to the viewport; settings and workflow panels scroll inside a tabbed left inspector. The stage, playback controls and recording timeline remain available throughout the desktop workflow. Compact screens use a drawer with explicit return to the preview.

The former hero copy, privacy badge and top section-link row have been removed. The shared header follows the Pinch Canvas editor's visual language and provides workspace switching. Pinch Canvas remains the frontside canvas. The stable standalone entry is `vision-lab.html`; versioned motion, hand-training and compare entries are v1.15.0. VP3's own repository/navigation is outside this release and was not changed.

## Automated verification

- **1,656 Node tests passed**, with no failures, skips or cancellations. This includes existing canvas, recording, storage, camera/video race, training and comparison regressions, plus the new shell, motion playback, hand replay and comparison presentation cases.
- **14 packaging tests passed**, including deterministic contents, safe paths, CRC and permissions on extraction and replacement.
- JavaScript syntax and generated release validation passed. Canonical pages and current versioned assets agree.
- All **161 protected module, contract and vendor files** match baseline commit `0724c48fd4f6838e3ffb473975e702abd1d888a5` byte for byte. Raw-data contracts, recognition thresholds and model assets are unchanged.

Full logs and browser evidence are in [the result folder](results/v1.15.0/README.md).

## Browser verification

The actual three application pages were checked at **1440 × 900, 1024 × 768, 768 × 1024, 390 × 844 and 320 × 568**. The 15 workspace/viewport combinations had no document overflow, document scroll offset, inaccessible controls or application runtime errors. Every tool tab was additionally measured at desktop and 320-pixel phone widths. Each active inspector has at most one scrolling content region, with the matching thin teal/gray scrollbar.

Motion checks covered restored simulated examples, opening a recording, pause/resume, frame stepping and keyboard seeking. A final keyboard-scrubbing correction keeps the timeline itself at zero horizontal scroll offset; the slider stays inside the track. At 320 pixels, all playback buttons and the speed selector fit entirely inside the main viewport. Review controls sit above the saved-example list.

Hand checks covered existing profiles, saved replay, an unsaved simulated example, seeking to the end with Save still disabled, a complete visible replay enabling explicit Save, and interruption when a phone drawer covers the stage. The pending QA example was discarded. The hand timeline shows only actual channel-present observations at their timestamps; unrecorded channels remain labeled. The keyboard skip link becomes visible on focus and activates the preview.

Comparison checks covered loading a simulated reference/attempt, completing the original attempt replay, explicitly accepting, then comparing. Analysis opens in the inspector while the paired preview and real phase tracks remain visible. Original reference and attempt clocks remain distinct. Replays do not create live actions or training samples.

The screenshots in the result folder are captures of the implementation using explicitly labeled simulated data. The camera was not started during this verification.

## Scope and remaining acceptance

This release verifies presentation and existing software workflows. Real-camera performance, device compatibility and physical recognition accuracy still require the intended user's camera and movement trials. Existing acceptance targets and the physical test template remain separate from these synthetic interface checks. Local profiles and examples remain browser data; this release does not add account identity, server training uploads or VP3 navigation integration.
