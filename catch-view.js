const TAU = Math.PI * 2;
const finite = value => Number.isFinite(value);
const clamp = (value, minimum, maximum) => Math.max(minimum, Math.min(maximum, value));
const validPoint = point => point && finite(point.x) && finite(point.y) && finite(point.z);
const HAND_COLORS = Object.freeze({ left: '#087f72', right: '#c55b43' });

/** The camera belongs to the game world. Camera tracking never supplies physical depth. */
export const CATCH_CAMERA = Object.freeze({ y: 2.3, z: -4.2, near: .2, horizon: .42 });

export function createCatchProjection(width, height) {
  const w = finite(width) && width > 0 ? width : 1;
  const h = finite(height) && height > 0 ? height : 1;
  return {
    width: w, height: h, focal: Math.min(h * .9, w * .78),
    horizon: h * CATCH_CAMERA.horizon, cameraY: CATCH_CAMERA.y,
    cameraZ: CATCH_CAMERA.z, near: CATCH_CAMERA.near,
  };
}

/** CSS-pixel projection, shared with pointer hit input. Invalid/behind-camera points are absent. */
export function projectCatchPoint(point, projection) {
  if (!validPoint(point) || !projection || !finite(projection.focal)) return null;
  const depth = point.z - projection.cameraZ;
  if (depth <= projection.near) return null;
  const scale = projection.focal / depth;
  const x = projection.width / 2 + point.x * scale;
  const y = projection.horizon - (point.y - projection.cameraY) * scale;
  if (![x, y, scale].every(finite)) return null;
  return { x, y, scale, depth, visible: x >= 0 && x <= projection.width && y >= 0 && y <= projection.height };
}

/** The inverse maps a screen point onto an explicit game plane, never an inferred real-world depth. */
export function unprojectCatchPoint(point, projection, z = 0) {
  if (!point || !finite(point.x) || !finite(point.y) || !finite(z)
    || !projection || !finite(projection.focal) || projection.focal <= 0) return null;
  const depth = z - projection.cameraZ;
  if (depth <= projection.near) return null;
  const scale = projection.focal / depth;
  return { x: (point.x - projection.width / 2) / scale,
    y: projection.cameraY - (point.y - projection.horizon) / scale, z };
}

function circle(context, x, y, radius) {
  context.beginPath();
  context.arc(x, y, Math.max(.01, radius), 0, TAU);
}

/** Canvas2D projects the 3D simulation; this module never changes gameplay or tracking evidence. */
export class CatchScene {
  constructor(canvas) {
    this.canvas = canvas || null;
    try { this.context = canvas?.getContext?.('2d', { alpha: false }) || null; }
    catch { this.context = null; }
    this.available = !!this.context;
    this.width = 1;
    this.height = 1;
    this.dpr = 1;
    this.projection = createCatchProjection(1, 1);
    this.disposed = false;
    if (canvas) this.resize(canvas.clientWidth || canvas.width || 1, canvas.clientHeight || canvas.height || 1);
  }

  resize(width, height, dpr = globalThis.devicePixelRatio || 1) {
    if (this.disposed) return false;
    this.width = finite(width) && width > 0 ? width : 1;
    this.height = finite(height) && height > 0 ? height : 1;
    this.dpr = finite(dpr) ? clamp(dpr, 1, 2) : 1;
    this.projection = createCatchProjection(this.width, this.height);
    if (this.canvas) {
      const pixelWidth = Math.max(1, Math.round(this.width * this.dpr));
      const pixelHeight = Math.max(1, Math.round(this.height * this.dpr));
      if (this.canvas.width !== pixelWidth) this.canvas.width = pixelWidth;
      if (this.canvas.height !== pixelHeight) this.canvas.height = pixelHeight;
    }
    return this.available;
  }

  project(point) { return projectCatchPoint(point, this.projection); }
  unproject(point, z = 0) { return unprojectCatchPoint(point, this.projection, z); }

