# Catch v1.19.4: tracking continuity and diagnostics

The shared HandTracker's actual inference watchdog emits empty hands with no capture timestamp. A reproduction through CatchLabApp.onCameraHands proved that v1.19.3 reset the motion source watermark and erased a valid closed stroke. The shared tracker itself remains unchanged.

Untimestamped watchdog/error notifications now interrupt consecutive release confirmation without becoming camera observations. They do not refresh game input, delivery freshness, motion power or its deadlines. A new timestamped missing-hand detection still clears evidence; a prolonged interruption expires ownership through the existing game timeout. Reset and session boundaries reject delayed captures.

Copy Diagnostic Report in Settings exports bounded, in-memory timing and decision metadata (240 observations and 100 events). Observed timing and classifier evidence are labeled separately from perspective and power estimates. The report includes no pixels, video, landmarks, skeleton coordinates or device identifiers. Clipboard failures expose a selectable text report.

Software score for this section: tracking continuity 10/10 and diagnostics 10/10 against the automated criteria below. This is not a physical webcam score. Release timing, perspective quality, power consistency, stress testing and final packaging remain the next sections.

Evidence: `node --test tests/*.test.mjs` (31 cases). The new cases execute the actual shared watchdog, app callback, motion tracker and game, check missing detections and bounded expiry, duplicate/reordered/stale results, reset boundaries, bounded report retention, clipboard/fallback, canceled starts and stopped-session callbacks. The original 22 grip/depth tests are retained. Physical webcam validation remains pending.
