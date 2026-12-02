/** Opt-in, local sample layers. No camera, network, AI, or storage side effects. */
export const DEMO_IMAGE_PROMPT = 'Local demo artwork: blue and teal geometry labeled DEMO IMAGE. Created on this device, without an AI request.';
const ROLES = ['line', 'circle', 'square', 'image'];
const LABELS = { line: 'Demo line', circle: 'Demo circle', square: 'Demo square', image: 'Demo image layer' };
const validId = value => typeof value === 'string' && /^[a-zA-Z0-9_.:-]{1,120}$/.test(value);

function uniqueName(base, used) {
  let name = base;
  for (let suffix = 2; used.has(name); suffix += 1) name = `${base} ${suffix}`;
  used.add(name);
  return name;
}

/** Return a complete visible demo set without changing any of its user edits. */
export function findDemoSet(items = []) {
  const groups = new Map();
  for (const item of items) {
    const match = /^demo-v1-([a-zA-Z0-9_.:-]+)-(line|circle|square|image)$/.exec(item.id || '');
    if (!match || item.visible === false) continue;
    const role = match[2];
    if (item.type !== (role === 'image' ? 'square' : role)) continue;
    if (!groups.has(match[1])) groups.set(match[1], new Map());
    groups.get(match[1]).set(role, item);
  }
  for (const group of [...groups.values()].reverse()) {
    const image = group.get('image');
    if (ROLES.every(role => group.has(role)) && image.imageId
      && image.images?.some(entry => entry.id === image.imageId)) {
      return { items: ROLES.map(role => group.get(role)), selectedId: image.id, imageId: image.imageId };
    }
  }
  return null;
}

/**
 * Pixel-space layout keeps round/square frames correct at any viewport aspect.
 * The selected image occupies the center below the top practice/camera controls.
 */
export function createDemoItems({ width, height, imageId, setId, existingItems = [], createdAt = Date.now() } = {}) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new TypeError('A positive viewport width and height are required for demo layers.');
  }
  if (!validId(imageId) || !validId(setId)) throw new TypeError('Demo image and set identifiers are invalid.');
  const usedNames = new Set(existingItems.map(item => item.name));
  const side = Math.min(width * .32, height * .30);
  const cx = width / 2;
  const bottom = height - Math.min(width <= 1050 ? 184 : 118, height * .30);
  const cy = Math.max(side / 2 + 12, Math.min(height * .60, bottom - side / 2 - 12));
  const smallSide = side * .68;
  const offset = side / 2 + smallSide / 2 + Math.min(48, width * .035);
  const point = (x, y) => ({ x: x / width, y: y / height });
  const box = (x, y, size) => ({ start: point(x - size / 2, y - size / 2), end: point(x + size / 2, y + size / 2) });
  const linePadding = Math.max(8, Math.min(20, side * .08));
  const lineRise = Math.min(18, side * .10);
  const lineLength = Math.min(width * .30, side * 1.1);
  const lineExtent = linePadding + lineRise / 2 + 4;
  const below = cy + side / 2 + lineExtent + 18;
  const above = cy - side / 2 - lineExtent - 20;
  const lineY = Math.max(lineExtent + 8, Math.min(height - lineExtent - 8,
    below + lineExtent <= bottom ? below : above));
  const styles = {
    line: {
      start: point(cx - lineLength / 2, lineY + lineRise / 2),
      end: point(cx + lineLength / 2, lineY - lineRise / 2),
      color: '#55779e', width: 4, framePadding: linePadding,
    },
    circle: {
      start: point(cx - offset - smallSide / 2, cy - side * .08),
      end: point(cx - offset + smallSide / 2, cy - side * .08),
      color: '#208b83', width: 4,
    },
    square: { ...box(cx + offset, cy + side * .04, smallSide), color: '#6a6bc1', width: 4 },
    image: {
      ...box(cx, cy, side), color: '#253143', width: 3,
      imageId, images: [{ id: imageId, prompt: DEMO_IMAGE_PROMPT, createdAt }],
    },
  };
  return ROLES.map(role => ({
    id: `demo-v1-${setId}-${role}`, type: role === 'image' ? 'square' : role,
    name: uniqueName(LABELS[role], usedNames), visible: true, ...styles[role],
  }));
}

/** Paint unmistakably labeled sample artwork; the controller stores its PNG. */
export function createDemoArtwork() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 768;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser could not create the demo image.');
  const backdrop = context.createLinearGradient(0, 0, 768, 768);
  backdrop.addColorStop(0, '#173754');
  backdrop.addColorStop(1, '#176a72');
  context.fillStyle = backdrop;
  context.fillRect(0, 0, 768, 768);

  context.strokeStyle = '#ffffff13';
  context.lineWidth = 2;
  for (let position = 48; position < 768; position += 64) {
    context.beginPath(); context.moveTo(position, 0); context.lineTo(position, 768); context.stroke();
    context.beginPath(); context.moveTo(0, position); context.lineTo(768, position); context.stroke();
  }
  context.fillStyle = '#8fe3cb';
  context.beginPath(); context.arc(512, 232, 142, 0, Math.PI * 2); context.fill();
  context.save();
  context.translate(260, 305); context.rotate(-.22);
  context.fillStyle = '#6f9ee9'; context.fillRect(-126, -126, 252, 252);
  context.restore();
  context.strokeStyle = '#ffffff'; context.lineWidth = 18; context.lineCap = 'round';
  context.beginPath(); context.moveTo(112, 444); context.lineTo(628, 352); context.stroke();
  context.fillStyle = '#ffffff';
  context.font = '600 24px system-ui, sans-serif';
  context.fillText('LOCAL SAMPLE', 48, 64);

  context.fillStyle = '#f2fbf8'; context.fillRect(40, 550, 688, 174);
  context.fillStyle = '#173754'; context.font = '750 68px system-ui, sans-serif';
  context.fillText('DEMO IMAGE', 72, 634);
  context.fillStyle = '#426875'; context.font = '500 28px system-ui, sans-serif';
  context.fillText('Resize  /  Rotate  /  Move', 74, 687);
  return canvas.toDataURL('image/png');
}