  render(snapshot = {}, options = {}) {
    if (!this.available || this.disposed) return false;
    const context = this.context;
    const now = options.reducedMotion ? 0 : finite(options.now) ? options.now : 0;
    context.save();
    context.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    context.globalAlpha = 1;
    context.lineCap = 'round';
    context.lineJoin = 'round';
    context.setLineDash([]);
    this.drawCourt();
    const partner = validPoint(snapshot.partner) ? snapshot.partner : { x: 0, y: 1.7, z: 6, state: 'watching' };
    const ball = validPoint(snapshot.ball) ? snapshot.ball : null;
    this.drawShadow(partner, .65, .22);
    if (ball) this.drawShadow(ball, finite(ball.radius) ? ball.radius : .18, .36);
    if (ball && snapshot.phase === 'retrieving' && ['approaching', 'picking-up'].includes(snapshot.retrieval?.stage)) {
      this.floorRing({ x: ball.x, y: .02, z: ball.z }, .4, 'rgba(21, 132, 111, .38)', 1.4);
    }
    if (snapshot.target && ['partner-hold', 'returning'].includes(snapshot.phase)) this.drawTarget(snapshot, now);
    this.drawTrail(snapshot.trail, snapshot.phase);
    if (ball && ball.z > partner.z) this.drawBall(ball, snapshot, now);
    this.drawPartner(partner, ball, now, snapshot.phase);
    if (ball && ball.z <= partner.z) this.drawBall(ball, snapshot, now);
    for (const side of ['left', 'right']) this.drawHand(options.hands?.[side], side, snapshot);
    if (snapshot.phase === 'paused' && !['tracking', 'timing'].includes(snapshot.pauseKind)) {
      context.fillStyle = 'rgba(241, 246, 249, .35)';
      context.fillRect(0, 0, this.width, this.height);
    }
    context.restore();
    return true;
  }

  drawCourt() {
    const context = this.context, width = this.width, height = this.height;
    const backdrop = context.createLinearGradient(0, 0, width * .3, height);
    backdrop.addColorStop(0, '#f7f9fc');
    backdrop.addColorStop(.55, '#f6f8fb');
    backdrop.addColorStop(1, '#f0f5f8');
    context.fillStyle = backdrop;
    context.fillRect(0, 0, width, height);
    const glow = context.createRadialGradient(width * .5, height * .4, 0, width * .5, height * .4, Math.max(width, height) * .6);
    glow.addColorStop(0, 'rgba(255, 255, 255, .55)');
    glow.addColorStop(1, 'rgba(255, 255, 255, 0)');
    context.fillStyle = glow;
    context.fillRect(0, 0, width, height);

    // A distant court edge and ground grid give depth without covering the playing objects.
    context.strokeStyle = 'rgba(92, 126, 145, .065)';
    context.lineWidth = 1;
    for (let x = -8; x <= 8; x += 1) this.worldLine({ x, y: 0, z: -2.1 }, { x, y: 0, z: 13 });
    for (let z = -2; z <= 13; z += 1) this.worldLine({ x: -8, y: 0, z }, { x: 8, y: 0, z });
    context.strokeStyle = 'rgba(61, 137, 127, .11)';
    context.lineWidth = 1.4;
    this.worldPath([{ x: -3.3, y: .01, z: -.1 }, { x: -3.3, y: .01, z: 7.6 },
      { x: 3.3, y: .01, z: 7.6 }, { x: 3.3, y: .01, z: -.1 }]);
    context.strokeStyle = 'rgba(61, 137, 127, .07)';
    this.worldLine({ x: -3.3, y: .01, z: 3.75 }, { x: 3.3, y: .01, z: 3.75 });
    this.floorRing({ x: 0, y: .012, z: 3.75 }, .9, 'rgba(61, 137, 127, .07)', 1);
    // Subtle guide marks identify the two ends of the court.
    for (const z of [0, 6]) {
      this.worldLine({ x: -.34, y: .02, z }, { x: .34, y: .02, z });
      this.worldLine({ x: 0, y: .02, z: z - .2 }, { x: 0, y: .02, z: z + .2 });
    }
  }

  worldLine(from, to) { this.worldPath([from, to]); }

  worldPath(points, close = false) {
    const projected = points.map(point => this.project(point));
    if (projected.some(point => !point)) return;
    const context = this.context;
    context.beginPath();
    projected.forEach((point, index) => index ? context.lineTo(point.x, point.y) : context.moveTo(point.x, point.y));
    if (close) context.closePath();
    context.stroke();
  }

  floorRing(center, radius, color, width = 1) {
    const context = this.context;
    context.save();
    context.strokeStyle = color;
    context.lineWidth = width;
    const points = Array.from({ length: 49 }, (_, index) => {
      const angle = index / 48 * TAU;
      return { x: center.x + Math.cos(angle) * radius, y: center.y, z: center.z + Math.sin(angle) * radius };
    });
    this.worldPath(points, true);
    context.restore();
  }

