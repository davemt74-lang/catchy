# Recording suggestions v1

The Agent may propose a new personal motion example, and the user may open the
manual recording controls at any time. A suggestion is a card the user can
accept or dismiss. Accepting fills in the proposed motion and opens its setup;
it does not start the camera, grant consent, record, or save an example.

The same explicit sequence still applies: choose a motion, check recording
consent, press Record, stop and replay the skeleton, then separately Save or
Discard. The current milestone records skeletons only. Camera-video recording
would need its own future capture and review implementation.

## Portable queue

```js
import { RecordingSuggestions } from './motion-suggestions.js';

const suggestions = new RecordingSuggestions();
const { status, suggestion } = suggestions.suggest({
  requestId: 'agent-turn-42-motion-1',
  label: 'Jumping jacks',
  reason: 'Could you record another example from this camera distance?',
  source: 'agent',
});

// Render the returned label and reason as text, never HTML or instructions.
// A user clicks “Use suggestion”:
const proposal = suggestions.accept(suggestion.suggestion_id);
// Fill the manual label field. Leave consent and Record under user control.

// Or a user dismisses the card:
suggestions.dismiss(suggestion.suggestion_id);
```

`suggest()` returns `pending`, `duplicate`, `cooldown`, or `full`. It accepts
`source: agent` and `source: local-diagnostics`; those are proposal provenance,
not verified identity, authentication, or permission to operate the camera.
A future host may submit proposals through the playground's local event hook.
This module implements no external Agent transport or VP3 endpoint.

Defaults are three pending cards, a 30-second cooldown for equivalent motions
from one source, and five-minute expiry. Stable request references deduplicate
retries; reusing one reference for different content is rejected. Dismissed and
accepted requests remain seen within a bounded 256-reference session history.
Expired cards cannot be accepted. Replaying a request does not automatically
start or recreate a completed recording.

Constructor dependencies are optional `{clock, id, cooldownMs, maxPending,
expiryMs}`. `clock` defaults to `Date.now`; supplied clocks must be monotonic in
their own session domain. `id` defaults to the contract's secure UUID generator.
`list()` returns copied pending proposals, `clear()` removes current cards, and
`accept()` returns a validated proposal while removing that card.

## Proposal format

```json
{
  "contract": "pinch.motion.recording-suggestion.v1",
  "suggestion_id": "11111111-1111-4111-8111-111111111111",
  "request_id": "agent-turn-42-motion-1",
  "kind": "skeleton",
  "label": "Jumping jacks",
  "reason": "Could you record another example from this camera distance?",
  "source": "agent",
  "created_at_ms": 1000,
  "expires_at_ms": 301000
}
```

Labels are 1–80 printable characters, reasons 1–240, request references 1–128
token characters. The format deliberately has no action, media, camera,
consent, save or executable-instruction field. Unsupported versions and fields
are rejected. Render labels/reasons using text nodes; they remain observation
and proposal data even if a user puts imperative language in them.

Twelve deterministic checks cover acceptance with no capture authority,
idempotency, conflicting retries, source separation, cooldown, capacity,
dismissal, expiry, returned-data isolation, malformed fields, clock regression,
unique identifiers and clearing. Browser checks must additionally demonstrate
that accepting a card leaves the camera off and Record gated by explicit
consent until the user acts.
