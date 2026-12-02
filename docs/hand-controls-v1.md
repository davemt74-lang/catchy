# Hand controls and personal practice

The in-app **Hand controls & training** guide uses the versioned source catalog in `dist/hand-control-catalog.js`. It lists current actions separately from feedback-only poses and planned controls. Left and right use tracker hand labels and continuity channels; they are not screen positions or verified identities.

## Current controls

| Control | How to use it | Result |
| --- | --- | --- |
| Move the pointer | Move either visible hand. | Moves that hand’s pointer. |
| Hover selection | Choose Select with no current selection; pass a pointer over an item. | Selects that item and retains it when the pointer leaves. |
| Button click | Pinch thumb/index over a button; release over the same button. | One ordinary click. |
| Free sticky pointer | Pull past the configured breakaway distance or spread thumb/index wide. | Releases pointer capture; a wide spread cancels a pending press. |
| Workspace menu | Hold an ordinary left pinch for three seconds. | Undo, Redo, Dot grid and Help. |
| Draw menu | Hold an ordinary right pinch for three seconds. | Color and width. |
| Line / Circle / Square | Choose a tool, open both pinches, pinch near each other and pull apart. | Creates the chosen shape on its own layer when both pinches open. |
| Anchor a drawing end | Open one pinch while keeping the other closed. | Holds one end and adjusts the other; re-pinch to move the anchored end. |
| Grab / drag / drop | Over an item, touch thumb/index/middle; move closed, then open. | Selects and moves an item with one hand. |
| Resize selected layer | Start both thumb/index pinches inside its blue border. | Separating enlarges; approaching shrinks. Right release drops. |
| Rotate selected layer | During that transform, open left and move the right pinch around the center. | Rotates; closing left returns to resize, opening right drops. |
| Swipe left | Thumb/index pinch with the other three fingers extended; move wrist left. | Opens Layers at the configured energy threshold. |
| Swipe right | Same pose, move wrist right. | Closes Layers at the configured energy threshold. |

**Feedback only:** upward swipe, downward swipe, double pinch, thumb plus three touching fingers, open palm, fist, fist rotation, and finger wave. These report a recognized pose or movement without an additional app command. Two normal taps on a button still click twice; the double-pinch event does not add another click. Finger waves require two open–curl–open cycles with the thumb free and wrist fairly still. Fist rotation reports visible image-plane hand roll independently for each hand.

**Planned:** pinch plus three *extended* fingers with clockwise/counterclockwise threshold activation. Its proposed rotation meter is not part of the current live action router. It must share ownership with swipes before activation is enabled.

## Ownership and recovery

- A pinch begun over a button keeps that button through release. Extending the other three fingers does not transfer it to swipe mode.
- Drawing and selected-layer transforms reserve both hands. A one-hand grip reserves the grabbing hand.
- A valid swipe reserves its hand from the three-second hold menu. Open fully to rearm. A brief loss can pause the meter; invisible movement adds no energy.
- A grip must start over an item after an open hand has been observed. Starting closed over empty space and moving onto an item does not acquire it.
- Existing Calibration and workspace panels retain focus instead of opening overlapping hand menus.
- Hover selection only fills an empty selection. It never moves an item or begins a transform by itself.
- A missing hand is not a released hand. Interrupted transforms cancel or pause according to their recognizer, rather than committing an invisible release.

## What personal training means

A local profile organizes that person’s reviewed skeleton examples and fresh practice attempts. A profile name is not verified identity or account authentication. Shared-browser users can access that browser’s local profiles; account-linked isolation remains a later VP3 integration concern.

Recording a hand motion is separate from executing a canvas control. The guide marks a control as trainable when its hand sequence can be used for personal similarity practice. Hover selection, sticky-target escape and specific drawing tools are context operations: skeleton motion alone cannot identify the button or distinguish a selected Line tool from Circle or Square.

Reviewed examples, recognition preparation and fresh evaluation must remain separate. Saving an example does not automatically tune the production pinch, swipe, grip or canvas action rules. Practice scores are similarities, not calibrated probabilities. Replaying an example must not cause live canvas actions or enter the live evaluation stream. Optional body Motion Lab training remains separate from these hand patterns.

## Source references

- `dist/hand-actions.js`: clicks, holds and double-pinch notifications.
- `dist/gesture-engine.js`: two-hand drawing and endpoint anchoring.
- `dist/grab-gestures.js`: thumb/index/middle grabs.
- `dist/selection-gestures.js`: selected-layer resize, rotate and drop.
- `dist/hand-swipes.js` and `dist/swipe-actions.js`: swipe detection and sidebar actions.
- `dist/hand-signals.js` and `dist/fist-rotation.js`: feedback-only poses and movement.
- `dist/canvas-app.js`: gesture ownership, button action routing and hover selection.