  drawShadow(object, radius, opacity) {
    const center = this.project({ x: object.x, y: .015, z: object.z });
    if (!center) return;
    const context = this.context;
    const altitude = Math.max(0, object.y);
    const rx = Math.max(4, center.scale * radius * (1.2 + altitude * .13));
    const ry = Math.max(2, rx * .28);
    const shadow = context.createRadialGradient(center.x, center.y, 0, center.x, center.y, rx);
    shadow.addColorStop(0, `rgba(2, 10, 20, ${opacity / (1 + altitude * .25)})`);
    shadow.addColorStop(1, 'rgba(2, 10, 20, 0)');
    context.save();
    context.translate(center.x, center.y);
    context.scale(1, ry / rx);
    context.translate(-center.x, -center.y);
    context.fillStyle = shadow;
    circle(context, center.x, center.y, rx);
    context.fill();
    context.restore();
  }

  drawTrail(trail, phase) {
    if (!Array.isArray(trail) || !['outbound', 'returning', 'missed'].includes(phase)) return;
    const points = trail.slice(-26).filter(validPoint);
    const context = this.context;
    context.save();
    for (let index = 1; index < points.length; index += 1) {
      const from = this.project(points[index - 1]), to = this.project(points[index]);
      if (!from || !to) continue;
      const opacity = index / points.length;
      context.lineWidth = Math.max(1, Math.min(7, to.scale * .035)) * opacity;
      context.strokeStyle = `rgba(${phase === 'returning' ? '17, 133, 111' : '202, 93, 56'}, ${opacity * .42})`;
      context.beginPath();
      context.moveTo(from.x, from.y);
      context.lineTo(to.x, to.y);
      context.stroke();
    }
    context.restore();
  }

  drawTarget(snapshot, now) {
    const target = this.project(snapshot.target);
    if (!target) return;
    const context = this.context;
    const radius = clamp(target.scale * .48, 22, 80);
    const pulse = now ? 1 + Math.sin(now / 220) * .035 : 1;
    context.save();
    context.fillStyle = 'rgba(120, 237, 210, .045)';
    circle(context, target.x, target.y, radius * pulse);
    context.fill();
    context.strokeStyle = 'rgba(21, 132, 111, .8)';
    context.lineWidth = 1.5;
    if (snapshot.phase === 'partner-hold') context.setLineDash([4, 7]);
    circle(context, target.x, target.y, radius * pulse);
    context.stroke();
    context.setLineDash([]);
    context.strokeStyle = 'rgba(21, 132, 111, .25)';
    circle(context, target.x, target.y, radius * .79);
    context.stroke();
    const duration = finite(snapshot.returnDuration) && snapshot.returnDuration > 0 ? snapshot.returnDuration : 1.6;
    const progress = 1 - clamp(finite(snapshot.target.eta) ? snapshot.target.eta / duration : 1, 0, 1);
    if (progress > 0 && snapshot.phase === 'returning') {
      context.lineWidth = 3;
      context.strokeStyle = '#16816e';
      context.beginPath();
      context.arc(target.x, target.y, radius + 5, -Math.PI / 2, -Math.PI / 2 + TAU * progress);
      context.stroke();
    }
    context.strokeStyle = 'rgba(21, 132, 111, .7)';
    context.lineWidth = 1;
    for (const angle of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) {
      const x = Math.cos(angle), y = Math.sin(angle);
      context.beginPath();
      context.moveTo(target.x + x * (radius + 9), target.y + y * (radius + 9));
      context.lineTo(target.x + x * (radius + 16), target.y + y * (radius + 16));
      context.stroke();
    }
    context.restore();
  }

