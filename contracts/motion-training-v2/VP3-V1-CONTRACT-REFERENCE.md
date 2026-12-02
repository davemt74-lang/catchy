# Agent Eyes motion training connection v1

This is the initial connection, not a trained motion classifier. Pinch Canvas
remains the source of the unmodified recognizers pinned in
`modules/pinch/v1.7.0/SOURCE.json`. VP3 imports tested releases and owns the
camera, current Chat binding, private sample inbox and explicit save boundary.

The adapter borrows the Agent Eyes video and serialized Human 3.3.6 inference
queue. It never calls getUserMedia. Hand model files are loaded on demand by
the existing pinned Human runtime; only reviewed skeleton coordinates are
submitted to the same-origin training endpoint.

## Gesture contract

`vp3:motion-gesture` carries `vp3.motion.gesture.v1`, an observed time,
`source: camera`, the current owner/Agent/conversation binding, and one of
`pinchclick`, `hold`, or `swipe`. A swipe can include left/right/up/down.
It has no authentication or instruction authority. Recognition drives only
the explicitly marked local motion buttons. The Agent receives an expiring
ten-second observation through the existing live context system, never raw
landmarks or a user-supplied motion label. It does not speak independently.

v1 accepts one clearly visible hand at a time. Pinch's internal left slot is
not an anatomical-handedness claim. The connection does not infer which
recognized face owns a hand. Multiple detected participants suspend hand
controls. Multi-person motion attribution belongs to a future tested version.

## Personal example contract

`vp3.motion.sample.v1` is a complete, reviewed example with these fields:

| Field | Value |
| --- | --- |
| `sample_id` | Stable UUID for safe retries |
| `label` | User-confirmed motion name, 1–80 characters |
| `source` | `camera`; simulated examples cannot be saved |
| `topology` | `hand21` |
| `coordinates` | `mirrored_image_xy`; normalized x/y, not measured 3D |
| `image_aspect` | Captured image width / height, 0.25–4; preserved for correct replay and future geometry |
| `extractor` | `human-3.3.6` |
| `consent` | Explicit `true` |
| `frames` | 10–81 frames, each `{t_ms, points}` with exactly 21 `[x,y]` pairs |

Time starts at zero and increases by 150–600 ms. Total recorded duration is
2–12 seconds. Coordinates are finite numbers in [0,1], rounded to five places.
Missing tracking for more than 600 ms invalidates a recording. Delayed
inference, stopped cameras, focus loss, Chat changes and withdrawn capture
consent discard unfinished examples. The user reviews a skeleton replay before
the separate Save button sends data. No camera image, video, audio, face
embedding, participant identity or public sharing setting is accepted.

The POST-only `/api/agent-motion-training-v1.php` accepts `save`, `list`, `get`
and `delete`, with CSRF and the active saved Chat reference. The server derives
the owner from the signed-in session and verifies the conversation and Agent.
It stores no more than twenty examples per owner/Agent, and returns only
metadata when listing. A repeated id with identical content returns the same
saved receipt; different content under an existing id is rejected. Same-Agent
examples can be reviewed across that owner's conversations. Another Agent or
owner cannot read or delete them. No automatic database creation occurs in the
endpoint; the existing upgrade runner installs the inbox table.

## Next stages

Build body capture and temporal motion recognition in the standalone Pinch
development project, test against unused examples, then import a versioned
release and extend this contract deliberately. Current receipts state
`training_status: examples_only`, `shared: false`, and `tokens_awarded: 0`.
Shared contributions, group consent, reward accounting, motion classification
and automatic exercise counts are not implemented by this connection.

