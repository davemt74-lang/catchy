# Prepared PR description — not submitted

GitHub destination is unresolved. This text is ready for the standalone Pinch repository once its URL is supplied; no PR or merge is claimed.

## Title

Fix Catch grip retention and add staged throws with visible partner retrieval

## Why

Turning the palm could inflate the projected-palm pinch ratio and release a ball that was still being held. The engine also discarded a held ball on an open packet without a qualified release. Throw power needed an explicit loading/forward sequence and a stable finishing window, while short throws needed a visible route back into the rally.

## Changes

- Add independent index/middle contact evidence, contradiction handling and bounded active-grip recovery.
- Add confirmed middle arming, continuous attachment, horizontal lane locking, coherent backpull, required forward direction, bounded3D palm turn, source-timed release and cancellation.
- Preserve actual capture/delivery timing and slow serial-camera behavior; display copies cannot produce actions.
- Make Orbit approach, lift and carry missed/dropped balls, then wait for a fresh open right hand before returning.
- Add optional distinct-throw response calibration and bounded skeleton-only review.
- Preserve visible hand/body tracking, all five standalone workspaces and the current navigation model.

## Validation

1,995 Node tests;83 focused motion/geometry/pipeline tests;38 host lifecycle tests;14 packaging tests; syntax/current browser graph;13 browser scenarios with55 checkpoints and272 assertions;122 unchanged protected model/module/contract files. Full evidence and remaining physical-camera validation are in `docs/motion-verification-v1.18.0.md`.

## Limits

Browser sensor inputs are scripted; physical camera accuracy and comfort remain pending. Energy is a relative game mapping. The main VP3 repository/navigation is outside this change.
