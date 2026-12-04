import { livePracticeSetup, practiceExtractorMatches, validateLiveRoutine } from './live-practice-v1.19.0.js';
import { customBodyFeatures } from './custom-body-recognition-v1.19.0.js';
import { handPracticeFeatures, validateHandSample } from './personal-hand-training-v1.19.0.js';
import { motionId, validateMotionSample } from './motion-contract-v1.19.0.js';

export const programVersionId = () => motionId().replaceAll('-', '');

export function programDraft(kind, channel, model, steps) {
  const setup = livePracticeSetup(kind, model, channel);
  return {kind, channel: setup.hand, model: setup.model, steps: validateLiveRoutine(steps, setup.labels)};
}

export function programReference(program) {
  const {name, revision, version_id, assignment_id} = program;
  return {name, revision, version_id, assignment_id};
}

export function contributionClip(program, sample, origin, id = motionId()) {
  const hand = program.kind === 'hand';
  const packet = hand ? validateHandSample(sample) : validateMotionSample(sample);
  if (packet.source !== 'camera' || (hand && packet.hand !== program.channel)
      || !practiceExtractorMatches(program.kind,packet.extractor,program.model.extractor,true)
      || !program.steps.some(step => step.label === packet.label)) {
    throw Error('Use a camera recording of the selected routine movement and channel.');
  }
  // Use the same geometry and tracking checks that prepare recognizer templates.
  if (hand) handPracticeFeatures(packet);
  else customBodyFeatures(packet);
  const sides = program.channel === 'both' ? ['left','right'] : [program.channel];
  const frames = [];
  for (const frame of packet.frames) {
    const t = frame.t_ms;
    if (frames.length && t - frames.at(-1).t < 45 && frame !== packet.frames.at(-1)) continue;
    if (frames.length && t - frames.at(-1).t > 250) throw Error('Record a continuous take with clear tracking.');
    const points = hand
      ? sides.flatMap(side => frame.hands[side].landmarks.map(({x,y}) => [x,y]))
      : frame.body.landmarks.map(point => point ? [point.x,point.y,point.visibility,point.presence] : null);
    frames.push({t, points});
  }
  return {id, label:packet.label, origin, aspect:packet.image_aspect, frames};
}

export function sampleFromContribution({example, kind, channel, extractor}, profileId) {
  const shared = {
    sample_id:example.id, label:example.label, source:'camera', coordinates:'camera_image_normalized',
    image_aspect:example.aspect, display_mirrored:true, extractor, captured_at:new Date().toISOString(), consent:true,
  };
  if (kind === 'hand') {
    const sides = channel === 'both' ? ['left','right'] : [channel];
    return validateHandSample({
      ...shared, contract:'pinch.hand-training.sample.v1', profile_id:profileId,
      control_id:'contributed-training', session_ref:example.id, hand:channel, topology:'hand21',
      frames:example.frames.map(({t,points}) => {
        const hands = {left:null,right:null};
        sides.forEach((side,index) => {
          hands[side] = {landmarks:points.slice(index*21,(index+1)*21).map(([x,y]) => ({x,y,z:null})),handedness_score:null};
        });
        return {t_ms:t,hands};
      }),
    });
  }
  return validateMotionSample({
    ...shared, contract:'vp3.motion.sample.v2', participant_ref:example.id, topology:'pose33',
    frames:example.frames.map(({t,points})=>({
      t_ms:t, body:{t_ms:t,landmarks:points.map(point=>point && {x:point[0],y:point[1],z:null,visibility:point[2],presence:point[3]})},
      hands:{left:null,right:null},
    })),
  });
}
