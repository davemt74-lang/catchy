/**
 * Body geometry shared by the mirror renderer and the local motion-data feed.
 * No camera, DOM, network, recording, account identity, or activity classifier is
 * owned here. Camera x is mirrored once; world coordinates remain a separate
 * unmirrored, hip-relative model estimate.
 */
export const BODY_CONNECTIONS = Object.freeze([
  [0, 1], [1, 2], [2, 3], [3, 7], [0, 4], [4, 5], [5, 6], [6, 8], [9, 10],
  [11, 12], [11, 13], [13, 15], [15, 17], [15, 19], [15, 21], [17, 19],
  [12, 14], [14, 16], [16, 18], [16, 20], [16, 22], [18, 20],
  [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [27, 29], [29, 31], [27, 31],
  [24, 26], [26, 28], [28, 30], [30, 32], [28, 32],
].map(pair => Object.freeze(pair)));

export const BODY_POSE_DEFAULTS = Object.freeze({ minVisibility: .55, maxAgeMs: 500 });

const finite = value => typeof value === 'number' && Number.isFinite(value);
const positive = value => finite(value) && value > 0;
const time = value => finite(value) && value >= 0 ? value : null;
const probability = (value, missing = 0) => value === undefined
  ? missing : finite(value) ? Math.max(0, Math.min(1, value)) : 0;
const sourceName = source => source === 'camera' || source === 'simulated' ? source : 'unknown';
const sessionName = value => typeof value === 'string' && value.length > 0 && value.length <= 128 ? value : null;
const frameName = value => typeof value === 'string' && value.length > 0 && value.length <= 128
  ? value : time(value);
const validXY = point => !!point && finite(point.x) && finite(point.y);
const inFrame = point => validXY(point) && point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1;
const emptyPoint = () => ({ x: null, y: null, z: null, visibility: 0, presence: 0,
  inFrame: false, visible: false });

function imagePoint(point, threshold) {
  if (!validXY(point)) return emptyPoint();
  // MediaPipe Pose always reports visibility. Absent visibility cannot prove
  // an observed joint. Presence is optional in some pinned Web task bundles.
  const visibility = probability(point.visibility);
  const presence = probability(point.presence, 1);
  const normalized = { x: 1 - point.x, y: point.y, z: finite(point.z) ? point.z : null,
    visibility, presence };
  const inside = inFrame(normalized);
  return { ...normalized, inFrame: inside,
    visible: inside && visibility >= threshold && presence >= threshold };
}

function regionState(points) {
  const visible = (...indices) => indices.every(index => points[index]?.visible === true);
  return {
    head: [0, 7, 8].filter(index => points[index]?.visible).length >= 2,
    shoulders: visible(11, 12),
    torso: visible(11, 12, 23, 24),
    leftArm: visible(11, 13, 15),
    rightArm: visible(12, 14, 16),
    leftLeg: visible(23, 25, 27),
    rightLeg: visible(24, 26, 28),
  };
}

function classify(points, count, regions) {
  if (count > 1) return 'multiple';
  if (!count || !BODY_CONNECTIONS.some(([a, b]) => points[a]?.visible && points[b]?.visible)) return 'missing';
  if (regions.head && regions.torso && regions.leftArm && regions.rightArm && regions.leftLeg && regions.rightLeg) return 'full';
  if (regions.head && regions.shoulders && (regions.leftArm || regions.rightArm)) return 'upper';
  return 'partial';
}

/**
 * Convert a raw MediaPipe PoseLandmarkerResult into an explicit image-space
 * snapshot. A malformed/missing point stays in its original 33-point slot.
 * No clamping converts an offscreen joint into apparently observed evidence.
 * When several detector candidates exist the most visible is drawn, but raw
 * status stays `multiple` for capture. Visible support is separately reported
 * for canvas controls; neither channel establishes authenticated identity.
 */
export function normalizeBodyPose(result, meta = {}) {
  const threshold = finite(meta.minVisibility)
    ? Math.max(.05, Math.min(1, meta.minVisibility)) : BODY_POSE_DEFAULTS.minVisibility;
  const candidates = [];
  if (Array.isArray(result?.landmarks)) result.landmarks.forEach((landmarks, index) => {
    if (!Array.isArray(landmarks) || landmarks.length !== 33 || landmarks.filter(validXY).length < 6) return;
    const geometry = landmarks.filter(validXY);
    if (Math.max(...geometry.map(point => point.x)) - Math.min(...geometry.map(point => point.x)) < .003
      || Math.max(...geometry.map(point => point.y)) - Math.min(...geometry.map(point => point.y)) < .003) return;
    const points = Array.from({ length: 33 }, (_, i) => imagePoint(landmarks[i], threshold));
    const visibleConnectionCount = BODY_CONNECTIONS.filter(([a, b]) => points[a].visible && points[b].visible).length;
    candidates.push({ index, points, visibleCount: points.filter(point => point.visible).length, visibleConnectionCount });
  });
  candidates.sort((a, b) => b.visibleCount - a.visibleCount || a.index - b.index);
  const primary = candidates[0];
  const landmarks = primary?.points || Array.from({ length: 33 }, emptyPoint);
  const regions = regionState(landmarks);
  const rawWorld = primary && result?.worldLandmarks?.[primary.index];
  const worldLandmarks = Array.isArray(rawWorld) && rawWorld.length === 33
    ? Array.from({ length: 33 }, (_, index) => {
      const point = rawWorld[index];
      if (!validXY(point) || !finite(point.z)) return null;
      return { x: point.x, y: point.y, z: point.z,
        visibility: probability(point.visibility), presence: probability(point.presence, 1) };
    }) : [];
  const bodyCount = candidates.length;
  // Raw candidates remain authoritative for capture ambiguity. Visible support
  // is a separate canvas-navigation diagnostic, never a verified person count.
  const candidateDiagnostics = candidates.map(({ index, visibleCount, visibleConnectionCount }) => ({
    index, visibleCount, visibleConnectionCount, hasVisibleConnection: visibleConnectionCount > 0,
  }));
  const visibleBodyCount = candidateDiagnostics.filter(candidate => candidate.hasVisibleConnection).length;
  return {
    schema: 'pinch.body.pose.v1',
    source: sourceName(meta.source === undefined ? 'camera' : meta.source),
    sessionId: sessionName(meta.sessionId), frameId: frameName(meta.frameId),
    timestamp: time(meta.timestamp), receivedAt: time(meta.receivedAt ?? meta.timestamp),
    width: positive(meta.width) ? meta.width : 0, height: positive(meta.height) ? meta.height : 0,
    coordinates: 'mirrored_image_xy', depthCoordinates: 'pose_hip_relative_image_depth',
    worldCoordinates: 'unmirrored_pose_hip_center_m',
    bodyCount, visibleBodyCount, candidateDiagnostics, primaryIndex: primary?.index ?? null, landmarks, worldLandmarks,
    status: classify(landmarks, bodyCount, regions), visibleCount: primary?.visibleCount || 0,
    minVisibility: threshold, regions,
  };
}

/** All returned geometry is in CSS pixels; points passed to this map are already mirrored. */
export function createMirrorTransform({ imageWidth, imageHeight, width, height, fit = 'contain' } = {}) {
  if (![imageWidth, imageHeight, width, height].every(positive)) return null;
  if (fit !== 'contain' && fit !== 'cover') return null;
  const scale = (fit === 'cover' ? Math.max : Math.min)(width / imageWidth, height / imageHeight);
  const displayedWidth = imageWidth * scale, displayedHeight = imageHeight * scale;
  return { x: (width - displayedWidth) / 2, y: (height - displayedHeight) / 2,
    width: displayedWidth, height: displayedHeight, imageWidth, imageHeight,
    viewportWidth: width, viewportHeight: height, scale, fit, mirrored: true };
}

function validTransform(transform) {
  return !!transform && finite(transform.x) && finite(transform.y)
    && [transform.width, transform.height, transform.viewportWidth, transform.viewportHeight].every(positive);
}

/** Image-normalized mirrored x/y -> viewport-normalized x/y, retaining cropped/outside coordinates. */
export function mapMirrorPoint(point, transform) {
  if (!validXY(point) || !validTransform(transform)) return null;
  return { x: (transform.x + point.x * transform.width) / transform.viewportWidth,
    y: (transform.y + point.y * transform.height) / transform.viewportHeight };
}

/** Viewport-normalized x/y -> image-normalized mirrored x/y, including letterbox/outside positions. */
export function unmapMirrorPoint(point, transform) {
  if (!validXY(point) || !validTransform(transform)) return null;
  return { x: (point.x * transform.viewportWidth - transform.x) / transform.width,
    y: (point.y * transform.viewportHeight - transform.y) / transform.height };
}

/** A recent result from another capture session is still stale for this session. */
export function isBodyPoseFresh(pose, now, { maxAgeMs = BODY_POSE_DEFAULTS.maxAgeMs, sessionId } = {}) {
  if (pose?.schema !== 'pinch.body.pose.v1' || time(pose.timestamp) === null || time(now) === null
    || !finite(maxAgeMs) || maxAgeMs < 0 || now < pose.timestamp || now - pose.timestamp > maxAgeMs) return false;
  if (sessionId !== undefined && pose.sessionId !== sessionName(sessionId)) return false;
  return true;
}

function copyImagePoint(point) {
  if (!validXY(point)) return null;
  return { x: point.x, y: point.y };
}

/**
 * Versioned local observation boundary for a future recorder/host adapter.
 * It snapshots current evidence, not semantic labels or executable commands.
 * Body/hand capture times remain separate. Unknown or stale channels carry no
 * old landmarks. Current legacy hand z has mixed backend units and is omitted.
 */
export function createBodyObservation({ pose = null, hands = {}, handTimestamp = null,
  handSessionId, timestamp = null, sessionId = null, frameId = null, source,
  transform = null, imageWidth = null, imageHeight = null, maxAgeMs = BODY_POSE_DEFAULTS.maxAgeMs } = {}) {
  const session = sessionName(sessionId), now = time(timestamp);
  const actualSource = sourceName(source ?? pose?.source);
  const validContext = !!session && now !== null && actualSource !== 'unknown';
  const poseFresh = validContext && pose?.source === actualSource
    && Array.isArray(pose.landmarks) && pose.landmarks.length === 33 && Array.isArray(pose.worldLandmarks)
    && isBodyPoseFresh(pose, now, { maxAgeMs, sessionId: session });
  const handTime = time(handTimestamp);
  const handFresh = validContext && handTime !== null && now >= handTime && now - handTime <= maxAgeMs
    && (handSessionId === undefined || sessionName(handSessionId) === session);
  const channels = { left: null, right: null };
  for (const side of ['left', 'right']) {
    const hand = hands?.[side];
    if (!handFresh || !hand) continue;
    const pointer = copyImagePoint(hand);
    const landmarks = Array.isArray(hand.landmarks) && hand.landmarks.length === 21
      ? Array.from({ length: 21 }, (_, i) => copyImagePoint(hand.landmarks[i])) : [];
    if (!pointer && !landmarks.some(Boolean)) continue;
    channels[side] = { topology: 'hand21', coordinates: 'mirrored_image_xy', timestamp: handTime,
      ageMs: now - handTime, pointer, landmarks, landmarksKnown: landmarks.length === 21 && landmarks.every(Boolean),
      confidence: probability(hand.confidence),
      pinchRatio: finite(hand.ratio) && hand.ratio >= 0 ? hand.ratio : null,
      pinched: typeof hand.pinched === 'boolean' ? hand.pinched : null };
  }
  const copyTransform = validTransform(transform) ? {
    x: transform.x, y: transform.y, width: transform.width, height: transform.height,
    viewportWidth: transform.viewportWidth, viewportHeight: transform.viewportHeight,
    imageWidth: positive(transform.imageWidth) ? transform.imageWidth : 0,
    imageHeight: positive(transform.imageHeight) ? transform.imageHeight : 0,
    fit: transform.fit === 'cover' ? 'cover' : 'contain', mirrored: true,
  } : null;
  return {
    schema: 'pinch.motion.frame.v1', source: actualSource, sessionId: session,
    frameId: frameName(frameId), timestamp: now,
    image: { width: positive(imageWidth) ? imageWidth : copyTransform?.imageWidth || (poseFresh ? pose.width : 0),
      height: positive(imageHeight) ? imageHeight : copyTransform?.imageHeight || (poseFresh ? pose.height : 0) },
    display: copyTransform,
    body: { topology: 'pose33', coordinates: 'mirrored_image_xy',
      depthCoordinates: 'pose_hip_relative_image_depth', worldCoordinates: 'unmirrored_pose_hip_center_m',
      timestamp: poseFresh ? pose.timestamp : null, ageMs: poseFresh ? now - pose.timestamp : null,
      fresh: !!poseFresh, status: poseFresh ? pose.status : 'missing', bodyCount: poseFresh ? pose.bodyCount : 0,
      visibleCount: poseFresh ? pose.visibleCount : 0,
      landmarks: poseFresh ? pose.landmarks.map(point => ({ ...point })) : [],
      worldLandmarks: poseFresh ? pose.worldLandmarks.map(point => point ? { ...point } : null) : [],
      regions: poseFresh ? { ...pose.regions } : regionState([]) },
    hands: channels,
  };
}

/**
 * Clearly simulated body geometry for camera-free practice. Anatomical left is
 * displayed on the left in this mirrored view. The supplied hand coordinates
 * are already mirrored; detailed hand wrists are preferred when available.
 */
export function createDemoBodyPose({ hands = {}, width = 640, height = 480, upperOnly = false,
  missing = false, timestamp = 0, sessionId = 'practice', frameId = timestamp } = {}) {
  const imageWidth = positive(width) ? width : 640, imageHeight = positive(height) ? height : 480;
  const aspect = imageWidth / imageHeight;
  const halfShoulder = Math.min(.23, .14 / aspect), halfHip = Math.min(.16, .10 / aspect);
  const p = (x, y, visibility = 1) => ({ x, y, z: 0, visibility, presence: 1 });
  const points = Array.from({ length: 33 }, () => p(.5, .20));
  points[0] = p(.5, .17);
  for (const [i, dx, dy] of [[1,-.018,-.014],[2,-.028,-.014],[3,-.038,-.010],
    [4,.018,-.014],[5,.028,-.014],[6,.038,-.010],[7,-.062,.008],[8,.062,.008],
    [9,-.022,.038],[10,.022,.038]]) points[i] = p(.5 + dx / aspect, .17 + dy);
  points[11] = p(.5 - halfShoulder, .29); points[12] = p(.5 + halfShoulder, .29);
  points[23] = p(.5 - halfHip, .57); points[24] = p(.5 + halfHip, .57);
  for (const side of ['left', 'right']) {
    const isLeft = side === 'left', sign = isLeft ? -1 : 1, offset = isLeft ? 0 : 1;
    const hand = hands?.[side], shoulder = points[11 + offset];
    const wrist = validXY(hand?.landmarks?.[0]) ? hand.landmarks[0]
      : finite(hand?.wristX) && finite(hand?.wristY) ? { x: hand.wristX, y: hand.wristY }
      : validXY(hand) ? hand : { x: .5 + sign * Math.min(.33, .28 / aspect), y: .48 };
    points[13 + offset] = p((shoulder.x + wrist.x) / 2 + sign * Math.min(.045, .04 / aspect),
      (shoulder.y + wrist.y) / 2 + .06);
    points[15 + offset] = p(wrist.x, wrist.y);
    for (const [bodyIndex, handIndex, dx, dy] of [[17, 20, .025, -.02], [19, 8, 0, -.05], [21, 4, -.025, -.015]]) {
      const finger = hand?.landmarks?.[handIndex];
      points[bodyIndex + offset] = validXY(finger) ? p(finger.x, finger.y)
        : p(wrist.x + sign * dx / aspect, wrist.y + dy);
    }
    points[25 + offset] = p(.5 + sign * halfHip * 1.05, .76);
    points[27 + offset] = p(.5 + sign * halfHip * 1.15, .92);
    points[29 + offset] = p(.5 + sign * halfHip * 1.05, .94);
    points[31 + offset] = p(.5 + sign * halfHip * 1.45, .96);
  }
  if (upperOnly) for (let index = 23; index < 33; index++) points[index].visibility = 0;
  // Feed the normalizer its raw/unmirrored image convention. The public
  // synthetic snapshot therefore has precisely the same shape as a camera one.
  const result = { landmarks: missing ? [] : [points.map(point => ({ ...point, x: 1 - point.x }))] };
  return normalizeBodyPose(result, { source: 'simulated', sessionId, frameId, timestamp,
    receivedAt: timestamp, width: imageWidth, height: imageHeight });
}
