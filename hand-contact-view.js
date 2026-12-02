// Presentation only: these links show measured fingertips and recognizer state.
// They never classify contact, smooth landmarks, or feed a gesture recognizer.
const inside = point => point && Number.isFinite(point.x) && Number.isFinite(point.y)
  && point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1;
const copy = point => ({ x: point.x, y: point.y });

export function handContactGeometry(hand, { grip = hand?.grip } = {}) {
  const landmarks = hand?.landmarks;
  if (!Array.isArray(landmarks) || ![4, 8].every(index => inside(landmarks[index]))) return null;
  const tips = { thumb: copy(landmarks[4]), index: copy(landmarks[8]) };
  if (inside(landmarks[12])) tips.middle = copy(landmarks[12]);
  const closed = !!tips.middle && grip?.known === true && grip.closed === true && [2, 3].includes(grip.fingers);
  const settling = !!tips.middle && !closed && (grip?.settling === true || grip?.transitioning === true);
  const members = closed || settling ? Object.values(tips) : [tips.thumb, tips.index];
  // The ordinary pointer may be smoothed. A grip uses its measured centroid in
  // this camera overlay; its separately smoothed navigation cursor stays on the
  // drawing surface. Never apply a navigation-space grip point to image space.
  const center = !closed && !settling && inside(hand) ? copy(hand) : {
    x: members.reduce((sum, point) => sum + point.x, 0) / members.length,
    y: members.reduce((sum, point) => sum + point.y, 0) / members.length,
  };
  return { tips, center, closed, settling, pinched: hand.pinched === true,
    progress: !closed && grip?.settling === true && Number.isFinite(grip.progress)
      ? Math.max(0, Math.min(1, grip.progress)) : 0 };
}

/** One visual language for the full mirror and the small camera preview. */
export function drawHandContactFeedback(context, hand, {
  mapPoint = copy, grip = hand?.grip, color = '#087f72', background = '#f8fafc', scale = 1,
} = {}) {
  const geometry = handContactGeometry(hand, { grip });
  if (!geometry || !Number.isFinite(scale) || scale <= 0) return null;
  const center = mapPoint(geometry.center);
  const tips = Object.fromEntries(Object.entries(geometry.tips).map(([name, point]) => [name, mapPoint(point)]));
  if (![center, ...Object.values(tips)].every(point => point && Number.isFinite(point.x) && Number.isFinite(point.y))) return null;
  context.save();
  context.strokeStyle = color;
  context.lineCap = 'round';
  context.lineWidth = 1.6 * scale;
  for (const [name, point] of Object.entries(tips)) {
    const involved = name !== 'middle' || geometry.closed || geometry.settling;
    context.globalAlpha = involved ? .8 : .4;
    context.setLineDash?.(name === 'middle' && !geometry.closed ? [3 * scale, 4 * scale] : []);
    context.beginPath(); context.moveTo(point.x, point.y); context.lineTo(center.x, center.y); context.stroke();
  }
  context.setLineDash?.([]);
  context.globalAlpha = 1;
  // Index and middle receive the same explicit tracking ring as the thumb.
  for (const [name, point] of Object.entries(tips)) {
    const engaged = geometry.closed || name !== 'middle' && geometry.pinched;
    context.beginPath(); context.arc(point.x, point.y, 5 * scale, 0, Math.PI * 2);
    context.fillStyle = background; context.fill();
    context.lineWidth = (engaged ? 2.2 : 1.6) * scale; context.stroke();
    context.beginPath(); context.arc(point.x, point.y, 1.6 * scale, 0, Math.PI * 2);
    context.fillStyle = color; context.fill();
  }
  const radius = (geometry.closed ? 11 : geometry.pinched ? 8 : 10) * scale;
  context.lineWidth = (geometry.closed ? 2.6 : 2) * scale;
  context.beginPath(); context.arc(center.x, center.y, radius, 0, Math.PI * 2);
  if (geometry.closed || geometry.pinched) {
    context.globalAlpha = geometry.closed ? .22 : .12; context.fillStyle = color; context.fill(); context.globalAlpha = 1;
  }
  context.stroke();
  if (geometry.settling && geometry.progress > 0) {
    context.lineWidth = 2.5 * scale;
    context.beginPath(); context.arc(center.x, center.y, radius + 4 * scale, -Math.PI / 2,
      -Math.PI / 2 + Math.PI * 2 * geometry.progress); context.stroke();
  }
  context.restore();
  return geometry;
}
