/** Read-only transport for already validated hand observations. Never records or recognizes. */
export class HandReplayTimeline {
  constructor(frames = []) {
    const times = frames.map(frame => frame?.t_ms);
    if (!times.length || times.some((time, i) => !Number.isFinite(time) || time < 0 || i > 0 && time <= times[i - 1])) {
      throw new Error('Replay requires ordered observed frame times.');
    }
    this.times = Object.freeze([...times]);
    this.duration = times.at(-1);
    this.position = 0;
    this.speed = 1;
    this.playing = false;
    this.reviewed = false;
    this.eligible = false;
    this.lastAt = null;
    this.interrupted = false;
  }

  snapshot() {
    let frameIndex = 0;
    for (let index = 1; index < this.times.length && this.times[index] <= this.position; index++) frameIndex = index;
    return Object.freeze({ position: this.position, duration: this.duration, speed: this.speed,
      playing: this.playing, reviewed: this.reviewed, eligible: this.eligible,
      interrupted: this.interrupted, frameIndex, frameCount: this.times.length });
  }

  update(now) {
    if (!this.playing) return this.snapshot();
    const elapsed = now - this.lastAt;
    // Time spent without a presented update cannot silently complete review.
    if (!Number.isFinite(now) || elapsed < 0 || elapsed > 500) {
      this.playing = false; this.reviewed = false; this.eligible = false;
      this.interrupted = true; this.lastAt = null;
      return this.snapshot();
    }
    this.position = Math.min(this.duration, this.position + elapsed * this.speed);
    this.lastAt = now;
    if (this.position >= this.duration) {
      this.playing = false;
      this.reviewed = this.eligible && this.duration > 0;
    }
    return this.snapshot();
  }

  play(now, { restart = false } = {}) {
    if (!Number.isFinite(now)) return this.snapshot();
    if (restart || this.position >= this.duration) this.position = 0;
    if (this.position === 0) { this.eligible = true; this.reviewed = false; }
    this.playing = this.duration > 0; this.lastAt = now; this.interrupted = false;
    return this.snapshot();
  }

  pause(now, { invalidate = false } = {}) {
    this.update(now); this.playing = false; this.lastAt = null;
    if (invalidate) { this.reviewed = false; this.eligible = false; this.interrupted = true; }
    return this.snapshot();
  }

  seek(position) {
    if (!Number.isFinite(position)) return this.snapshot();
    this.position = Math.max(0, Math.min(this.duration, position));
    this.playing = false; this.lastAt = null;
    this.reviewed = false; this.eligible = false; this.interrupted = false;
    return this.snapshot();
  }

  step(direction) {
    if (direction !== -1 && direction !== 1) return this.snapshot();
    const times = direction < 0 ? [...this.times].reverse() : this.times;
    const next = times.find(time => direction < 0 ? time < this.position : time > this.position);
    return this.seek(next ?? (direction < 0 ? 0 : this.duration));
  }

  setSpeed(speed, now) {
    if (![.25, .5, 1, 2].includes(speed)) return this.snapshot();
    this.update(now); this.speed = speed;
    return this.snapshot();
  }
}
