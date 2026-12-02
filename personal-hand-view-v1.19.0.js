import { MOTION_HAND_CONNECTIONS, motionDisplayTransform, motionDisplayPoint } from './motion-view-v1.19.0.js';

/** Presentation only. Stored and live points use unmirrored camera coordinates. */
export class PersonalHandView {
  constructor(canvas, video) { this.canvas = canvas; this.video = video; this.context = canvas.getContext('2d'); }
  render(frame, { source = 'camera', aspect = 4 / 3, mirrored = true, showVideo = true, now = performance.now() } = {}) {
    const c = this.canvas, ctx = this.context;
    if (!ctx) return;
    const width = c.clientWidth || 640, height = c.clientHeight || 480, dpr = Math.min(globalThis.devicePixelRatio || 1, 2);
    if (c.width !== Math.round(width * dpr)) c.width = Math.round(width * dpr);
    if (c.height !== Math.round(height * dpr)) c.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, width, height);
    const map = motionDisplayTransform({ width, height, imageAspect: aspect, mirrored });
    if (!map) return;
    if (source === 'camera' && showVideo && this.video?.readyState >= 2 && this.video.videoWidth) {
      ctx.save(); ctx.globalAlpha = .6; ctx.translate(map.x + (mirrored ? map.width : 0), map.y); ctx.scale(mirrored ? -1 : 1, 1);
      try { ctx.drawImage(this.video, 0, 0, map.width, map.height); } catch { /* A camera can end between paint and draw. */ }
      ctx.restore();
    }
    if (source === 'camera' && (!frame || !Number.isFinite(frame.timestamp) || now - frame.timestamp > 600 || frame.timestamp > now)) return;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const [side, color] of [['left', '#067d70'], ['right', '#d24f37']]) {
      const points = frame?.hands?.[side]?.landmarks;
      if (!Array.isArray(points) || points.length !== 21) continue;
      const xy = points.map(point => motionDisplayPoint(point, map));
      ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 2.5;
      for (const [a, b] of MOTION_HAND_CONNECTIONS) {
        if (!xy[a] || !xy[b]) continue;
        ctx.beginPath(); ctx.moveTo(xy[a].x, xy[a].y); ctx.lineTo(xy[b].x, xy[b].y); ctx.stroke();
      }
      for (const p of xy) { if (!p) continue; ctx.beginPath(); ctx.arc(p.x, p.y, 3.4, 0, Math.PI * 2); ctx.fill(); }
      if (xy[0]) { ctx.font = '600 14px system-ui'; ctx.fillText(side === 'left' ? 'L' : 'R', xy[0].x + 10, xy[0].y + 18); }
    }
  }
}
