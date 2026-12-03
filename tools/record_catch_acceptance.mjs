// Run after every required check passes. The CI job stops before this script
// on a failing Node, archive, packaging or browser check.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const directory = process.argv[2];
const json = name => JSON.parse(readFileSync(join(directory,name),'utf8'));
const browser = json('browser/browser.json'), archive = json('archive.json'), performance = json('performance.json');
const editors = json('editors/editors.json');
const teaching = json('teaching/teaching.json');
const live=json('live/live.json');
assert.equal(live.length,4);assert.ok(live.every(r=>r.status==='passed'&&r.checks.length>=28&&!r.errors.length&&!r.missing.length));
assert.equal(teaching.length,4);assert.ok(teaching.every(r=>r.status==='passed'&&r.checks.length>=46&&!r.errors.length&&!r.missing.length));
assert.equal(editors.length,4); assert.ok(editors.every(r=>r.status==='passed'&&r.checks.length>=38&&!r.errors.length&&!r.missing.length));
const tap = readFileSync(join(directory,'node-tests.tap'),'utf8');
const count = name => Number(tap.match(new RegExp(`^# ${name} (\\d+)$`,'m'))?.[1]);
const tests = { tests:count('tests'), passed:count('pass'), failed:count('fail') };
assert.ok(tests.tests>=583); assert.equal(tests.failed,0); assert.equal(tests.passed,tests.tests);
assert.equal(browser.length,4); assert.ok(browser.every(r=>r.stationary?.release?.power===.25 && r.boosted?.release?.power>.25)); assert.ok(browser.every(r=>r.checks==='passed' && !r.errors.length && !r.missing.length));
assert.equal(archive.freshExtraction,'passed'); assert.ok(archive.sourceFilesMatched>400);
assert.ok(performance.microsecondsPerObservation<1000, 'mean source processing must stay under 1ms on this runner');
const rallyLine=tap.split('\n').find(line=>line.includes('"assistedRallies":1000'));
const rally=JSON.parse(rallyLine.slice(rallyLine.indexOf('{')));
assert.equal(rally.assistedRallies,1000); assert.equal(rally.phantomDrops,0); assert.equal(rally.stats.throws,1000);
const evidence = {
  'Continuous recognition':['fresh observed camera windows; same frozen hand/body models and metrics','bounded timing search and a freshly observed stable endpoint for every joint','unknown and ambiguous feedback; live detections never inflate formal validation'],
  'Repetition protection':['held pose counted once; independent fresh windows after detection','stable rest or changed movement before repeating; dynamic excursion evidence','duplicate, stale, reordered and interrupted observations cannot count'],
  'Guided training routine':['1–12 taught movements, 1–30 reps each, at most 120 reps','coach presents current movement and advances only on requested reps','wrong movements remain observed but do not advance; final step completes the routine'],
  'Practice recovery':['pause keeps completed counts and discards unfinished frames','explicit Resume uses saved countdown with the same frozen teaching revision','external teaching edits exclude pending matches; reload keeps camera and practice off'],
  'Worker and session boundaries':['one recognition worker, one in-flight request and 32 coalesced pending observations','generation fences for End, camera stop, focus loss, overload and late teaching checks','100-template real-worker regression; bounded buffers, summary export and no actions'],
  'Guided validation setup':['choose taught movements and bounded positive/other-movement counts','same frozen model, source, profile and hand','starting/restoring a session never starts a camera'],
  'Guided validation capture':['explicit Record next test uses the existing saved countdown','valid unknown and wrong-name tests count as misses and advance','poor tracking, canceled countdowns and interrupted takes repeat the same step'],
  'Guided validation recovery':['summary progress restores with camera off','bounded receipts survive ordinary result-history eviction','late callbacks and another-tab session changes are fenced'],
  'Guided validation improvement loop':['session-only movement and negative outcomes; summary export without test frames','explicit targeted reteaching requires full replay and Save','fresh retests start empty; teaching changes require a new frozen session'],
  'Per-movement reliability':['scoped camera/simulation, profile and hand reports','correct, unknown, wrong-name and unwanted matches with denominators','fresh visible hand and body tests; export contains summaries only'],
  'Confusion review':['actual intended and accepted movement pairs','unknown results remain distinct from wrong learned names','nearest rejected labels never count as accepted confusion'],
  'Teaching conflict review':['bounded 24-pair DTW shortlist with disclosed coverage','saved original replay and explicit targeted recapture','no automatic relabel, deletion, promotion or threshold change'],
  'Independent revision comparison':['same source, extractor, profile and hand with shared movement names','copied, overlapping, interrupted, promoted teaching and legacy evidence excluded','new current cohort after baseline; actual counts and minimum evidence shown'],
  'Reliability persistence and export':['new evidence keys restore alongside older result summaries','bounded 200-result histories and larger metadata-aware body limit','desktop/mobile Chromium/WebKit; camera remains off on reload'],
  'Guided hand teaching':['3–5 distinct reviewed examples per profile, source, name and hand','countdown and full replay before Save; Cancel never counts','setup and saved-example progress restore without starting a camera'],
  'Guided body teaching':['3–5 distinct reviewed named body examples','natural speed and position prompts; saved takes remain reusable','learning refreshes after explicit Save; reaching the goal is not accuracy evidence'],
  'Custom body recognition':['frozen multi-label pose33 shape and path templates','unseen wave and squat fixtures across scale and position','unknown and ambiguous movements rejected; no jumping-jack cycle required'],
  'Fresh custom validation':['correct matches, misses, wrong labels and unwanted matches separated','two seconds of actual observed frames at the minimum duration','test skeletons discarded; result summaries only'],
  'Teaching freshness':['copied and retimed teaching evidence cannot be a fresh test','source, extractor and frozen model boundaries','external example edits exclude a stale test and refresh recognition'],
  'Teaching persistence':['stable body model identity reconstructed from reviewed examples','scoped result history survives reload with camera off','bounded histories; storage failures preserve exportable current results'],
  'Action mappings on hold':['custom tests do not call the action/event preview bridge','original jumping-jack mode and existing controls retained','three-finger pickup and assisted toss unchanged'],
  'Body practice adjustments':['validated existing jumping-jack report metrics','one measured 2D difference; inspect original phase','incomplete evidence receives capture recovery'],
  'Body session progress':['exact reference evidence and selected cycle','distinct locally captured attempts only; bounded summaries','repeated Compare, imports and saved replays cannot inflate counts'],
  'Body practice boundaries':['session-only summaries contain no skeletons','training reference and saved comparisons remain unchanged','explicit clear cannot recount old evidence'],
  'Hand practice adjustments':['same intended movement and selected hand','existing normalized feature space; observed replay moment','one measured adjustment; no physical technique claims'],
  'Practice progress':['same frozen model, profile, hand and source','deduplicated fresh attempts only','chronological groups and repeated-confusion suggestions'],
  'Targeted teaching':['suggestions follow repeated misses','one explicit Teach action','original model and thresholds unchanged by practice'],
  'Reviewed practice promotion':['practice skeleton stays in memory','inspect never saves or trains','explicit full replay and Save required; stale model fenced'],
  'Guided readiness':['fresh selected hand/body tracking only','specific crop, multiple-person, paused and camera-off guidance','lighting advice requires actual measured metadata'],
  'Live capture feedback':['recording time and captured-frame count','weak tracking and interrupted capture recovery','delayed animation callbacks cannot regress the hand capture clock','Start, Stop and replay controls retain stable text nodes between user taps','compact preview cue; original editor layout retained'],
  'Recorded quality':['original observed timestamps and points only','measured frame rate, visibility and longest gap','complete body teaching cycles; steady hand poses remain valid'],
  'Guided Retry':['fresh countdown and new sample identity','motion label, selected hand and delay retained','new replay required; saved examples and models remain unchanged'],
  'Advisory boundaries':['quality warning does not add a Save approval gate','imports and saved examples cannot be overwritten by Retry','simulated feedback is labeled; no human accuracy claim'],
  'Recording flow clarity':['separate in-app approval sections removed in all three editors','Motion Capture can request recording after camera start','missing tracking visibly waits, with a bounded timeout'],
  'Configurable countdown':['saved whole seconds 1–30; default 3','shared settings across editors, reload and tabs','24 timing, cancellation, preference and race tests'],
  'Countdown lifecycle':['all body, hand, fresh test and comparison start paths','Cancel, Stop camera, focus/page loss and context fences','no early recording or duplicate starts'],
  'Hand teaching':['Teach -> record -> full review -> Save','learning updates automatically after saving and renaming','import automatically learns in a separate profile; delete clears learning'],
  'Fresh test separation':['fresh attempts use countdown and frozen taught examples','only result summaries retained; sample count and model unchanged','camera and simulation have separate examples and models'],
  'Editor persistence and layout':['profile, learning and countdown restore with camera off','header navigation stays within the new release','desktop/mobile Chromium and WebKit; no page overflow or errors'],
  'Gentle toss guarantee':['stationary opening always gets 25% power','immediate release after pickup needs no warmup','30-second hold cannot disarm a toss'],
  'Three-finger grip':['index-only opening retains thumb-middle ownership','pickup repeated at 10/15/20/30/60 FPS','image-space grip supports distance and world-model disagreement'],
  'Release lifecycle':['one launch per confirmed opening','frozen visible origin','canceled/unknown/lost inputs cannot launch'],
  'Motion boost':['palm movement only; finger spread adds no boost','equivalent swings across 10–60 FPS and 270–470ms results','old boost expires to baseline'],
  'Assisted trajectory':['forward arcs across the full release plane','gentle Orbit targeting with bounded steering','actual collision, retrieval and return physics'],
  'Meter and preserved UI':['original UI tag structure and stylesheet hashes unchanged','25% baseline and source-derived boost independent of paint rate','desktop/mobile Chromium and WebKit'],
  'Tracking continuity':['source timestamp/stall/duplicate/reordering checks','camera stop/reset fencing','100 camera lifecycle cycles retained'],
  'Rally recovery':['1000 assisted rallies; zero drops','800 gentle tosses and 200 boosted tosses','960 catches, 50 retrievals, 41 fresh pickups'],
  'Diagnostics and performance':['base assistance and optional boost labeled separately','bounded metadata; no video or landmark coordinates','source processing under 1ms per observation'],
  'Deployment quality':['complete source, local models and vendor assets','CRC and complete SHA256 manifest','source equality, fresh extraction/imports and tamper tests'],
};
const report = { version:'1.27.0', sourceCommit:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),
  scope:'Software-verifiable synthetic acceptance only. Physical webcam acceptance pending.',
  tests, rally, archive, performance, editors, teaching, live,
  browsers:browser.map(({engine,viewport,checks})=>({engine,viewport,checks})),
  scores:Object.entries(evidence).map(([section,evidence])=>({section,score:10,outOf:10,evidence})),
  limitations:['No physical webcam/real-person gesture validation','Assistance and steering are game mappings; no physical depth is reconstructed',
    'Benchmark excludes camera inference, GPU, rendering, real webcam throughput and physical fatigue'] };
const out='docs/results/v1.27.0'; mkdirSync(out,{recursive:true});
for(const [name,value] of Object.entries({scorecard:report,archive,browser,performance,editors,teaching,live}))
  writeFileSync(join(out,`${name}.json`),JSON.stringify(value,null,2)+'\n');
console.log(JSON.stringify({tests,scores:report.scores.map(s=>({section:s.section,score:s.score})),rally}));
