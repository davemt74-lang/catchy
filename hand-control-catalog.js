/**
 * Public hand-control vocabulary for the guide and personal practice picker.
 * This module describes existing actions; it does not register recognizers or
 * change gesture ownership. Saved practice examples never imply a new action.
 * `trainable` means the motion can be recorded for personal practice feedback.
 * Context-only operations remain documented without suggesting that skeleton
 * similarity can identify a button, selected tool or canvas hit target.
 */
export const HAND_CONTROLS = Object.freeze([
  {
    id: 'pointer-move', name: 'Move the pointer', category: 'Navigation',
    gesture: 'Move either visible hand while keeping its fingers in the camera view.',
    action: 'Moves that hand’s pointer across the page.', status: 'active', hand: 'either',
    tip: 'Comfortable reach in Calibration maps the inner camera area to the whole page.', trainable: true,
  },
  {
    id: 'hover-select', name: 'Select by hovering', category: 'Navigation',
    gesture: 'Choose Select. When no item is selected, move either hand pointer over an exposed item.',
    action: 'Selects the item and keeps it selected when you move away.', status: 'active', hand: 'either',
    tip: 'Clear the current selection to select another item by hovering. Selection depends on the canvas target, so it has no separate motion-training label.', trainable: false,
  },
  {
    id: 'pinch-click', name: 'Click a button', category: 'Navigation',
    gesture: 'Aim at a button, pinch thumb and index, then release while staying on the same button.',
    action: 'Clicks that button once on release.', status: 'active', hand: 'either',
    tip: 'A moving, cancelled or three-second-held press does not click. Training practices the pinch motion; the live button target still decides the action.', trainable: true,
  },
  {
    id: 'pointer-release', name: 'Free a sticky pointer', category: 'Navigation',
    gesture: 'Pull beyond the button’s breakaway distance, or spread thumb and index wider.',
    action: 'Frees the pointer from the button. A wide spread also cancels a pending press.', status: 'active', hand: 'either',
    tip: 'Tune Button stickiness, Breakaway distance and Spread to release in Calibration. This operation depends on the current button.', trainable: false,
  },
  {
    id: 'left-hold-menu', name: 'Open the Workspace menu', category: 'Menus',
    gesture: 'Hold an ordinary thumb-and-index pinch on the left hand for three seconds.',
    action: 'Opens the left-hand Workspace menu with Undo, Redo, Dot grid and Help.', status: 'active', hand: 'left',
    tip: 'Finish drawing, grabbing or swiping first. Opening this menu consumes the hold, so releasing it does not click.', trainable: true,
  },
  {
    id: 'right-hold-menu', name: 'Open the Draw menu', category: 'Menus',
    gesture: 'Hold an ordinary thumb-and-index pinch on the right hand for three seconds.',
    action: 'Opens the right-hand Draw menu with color and width controls.', status: 'active', hand: 'right',
    tip: 'Finish drawing, grabbing or swiping first. Existing Calibration and workspace panels keep their focus.', trainable: true,
  },
  {
    id: 'draw-line', name: 'Draw a line', category: 'Drawing',
    gesture: 'Choose Line. Open both pinches, pinch thumb and index on both hands near each other, then pull apart.',
    action: 'Sets the line’s endpoints. Open both pinches to place it on its own layer.', status: 'active', hand: 'both',
    tip: 'The selected tool decides the shape. Start drawings with hands together can be changed in Calibration.', trainable: false,
  },
  {
    id: 'draw-circle', name: 'Draw a circle', category: 'Drawing',
    gesture: 'Choose Circle. Open both pinches, pinch thumb and index on both hands near each other, then pull apart.',
    action: 'Sets the circle’s size. Open both pinches to place it on its own layer.', status: 'active', hand: 'both',
    tip: 'Circle uses the same two-hand motion as Line and Square; the selected tool determines what is drawn.', trainable: false,
  },
  {
    id: 'draw-square', name: 'Draw a square', category: 'Drawing',
    gesture: 'Choose Square. Open both pinches, pinch thumb and index on both hands near each other, then pull apart.',
    action: 'Sets the square’s size. Open both pinches to place it on its own layer.', status: 'active', hand: 'both',
    tip: 'Square uses the same two-hand motion as Line and Circle; a motion sample alone does not choose the tool.', trainable: false,
  },
  {
    id: 'draw-anchor', name: 'Anchor one drawing end', category: 'Drawing',
    gesture: 'While drawing, open one pinch and keep the other closed. Move the closed pinch.',
    action: 'Holds the released end in place while adjusting the other. Open both to finish.', status: 'active', hand: 'both',
    tip: 'Pinch the anchored hand again to move that end. Personal practice tests the hand sequence, not the selected shape.', trainable: true,
  },
  {
    id: 'grip-drag-drop', name: 'Grab, drag and drop', category: 'Layers',
    gesture: 'Over an item, touch thumb, index and middle together. Keep that cluster closed while moving, then open it.',
    action: 'Selects and moves one item with one hand; opening the cluster drops it.', status: 'active', hand: 'either',
    tip: 'Show an open grip before starting over the item. A grip begun over empty space cannot acquire an item during that hold.', trainable: true,
  },
  {
    id: 'selection-resize', name: 'Resize a selected layer', category: 'Layers',
    gesture: 'Open both pinches, then pinch thumb and index on both hands inside the selected item’s blue border.',
    action: 'Move the pinches apart to enlarge or together to shrink. Open the right pinch to drop.', status: 'active', hand: 'both',
    tip: 'The item must already be selected. Open the left pinch to switch to rotation; pinch it again to return to resizing.', trainable: true,
  },
  {
    id: 'selection-rotate', name: 'Rotate a selected layer', category: 'Layers',
    gesture: 'Begin the two-hand selected-layer transform. Open the left pinch and move the closed right pinch around the item’s center.',
    action: 'Rotates the selected layer. Pinch left to resize again; open right to drop.', status: 'active', hand: 'both',
    tip: 'This is the existing selected-layer control. It is separate from the planned pinch-plus-three-fingers rotation meter.', trainable: true,
  },
  {
    id: 'swipe-left', name: 'Swipe left', category: 'Swipes',
    gesture: 'Start over the canvas: pinch thumb and index, extend middle, ring and little fingers, then move the wrist left.',
    action: 'Opens Layers once the saved minimum swipe energy is reached.', status: 'active', hand: 'either',
    tip: 'Watch the energy meter. Open fully before the next swipe. A pinch begun over a button keeps its button action.', trainable: true,
  },
  {
    id: 'swipe-right', name: 'Swipe right', category: 'Swipes',
    gesture: 'Start over the canvas: pinch thumb and index, extend middle, ring and little fingers, then move the wrist right.',
    action: 'Closes Layers once the saved minimum swipe energy is reached.', status: 'active', hand: 'either',
    tip: 'Calibration sets the actual energy target. Brief missing tracking pauses energy; unseen movement never adds to it.', trainable: true,
  },
  {
    id: 'swipe-up', name: 'Swipe up', category: 'Swipes',
    gesture: 'Pinch thumb and index with the other three fingers extended, then move the wrist up over the canvas.',
    action: 'Feedback only: reports upward swipe direction, energy and session count. No app command is assigned.', status: 'feedback', hand: 'either',
    tip: 'Open fully to rearm. Pinch plus three extended fingers reserves the hand from the ordinary hold menu.', trainable: true,
  },
  {
    id: 'swipe-down', name: 'Swipe down', category: 'Swipes',
    gesture: 'Pinch thumb and index with the other three fingers extended, then move the wrist down over the canvas.',
    action: 'Feedback only: reports downward swipe direction, energy and session count. No app command is assigned.', status: 'feedback', hand: 'either',
    tip: 'Keep the wrist visible. This has the same preparation pose as left and right swipes.', trainable: true,
  },
  {
    id: 'double-pinch', name: 'Double pinch', category: 'Navigation',
    gesture: 'Pinch and release twice quickly with the same hand, staying near the same position and target.',
    action: 'Feedback only: reports a double-pinch event. No extra app command is assigned.', status: 'feedback', hand: 'either',
    tip: 'On a button, two valid pinch-and-release taps still make two normal clicks. Double-pinch recognition does not add a third click.', trainable: true,
  },
  {
    id: 'three-finger-grip', name: 'Three fingers + thumb grip', category: 'Poses',
    gesture: 'Touch thumb, index, middle and ring fingers together.',
    action: 'Feedback only: reports an experimental three-finger grip. No app command is assigned.', status: 'feedback', hand: 'either',
    tip: 'This touches three fingers to the thumb. The swipe pose instead leaves middle, ring and little fingers extended.', trainable: true,
  },
  {
    id: 'open-palm', name: 'Open palm', category: 'Poses',
    gesture: 'Extend all four non-thumb fingers with the hand visible.',
    action: 'Feedback only: reports an open palm. No separate app command is assigned.', status: 'feedback', hand: 'either',
    tip: 'Opening also helps release and rearm gestures according to their own rules. Missing tracking never counts as an open hand.', trainable: true,
  },
  {
    id: 'fist', name: 'Fist', category: 'Poses',
    gesture: 'Curl all four non-thumb fingers. The thumb may rest naturally.',
    action: 'Feedback only: reports a fist. No app command is assigned.', status: 'feedback', hand: 'either',
    tip: 'Each hand is tracked separately. Keep the curled fingers and palm visible to the camera.', trainable: true,
  },
  {
    id: 'fist-rotation', name: 'Fist rotation', category: 'Poses',
    gesture: 'Make a fist, then turn it clockwise or counterclockwise in the camera view.',
    action: 'Feedback only: shows direction and angle for that hand. No app command is assigned.', status: 'feedback', hand: 'either',
    tip: 'This measures visible hand roll, not verified 3D wrist twist. Two fists produce independent feedback; they do not rotate a layer together.', trainable: true,
  },
  {
    id: 'finger-wave', name: 'Finger wave', category: 'Poses',
    gesture: 'Keep the thumb free and wrist fairly still. Open, curl and reopen the fingers twice.',
    action: 'Feedback only: reports a finger wave and increments that hand’s session count. No app command is assigned.', status: 'feedback', hand: 'either',
    tip: 'Wave the fingers rather than the whole arm. Ordinary pinches, grips and swipes keep their own priority.', trainable: true,
  },
  {
    id: 'pinch-three-up-rotation', name: 'Pinch + three-finger rotation', category: 'Planned',
    gesture: 'Proposed: keep thumb and index pinched, extend the other three fingers and turn them together like a dial.',
    action: 'Planned: a per-hand angle meter would activate at a calibrated movement threshold. This control is not available in this release.', status: 'planned', hand: 'either',
    tip: 'It must share movement ownership with swipes before it can activate reliably. The existing fist-rotation feedback is available to practice now.', trainable: false,
  },
].map(entry => Object.freeze(entry)));
