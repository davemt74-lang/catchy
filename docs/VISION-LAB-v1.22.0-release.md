# Vision Lab v1.22.0 — guided hand practice

Try it now gives one measured adjustment against the nearest reviewed template for the explicitly expected movement and selected hand. It uses the recognizer's existing shape, thumb-to-finger gap, image travel, visible turn and duration features. It does not change thresholds, classifier behavior, original landmarks or canvas controls. Small differences do not generate a forced correction. Poor captures receive tracking recovery first; other-movement tests prescribe no target pose.

Inspect highlighted moment opens an original observed frame in the existing replay editor. Derived normalized-time alignment only locates this frame; it does not create observed evidence. The practice skeleton remains in memory until the next test, context change or reload. Only existing result summaries persist.

Progress uses up to 20 distinct fresh attempts for the same frozen model, profile, source, expected movement and hand. After six attempts it compares two chronological groups of three by intended matches. High similarity to a wrong movement is not a success. Replayed, imported and old-model results are excluded. Repeated misses can suggest another natural teaching example, with a named confusion only when supported by repeated results.

Review as teaching example is explicit: the original practice recording must be fully replayed before Save. Inspection cannot Save. The store rechecks the current frozen model before opening practice evidence; learning changes reset actionable practice and progress. Negative tests need a named teaching capture instead.

The existing editor UI, saved countdown, body Capture/Compare, Pinch Canvas and assisted Catch game remain. The full ZIP uses fresh v1.22.0 URLs. Software acceptance uses synthetic detector fixtures; physical webcam accuracy still needs real-person testing.
