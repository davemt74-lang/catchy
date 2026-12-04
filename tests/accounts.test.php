<?php
declare(strict_types=1);
require_once __DIR__.'/../api/accounts-core.php';
$root=sys_get_temp_dir().'/vl-accounts-test-'.bin2hex(random_bytes(6));mkdir($root.'/public',0700,true);
$time=1796300000;$mails=[];$checks=[];
$config=['base_url'=>'http://127.0.0.1:18932/pinch','document_root'=>$root.'/public','state_dir'=>$root.'/private','setup_key'=>str_repeat('a',64),'mail_from'=>'accounts@example.test'];
$svc=new VLAccounts($config,function($to,$subject,$body)use(&$mails){$mails[]=compact('to','subject','body');return true;},fn()=>$GLOBALS['time']);
function check(bool $condition,string $label):void{if(!$condition)throw new RuntimeException($label);$GLOBALS['checks'][]=$label;}
function same(mixed $actual,mixed $expected,string $label):void{check($actual===$expected,$label.' '.json_encode(['actual'=>$actual,'expected'=>$expected]));}
final class Browser {
    public ?string $cookie=null;public string $csrf='';public array $last=[];
    public function __construct(public VLAccounts $service,public string $ip){$this->call('session',[], 'GET');}
    public function call(string $action,array $data=[],string $method='POST',?string $csrf=null,string $origin='http://127.0.0.1:18932'):array{
        $r=$this->service->handle($method,$action,$data,$this->cookie,$csrf??$this->csrf,$origin,$this->ip);
        if($r['cookie']!==null)$this->cookie=$r['cookie'];if(isset($r['body']['session']))$this->csrf=$r['body']['session']['csrf'];$this->last=$r;return $r;
    }
    public function ok(string $action,array $data=[],string $method='POST'):array{$r=$this->call($action,$data,$method);same($r['status'],200,'success '.$action);return $r['body'];}
    public function fail(string $action,array $data,int $status,string $code, string $method='POST'):void{$r=$this->call($action,$data,$method);same($r['status'],$status,'status '.$action);same($r['body']['error']['code'],$code,'code '.$action);}
    public function id():string{return $this->ok('session',[],'GET')['session']['user']['id'];}
}
function login(VLAccounts $svc,string $email,string $ip='login'):Browser{$b=new Browser($svc,$ip);$b->ok('login',['email'=>$email,'password'=>'A secure password 123!']);return $b;}
function verifyUser(Browser $b,string $email):void{
    $rows=array_values(array_filter($GLOBALS['mails'],fn($m)=>$m['to']===$email&&str_contains($m['body'],'#verify=')));$mail=end($rows);preg_match('/#verify=([a-f0-9]{64})/',$mail['body'],$match);$b->ok('verify',['token'=>$match[1]]);
}
function registerUser(VLAccounts $svc,string $email,bool $trainer=false):Browser{
    $b=new Browser($svc,$email);$b->ok('register',['name'=>explode('@',$email)[0],'email'=>$email,'password'=>'A secure password 123!','trainer'=>$trainer]);verifyUser($b,$email);return $b;
}
try{
    $dummy=password_get_info(vl_dummy_password_hash());$real=password_get_info(vl_hash_password('Work factor comparison 123!'));same($dummy['algoName'],$real['algoName'],'missing-account password check uses the current algorithm');same($dummy['options'],$real['options'],'missing-account password check uses the current work factors');
    $anon=new Browser($svc,'anonymous');same($anon->last['body']['session']['needs_setup'],true,'installer starts unclaimed');
    $anon->fail('register',['name'=>'Early','email'=>'early@example.test','password'=>'A secure password 123!'],409,'setup_required');
    $anon->fail('bootstrap',['setup_key'=>'wrong'],403,'setup_unavailable');
    $admin=$anon;$oldCookie=$admin->cookie;$r=$admin->ok('bootstrap',['setup_key'=>str_repeat('a',64),'name'=>'Owner','email'=>'owner@example.test','password'=>'A secure password 123!']);$adminId=$r['session']['user']['id'];
    same($r['session']['user']['roles'],['admin','customer'],'bootstrap roles');check($admin->cookie!==$oldCookie,'authentication rotates session token');same($r['session']['user']['verified'],true,'hosting owner verified');same($r['session']['needs_setup'],false,'installer locks after admin creation');
    $admin->fail('bootstrap',['setup_key'=>str_repeat('a',64)],403,'setup_unavailable');
    $evil=new Browser($svc,'evil');$evil->fail('register',['name'=>'Evil','email'=>'evil@example.test','password'=>'A secure password 123!','roles'=>['admin']],400,'invalid_role');
    $r=$admin->call('create_venue',['name'=>'No CSRF','city'=>'Phoenix','timezone'=>'America/Phoenix'],'POST','bad');same($r['status'],403,'writes require CSRF');
    $r=$admin->call('profile',['name'=>'Hijack','trainer'=>true],'POST',null,'https://unrelated.example');same($r['status'],403,'foreign origins rejected');
    $admin->fail('profile',['name'=>'Read misuse','trainer'=>true],405,'method_not_allowed','GET');
    $customer=registerUser($svc,'customer@example.test');$customerId=$customer->id();$trainer=registerUser($svc,'trainer@example.test',true);$trainerId=$trainer->id();
    $customer->fail('admin_users',[],403,'forbidden','GET');$customer->fail('invite_customer',['email'=>'other@example.test'],403,'forbidden');
    $admin->fail('admin_user',['user_id'=>$adminId,'roles'=>['customer'],'active'=>true,'current_password'=>'A secure password 123!'],409,'last_admin');
    $unverified=new Browser($svc,'unverified');$u=$unverified->ok('register',['name'=>'Unverified','email'=>'unverified@example.test','password'=>'A secure password 123!']);
    $unverified->fail('create_venue',['name'=>'Hidden','city'=>'Phoenix','timezone'=>'UTC'],403,'verification_required');
    $admin->fail('admin_user',['user_id'=>$u['session']['user']['id'],'roles'=>['customer','admin'],'active'=>true,'current_password'=>'A secure password 123!'],409,'verification_required');
    $venue=$admin->ok('create_venue',['name'=>'Phoenix Lab','city'=>'Phoenix','timezone'=>'America/Phoenix'])['venue_id'];
    $otherVenue=$trainer->ok('create_venue',['name'=>'Other Lab','city'=>'Tempe','timezone'=>'America/Phoenix'])['venue_id'];
    $customer->fail('venue',['venue_id'=>$venue],403,'forbidden','GET');$trainer->fail('update_venue',['venue_id'=>$venue,'name'=>'Intrusion','city'=>'Tempe','timezone'=>'UTC'],403,'forbidden');
    same(count($admin->ok('dashboard',[],'GET')['venues']),1,'venue listings are account scoped');
    $i=$admin->ok('invite_venue',['venue_id'=>$venue,'email'=>'customer@example.test','role'=>'member'])['invitation'];parse_str(parse_url($i['url'],PHP_URL_FRAGMENT),$parts);$invite=$parts['invite'];
    $trainer->fail('accept_invitation',['token'=>$invite],403,'wrong_account');$customer->ok('accept_invitation',['token'=>$invite]);$customer->fail('accept_invitation',['token'=>$invite],400,'invalid_invite');
    $members=$customer->ok('venue',['venue_id'=>$venue],'GET')['members'];check(!array_key_exists('email',$members[0]),'members do not receive other member emails');
    $customer->fail('invite_venue',['venue_id'=>$venue,'email'=>'x@example.test','role'=>'manager'],403,'forbidden');
    $admin->ok('member_role',['venue_id'=>$venue,'user_id'=>$customerId,'role'=>'manager']);
    $customer->fail('invite_venue',['venue_id'=>$venue,'email'=>'x@example.test','role'=>'manager'],403,'forbidden');
    $customer->fail('remove_member',['venue_id'=>$venue,'user_id'=>$adminId],409,'owner_required');
    $admin->fail('leave_venue',['venue_id'=>$venue],409,'owner_required');
    $admin->fail('admin_user',['user_id'=>$trainerId,'roles'=>['customer','trainer'],'active'=>false,'current_password'=>'A secure password 123!'],409,'venue_owner');
    $customer->fail('venue',['venue_id'=>$otherVenue],403,'forbidden','GET');
    $rev=$admin->ok('invite_venue',['venue_id'=>$venue,'email'=>'trainer@example.test','role'=>'trainer'])['invitation'];parse_str(parse_url($rev['url'],PHP_URL_FRAGMENT),$parts);$admin->ok('revoke_invitation',['invitation_id'=>$rev['id']]);$trainer->fail('accept_invitation',['token'=>$parts['invite']],400,'invalid_invite');
    $i=$admin->ok('invite_venue',['venue_id'=>$venue,'email'=>'trainer@example.test','role'=>'trainer'])['invitation'];parse_str(parse_url($i['url'],PHP_URL_FRAGMENT),$parts);$trainer->ok('accept_invitation',['token'=>$parts['invite']]);
    $admin->fail('transfer_venue',['venue_id'=>$venue,'user_id'=>$trainerId,'current_password'=>'wrong'],403,'reauthentication_required');
    $admin->ok('transfer_venue',['venue_id'=>$venue,'user_id'=>$trainerId,'current_password'=>'A secure password 123!']);same($trainer->ok('venue',['venue_id'=>$venue],'GET')['venue']['role'],'owner','ownership transferred atomically');
    $trainer->ok('remove_member',['venue_id'=>$venue,'user_id'=>$customerId]);$customer->fail('venue',['venue_id'=>$venue],403,'forbidden','GET');
    $trainer->ok('invite_customer',['email'=>'customer@example.test']);$i=$trainer->last['body']['invitation'];parse_str(parse_url($i['url'],PHP_URL_FRAGMENT),$parts);$customer->ok('accept_invitation',['token'=>$parts['invite']]);
    same(count($customer->ok('dashboard',[],'GET')['connections']),1,'customer sees accepted trainer connection');
    // Apply the additive migration to a populated account database without any training tables.
    $svc->db->exec('DROP TABLE training_movements; DROP TABLE training_sessions;');
    $updated = new VLAccounts($config, null, fn()=>$GLOBALS['time']);
    same((int)$updated->db->query('SELECT COUNT(*) FROM training_sessions')->fetchColumn(),0,'upgrade initializes private training history');
    same(count($customer->ok('dashboard',[],'GET')['connections']),1,'upgrade preserves existing account and venue data');
    $ownerScope=['account_id'=>$customerId,'kind'=>'hand'];
    $guest=new Browser($svc,'training-guest');
    $guest->fail('training_history',$ownerScope,401,'sign_in_required','GET');
    $guest->fail('save_training_session',['account_id'=>$customerId],401,'sign_in_required');
    $trainer->fail('training_history',$ownerScope,409,'account_changed','GET');
    $trainer->fail('training_progress',$ownerScope,409,'account_changed','GET');
    $admin->fail('training_history',$ownerScope,409,'account_changed','GET');
    $trainer->fail('save_training_session',['account_id'=>$customerId],409,'account_changed');
    same($customer->ok('training_history',$ownerScope,'GET')['sessions'],[],'new training history is empty');
    $save=['account_id'=>$customerId,'summary'=>[
        'session_id'=>'d823dd20-81f0-4415-b9ce-858d2ba7cd72','kind'=>'hand','channel'=>'right','mode'=>'routine','status'=>'completed',
        'started_at'=>'2026-12-03T12:15:20.035Z','elapsed_ms'=>24903,'interruptions'=>1,
        'recognized'=>[['label'=>'Pinch','detections'=>3],['label'=>'Fist','detections'=>1]],
        'routine'=>[['label'=>'Pinch','reps'=>2,'counted'=>2],['label'=>'Fist','reps'=>1,'counted'=>1]],
    ]];
    $customer->fail('save_training_session',$save,405,'method_not_allowed','GET');
    same($customer->call('save_training_session',$save,'POST','stale-token')['status'],403,'training writes require the current CSRF token');
    same($customer->ok('save_training_session',$save)['saved_session_id'],$save['summary']['session_id'],'completed training session is saved');
    $retry=$save;$retry['summary']['recognized']=array_reverse($retry['summary']['recognized']);
    $customer->ok('save_training_session',$retry);
    $bad=$save;$bad['summary']['interruptions']=2;$customer->fail('save_training_session',$bad,409,'training_session_conflict');
    $bad=$save;$bad['summary']['frames']=[];$customer->fail('save_training_session',$bad,400,'invalid_training_summary');
    $bad=$save;$bad['summary']['started_at']='2026-11-31T12:15:20.035Z';$customer->fail('save_training_session',$bad,400,'invalid_training_summary');
    $bad=$save;$bad['summary']['routine'][0]['counted']=1;$customer->fail('save_training_session',$bad,400,'invalid_training_summary');
    $bad=$save;$bad['summary']['recognized'][1]['detections']=0;$customer->fail('save_training_session',$bad,400,'invalid_training_summary');
    $own=$customer->ok('training_history',$ownerScope,'GET')['sessions'];
    same(count($own),1,'retry retains one saved training session');
    same($own[0]['detections'],4,'observed detections are separate from counted routine reps');
    same($own[0]['routine'],$save['summary']['routine'],'history retains ordered rep targets and counts');
    same($own[0]['interruptions'],1,'history retains tracking interruptions');
    $progress=$customer->ok('training_progress',$ownerScope,'GET')['movements'];
    $pinch=array_values(array_filter($progress,fn($row)=>$row['label']==='Pinch'))[0];
    same(array_map('intval',[$pinch['sessions'],$pinch['detections'],$pinch['counted_reps'],$pinch['target_reps']]),[1,3,2,2],'idempotent progress separates detections and guided reps');
    same($trainer->ok('training_history',['account_id'=>$trainerId,'kind'=>'hand'],'GET')['sessions'],[],'connected trainer receives only their own history');
    $customer->ok('save_training_session',['account_id'=>$customerId,'summary'=>array_replace($save['summary'],[
        'session_id'=>'d823dd20-81f0-4415-b9ce-858d2ba7cd73','channel'=>'left','mode'=>'free','status'=>'ended','routine'=>[],
    ])]);
    $progress=$customer->ok('training_progress',$ownerScope,'GET')['movements'];
    same(array_column(array_values(array_filter($progress,fn($row)=>$row['label']==='Pinch')),'channel'),['left','right'],'different hand channels keep separate movement totals');
    $bodyScope=['account_id'=>$customerId,'kind'=>'body'];
    for($index=1;$index<=12;$index++){
        $label='Move '.$index;
        $customer->ok('save_training_session',['account_id'=>$customerId,'summary'=>array_replace($save['summary'],[
            'session_id'=>sprintf('e823dd20-81f0-4415-b9ce-%012d',$index),'kind'=>'body','channel'=>null,'status'=>'ended',
            'recognized'=>[['label'=>$label,'detections'=>1]],
            'routine'=>[['label'=>$label,'reps'=>3,'counted'=>1],['label'=>'Next '.$index,'reps'=>3,'counted'=>0]],
        ])]);
    }
    $device=login($updated,'customer@example.test','training-second-device');
    $first=$device->ok('training_history',$bodyScope,'GET');
    $next=$device->ok('training_history',$bodyScope+['before'=>$first['next_before']],'GET');
    same([count($first['sessions']),count($next['sessions']),$next['next_before']],[10,2,null],'body history persists across login and paginates');
    check(count(array_unique(array_column(array_merge($first['sessions'],$next['sessions']),'session_id')))===12,'history pages do not repeat sessions');
    $moves=$device->ok('training_progress',$bodyScope,'GET');
    $more=$device->ok('training_progress',$bodyScope+['offset'=>$moves['next_offset']],'GET');
    same([count($moves['movements']),count($more['movements']),$more['next_offset']],[20,4,null],'progress pages include unrecognized routine targets');
    $device->fail('training_progress',$bodyScope+['offset'=>'-1'],400,'invalid_training_cursor','GET');
    $device->fail('training_history',$bodyScope+['before'=>'0'],400,'invalid_training_cursor','GET');
    $trainerScope=['account_id'=>$trainerId];$version=str_repeat('d',32);$v2=str_repeat('e',32);
    $template=['sample_id'=>'sample-one','label'=>'Pinch','control_id'=>'training','hand'=>'right','fingerprint'=>'hand-v1-'.str_repeat('1',16).'-5',
        'geometry_fingerprint'=>'hand-v1-'.str_repeat('2',16).'-5','features'=>['sides'=>['right'],'duration_ms'=>1250,'frames'=>array_fill(0,32,array_fill(0,50,0))]];
    $programModel=['contract'=>'pinch.hand-training.recognizer.v1','model_id'=>'portable-hand-model','profile_id'=>'fixture','source'=>'camera',
        'created_at'=>'2026-12-03T12:15:20.035Z','extractor'=>['name'=>'fixture','version'=>'test','model'=>'hand','adapter'=>'camera'],
        'threshold'=>.78,'margin'=>.06,'labels'=>['Pinch'],'training'=>[$template],'feature_version'=>'hand-local-shape-path-roll-dtw-v1'];
    $saveProgram=$trainerScope+['version_id'=>$version,'kind'=>'hand','channel'=>'right','name'=>'Morning routine','model'=>$programModel,'steps'=>[['label'=>'Pinch','reps'=>1]]];
    $guest->fail('program_list',$ownerScope,401,'sign_in_required','GET');
    $trainer->fail('program_save',array_replace($saveProgram,['steps'=>[['label'=>'Unknown','reps'=>1]]]),400,'invalid_program_data');
    $trainer->fail('program_save',array_replace($saveProgram,['model'=>$programModel+['recording'=>'private']]),400,'invalid_program_data');
    $program=$trainer->ok('program_save',$saveProgram)['program'];
    same($trainer->ok('program_save',$saveProgram)['program']['id'],$program['id'],'replaying a publish safely reuses the same version');
    same($trainer->ok('program_load',$trainerScope+['version_id'=>$version],'GET')['program']['model'],$programModel,'portable model and training settings are preserved');
    $customer->fail('program_load',$ownerScope+['version_id'=>$version],404,'program_unavailable','GET');
    $admin->fail('program_load',['account_id'=>$adminId,'version_id'=>$version],404,'program_unavailable','GET');
    $trainer->fail('program_assign',$trainerScope+['version_id'=>$version,'customer_id'=>$adminId],404,'program_unavailable');
    $trainer->ok('program_assign',$trainerScope+['version_id'=>$version,'customer_id'=>$customerId]);
    $assigned=$device->ok('program_list',$ownerScope,'GET')['programs'][0];
    same([$assigned['version_id'],$assigned['owner']],[$version,false],'connected customer can discover a pinned program across sessions');
    same($device->ok('program_load',$ownerScope+['version_id'=>$version],'GET')['program']['model'],$programModel,'new device loads assigned recognition without local teaching');
    $ownerRead=$trainerScope+['program_id'=>$program['id']];
    $customer->fail('program_review',$ownerScope+['program_id'=>$program['id']],404,'program_unavailable','GET');
    $finish=array_replace($save['summary'],['session_id'=>'d823dd20-81f0-4415-b9ce-858d2ba7cd74',
        'routine'=>[['label'=>'Pinch','reps'=>1,'counted'=>1]],'program'=>['name'=>$program['name'],'revision'=>1,'version_id'=>$version,'assignment_id'=>$assigned['assignment_id']]]);
    $customer->ok('save_training_session',['account_id'=>$customerId,'summary'=>$finish]);
    same($trainer->ok('program_review',$ownerRead,'GET')['results'],[],'assigned workout summaries remain private until shared');
    $share=['account_id'=>$customerId,'session_id'=>$finish['session_id'],'assignment_id'=>$assigned['assignment_id']];
    $customer->ok('program_share_result',$share);$customer->ok('program_share_result',$share);
    same(count($trainer->ok('program_review',$ownerRead,'GET')['results']),1,'one explicitly shared workout becomes visible to its trainer');
    $customer->ok('program_unshare_result',$share);
    same($trainer->ok('program_review',$ownerRead,'GET')['results'],[],'customer can stop sharing a workout');
    $clip=['id'=>'d823dd20-81f0-4415-b9ce-858d2ba7cd75','label'=>'Pinch','origin'=>'workout','aspect'=>1];
    $clip['frames']=array_map(fn($t)=>['t'=>$t,'points'=>array_fill(0,21,[0.5,0.5])],range(0,1250,250));
    $submit=['account_id'=>$customerId,'version_id'=>$version,'example'=>$clip];
    $customer->fail('program_contribute',$submit,403,'consent_required');
    $badClip=array_replace($clip,['frames'=>[...$clip['frames'],['t'=>1250,'points'=>array_fill(0,21,[0.5,0.5])]]]);
    $customer->fail('program_contribute',array_replace($submit,['example'=>$badClip,'consent'=>true]),400,'invalid_program_data');
    $customer->ok('program_contribute',$submit+['consent'=>true]);$customer->ok('program_contribute',$submit+['consent'=>true]);
    same(count($trainer->ok('program_review',$ownerRead,'GET')['examples']),1,'example retries retain one motion take');
    same($trainer->ok('program_example',$trainerScope+['example_id'=>$clip['id']],'GET')['example'],$clip,'owner can review a submitted motion-only example');
    $admin->fail('program_example',['account_id'=>$adminId,'example_id'=>$clip['id']],404,'program_unavailable','GET');
    $customer->ok('program_remove_example',['account_id'=>$customerId,'example_id'=>$clip['id']]);
    $trainer->fail('program_example',$trainerScope+['example_id'=>$clip['id']],404,'program_unavailable','GET');
    $new=$trainer->ok('program_save',array_replace($saveProgram,['version_id'=>$v2,'program_id'=>$program['id'],'base_version_id'=>$version,'steps'=>[['label'=>'Pinch','reps'=>2]]]))['program'];
    same($new['revision'],2,'publishing a revision advances the immutable program version');
    same($device->ok('program_list',$ownerScope,'GET')['programs'][0]['version_id'],$version,'previous assignment stays pinned to the revision it received');
    $trainer->fail('program_save',array_replace($saveProgram,['version_id'=>str_repeat('f',32),'program_id'=>$program['id'],'base_version_id'=>$version]),409,'program_changed');
    $trainer->ok('program_assign',$trainerScope+['version_id'=>$v2,'customer_id'=>$customerId]);
    same($device->ok('program_list',$ownerScope,'GET')['programs'][0]['version_id'],$v2,'trainer explicitly assigns the updated revision');
    same($device->ok('training_history',$ownerScope,'GET')['sessions'][0]['program']['version_id'],$version,'workout history keeps the original routine revision');
    $mine=['account_id'=>$customerId,'kind'=>'hand'];
    $ownTeaching=array_replace($clip,['id'=>'d823dd20-81f0-4415-b9ce-858d2ba7cd76','origin'=>'teaching']);
    $trainer->ok('program_contribute',$trainerScope+['version_id'=>$version,'example'=>$ownTeaching,'consent'=>true]);
    for($index=100;$index<=120;$index++){
        $take=array_replace($clip,['id'=>sprintf('d823dd20-81f0-4415-b9ce-%012x',$index),'origin'=>$index===100?'teaching':'workout']);
        $customer->ok('program_contribute',$mine+['version_id'=>$v2,'example'=>$take,'consent'=>true]);
        if($index===100)$incoming=$take;
    }
    $filter=$ownerRead+['contributor_id'=>$customerId,'label'=>'Pinch'];
    $reviewPage=$trainer->ok('program_review',$filter,'GET');
    $reviewNext=$trainer->ok('program_review',$filter+['offset'=>$reviewPage['next_examples']],'GET');
    same([count($reviewPage['examples']),count($reviewNext['examples']),$reviewNext['next_examples']],[20,1,null],'all opt-in workout and direct teaching takes survive pagination');
    same(array_unique(array_column($reviewPage['examples'],'contributor_id')),[$customerId],'owner can filter by contributor identity');
    same($trainer->ok('program_review',$ownerRead+['label'=>'Unsubmitted exercise'],'GET')['examples'],[],'training collection filters by exercise');
    same(count($reviewPage['contributors']),2,'separate contributor accounts and earlier revisions share the owner review queue');
    $ownPage=$device->ok('program_submissions',$mine,'GET');
    $ownNext=$device->ok('program_submissions',$mine+['offset'=>$ownPage['next_offset']],'GET');
    same([count($ownPage['examples']),count($ownNext['examples'])],[20,1],'contributor can reopen every take in another login');
    same($admin->ok('program_submissions',['account_id'=>$adminId,'kind'=>'hand'],'GET')['examples'],[],'other accounts receive no submissions');
    $admin->fail('program_submissions',$mine,409,'account_changed','GET');
    $memory=$ownerRead+['example_id'=>$incoming['id']];
    $customer->fail('program_keep_example',array_replace($memory,['account_id'=>$customerId])+['keep'=>true],404,'program_unavailable');
    $customer->fail('program_revisions',$mine+['program_id'=>$program['id']],404,'program_unavailable','GET');
    $teaching=array_replace($template,['sample_id'=>$incoming['id'],'geometry_fingerprint'=>'hand-v1-'.str_repeat('3',16).'-5']);
    $draftModel=array_replace($programModel,['model_id'=>'portable-hand-draft','training'=>[$template,$teaching]]);
    $draftId=str_repeat('5',32);
    $draft=$ownerRead+['base_version_id'=>$v2,'draft_id'=>$draftId,'examples'=>[$incoming['id']],'model'=>$draftModel];
    $trainer->fail('program_prepare_draft',$draft,409,'unreviewed_example');
    $trainer->ok('program_keep_example',$memory+['keep'=>true]);
    $trainer->ok('program_keep_example',$memory+['keep'=>true]);
    check($trainer->ok('program_review',$filter,'GET')['examples'][0]['reviewed_at']!==null,'approved take is marked as training memory');
    $trainer->fail('program_save',array_replace($saveProgram,['version_id'=>str_repeat('f',32),'program_id'=>$program['id'],'base_version_id'=>$v2,'model'=>$draftModel]),409,'validation_required');
    $trainer->ok('program_prepare_draft',$draft);
    same($trainer->ok('program_prepare_draft',$draft)['draft_id'],$draftId,'draft retries preserve the same candidate');
    same($trainer->ok('program_draft_model',$ownerRead+['draft_id'=>$draftId],'GET')['model'],$draftModel,'draft is independently retrievable');
    same($trainer->ok('program_load',$trainerScope+['version_id'=>$v2],'GET')['program']['model'],$programModel,'live model remains frozen while the draft is staged');
    $publish=$ownerRead+['draft_id'=>$draftId];
    $trainer->fail('program_publish_draft',$publish,409,'validation_required');
    $compare=$publish+['take_id'=>str_repeat('6',32),'geometry'=>'hand-v1-'.str_repeat('4',16).'-5','label'=>'Pinch','expected'=>2,
        'current'=>['detected'=>1,'wrong'=>1],'candidate'=>['detected'=>2,'wrong'=>0]];
    $trainer->fail('program_pair_take',array_replace($compare,['geometry'=>$teaching['geometry_fingerprint']]),409,'used_for_teaching');
    $negative=array_replace($compare,['take_id'=>str_repeat('7',32),'geometry'=>'hand-v1-'.str_repeat('5',16).'-5','label'=>null,'expected'=>0,
        'current'=>['detected'=>2,'wrong'=>0],'candidate'=>['detected'=>1,'wrong'=>0]]);
    same($trainer->ok('program_pair_take',$negative)['comparison']['remaining'],['Pinch'],'negative takes do not satisfy named movement coverage');
    $paired=$trainer->ok('program_pair_take',$compare)['comparison'];
    same($trainer->ok('program_pair_take',$compare)['comparison'],$paired,'retry after acknowledgement loss does not count a comparison twice');
    $trainer->fail('program_pair_take',array_replace($compare,['take_id'=>str_repeat('8',32)]),409,'duplicate_take');
    same($paired['remaining'],[],'held-out take covers the updated movement');
    same($paired['rows'],[
        ['label'=>'Pinch','takes'=>1,'expected'=>2,'current_missed'=>1,'current_extra'=>0,'current_wrong'=>1,'candidate_missed'=>0,'candidate_extra'=>0,'candidate_wrong'=>0],
        ['label'=>null,'takes'=>1,'expected'=>0,'current_missed'=>0,'current_extra'=>2,'current_wrong'=>0,'candidate_missed'=>0,'candidate_extra'=>1,'candidate_wrong'=>0],
    ],'paired observations report separate misses, extra and wrong detections');
    $published=$trainer->ok('program_publish_draft',$publish)['program'];
    same([$published['version_id'],$published['revision']],[$draftId,3],'a tested draft creates its own immutable revision');
    same($trainer->ok('program_publish_draft',$publish)['program'],$published,'publish retry returns the immutable new version');
    same($trainer->ok('program_revisions',$ownerRead,'GET')['published']['rows'],$paired['rows'],'published revision retains the comparison summary');
    same($device->ok('program_list',$ownerScope,'GET')['programs'][0]['version_id'],$v2,'publishing keeps existing assignments pinned');
    $switch=$ownerRead+['base_version_id'=>$draftId,'version_id'=>$version];
    $trainer->ok('program_choose_revision',$switch);
    same($trainer->ok('program_list',$trainerScope+['kind'=>'hand'],'GET')['programs'][0]['version_id'],$version,'older published revision can become current again');
    $trainer->fail('program_choose_revision',array_replace($switch,['version_id'=>$v2]),409,'program_changed');
    $newDraft=array_replace($draft,['base_version_id'=>$version,'draft_id'=>str_repeat('9',32)]);
    $trainer->ok('program_prepare_draft',$newDraft);
    $trainer->ok('program_keep_example',$memory+['keep'=>false]);
    same($trainer->ok('program_revisions',$ownerRead,'GET')['draft'],null,'forgetting memory discards drafts that use it');
    same($trainer->ok('program_example',$trainerScope+['example_id'=>$incoming['id']],'GET')['example'],$incoming,'forgetting memory keeps the submitted take for review');
    $trainer->ok('program_keep_example',$memory+['keep'=>true]);
    $trainer->ok('program_prepare_draft',$newDraft);
    $customer->ok('program_remove_example',$mine+['example_id'=>$incoming['id']]);
    same($trainer->ok('program_revisions',$ownerRead,'GET')['draft'],null,'contributor withdrawal removes an unpublished draft that used the take');
    $trainer->fail('program_example',$trainerScope+['example_id'=>$incoming['id']],404,'program_unavailable','GET');
    same(count($admin->ok('dashboard',[],'GET')['connections']),0,'unrelated admin gets no private connection access');
    $admin->fail('disconnect',['trainer_id'=>$trainerId,'customer_id'=>$customerId],403,'forbidden');$customer->ok('disconnect',['trainer_id'=>$trainerId,'customer_id'=>$customerId]);same(count($trainer->ok('dashboard',[],'GET')['connections']),0,'customer can revoke connection');
    $customer->fail('program_access',$ownerScope+['version_id'=>$v2],404,'program_unavailable','GET');
    same($customer->ok('program_list',$ownerScope,'GET')['programs'],[],'disconnect revokes routine assignments');
    same(count($customer->ok('program_submissions',$mine,'GET')['examples']),20,'contributor keeps access to their submitted takes after disconnect');
    $expired=$trainer->ok('invite_customer',['email'=>'customer@example.test'])['invitation'];parse_str(parse_url($expired['url'],PHP_URL_FRAGMENT),$parts);$time+=604801;$customer->ok('session',[],'GET');
    // All old sessions expire along with the invitation; reauthenticate before acceptance.
    $customer=login($svc,'customer@example.test','customer-new');$customer->fail('accept_invitation',['token'=>$parts['invite']],400,'invalid_invite');
    $trainer=login($svc,'trainer@example.test','trainer-new');$admin=login($svc,'owner@example.test','admin-new');
    $sessions=$svc->db->query('SELECT token_hash FROM sessions')->fetchAll(PDO::FETCH_COLUMN);check(!in_array($admin->cookie,$sessions,true),'session bearer tokens stored only as hashes');
    $row=$svc->db->query("SELECT password_hash FROM users WHERE email='owner@example.test'")->fetchColumn();check($row!=='A secure password 123!'&&password_verify('A secure password 123!',$row),'passwords hashed and verified');
    $otherLogin=login($svc,'customer@example.test','other-device');$resetClient=new Browser($svc,'recover');$known=$resetClient->ok('forgot_password',['email'=>'customer@example.test']);$unknown=$resetClient->ok('forgot_password',['email'=>'missing@example.test']);same(array_keys($known),array_keys($unknown),'recovery response shape does not disclose account');same($known['message'],$unknown['message'],'recovery response wording does not disclose account');
    $resetMails=array_values(array_filter($mails,fn($m)=>str_contains($m['body'],'#reset=')));preg_match('/#reset=([a-f0-9]{64})/',end($resetMails)['body'],$match);$resetToken=$match[1];
    $resetClient->ok('reset',['token'=>$resetToken,'password'=>'A different password 456!']);$resetClient->fail('reset',['token'=>$resetToken,'password'=>'One more password 789!'],400,'invalid_link');
    same($otherLogin->ok('session',[],'GET')['session']['user'],null,'password recovery revokes other sessions');
    $customer->ok('session',[],'GET');$customer->fail('login',['email'=>'customer@example.test','password'=>'A secure password 123!'],401,'invalid_credentials');$customer->ok('login',['email'=>'customer@example.test','password'=>'A different password 456!']);
    $customer->ok('change_password',['current_password'=>'A different password 456!','password'=>'A secure password 123!']);
    $inj=$admin->ok('create_venue',['name'=>"Quote '); DROP TABLE users; --",'city'=>'Phoenix','timezone'=>'UTC']);same($admin->ok('venue',['venue_id'=>$inj['venue_id']],'GET')['venue']['name'],"Quote '); DROP TABLE users; --",'prepared statements preserve quoted text');
    $admin->fail('create_venue',['name'=>'Invalid zone','city'=>'Phoenix','timezone'=>'Invented/Timezone'],400,'invalid_timezone');
    $admin->fail('venue',['venue_id'=>['injected']],400,'invalid_reference','GET');
    $admin->fail('admin_user',['user_id'=>$customerId,'roles'=>[['admin'],'customer'],'active'=>true,'current_password'=>'A secure password 123!'],400,'invalid_role');
    $admin->fail('admin_user',['user_id'=>$customerId,'roles'=>['customer','admin'],'active'=>true,'current_password'=>'bad'],403,'reauthentication_required');
    $admin->ok('admin_user',['user_id'=>$customerId,'roles'=>['customer','admin'],'active'=>true,'current_password'=>'A secure password 123!']);
    $customer=login($svc,'customer@example.test','customer-admin');$customer->ok('admin_users',[],'GET');
    same(count($customer->ok('admin_users',['q'=>'customer@example.test'],'GET')['users']),1,'admin account search filters by email');same(count($customer->ok('admin_users',['q'=>'%'],'GET')['users']),0,'admin search escapes wildcard input');
    $newUser=registerUser($svc,'suspend@example.test');$suspendId=$newUser->id();$admin->ok('admin_user',['user_id'=>$suspendId,'roles'=>['customer'],'active'=>false,'current_password'=>'A secure password 123!']);same($newUser->ok('session',[],'GET')['session']['user'],null,'suspension takes effect on existing session');$newUser->fail('login',['email'=>'suspend@example.test','password'=>'A secure password 123!'],401,'invalid_credentials');
    check(count($admin->ok('admin_audit',[],'GET')['audit'])>10,'security changes audited without passwords or bearer tokens');
    $throttle=new Browser($svc,'throttle');for($n=0;$n<10;$n++)$throttle->fail('login',['email'=>'missing-rate@example.test','password'=>'wrong'],401,'invalid_credentials');$throttle->fail('login',['email'=>'missing-rate@example.test','password'=>'wrong'],429,'rate_limited');
    $admin->ok('logout');same($admin->ok('session',[],'GET')['session']['user'],null,'logout clears authenticated session');
    $bad=$config;$bad['state_dir']=$root.'/public/exposed';try{new VLAccounts($bad);throw new RuntimeException('public database accepted');}catch(VLAccountError $e){same($e->errorCode,'configuration_required','public database rejected');}
    $bad=$config;$bad['base_url']='http://public.example/pinch';try{new VLAccounts($bad);throw new RuntimeException('public HTTP accepted');}catch(VLAccountError $e){same($e->errorCode,'configuration_required','public accounts require HTTPS');}
    mkdir($root.'/public_html/addon',0700,true);$bad=$config;$bad['document_root']=$root.'/public_html/addon';$bad['state_dir']=$root.'/public_html/exposed';try{new VLAccounts($bad);throw new RuntimeException('addon-domain public parent accepted');}catch(VLAccountError $e){same($e->errorCode,'configuration_required','addon-domain storage stays above public_html');}
    echo json_encode(['status'=>'passed','checks'=>count($checks),'sections'=>['owner bootstrap','registration and verification','password and session security','CSRF and origins','admin role boundaries','venue isolation','owner continuity','invitation lifecycle','trainer connections','recovery and revocation','input and private storage','rate limiting','private training history','training summary persistence','movement progress','portable training routines','training program revision and assignment','opt-in motion examples and results','per-exercise and contributor archive','curated teaching memory','paired draft comparison','tested publication and revision selection']],JSON_PRETTY_PRINT)."\n";
}finally{
    $it=new RecursiveIteratorIterator(new RecursiveDirectoryIterator($root,FilesystemIterator::SKIP_DOTS),RecursiveIteratorIterator::CHILD_FIRST);foreach($it as $p){if($p->isDir())rmdir($p->getPathname());else unlink($p->getPathname());}rmdir($root);
}