  drawPartner(partner, ball, now, phase) {
    const center = this.project(partner);
    if (!center) return;
    const context = this.context;
    const radius = Math.max(12, center.scale * .59);
    const holding = phase === 'partner-hold' || ['picking-up', 'carrying'].includes(partner.state);
    const active = holding || ['tracking', 'throwing', 'aiming', 'retrieving'].includes(partner.state);
    const aura = context.createRadialGradient(center.x, center.y, radius * .2, center.x, center.y, radius * 2.2);
    aura.addColorStop(0, active ? 'rgba(121, 237, 210, .18)' : 'rgba(121, 237, 210, .08)');
    aura.addColorStop(1, 'rgba(121, 237, 210, 0)');
    context.fillStyle = aura;
    circle(context, center.x, center.y, radius * 2.2);
    context.fill();

    // The small floating cradle and articulated hands establish the partner's reach.
    this.floorRing({ x: partner.x, y: Math.max(.08, partner.y - .83), z: partner.z }, .6, 'rgba(136, 235, 214, .28)', 1.4);
    context.save();
    context.lineWidth = Math.max(3, radius * .13);
    for (const direction of [-1, 1]) {
      const lift = active ? -.05 : .32;
      const shoulder = { x: center.x + direction * radius * .8, y: center.y + radius * .2 };
      const elbow = { x: center.x + direction * radius * 1.15, y: center.y + radius * .48 };
      // Retrieval hands reach toward the actual lifted/carried ball. The
      // projection, body and ball share the same moving world coordinates.
      const grasp = holding && validPoint(ball) ? this.project({ x: ball.x + direction * .23,
        y: ball.y + .035, z: ball.z }) : null;
      const palm = grasp || { x: center.x + direction * radius * (holding ? .7 : 1.35), y: center.y + radius * lift };
      context.strokeStyle = '#668b9c';
      context.beginPath();
      context.moveTo(shoulder.x, shoulder.y);
      context.lineTo(elbow.x, elbow.y);
      context.lineTo(palm.x, palm.y);
      context.stroke();
      context.fillStyle = active ? '#a3eedc' : '#9abdc5';
      circle(context, palm.x, palm.y, radius * .14);
      context.fill();
    }
    const shell = context.createRadialGradient(center.x - radius * .34, center.y - radius * .5, radius * .08,
      center.x + radius * .15, center.y + radius * .18, radius * 1.15);
    shell.addColorStop(0, '#c4e9e6');
    shell.addColorStop(.42, '#8bbbc0');
    shell.addColorStop(.78, '#527f92');
    shell.addColorStop(1, '#284e69');
    context.fillStyle = shell;
    circle(context, center.x, center.y, radius);
    context.fill();
    context.strokeStyle = 'rgba(193, 242, 232, .65)';
    context.lineWidth = 1;
    context.stroke();
    // Face is inset, with eyes following the actual projected ball.
    context.fillStyle = '#17384c';
    context.beginPath();
    context.ellipse(center.x, center.y + radius * .02, radius * .74, radius * .45, 0, 0, TAU);
    context.fill();
    context.strokeStyle = 'rgba(14, 42, 57, .4)';
    context.lineWidth = 2;
    context.stroke();
    const lookedAt = ball && this.project(ball);
    const lookX = lookedAt ? clamp((lookedAt.x - center.x) / Math.max(1, this.width) * .9, -.11, .11) * radius : 0;
    const lookY = lookedAt ? clamp((lookedAt.y - center.y) / Math.max(1, this.height), -.08, .1) * radius : 0;
    const blink = now && now % 5200 > 5050 ? .16 : 1;
    context.fillStyle = '#b4ffe6';
    context.shadowColor = '#81ecd2';
    context.shadowBlur = active ? 12 : 7;
    for (const direction of [-1, 1]) {
      context.beginPath();
      context.ellipse(center.x + direction * radius * .28 + lookX, center.y - radius * .035 + lookY,
        radius * .095, radius * .145 * blink, 0, 0, TAU);
      context.fill();
    }
    context.shadowBlur = 0;
    context.strokeStyle = '#8de9d1';
    context.lineWidth = Math.max(1, radius * .025);
    context.beginPath();
    context.arc(center.x + lookX * .5, center.y + radius * .03, radius * .2, Math.PI * .23, Math.PI * .77);
    context.stroke();
    context.fillStyle = '#d1f7e8';
    circle(context, center.x, center.y - radius * .77, radius * .06);
    context.fill();
    context.restore();
  }

