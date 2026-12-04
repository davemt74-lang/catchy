<?php
declare(strict_types=1);

require_once __DIR__.'/training-history.php';
require_once __DIR__.'/training-programs.php';

/* Vision Lab accounts. PHP 8.1+, PDO SQLite; private state never lives in the web root. */
final class VLAccountError extends RuntimeException {
    public function __construct(public string $errorCode, string $message, public int $httpStatus = 400) { parent::__construct($message); }
}
function vl_fail(string $code, string $message, int $status = 400): never { throw new VLAccountError($code, $message, $status); }
function vl_id(): string { return bin2hex(random_bytes(16)); }
function vl_token(): string { return bin2hex(random_bytes(32)); }
function vl_text(mixed $value, int $max, string $label): string {
    if (!is_string($value) || !preg_match('//u', $value) || preg_match('/[\x00-\x1f\x7f]/u', $value)) vl_fail('invalid_input', "Enter a valid $label.");
    $value = trim($value);
    if ($value === '' || preg_match_all('/./us', $value) > $max) vl_fail('invalid_input', "Enter a $label of 1–$max characters.");
    return $value;
}
function vl_email(mixed $value): string {
    if (!is_string($value) || strlen($value) > 254 || !filter_var(trim($value), FILTER_VALIDATE_EMAIL)) vl_fail('invalid_email', 'Enter a valid email address.');
    return strtolower(trim($value));
}
function vl_password(mixed $value): string {
    if (!is_string($value) || strlen($value) < 12 || strlen($value) > 72 || str_contains($value, "\0")) vl_fail('invalid_password', 'Use a password of 12–72 bytes.');
    return $value;
}
function vl_reference(mixed $value): string {
    if(!is_string($value)||!preg_match('/^[a-f0-9]{32}$/D',$value))vl_fail('invalid_reference','Choose a valid account or venue.');
    return $value;
}
function vl_hash_password(string $password): string {
    return defined('PASSWORD_ARGON2ID')
        ? password_hash($password,PASSWORD_ARGON2ID,['memory_cost'=>65536,'time_cost'=>4,'threads'=>1])
        : password_hash($password,PASSWORD_BCRYPT,['cost'=>12]);
}
function vl_dummy_password_hash(): string {
    // Valid, deliberately unusable hashes with the same work factors as real accounts.
    return defined('PASSWORD_ARGON2ID')
        ? '$argon2id$v=19$m=65536,t=4,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'
        : '$2y$12$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2uheWG/igi';
}
function vl_is_within(string $path, string $parent): bool {
    return $path === $parent || str_starts_with($path, rtrim($parent, DIRECTORY_SEPARATOR) . DIRECTORY_SEPARATOR);
}
function vl_public_boundary(string $root): string {
    $boundary=$root;
    for($path=$root;dirname($path)!==$path;$path=dirname($path))if(in_array(basename($path),['public_html','htdocs','httpdocs','www'],true))$boundary=$path;
    return $boundary;
}
function vl_private_parent(string $root): string { return dirname(vl_public_boundary($root)); }
function vl_load_config(array $server): array {
    $public = realpath($server['DOCUMENT_ROOT'] ?? '');
    if (!$public) vl_fail('configuration_required', 'Account setup is required.', 503);
    $path = getenv('VISION_LAB_ACCOUNTS_CONFIG') ?: vl_private_parent($public) . '/vision-lab-accounts.php';
    $resolved = realpath($path);
    if (!$resolved || vl_is_within($resolved, vl_public_boundary($public))) vl_fail('configuration_required', 'Account setup is required.', 503);
    $config = require $resolved;
    if (!is_array($config)) vl_fail('configuration_required', 'Account configuration could not be loaded.', 503);
    $config['document_root'] = $public;
    return $config;
}

