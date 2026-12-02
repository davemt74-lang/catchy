import { SWIPE_ENERGY_RANGE, normalizeSwipeEnergy } from './hand-swipes-v1.19.0.js';

// Presentation of recognizer evidence. Energy is normalized hand travel, not
// physical force or a promise that direction, timing, and pose checks passed.
const clampEnergy = value => Number.isFinite(value) ? Math.max(0, Math.min(2, value)) : 0;
const energyPercent = value => Math.floor(value * 100 + 1e-8);
const directionName = value => ['left', 'right', 'up', 'down'].includes(value) ? value : '';
const capitalize = value => value ? value[0].toUpperCase() + value.slice(1) : '';

const RESET_HINTS = Object.freeze({
  'frame-gap': 'Camera updates paused. Open this hand, then try again.',
  'tracking-lost': 'Hand tracking was interrupted. Open this hand to reset.',
  'invalid-sample': 'Keep your whole hand visible, then open it to reset.',
  'pose-unavailable': 'The finger pose was unclear. Open this hand to reset.',
  'pose-changed': 'The three-finger pose changed. Open this hand, then try again.',
  'discontinuous-motion': 'Tracking jumped. Open this hand and use a smooth swipe.',
  'palm-changed': 'Hand distance or angle changed. Open this hand to reset.',
  'diagonal': 'Choose one direction: left, right, up, or down. Open to reset.',
  'reversal': 'The swipe changed direction. Open this hand to reset.',
  'incoherent-motion': 'Use one smooth direction. Open this hand to reset.',
  'timeout': 'The swipe took too long. Open this hand, then try again.',
  'invalid-time': 'Tracking timing was interrupted. Open this hand to reset.',
  'viewport-changed': 'The page size changed. Open this hand to reset.',
  'settings-changed': 'Settings changed. Open this hand to reset.',
  'continuity-expired': 'Swipe tracking did not recover in time. Open your hand, then try again.',
  'blocked': 'This swipe was unavailable. Move onto the canvas, open your hand, then try again.',
  'suppressed': 'Another gesture used this pinch. Open this hand to reset.',
});