  drawBall(ball, snapshot, now) {
    const center = this.project(ball);
    if (!center) return;
    const context = this.context;
    const radius = clamp((finite(ball.radius) && ball.radius > 0 ? ball.radius : .18) * center.scale, 2.5, 260);
    const ready = snapshot.phase === 'ready';
    const returning = snapshot.phase === 'returning';
    context.save();
    if (ready || returning) {
      const halo = context.createRadialGradient(center.x, center.y, radius * .8, center.x, center.y, radius * 1.9);
      halo.addColorStop(0, returning ? 'rgba(119, 235, 209, .25)' : 'rgba(255, 159, 115, .17)');
      halo.addColorStop(1, 'rgba(255, 159, 115, 0)');
      context.fillStyle = halo;
      circle(context, center.x, center.y, radius * 1.9);
      context.fill();
    }
    const sphere = context.createRadialGradient(center.x - radius * .38, center.y - radius * .42, radius * .06,
      center.x + radius * .17, center.y + radius * .2, radius * 1.15);
    sphere.addColorStop(0, '#ffe2b4');
    sphere.addColorStop(.28, '#ffb377');
    sphere.addColorStop(.62, '#f37c51');
    sphere.addColorStop(.88, '#c54c42');
    sphere.addColorStop(1, '#86374a');
    context.fillStyle = sphere;
    circle(context, center.x, center.y, radius);
    context.fill();
    context.strokeStyle = 'rgba(255, 208, 158, .7)';
    context.lineWidth = .8;
    context.stroke();
    circle(context, center.x, center.y, radius - .5);
    context.clip();
    context.translate(center.x, center.y);
    const travelling = ['outbound', 'returning', 'missed'].includes(snapshot.phase);
    const rotation = travelling ? (now / 1100 + (ball.x || 0) * .6 + ball.z * .4) : -.35;
    context.rotate(rotation);
    context.lineWidth = Math.max(1, radius * .035);
    context.strokeStyle = 'rgba(110, 46, 43, .37)';
    for (const direction of [-1, 1]) {
      context.beginPath();
      context.moveTo(-radius, -radius * .08 * direction);
      context.bezierCurveTo(-radius * .25, -radius * .65 * direction,
        radius * .45, -radius * .65 * direction, radius, radius * .13 * direction);
      context.stroke();
    }
    context.beginPath();
    context.moveTo(-radius * .17, -radius);
    context.bezierCurveTo(radius * .55, -radius * .4, radius * .55, radius * .45, -radius * .1, radius);
    context.stroke();
    context.restore();
    if (ready) {
      context.save();
      context.strokeStyle = 'rgba(193, 92, 53, .4)';
      context.lineWidth = 1;
      context.setLineDash([3, 7]);
      const pulse = now ? 2 + Math.sin(now / 550) * 2 : 2;
      circle(context, center.x, center.y, radius + 9 + pulse);
      context.stroke();
      context.restore();
    }
  }

  drawHand(hand, side, snapshot) {
    if (!hand?.known || !validPoint(hand.point)) return;
    const point = this.project(hand.point);
    if (!point?.visible) return;
    const context = this.context;
    const closed = hand.closed === true;
    const held = snapshot.heldBy === side && snapshot.phase === 'held';
    const color = HAND_COLORS[side];
    const radius = closed ? 13 : 18;
    context.save();
    context.strokeStyle = color;
    context.lineWidth = closed ? 2.5 : 1.5;
    context.fillStyle = closed ? (side === 'left' ? 'rgba(8, 127, 114, .1)' : 'rgba(197, 91, 67, .1)') : 'rgba(255, 255, 255, .65)';
    circle(context, point.x, point.y, radius);
    context.fill();
    context.stroke();
    if (closed) {
      context.fillStyle = color;
      circle(context, point.x, point.y, held ? 3 : 4);
      context.fill();
    } else {
      for (const angle of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) {
        context.beginPath();
        context.moveTo(point.x + Math.cos(angle) * 22, point.y + Math.sin(angle) * 22);
        context.lineTo(point.x + Math.cos(angle) * 27, point.y + Math.sin(angle) * 27);
        context.stroke();
      }
    }
    context.fillStyle = color;
    context.font = '600 10px system-ui, sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(side === 'left' ? 'L' : 'R', point.x + 25, point.y - 23);
    context.restore();
  }

  dispose() {
    if (this.disposed) return;
    if (this.context && this.canvas) {
      this.context.save();
      this.context.setTransform(1, 0, 0, 1, 0, 0);
      this.context.clearRect(0, 0, this.canvas.width, this.canvas.height);
      this.context.restore();
    }
    this.available = false;
    this.disposed = true;
    this.context = null;
  }
}
