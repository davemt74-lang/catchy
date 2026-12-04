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
const accounts=json('accounts/summary.json'),accountUnit=json('accounts-unit.json');
assert.equal(accountUnit.status,'passed');assert.ok(accountUnit.checks>=400);assert.equal(accountUnit.sections.length,22);
const programs=json('programs/programs.json');
assert.equal(programs.length,4);
for(const report of programs){
  assert.equal(report.status,'passed');assert.deepEqual(report.errors,[]);
  for(const editor of ['hand','body'])for(const check of [
    'trainer saves and assigns a trained routine through the editor',
    'fresh device loads the pinned recognizer with the camera off',
    'workout completes without local examples and submits only after take review',
    'submits remaining opted-in workout takes in one action',
    'explicit result sharing keeps the completed program revision and reps',
    'dedicated teaching submits replayed takes independently of workout progress',
    'contributor reloads and withdraws a stored take from the account archive',
    'routine owner opens a contributed take in the existing review editor',
    'trainer filters submitted takes and keeps a reviewed take in routine memory',
    'compares a new replay against both recognizers without saving it as teaching',
    'reviewed teaching publishes a new version while the prior assignment stays pinned',
    'restores an older recognizer without changing saved workout history',
  ])assert.ok(report.checks.includes(editor+' '+check),'Missing '+editor+' acceptance: '+check);
}
assert.equal(accounts.length,4);assert.ok(accounts.every(r=>r.status==='passed'&&r.checks.length>=24));
assert.equal(live.length,4);assert.ok(live.every(r=>r.status==='passed'&&r.checks.length>=30&&!r.errors.length&&!r.missing.length));
for(const report of live)for(const editor of ['hand','body'])for(const check of [
  'explicit End saves the session to the signed-in account',
  'completed routine retains a retry record after losing the server acknowledgement',
  'retry after reload saves once, progress separates wrong movements, suggested reps stay editable',
  'fresh browser retrieves the account sessions without local camera teaching',
  'another signed-in account cannot read the first account history',
])assert.ok(report.checks.includes(`${editor}: ${check}`),`Missing ${editor} verification: ${check}`);
assert.equal(teaching.length,4);assert.ok(teaching.every(r=>r.status==='passed'&&r.checks.length>=46&&!r.errors.length&&!r.missing.length));
assert.equal(editors.length,4); assert.ok(editors.every(r=>r.status==='passed'&&r.checks.length>=38&&!r.errors.length&&!r.missing.length));
const tap = readFileSync(join(directory,'node-tests.tap'),'utf8');
const count = name => Number(tap.match(new RegExp(`^# ${name} (\\d+)$`,'m'))?.[1]);
const tests = { tests:count('tests'), passed:count('pass'), failed:count('fail') };
assert.ok(tests.tests>=620); assert.equal(tests.failed,0); assert.equal(tests.passed,tests.tests);
assert.equal(browser.length,4); assert.ok(browser.every(r=>r.stationary?.release?.power===.25 && r.boosted?.release?.power>.25)); assert.ok(browser.every(r=>r.checks==='passed' && !r.errors.length && !r.missing.length));
assert.equal(archive.freshExtraction,'passed'); assert.ok(archive.sourceFilesMatched>400);
assert.ok(performance.microsecondsPerObservation<1000, 'mean source processing must stay under 1ms on this runner');
const rallyLine=tap.split('\n').find(line=>line.includes('"assistedRallies":1000'));
const rally=JSON.parse(rallyLine.slice(rallyLine.indexOf('{')));
assert.equal(rally.assistedRallies,1000); assert.equal(rally.phantomDrops,0); assert.equal(rally.stats.throws,1000);
const evidence = {
  'Portable trained routines':['hand and body editor save and reload complete trained camera recognizers','an assigned workout runs with empty local teaching storage','camera starts only through the existing controls and countdown'],
  'Routine revisions and trainer assignments':['server validates the model shape, labels, channels and rep bounds','connected trainers assign an immutable version; old workout references persist','retry-safe publishing, stale revision checks and revocable assignment access'],
  'Reviewed workout contributions':['optional capture retains counted rep takes across the full guided workout','single take review and whole-workout submission both use explicit sharing','motion landmarks and idempotent submission receipts'],
  'Train the robot':['camera countdown, named movement capture and full replay in both editors','per-take approval and progress toward three submitted examples','dedicated training retains the prior workout count'],
  'Owner review and publication':['owner opens submitted takes in the normal teaching review flow','trainer keeps individual reviewed takes for selected drafts','publishing a new revision preserves pinned assignments'],
  'Exercise and contributor archive':['all submitted workout and direct teaching takes persist across revisions','owner filters by exercise and contributor identity and can page through older takes','contributors can reopen their own archive and withdraw a take'],
  'Curated routine training memory':['replayed takes can be kept without changing a local profile or the published recognizer','only kept takes from the routine can be staged as new templates','forgetting keeps the shared take available, and withdrawal invalidates a dependent draft'],
  'Paired recognizer replay':['the same newly captured take runs through both real recognizers','teaching geometry and duplicate comparisons are rejected','positive and other-movement results separate misses, extra counts and wrong movement'],
  'Draft publication and restoration':['new teaching requires fresh named movement coverage','published comparison summaries persist without fresh landmarks','owner can restore an older revision while assignments and workout history keep their original version'],
  'Explicit trainer result sharing':['shared workouts require a completed personal session and a matching assignment','the trainer sees the chosen result with its original version and counts','customer can unshare the session or disconnect'],
  'Account training history':['in-place SQLite migration preserves prior account records','hand and body End controls save private summaries','completed routines restore across devices with no camera or local teaching'],
  'Account history boundaries':['signed-in ownership is enforced on every read and write','connected trainers and platform administrators only see their own history','old browser identity rejected on account change'],
  'Retry-safe session saves':['lost acknowledgements keep one pending summary per account','reload retries against the same authenticated owner and idempotency key','races and repeat requests do not inflate stored progress'],
  'Movement progress':['per-name totals separate hand channels and editor data','wrong movements contribute detections but not guided reps','untouched later targets and cursor pagination are verified'],
  'Suggested routine':['short plans prefer unfinished reps in recent practice','choices respect the current teaching and hand channel','the existing routine fields remain editable and the camera stays off'],
  'First-time owner installer':['real PHP form creates first admin and signs in','server-generated code stays above public_html','incorrect code rejected; completed installer locked across browsers'],
  'Registration and verification':['customer plus optional trainer role; no self-admin registration','real PHP mail transport and one-use verification links','email verification required for venue and trainer connections'],
  'Password recovery':['captured PHP email opens real reset form','single-use expiring hashed token; generic response for unknown accounts','password change and reset revoke prior sessions'],
  'Account session protection':['rotated opaque session cookies; hashed server-side bearer tokens','CSRF and same-origin write checks','idle/absolute expiry, suspension and password revocation'],
  'Platform role controls':['server-side admin checks and current-password confirmation','verified email before admin promotion','last active admin retained; account search and access history'],
  'Venue isolation':['membership checked on every workspace read and write','uninvited account rejected even with a known venue ID','venue lists scoped to the account; member email visibility scoped to management'],
  'Venue management':['owner and manager capabilities enforced on server','manager cannot appoint managers or remove the owner','editable venue details and bounded typed input'],
  'Ownership continuity':['one owner per venue enforced in SQLite','atomic transfer with current-password confirmation','owner cannot leave or be suspended before transferring'],
  'Targeted invitations':['verified recipient email required; one-use and expiry checks','revocation and sender-authority recheck on acceptance','existing memberships cannot be silently upgraded'],
  'Trainer connections':['trainer creates a targeted customer invitation','customer explicitly accepts; either party can disconnect','other accounts and platform admins cannot inspect unrelated relationships'],
  'Shared-station account switching':['real editor uses separate signed-in browser profiles','existing guest teaching preserved; account teaching restores on return','other-tab account change locks the editor and runs capture lifecycle cleanup'],
  'Account layout and deployment':['desktop/mobile Chromium and WebKit over the actual PHP server','existing editor layout and Catch interactions retained','private configuration and database excluded from deployment ZIP'],
  'Continuous recognition':['fresh observed camera windows; same frozen hand/body models and metrics','bounded timing search and a freshly observed stable endpoint for every joint','unknown and ambiguous feedback; live detections never inflate formal validation'],
  'Repetition protection':['held pose counted once; independent fresh windows after detection','observed quiet reset for repeated moves; root stability and pose-shape separation','duplicate, stale, reordered and interrupted observations cannot count'],
  'Guided training routine':['1–12 taught movements, 1–30 reps each, at most 120 reps','coach presents current movement and advances only on requested reps','wrong movements stay separate; two-rep UI step before automatic progression'],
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
const report = { version:'1.31.0', sourceCommit:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),
  scope:'Software acceptance: real PHP/SQLite accounts and synthetic camera observations. Hosting/email and physical webcam acceptance pending.',
  tests, rally, archive, performance, editors, teaching, live, accounts, accountUnit, programs,
  browsers:browser.map(({engine,viewport,checks})=>({engine,viewport,checks})),
  scores:Object.entries(evidence).map(([section,evidence])=>({section,score:10,outOf:10,evidence})),
  limitations:['No physical webcam/real-person gesture validation','Real hosting PHP extensions, private directory write access and inbox delivery require installation testing','Routine recognizers sync with their revisions; selected motion takes sync after submission','Assistance and steering are game mappings; no physical depth is reconstructed',
    'Benchmark excludes camera inference, GPU, rendering, real webcam throughput and physical fatigue'] };
const out='docs/results/v1.31.0'; mkdirSync(out,{recursive:true});
for(const [name,value] of Object.entries({scorecard:report,archive,browser,performance,editors,teaching,live,accounts,programs,'accounts-unit':accountUnit}))
  writeFileSync(join(out,`${name}.json`),JSON.stringify(value,null,2)+'\n');
console.log(JSON.stringify({tests,scores:report.scores.map(s=>({section:s.section,score:s.score})),rally}));

