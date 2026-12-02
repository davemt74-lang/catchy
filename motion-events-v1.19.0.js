import { createRecognitionEvent } from './motion-contract-v1.19.0.js';

/** Local preview channel only. Deliberately has no transport or action callback. */
export class MotionEventPreview {
  constructor({ clock = () => new Date().toISOString() } = {}) {
    this.clock = clock; this.events = []; this.seen = new Set();
  }
  accept(result, { source, participantRef, modelId, cycleRef } = {}) {
    if (!result?.accepted || result.state !== 'recognized') return null;
    if (!['camera','replay','simulated'].includes(source) || typeof cycleRef !== 'string' || !cycleRef) throw new Error('An explicit source and unique cycle reference are required.');
    if (result.source && result.source !== source) throw new Error('Recognition and preview source differ.');
    const key = `${source}:${participantRef}:${modelId}:${cycleRef}`;
    if (this.seen.has(key)) return null;
    const event = createRecognitionEvent({motion:result.predictedMotion,score:result.score,source,
      participantRef,modelId,observedAt:this.clock()});
    this.seen.add(key); this.events.push(event);
    // Bounded preview history. Repetition sessions themselves are bounded by UI.
    if (this.events.length > 500) this.events.shift();
    return event;
  }
  counts() {return Object.fromEntries(['camera','replay','simulated'].map(source=>[source,this.events.filter(event=>event.source===source).length]));}
}
