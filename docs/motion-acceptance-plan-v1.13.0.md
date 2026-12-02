# v1.13.0 personal hand training acceptance

Assess software and physical camera results separately. A complete10/10 remains unavailable until the physical tests pass.

| Area | Required check |
| --- | --- |
| In-app guide | All24 controls; search/category/status; accurate active versus feedback/planned; reachable training links. |
| Personal profiles | Create/rename/delete; no cross-profile or camera/simulation data/model reuse. |
| Capture | Explicit consent and Start;1–8s; selected channels only; pre-start pending frame cannot invalidate fresh capture. |
| Review | Replay full sequence before Save; leaving view cannot satisfy review; discard saves nothing. |
| Persistent examples | Five examples, reload and new browser connection; relabel/delete; idempotent Save; backups preserve skeleton/timing. |
| Recognition | Frozen source/profile/extractor/template set; scores uncalibrated; unrelated/ambiguous/reused training evidence rejected. |
| Evaluation separation | Fresh capture only; replay sends no command and creates no evaluation; summaries never become examples. |
| Camera lifecycle | No initial request;10start/stops atmost1stream; Stop/blur/hidden/restart/mirror changes invalidate capture. |
| Release/browser |360x800 and1366x768 layouts; no horizontal overflow or nested scroll areas; packaged links; all regression/archive gates. |
| Physical camera | David tests representative light/distance, bothhands, real gestures, falsehits and actual interruptions; report counts. |

## Preserved gesture and body checks

Run the full existing regression suite, including drawing, selection, hover selection, grip/drag/drop, swipe-versus-hold ownership, the 10% default swipe threshold, calibration persistence, camera interruption handling, Motion Lab and Compare movements. The production recognizers and calibrated energy scale are not retuned by this release. Verify protected-file hashes against the preceding release.

The existing body and comparison acceptance plans remain in `motion-acceptance-plan-v1.12.0.md` and the swipe/tracking plan remains in `motion-acceptance-plan-v1.12.6.md`. Their physical-camera results remain pending wherever evidence is absent. Hand simulation cannot upgrade those results.

## Physical hand practice protocol — Pending

1. Record device, OS, browser, camera, hand tracker/extractor, resolution, light and distance. Select one local profile manually; that name does not establish identity.
2. Test anatomical hand-channel labels and display mirroring with each hand separately and both hands. Keep one person in view; hand-only practice does not verify the performer's identity or reliably detect a person swap.
3. Explicitly collect and review 3–5 varied examples for each chosen motion and hand configuration. Include ordinary pinches, two-finger grips, supported swipe poses and wrist movements.
4. Freeze training and threshold settings. Capture fresh positive and negative attempts separately; include stillness, open-hand motion, unrelated movement and incomplete gestures. Record successes, rejections, false positives and confusion by label. Do not reuse evaluations as training while retaining the same reported result.
5. Repeat at representative distances, room lighting and dim lighting. Report counts and failures; a similarity score is not a calibrated probability.
6. Exercise ten camera start/stop cycles, track loss over 600 ms, tab switch, focus loss, camera restart and mirroring changes. Every unfinished capture must invalidate; no example may save automatically. Test both background-camera preferences.
7. Save five reviewed examples, restart the browser process, then relabel one and delete one and restart again. Verify the latest state. Export and import a backup through the real file chooser and compare landmarks/timing.
8. Retest the normal canvas controls separately. Personal practice must not change existing gesture mappings or calibration. The pinch-plus-three-extended-fingers rotation meter remains Planned.

Use `motion-physical-test-template-v1.13.0.json` to retain evidence and leave unperformed checks Pending. Full browser restart, browser import and physical camera checks are distinct from deterministic IndexedDB and lifecycle tests.