export function swipeFeedback({ swipe = {}, hand = null, pose = null, live = true,
  loading = false, paused = false, bodyBlocked = false, bodyRecovering = false,
  minimumEnergy = SWIPE_ENERGY_RANGE.default, actionResult = null,
  canvasOwns = false, buttonCaptured = false,
  holdFired = false, holdProgress = 0, hovered = false, grabOwned = false, grabActive = false,
  grabPaused = false, gripReserved = false, grip = null, signal = null,
  fistRotation = null, signalReserved = false } = {}) {
  const direction = directionName(swipe.direction);
  const energy = clampEnergy(swipe.energy);
  const peak = Math.max(energy, clampEnergy(swipe.peakEnergy));
  const target = normalizeSwipeEnergy(minimumEnergy);
  const visibleHand = live && hand && hand.tracked !== false;
  const supportedThreeUp = visibleHand && hand.tracked === true && hand.known === true && hand.pinched === true
    && pose?.known !== false && pose?.pose === 'pinch-three-up' && pose.supported !== false;
  const progress = Number.isFinite(holdProgress) ? Math.max(0, Math.min(1, holdProgress)) : 0;
  // The chip reports the observed hand unless an actual action owns feedback.
  // Swipe readiness/reset instructions belong in status and hint; they must not
  // erase a correctly detected pose or leave a previous frame's label behind.
  const detectedChip = !visibleHand ? 'Not in view' : !hand.known ? 'Finding pinch'
    : grip?.known && grip.closed ? grip.fingers === 3 ? '3 + thumb · test' : '2 + thumb grip'
    : supportedThreeUp ? 'Pinch + 3 up'
    : !hand.pinched ? 'Open'
    : !holdFired && progress > .12 && progress < 1 ? `Menu in ${Math.ceil(3 * (1 - progress))}s`
    : 'Pinched';
  const result = (status, hint, { tone = 'idle', chip = null, visibleEnergy = energy, visiblePeak = peak } = {}) => Object.freeze({
    status, hint, tone, chip: chip || detectedChip, direction,
    percent: energyPercent(visibleEnergy),
    peakPercent: energyPercent(visiblePeak),
    activationPercent: target,
    activationFill: target / SWIPE_ENERGY_RANGE.max,
    fill: visibleEnergy / 2,
    meterText: `${energyPercent(visibleEnergy)}% swipe energy. ${target}% to activate. ${status}. ${hint}`,
  });

  if (!live) return result(loading ? 'Starting camera' : paused ? 'Tracking paused' : 'Start camera or practice',
    loading ? 'Waiting for camera tracking.' : paused ? 'Return to the canvas to resume tracking.' : 'Each hand has its own swipe meter.',
    { chip: loading ? 'Starting camera' : paused ? 'Tracking paused' : 'Not in view', visibleEnergy: 0, visiblePeak: 0 });
  if (bodyBlocked || bodyRecovering) return result(bodyRecovering ? 'Recovering body track' : 'Body check paused',
    bodyRecovering ? 'Keep one clear body in view. Open the pinch before trying again.'
      : 'Wait for one clear body, or choose Use hands only to continue hand controls.',
    { tone: 'reset', chip: bodyRecovering ? 'Body recovering' : 'Body check paused', visibleEnergy: 0, visiblePeak: 0 });
  if (canvasOwns) return result('Canvas gesture active', 'Finish the drawing or resize, then open your hands.', { visibleEnergy: 0, visiblePeak: 0 });
  if (grabActive) return result(grabPaused ? 'Grab paused' : 'Item held',
    grabPaused ? 'Keep the grip closed and bring the whole hand into view.' : 'Move this hand to drag. Open the finger grip to drop.',
    { tone: grabPaused ? 'reset' : 'ready', chip: grabPaused ? 'Grab paused' : 'Holding item', visibleEnergy: 0, visiblePeak: 0 });
  if (grabOwned) return result('Open grip to reset', 'The grab was cancelled. Open this hand before grabbing again.',
    { tone: 'reset', chip: 'Open to reset', visibleEnergy: 0, visiblePeak: 0 });
  if (buttonCaptured) return result('Button press active', 'Release the button pinch, then start a new pinch over the canvas.', { visibleEnergy: 0, visiblePeak: 0 });
  if (holdFired) return result('Open hand to reset', 'The three-second menu used this pinch.', { tone: 'reset', visibleEnergy: 0 });
  if (actionResult && !swipe.active && ['open-layers', 'close-layers'].includes(actionResult.action)) {
    const value = clampEnergy(actionResult.energy), percent = energyPercent(value);
    const label = actionResult.action === 'open-layers' ? 'Layers opened' : 'Layers closed';
    return result(`${label} · ${percent}%`, 'Open this hand, then pinch + 3 up for another swipe.',
      { tone: 'detected', chip: `${label} · ${percent}%`, visibleEnergy: value, visiblePeak: value });
  }
  if (swipe.active) {
    const percent = energyPercent(peak);
    if (swipe.paused) return result(`Swipe paused · ${percent}%`,
      'Bring the wrist back into view. Energy is held; movement while unseen does not count.',
      { tone: 'reset', chip: `Swipe paused · ${percent}%`, visibleEnergy: peak, visiblePeak: peak });
    if (energy > .04 || swipe.window || swipe.state === 'tracking' || swipe.state === 'detected') {
      const label = `Swiping${direction ? ` ${direction}` : ''} · ${energyPercent(energy)}%`;
      return result(label, swipe.window
        ? `Wrist tracking is continuing through a brief pinch change. Reach ${target}% in one direction.`
        : `Reach ${target}% in one direction. Left opens Layers; right closes.`,
      { tone: 'building', chip: `Swiping · ${energyPercent(energy)}%` });
    }
    return result('Pinch + 3 up · ready', 'Swipe left to open Layers or right to close it. Your wrist supplies the energy.',
      { tone: 'ready', chip: 'Pinch + 3 up' });
  }
  if (['insufficient', 'detected'].includes(swipe.outcome) && peak * 100 + 1e-8 < target) {
    const percent = energyPercent(peak);
    return result(`Not enough energy · ${percent}%`, `Try again: ${percent}% / ${target}% needed. Open, pinch + 3 up, then make a larger smooth swipe.`,
      { tone: 'reset', chip: `Try again · ${percent}%`, visibleEnergy: peak, visiblePeak: peak });
  }
  if (swipe.outcome === 'insufficient' || swipe.outcome === 'cancelled' && peak > .04) return result(`Swipe not accepted · ${energyPercent(peak)}%`,
    RESET_HINTS[swipe.outcomeReason || swipe.reason] || 'Open your hand, then try one smooth swipe again.',
    { tone: 'reset', chip: `Try again · ${energyPercent(peak)}%`, visibleEnergy: peak, visiblePeak: peak });
  if (!hand || hand.tracked === false) return result('Hand not in view', 'Show your whole hand and open the pinch to arm.', { visibleEnergy: 0 });
  if (!hand.known) return result('Finding pinch', 'Keep thumb and index visible so their pinch can be measured.', { visibleEnergy: 0 });
  if (grip?.known && grip.closed) return result(grip.fingers === 3 ? '3 + thumb detected' : '2 + thumb detected',
    grip.fingers === 3 ? 'Experimental finger grip; no action assigned.' : 'Open, aim over an item, then close this grip to grab.',
    { tone: 'ready', chip: grip.fingers === 3 ? '3 + thumb · test' : '2 + thumb grip', visibleEnergy: 0, visiblePeak: 0 });
  if (grip?.settling) return result('Finding finger grip', 'Keep thumb, index, and middle together briefly.',
    { visibleEnergy: 0, visiblePeak: 0 });
  if (gripReserved) return result('Finger grip not clear', 'Show the whole hand and separate your fingers to reset.',
    { tone: 'reset', visibleEnergy: 0, visiblePeak: 0 });
  if (swipe.state === 'detected') return result(direction ? `${capitalize(direction)} swipe detected` : 'Swipe detected',
    'Open this hand before the next swipe.', { tone: 'detected', chip: direction ? `${capitalize(direction)} swipe` : 'Swipe detected' });
  if (fistRotation?.state === 'paused') return result('Fist rotation paused', 'Keep the whole fist visible. Unseen motion is ignored.',
    { tone: 'reset', chip: 'Fist paused', visibleEnergy: 0, visiblePeak: 0 });
  if (signal?.fist === true && fistRotation?.state === 'waiting-open') return result('Open fist to reset',
    'Open your fingers, then make a steady fist to start a new rotation.', { tone: 'reset', chip: 'Open fist', visibleEnergy: 0, visiblePeak: 0 });
  if ((fistRotation?.active || fistRotation?.state === 'recent') && fistRotation.direction) {
    const angle = Math.round(Math.abs(Number.isFinite(fistRotation.angleDegrees) ? fistRotation.angleDegrees : 0));
    const clockwise = fistRotation.direction === 'clockwise';
    return result(`Fist · ${clockwise ? 'clockwise' : 'counterclockwise'} ${angle}°`,
      'Angle from the starting fist, in the camera view. Feedback only.',
      { tone: 'ready', chip: `Fist ${clockwise ? '↻' : '↺'} ${angle}°`, visibleEnergy: 0, visiblePeak: 0 });
  }
  if (signal?.waveState === 'detected' && !hand.pinched) return result('Finger wave detected',
    'Two open–curl–open cycles recognized. No command assigned.', { tone: 'detected', chip: 'Finger wave', visibleEnergy: 0, visiblePeak: 0 });
  if (signal?.waveState === 'waving' && !hand.pinched) return result(`Finger wave · ${signal.cycles || 0}/2`,
    'Keep the thumb free and wrist still. Open, curl, and reopen twice.', { tone: 'building', chip: 'Finger wave…', visibleEnergy: 0, visiblePeak: 0 });
  if (signal?.fist === true) return result('Fist detected', 'Hold the fist and turn it to see rotation. No command assigned.',
    { tone: 'ready', chip: 'Fist', visibleEnergy: 0, visiblePeak: 0 });
  if (signalReserved) return result('Finding fist pose', 'Show all four curled fingers clearly. Open to reset.',
    { chip: supportedThreeUp ? detectedChip : 'Finding fist', visibleEnergy: 0, visiblePeak: 0 });
  if (hovered && !swipe.owned) return result('Move off the button', 'Move onto the canvas, open your hand, then pinch + 3 up.', { visibleEnergy: 0, visiblePeak: 0 });
  if (swipe.state === 'cancelled') return result('Open hand to reset', RESET_HINTS[swipe.reason] || 'Open this hand, then pinch with three fingers extended.',
    { tone: 'reset', visibleEnergy: 0 });
  if (!hand.pinched) return result('Pinch + 3 up to arm', 'Pinch thumb and index; extend the other three fingers.', { visibleEnergy: 0, visiblePeak: 0 });
  if (!swipe.armed && !swipe.owned) return result('Open hand to arm', 'First open the pinch, then pinch + 3 up and move.', { tone: 'reset', visibleEnergy: 0 });
  if (pose?.pose !== 'pinch-three-up') return result('Hold pinch + 3 up', 'Keep middle, ring, and pinky extended until the pose is ready.', { visibleEnergy: 0 });
  // The pose label may be retained briefly while current finger evidence is
  // unsupported. The recognizer clears motion history during this interval.
  if (pose.supported === false || swipe.reason === 'pose-settling') return result('Steady three fingers',
    'Hold thumb and index together and keep the other three fingers extended. Wait for Swipe ready before moving.',
    { chip: 'Steady 3 fingers', visibleEnergy: 0 });
  if (swipe.reason === 'too-slow') return result('Move faster', 'Make one smooth swipe across the camera view.', { tone: 'building', chip: swipe.owned ? 'Move faster' : null });
  if (swipe.reason === 'insufficient-samples') return result('Keep moving', 'The camera needs more motion frames in the same direction.', { tone: 'building', chip: swipe.owned ? 'Keep moving' : null });
  if (swipe.reason === 'insufficient-time') return result('Keep moving', 'Keep this smooth direction for a moment longer.', { tone: 'building', chip: swipe.owned ? 'Keep moving' : null });
  if (swipe.state === 'tracking') return result(direction ? `Swiping ${direction}` : 'Swiping',
    `Keep moving in one direction toward ${target}% energy.`, { tone: 'building', chip: direction ? `Swiping ${direction}` : 'Swiping' });
  return result(energy > 0.04 ? 'Keep moving' : 'Swipe ready',
    'Move this hand left, right, up, or down. Wrist turning alone adds little travel.', { tone: energy > 0.04 ? 'building' : 'ready' });
}