final class VLAccounts {
    public PDO $db;
    public array $config;
    private $mailer;
    private $clock;
    private ?array $session = null;
    private ?array $actor = null;
    private ?string $cookie = null;
    private string $ip = '';
    private array $mailQueue = [];
    private bool $inTransaction = false;
    public function __construct(array $config, ?callable $mailer = null, ?callable $clock = null) {
        $this->config = array_merge(['mail_from'=>'', 'mail_enabled'=>true, 'idle_seconds'=>1800, 'session_seconds'=>43200, 'setup_key'=>''], $config);
        $this->clock = $clock ?? fn() => time();
        $url = parse_url($this->config['base_url'] ?? '');
        $local = in_array(strtolower($url['host'] ?? ''), ['127.0.0.1','localhost','[::1]'], true);
        if (!$url || empty($url['host']) || isset($url['query']) || isset($url['fragment']) || isset($url['user']) || !in_array($url['scheme'] ?? '', ['https','http'], true) || ($url['scheme'] !== 'https' && !$local)) vl_fail('configuration_required', 'Configure the HTTPS account URL.', 503);
        $basePath = $url['path'] ?? '';
        if (!preg_match('~^/[A-Za-z0-9_./-]*$~', $basePath ?: '/') || str_contains($basePath, '..')) vl_fail('configuration_required', 'Configure a valid account URL path.', 503);
        $this->config['base_url'] = rtrim($this->config['base_url'], '/');
        $this->config['origin'] = $url['scheme'].'://'.$url['host'].(isset($url['port'])?':'.$url['port']:'');
        $this->config['cookie_path'] = rtrim($basePath, '/') . '/';
        $this->config['cookie_name'] = 'vl_account_' . substr(hash('sha256', $this->config['base_url']), 0, 12);
        $this->config['secure'] = $url['scheme'] === 'https';
        $public = realpath($this->config['document_root'] ?? '');
        $state = $this->config['state_dir'] ?? '';
        if (!$public || !is_string($state) || !str_starts_with($state, '/') || str_contains($state, "\0")) vl_fail('configuration_required', 'Configure private account storage.', 503);
        if (!is_dir($state) && !mkdir($state, 0700, true) && !is_dir($state)) vl_fail('storage_unavailable', 'Account storage is unavailable.', 503);
        $state = realpath($state);
        if (!$state || vl_is_within($state, vl_public_boundary($public)) || !is_writable($state)) vl_fail('configuration_required', 'Account storage must be outside the public website folder.', 503);
        if (!in_array('sqlite', PDO::getAvailableDrivers(), true)) vl_fail('storage_unavailable', 'Enable PDO SQLite for accounts.', 503);
        if (is_link($state.'/accounts.sqlite')) vl_fail('configuration_required', 'Account storage cannot be a symbolic link.', 503);
        $this->config['state_dir'] = $state;
        $this->db = new PDO('sqlite:'.$state.'/accounts.sqlite', null, null, [PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC]);
        chmod($state.'/accounts.sqlite', 0600);
        $this->db->exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA journal_mode=DELETE;');
        $this->schema();
        $this->mailer = $mailer ?? function(string $email, string $subject, string $body): bool {
            $from = $this->config['mail_from'];
            if (!$this->config['mail_enabled'] || !is_string($from) || !filter_var($from, FILTER_VALIDATE_EMAIL) || preg_match('/[\r\n]/', $from)) return false;
            return mail($email, $subject, $body, ['From'=>$from, 'Content-Type'=>'text/plain; charset=UTF-8']);
        };
    }
    private function now(): int { return ($this->clock)(); }
    private function schema(): void {
        $this->db->exec(<<<'SQL'
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,name TEXT NOT NULL,password_hash TEXT NOT NULL,verified_at INTEGER,active INTEGER NOT NULL DEFAULT 1,auth_version INTEGER NOT NULL DEFAULT 1,created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS roles(user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,role TEXT NOT NULL CHECK(role IN ('customer','trainer','admin')),PRIMARY KEY(user_id,role));
CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY,user_id TEXT REFERENCES users(id) ON DELETE CASCADE,csrf TEXT NOT NULL,auth_version INTEGER,created_at INTEGER NOT NULL,last_seen INTEGER NOT NULL,expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS venues(id TEXT PRIMARY KEY,name TEXT NOT NULL,city TEXT NOT NULL,timezone TEXT NOT NULL,created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS memberships(venue_id TEXT NOT NULL REFERENCES venues(id) ON DELETE CASCADE,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,role TEXT NOT NULL CHECK(role IN ('owner','manager','trainer','member')),created_at INTEGER NOT NULL,PRIMARY KEY(venue_id,user_id));
CREATE UNIQUE INDEX IF NOT EXISTS one_venue_owner ON memberships(venue_id) WHERE role='owner';
CREATE TABLE IF NOT EXISTS invitations(id TEXT PRIMARY KEY,token_hash TEXT UNIQUE NOT NULL,kind TEXT NOT NULL CHECK(kind IN ('venue','trainer')),venue_id TEXT REFERENCES venues(id) ON DELETE CASCADE,creator_id TEXT NOT NULL REFERENCES users(id),email TEXT NOT NULL,role TEXT,expires_at INTEGER NOT NULL,used_at INTEGER,revoked_at INTEGER,created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS connections(trainer_id TEXT NOT NULL REFERENCES users(id),customer_id TEXT NOT NULL REFERENCES users(id),created_at INTEGER NOT NULL,PRIMARY KEY(trainer_id,customer_id));
CREATE TABLE IF NOT EXISTS action_tokens(token_hash TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,kind TEXT NOT NULL,auth_version INTEGER NOT NULL,expires_at INTEGER NOT NULL,used_at INTEGER);
CREATE TABLE IF NOT EXISTS rate_limits(bucket TEXT PRIMARY KEY,count INTEGER NOT NULL,expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY AUTOINCREMENT,actor_id TEXT,action TEXT NOT NULL,target_id TEXT,created_at INTEGER NOT NULL);
SQL);
        VLTrainingHistory::migrate($this->db);
        VLTrainingPrograms::migrate($this->db);
    }
    private function query(string $sql, array $params = []): PDOStatement { $s=$this->db->prepare($sql);$s->execute($params);return $s; }
    private function row(string $sql, array $params = []): ?array { $r=$this->query($sql,$params)->fetch();return $r===false?null:$r; }
    private function roles(string $id): array { return $this->query('SELECT role FROM roles WHERE user_id=? ORDER BY role',[$id])->fetchAll(PDO::FETCH_COLUMN); }
    private function user(array $row): array { return ['id'=>$row['id'],'name'=>$row['name'],'email'=>$row['email'],'verified'=>(bool)$row['verified_at'],'active'=>(bool)$row['active'],'roles'=>$this->roles($row['id']),'created_at'=>(int)$row['created_at']]; }
    private function audit(string $action, ?string $target = null): void {
        $this->query('INSERT INTO audit(actor_id,action,target_id,created_at) VALUES(?,?,?,?)',[$this->actor['id']??null,$action,$target,$this->now()]);
        $this->db->exec('DELETE FROM audit WHERE id NOT IN (SELECT id FROM audit ORDER BY id DESC LIMIT 10000)');
    }
    private function limited(string $kind, string $key, int $max, int $seconds): void {
        $bucket=hash('sha256',$kind.':'.$key);$now=$this->now();
        $this->query('INSERT INTO rate_limits(bucket,count,expires_at) VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET count=CASE WHEN expires_at<=? THEN 1 ELSE count+1 END,expires_at=CASE WHEN expires_at<=? THEN ? ELSE expires_at END',[$bucket,$now+$seconds,$now,$now,$now+$seconds]);
        if ((int)$this->row('SELECT count FROM rate_limits WHERE bucket=?',[$bucket])['count']>$max) {
            // Keep the failed attempt counted; do not roll this transaction back.
            $this->db->exec('COMMIT');$this->inTransaction=false;
            vl_fail('rate_limited','Too many attempts. Please try again later.',429);
        }
    }
    private function requireActor(bool $verified = false): array {
        if (!$this->actor) vl_fail('sign_in_required','Sign in to continue.',401);
        if ($verified && !$this->actor['verified_at']) vl_fail('verification_required','Verify your email before connecting with other people.',403);
        return $this->actor;
    }
    private function requireAdmin(): array { $a=$this->requireActor(true);if(!in_array('admin',$this->roles($a['id']),true))vl_fail('forbidden','Administrator access is required.',403);return $a; }
    private function passwordCheck(array $input): void {
        $a=$this->requireActor();$p=$input['current_password']??'';
        if (!is_string($p)||strlen($p)>72||!password_verify($p,$a['password_hash'])) vl_fail('reauthentication_required','Enter your current password.',403);
    }
    private function membership(string $venue, bool $manage = false): array {
        $a=$this->requireActor(true);
        $m=$this->row('SELECT m.*,v.name,v.city,v.timezone FROM memberships m JOIN venues v ON v.id=m.venue_id WHERE m.venue_id=? AND m.user_id=?',[$venue,$a['id']]);
        if (!$m || ($manage&&!in_array($m['role'],['owner','manager'],true))) vl_fail('forbidden','This venue workspace is unavailable to your account.',403);
        return $m;
    }
    private function rotate(?array $user): void {
        if($this->session)$this->query('DELETE FROM sessions WHERE token_hash=?',[$this->session['token_hash']]);
        $this->cookie=vl_token();$now=$this->now();
        $this->session=['token_hash'=>hash('sha256',$this->cookie),'user_id'=>$user['id']??null,'csrf'=>vl_token(),'auth_version'=>$user['auth_version']??null,'created_at'=>$now,'last_seen'=>$now,'expires_at'=>$now+(int)$this->config['session_seconds']];
        $s=$this->session;$this->query('INSERT INTO sessions(token_hash,user_id,csrf,auth_version,created_at,last_seen,expires_at) VALUES(?,?,?,?,?,?,?)',array_values($s));$this->actor=$user;
    }
    private function startSession(?string $token): void {
        $this->session=null;$this->actor=null;$this->cookie=null;
        if(is_string($token)&&preg_match('/^[a-f0-9]{64}$/D',$token))$this->session=$this->row('SELECT * FROM sessions WHERE token_hash=?',[hash('sha256',$token)]);
        if($this->session){
            $s=$this->session;$a=$s['user_id']?$this->row('SELECT * FROM users WHERE id=?',[$s['user_id']]):null;
            if((int)$s['expires_at']<=$this->now()||(int)$s['last_seen']+$this->config['idle_seconds']<=$this->now()||($s['user_id']&&(!$a||!$a['active']||(int)$s['auth_version']!==(int)$a['auth_version'])))$this->rotate(null);
            else {$this->actor=$a;$this->query('UPDATE sessions SET last_seen=? WHERE token_hash=?',[$this->now(),$s['token_hash']]);}
        }else $this->rotate(null);
    }
    private function sessionData(): array {
        return ['configured'=>true,'needs_setup'=>!$this->row("SELECT user_id FROM roles WHERE role='admin' LIMIT 1"),'user'=>$this->actor?$this->user($this->actor):null,'csrf'=>$this->session['csrf'],'expires_at'=>(int)$this->session['expires_at']];
    }
    private function newUser(array $input, bool $admin = false): array {
        $name=vl_text($input['name']??null,80,'name');$email=vl_email($input['email']??null);$password=vl_password($input['password']??null);
        if($this->row('SELECT id FROM users WHERE email=?',[$email]))vl_fail('registration_failed','This account could not be created. Try signing in or recovering your password.',409);
        $id=vl_id();$this->query('INSERT INTO users(id,email,name,password_hash,verified_at,created_at) VALUES(?,?,?,?,?,?)',[$id,$email,$name,vl_hash_password($password),$admin?$this->now():null,$this->now()]);
        $this->query("INSERT INTO roles(user_id,role) VALUES(?,'customer')",[$id]);
        if(($input['trainer']??false)===true)$this->query("INSERT INTO roles(user_id,role) VALUES(?,'trainer')",[$id]);
        if($admin)$this->query("INSERT INTO roles(user_id,role) VALUES(?,'admin')",[$id]);
        return $this->row('SELECT * FROM users WHERE id=?',[$id]);
    }
    private function actionToken(array $user, string $kind, int $seconds): string {
        $token=vl_token();$this->query('DELETE FROM action_tokens WHERE user_id=? AND kind=?',[$user['id'],$kind]);
        $this->query('INSERT INTO action_tokens(token_hash,user_id,kind,auth_version,expires_at) VALUES(?,?,?,?,?)',[hash('sha256',$token),$user['id'],$kind,$user['auth_version'],$this->now()+$seconds]);return $token;
    }
    private function consumeToken(mixed $token, string $kind): array {
        if(!is_string($token)||!preg_match('/^[a-f0-9]{64}$/D',$token))vl_fail('invalid_link','This link is invalid or has expired.',400);
        $t=$this->row('SELECT t.*,u.active,u.auth_version AS current_version FROM action_tokens t JOIN users u ON u.id=t.user_id WHERE t.token_hash=? AND t.kind=?',[hash('sha256',$token),$kind]);
        if(!$t||$t['used_at']||!$t['active']||(int)$t['expires_at']<=$this->now()||(int)$t['auth_version']!==(int)$t['current_version'])vl_fail('invalid_link','This link is invalid or has expired.',400);
        $this->query('UPDATE action_tokens SET used_at=? WHERE token_hash=?',[$this->now(),$t['token_hash']]);return $t;
    }
    private function queueMail(string $email, string $kind, string $token): void {
        $label=$kind==='verify'?'Verify your Vision Lab email':'Reset your Vision Lab password';
        $url=$this->config['base_url'].'/accounts-v1.30.0.html#'.$kind.'='.$token;
        $this->mailQueue[]=[$email,$label,$label."\n\n".$url."\n\nThis single-use link expires ".($kind==='verify'?'in 24 hours.':'in 30 minutes.')."\nIf you did not request this, you can ignore this email."];
    }
    private function clean(): void {
        $now=$this->now();$this->query('DELETE FROM sessions WHERE expires_at<=? OR last_seen<=?',[$now,$now-(int)$this->config['idle_seconds']]);
        $this->query('DELETE FROM action_tokens WHERE expires_at<=?',[$now]);$this->query('DELETE FROM rate_limits WHERE expires_at<=?',[$now]);
        $this->query('DELETE FROM invitations WHERE expires_at<?',[$now-2592000]);
    }
    public function handle(string $method, string $action, array $input=[], ?string $token=null, string $csrf='', string $origin='', string $ip=''): array {
        $this->ip=$ip;$this->mailQueue=[];$this->db->exec('BEGIN IMMEDIATE');$this->inTransaction=true;
        try {
            $this->limited('request',$ip,2000,600);$this->clean();$this->startSession($token);
            $reads=array_merge(['session','dashboard','venue','admin_users','admin_audit','training_history','training_progress'],VLTrainingPrograms::READS);
            if(in_array($action,$reads,true)) { if($method!=='GET')vl_fail('method_not_allowed','Use GET for this request.',405); }
            else {
                if($method!=='POST')vl_fail('method_not_allowed','Use POST for this request.',405);
                if($origin!==''&&$origin!==$this->config['origin'])vl_fail('forbidden_origin','Use the same website for this request.',403);
                if($csrf===''||!hash_equals($this->session['csrf'],$csrf))vl_fail('invalid_csrf','Refresh the page and try again.',403);
                $this->limited('write',$ip,150,600);
            }
            $result=$this->dispatch($action,$input);
            $result['session']=$this->sessionData();
            $this->db->exec('COMMIT');$this->inTransaction=false;
            $delivered=true;foreach($this->mailQueue as $mail){try{$ok=($this->mailer)(...$mail);}catch(Throwable){$ok=false;}$delivered=$delivered&&$ok;if(!$ok)error_log('Vision Lab account email delivery failed.');}
            if($this->mailQueue&&$action!=='forgot_password')$result['email_sent']=$delivered;
            return ['status'=>200,'body'=>['ok'=>true]+$result,'cookie'=>$this->cookie];
        } catch(Throwable $error) {
            if($this->inTransaction){
                // Persist rate counters even on rejected operations, while rolling back all account mutations.
                $rates=$this->query('SELECT * FROM rate_limits')->fetchAll();$this->db->exec('ROLLBACK');$this->inTransaction=false;
                $this->db->exec('BEGIN IMMEDIATE');foreach($rates as $rate)$this->query('INSERT INTO rate_limits(bucket,count,expires_at) VALUES(?,?,?) ON CONFLICT(bucket) DO UPDATE SET count=MAX(count,excluded.count),expires_at=MAX(expires_at,excluded.expires_at)',array_values($rate));$this->db->exec('COMMIT');
            }
            if(!$error instanceof VLAccountError)throw $error;
            return ['status'=>$error->httpStatus,'body'=>['ok'=>false,'error'=>['code'=>$error->errorCode,'message'=>$error->getMessage()]],'cookie'=>null];
        }
    }
    private function dispatch(string $action, array $in): array {
        if(in_array($action,VLTrainingPrograms::READS,true)||in_array($action,VLTrainingPrograms::WRITES,true)) {
            $actor=$this->requireActor();
            if(($in['account_id']??null)!==$actor['id'])vl_fail('account_changed','Reload the workspace with your current account.',409);
            return (new VLTrainingPrograms($this->db,$actor,$this->now()))->handle($action,$in);
        }
        switch($action){
        case 'session': return [];
        case 'save_training_session':
        case 'training_history':
        case 'training_progress':
            $account=$this->requireActor();
            if(($in['account_id']??null)!==$account['id'])vl_fail('account_changed','Reload the workspace with your current account.',409);
            $history=new VLTrainingHistory($this->db,$account['id']);
            return match($action){
                'save_training_session'=>$history->save($in['summary']??null),
                'training_history'=>$history->history($in['kind']??null,$in['before']??null),
                'training_progress'=>$history->progress($in['kind']??null,$in['offset']??'0'),
            };
        case 'bootstrap':
            $this->limited('bootstrap',$this->ip,5,3600);
            $key=$this->config['setup_key'];
            if(strlen($key)<24||!is_string($in['setup_key']??null)||!hash_equals($key,$in['setup_key'])||$this->row("SELECT user_id FROM roles WHERE role='admin' LIMIT 1"))vl_fail('setup_unavailable','Account setup is unavailable or the setup code is incorrect.',403);
            $a=$this->newUser($in,true);$this->rotate($a);$this->audit('admin.bootstrap',$a['id']);return [];
        case 'register':
            $this->limited('register',$this->ip,10,3600);
            if(!$this->row("SELECT user_id FROM roles WHERE role='admin' LIMIT 1"))vl_fail('setup_required','The site owner needs to finish account setup.',409);
            if(isset($in['roles'])||isset($in['role']))vl_fail('invalid_role','Choose customer or trainer when registering.');
            $a=$this->newUser($in);$this->rotate($a);$this->queueMail($a['email'],'verify',$this->actionToken($a,'verify',86400));$this->audit('account.register',$a['id']);return [];
        case 'login':
            $this->limited('login.ip',$this->ip,30,900);$email=vl_email($in['email']??null);$this->limited('login.email',$email,10,900);
            $a=$this->row('SELECT * FROM users WHERE email=?',[$email]);$pass=$in['password']??'';
            $hash=$a['password_hash']??vl_dummy_password_hash();
            $valid=is_string($pass)&&strlen($pass)<=72&&password_verify($pass,$hash);
            if(!$a||!$a['active']||!$valid)vl_fail('invalid_credentials','Email or password is incorrect.',401);
            $this->query('DELETE FROM rate_limits WHERE bucket=?',[hash('sha256','login.email:'.$email)]);
            $this->rotate($a);$this->audit('account.login',$a['id']);return [];
        case 'logout': $this->audit('account.logout',$this->actor['id']??null);$this->rotate(null);return [];
        case 'profile':
            $a=$this->requireActor();$name=vl_text($in['name']??null,80,'name');
            if(!is_bool($in['trainer']??null))vl_fail('invalid_role','Choose whether to enable trainer tools.');
            $this->query('UPDATE users SET name=? WHERE id=?',[$name,$a['id']]);
            if($in['trainer'])$this->query("INSERT OR IGNORE INTO roles(user_id,role) VALUES(?,'trainer')",[$a['id']]);
            else{$this->query("DELETE FROM roles WHERE user_id=? AND role='trainer'",[$a['id']]);$this->query("UPDATE invitations SET revoked_at=? WHERE creator_id=? AND kind='trainer' AND used_at IS NULL",[$this->now(),$a['id']]);$this->query('DELETE FROM connections WHERE trainer_id=?',[$a['id']]);}
            $this->actor=$this->row('SELECT * FROM users WHERE id=?',[$a['id']]);$this->audit('account.profile',$a['id']);return [];
        case 'change_password':
            $a=$this->requireActor();$this->limited('password',$a['id'],8,900);$this->passwordCheck($in);$p=vl_password($in['password']??null);
            $this->query('UPDATE users SET password_hash=?,auth_version=auth_version+1 WHERE id=?',[vl_hash_password($p),$a['id']]);$a=$this->row('SELECT * FROM users WHERE id=?',[$a['id']]);$this->query('DELETE FROM sessions WHERE user_id=?',[$a['id']]);$this->rotate($a);$this->audit('account.password',$a['id']);return [];
        case 'resend_verification':
            $a=$this->requireActor();$this->limited('verify',$a['id'],3,3600);if($a['verified_at'])return [];
            $this->queueMail($a['email'],'verify',$this->actionToken($a,'verify',86400));return [];
        case 'verify':
            $this->limited('token',$this->ip,30,900);$t=$this->consumeToken($in['token']??null,'verify');
            $this->query('UPDATE users SET verified_at=? WHERE id=?',[$this->now(),$t['user_id']]);
            if(($this->actor['id']??null)===$t['user_id'])$this->actor=$this->row('SELECT * FROM users WHERE id=?',[$t['user_id']]);$this->audit('account.verify',$t['user_id']);return ['message'=>'Email verified.'];
        case 'forgot_password':
            $this->limited('reset.ip',$this->ip,15,3600);$email=vl_email($in['email']??null);$this->limited('reset.email',$email,3,3600);$a=$this->row('SELECT * FROM users WHERE email=? AND active=1',[$email]);
            if($a)$this->queueMail($email,'reset',$this->actionToken($a,'reset',1800));return ['message'=>'If that account is available, a password reset email has been requested.'];
        case 'reset':
            $this->limited('token',$this->ip,30,900);$p=vl_password($in['password']??null);$t=$this->consumeToken($in['token']??null,'reset');
            $this->query('UPDATE users SET password_hash=?,auth_version=auth_version+1 WHERE id=?',[vl_hash_password($p),$t['user_id']]);$this->query('DELETE FROM sessions WHERE user_id=?',[$t['user_id']]);$this->actor=null;$this->rotate(null);$this->audit('account.reset',$t['user_id']);return ['message'=>'Password updated. Sign in with your new password.'];
        case 'dashboard':
            $a=$this->requireActor();
            $venues=$this->query('SELECT v.*,m.role FROM venues v JOIN memberships m ON m.venue_id=v.id WHERE m.user_id=? ORDER BY v.name,v.id',[$a['id']])->fetchAll();
            $connections=$this->query('SELECT c.trainer_id,c.customer_id,c.created_at,t.name AS trainer_name,u.name AS customer_name FROM connections c JOIN users t ON t.id=c.trainer_id JOIN users u ON u.id=c.customer_id JOIN roles r ON r.user_id=t.id AND r.role=\'trainer\' WHERE (c.trainer_id=? OR c.customer_id=?) AND t.active=1 AND u.active=1 ORDER BY c.created_at DESC',[$a['id'],$a['id']])->fetchAll();
            $invitations=$this->query("SELECT id,email,expires_at FROM invitations WHERE kind='trainer' AND creator_id=? AND used_at IS NULL AND revoked_at IS NULL AND expires_at>? ORDER BY created_at DESC LIMIT 100",[$a['id'],$this->now()])->fetchAll();
            return ['venues'=>$venues,'connections'=>$connections,'invitations'=>$invitations];
        case 'create_venue':
            $a=$this->requireActor(true);$this->limited('venue.create',$a['id'],10,86400);$name=vl_text($in['name']??null,100,'venue name');$city=vl_text($in['city']??null,100,'city');$zone=vl_text($in['timezone']??'UTC',100,'time zone');
            if(!in_array($zone,DateTimeZone::listIdentifiers(),true))vl_fail('invalid_timezone','Choose a valid time zone.');
            $id=vl_id();$this->query('INSERT INTO venues(id,name,city,timezone,created_at) VALUES(?,?,?,?,?)',[$id,$name,$city,$zone,$this->now()]);$this->query("INSERT INTO memberships(venue_id,user_id,role,created_at) VALUES(?,?,'owner',?)",[$id,$a['id'],$this->now()]);$this->audit('venue.create',$id);return ['venue_id'=>$id];
        case 'venue':
            $venue=vl_reference($in['venue_id']??null);$m=$this->membership($venue);$manage=in_array($m['role'],['owner','manager'],true);
            $cols=$manage?'u.id,u.name,u.email,u.active,m.role':'u.id,u.name,u.active,m.role';
            $members=$this->query("SELECT $cols FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.venue_id=? ORDER BY m.created_at,u.id",[$venue])->fetchAll();
            $invites=$manage?$this->query('SELECT id,email,role,expires_at,used_at,revoked_at FROM invitations WHERE venue_id=? AND kind=\'venue\' ORDER BY created_at DESC LIMIT 100',[$venue])->fetchAll():[];
            return ['venue'=>['id'=>$venue,'name'=>$m['name'],'city'=>$m['city'],'timezone'=>$m['timezone'],'role'=>$m['role']],'members'=>$members,'invitations'=>$invites];
        case 'update_venue':
            $venue=vl_reference($in['venue_id']??null);$this->membership($venue,true);$name=vl_text($in['name']??null,100,'venue name');$city=vl_text($in['city']??null,100,'city');$zone=vl_text($in['timezone']??null,100,'time zone');if(!in_array($zone,DateTimeZone::listIdentifiers(),true))vl_fail('invalid_timezone','Choose a valid time zone.');
            $this->query('UPDATE venues SET name=?,city=?,timezone=? WHERE id=?',[$name,$city,$zone,$venue]);$this->audit('venue.update',$venue);return [];
        case 'invite_venue':
        case 'invite_customer':
            $a=$this->requireActor(true);$this->limited('invite',$a['id'],30,3600);$email=vl_email($in['email']??null);if($email===$a['email'])vl_fail('invalid_invite','Choose another person to invite.');
            $venue=null;$role=null;$kind='trainer';
            if($action==='invite_venue'){$venue=vl_reference($in['venue_id']??null);$m=$this->membership($venue,true);$kind='venue';$role=$in['role']??'member';if(!in_array($role,['manager','trainer','member'],true)||($role==='manager'&&$m['role']!=='owner'))vl_fail('forbidden','This role cannot be assigned by your account.',403);}
            elseif(!in_array('trainer',$this->roles($a['id']),true))vl_fail('forbidden','Enable trainer tools to invite a customer.',403);
            $id=vl_id();$t=vl_token();$this->query('UPDATE invitations SET revoked_at=? WHERE kind=? AND creator_id=? AND email=? AND COALESCE(venue_id,\'\')=COALESCE(?,\'\') AND used_at IS NULL AND revoked_at IS NULL',[$this->now(),$kind,$a['id'],$email,$venue]);
            $this->query('INSERT INTO invitations(id,token_hash,kind,venue_id,creator_id,email,role,expires_at,created_at) VALUES(?,?,?,?,?,?,?,?,?)',[$id,hash('sha256',$t),$kind,$venue,$a['id'],$email,$role,$this->now()+604800,$this->now()]);$this->audit('invitation.create',$id);
            return ['invitation'=>['id'=>$id,'email'=>$email,'role'=>$role,'kind'=>$kind,'expires_at'=>$this->now()+604800,'url'=>$this->config['base_url'].'/accounts-v1.30.0.html#invite='.$t]];
        case 'invitation_preview':
        case 'accept_invitation':
            $this->limited('invite.token',$this->ip,30,900);$t=$in['token']??'';if(!is_string($t)||!preg_match('/^[a-f0-9]{64}$/D',$t))vl_fail('invalid_invite','This invitation is invalid or has expired.');
            $i=$this->row('SELECT i.*,u.active AS creator_active FROM invitations i JOIN users u ON u.id=i.creator_id WHERE i.token_hash=?',[hash('sha256',$t)]);
            if(!$i||$i['used_at']||$i['revoked_at']||(int)$i['expires_at']<=$this->now()||!$i['creator_active'])vl_fail('invalid_invite','This invitation is invalid or has expired.');
            $venue=$i['venue_id']?$this->row('SELECT * FROM venues WHERE id=?',[$i['venue_id']]):null;
            if($i['kind']==='venue'){$creator=$this->row('SELECT role FROM memberships WHERE venue_id=? AND user_id=?',[$i['venue_id'],$i['creator_id']]);if(!$creator||!in_array($creator['role'],['owner','manager'],true)||($i['role']==='manager'&&$creator['role']!=='owner'))vl_fail('invalid_invite','This invitation is no longer available.');}
            elseif(!in_array('trainer',$this->roles($i['creator_id']),true))vl_fail('invalid_invite','This invitation is no longer available.');
            if($action==='invitation_preview')return ['invitation'=>['kind'=>$i['kind'],'venue_name'=>$venue['name']??null,'role'=>$i['role'],'email_hint'=>substr($i['email'],0,1).'***@'.explode('@',$i['email'])[1],'expires_at'=>(int)$i['expires_at']]];
            $a=$this->requireActor(true);if($a['email']!==$i['email'])vl_fail('wrong_account','Sign in with the email address this invitation was sent to.',403);
            if($i['kind']==='venue'){
                if($this->row('SELECT user_id FROM memberships WHERE venue_id=? AND user_id=?',[$i['venue_id'],$a['id']]))vl_fail('already_member','You already belong to this venue. Ask its owner to change your role.',409);
                $this->query('INSERT INTO memberships(venue_id,user_id,role,created_at) VALUES(?,?,?,?)',[$i['venue_id'],$a['id'],$i['role'],$this->now()]);
            }else{$this->query('INSERT OR IGNORE INTO connections(trainer_id,customer_id,created_at) VALUES(?,?,?)',[$i['creator_id'],$a['id'],$this->now()]);}
            $this->query('UPDATE invitations SET used_at=? WHERE id=?',[$this->now(),$i['id']]);$this->audit('invitation.accept',$i['id']);return [];
        case 'revoke_invitation':
            $a=$this->requireActor(true);$i=$this->row('SELECT * FROM invitations WHERE id=?',[vl_reference($in['invitation_id']??null)]);if(!$i)vl_fail('not_found','Invitation unavailable.',404);
            if($i['kind']==='venue'){$m=$this->membership($i['venue_id'],true);if($i['role']==='manager'&&$m['role']!=='owner')vl_fail('forbidden','Only the owner can revoke this invitation.',403);}
            elseif($i['creator_id']!==$a['id'])vl_fail('forbidden','Invitation unavailable.',403);
            $this->query('UPDATE invitations SET revoked_at=? WHERE id=? AND used_at IS NULL',[$this->now(),$i['id']]);$this->audit('invitation.revoke',$i['id']);return [];
        case 'member_role':
        case 'remove_member':
        case 'leave_venue':
        case 'transfer_venue':
            $a=$this->requireActor(true);$venue=vl_reference($in['venue_id']??null);$m=$this->membership($venue,$action!=='leave_venue');$uid=$action==='leave_venue'?$a['id']:vl_reference($in['user_id']??null);$target=$this->row('SELECT m.*,u.active FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.venue_id=? AND m.user_id=?',[$venue,$uid]);
            if(!$target)vl_fail('not_found','Venue member unavailable.',404);
            if($action==='transfer_venue'){
                if($m['role']!=='owner'||$uid===$a['id']||!$target['active'])vl_fail('forbidden','Choose another active member as owner.',403);$this->passwordCheck($in);
                $this->query("UPDATE memberships SET role='manager' WHERE venue_id=? AND user_id=?",[$venue,$a['id']]);$this->query("UPDATE memberships SET role='owner' WHERE venue_id=? AND user_id=?",[$venue,$uid]);$this->audit('venue.transfer',$venue);return [];
            }
            if($target['role']==='owner')vl_fail('owner_required','Transfer venue ownership before leaving or changing the owner.',409);
            if($action!=='leave_venue'&&$m['role']==='manager'&&in_array($target['role'],['manager','owner'],true))vl_fail('forbidden','Only the owner can manage this member.',403);
            if($action==='member_role'){$role=$in['role']??'';if(!in_array($role,['manager','trainer','member'],true)||($role==='manager'&&$m['role']!=='owner'))vl_fail('forbidden','This role cannot be assigned by your account.',403);$this->query('UPDATE memberships SET role=? WHERE venue_id=? AND user_id=?',[$role,$venue,$uid]);}
            else $this->query('DELETE FROM memberships WHERE venue_id=? AND user_id=?',[$venue,$uid]);
            $this->audit('venue.'.$action,$venue);return [];
        case 'disconnect':
            $a=$this->requireActor(true);$trainer=vl_reference($in['trainer_id']??null);$customer=vl_reference($in['customer_id']??null);if($a['id']!==$trainer&&$a['id']!==$customer)vl_fail('forbidden','Connection unavailable.',403);
            $this->query('DELETE FROM connections WHERE trainer_id=? AND customer_id=?',[$trainer,$customer]);$this->audit('connection.remove',$trainer);return [];
        case 'admin_users':
            $this->requireAdmin();$page=max(1,min(100000,(int)($in['page']??1)));$q=$in['q']??'';if(!is_string($q)||strlen($q)>100)vl_fail('invalid_input','Use a shorter account search.');$needle='%'.str_replace(['\\','%','_'],['\\\\','\\%','\\_'],$q).'%';
            $users=$this->query("SELECT * FROM users WHERE email LIKE ? ESCAPE '\' OR name LIKE ? ESCAPE '\' ORDER BY created_at,id LIMIT 21 OFFSET ".(($page-1)*20),[$needle,$needle])->fetchAll();$more=count($users)>20;
            return ['users'=>array_map(fn($r)=>$this->user($r),array_slice($users,0,20)),'page'=>$page,'has_more'=>$more];
        case 'admin_user':
            $a=$this->requireAdmin();$this->limited('admin',$a['id'],20,900);$this->passwordCheck($in);$uid=vl_reference($in['user_id']??null);$target=$this->row('SELECT * FROM users WHERE id=?',[$uid]);if(!$target)vl_fail('not_found','Account unavailable.',404);
            $roles=$in['roles']??null;$active=$in['active']??null;
            if(!is_array($roles)||!array_is_list($roles)||count($roles)<1||count($roles)>3||count(array_filter($roles,'is_string'))!==count($roles)||!is_bool($active)||!in_array('customer',$roles,true)||count($roles)!==count(array_unique($roles))||array_diff($roles,['customer','trainer','admin']))vl_fail('invalid_role','Choose valid account roles, including customer.');
            $wasAdmin=in_array('admin',$this->roles($uid),true);$willAdmin=in_array('admin',$roles,true)&&$active;
            if(in_array('admin',$roles,true)&&!$target['verified_at'])vl_fail('verification_required','Verify the account email before granting administrator access.',409);
            if($wasAdmin&&!$willAdmin&&(int)$this->row("SELECT COUNT(*) AS n FROM roles r JOIN users u ON u.id=r.user_id WHERE r.role='admin' AND u.active=1")['n']<=1)vl_fail('last_admin','Keep at least one active administrator.',409);
            if(!$active&&$this->row("SELECT venue_id FROM memberships WHERE user_id=? AND role='owner' LIMIT 1",[$uid]))vl_fail('venue_owner','Transfer this account’s venue ownership before suspending it.',409);
            $this->query('DELETE FROM roles WHERE user_id=?',[$uid]);foreach($roles as $role)$this->query('INSERT INTO roles(user_id,role) VALUES(?,?)',[$uid,$role]);$this->query('UPDATE users SET active=?,auth_version=auth_version+1 WHERE id=?',[$active?1:0,$uid]);$this->query('DELETE FROM sessions WHERE user_id=?',[$uid]);
            if(!in_array('trainer',$roles,true)){$this->query('DELETE FROM connections WHERE trainer_id=?',[$uid]);$this->query("UPDATE invitations SET revoked_at=? WHERE creator_id=? AND kind='trainer' AND used_at IS NULL",[$this->now(),$uid]);}
            if($uid===$a['id'])$this->rotate(null);$this->audit('admin.account',$uid);return [];
        case 'admin_audit':
            $this->requireAdmin();return ['audit'=>$this->query('SELECT id,actor_id,action,target_id,created_at FROM audit ORDER BY id DESC LIMIT 100')->fetchAll()];
        default:vl_fail('not_found','Account action unavailable.',404);
        }
    }
}
