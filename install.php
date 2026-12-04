<?php
declare(strict_types=1);
require_once __DIR__.'/api/accounts-core.php';
header('Cache-Control: no-store');header('Referrer-Policy: no-referrer');header('X-Content-Type-Options: nosniff');
header("Content-Security-Policy: default-src 'self'; style-src 'self' 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
function install_escape(string $v): string { return htmlspecialchars($v,ENT_QUOTES|ENT_SUBSTITUTE,'UTF-8'); }
$error='';$locked=false;$codePath='';$configured=null;$csrf='';$suggested='';
try{
    $public=realpath($_SERVER['DOCUMENT_ROOT']??'');if(!$public||!vl_is_within(__DIR__,$public))throw new RuntimeException('The installer must run from your public website folder.');
    $configPath=getenv('VISION_LAB_ACCOUNTS_CONFIG')?:vl_private_parent($public).'/vision-lab-accounts.php';
    $configParent=realpath(dirname($configPath));if(!$configParent||vl_is_within($configParent,vl_public_boundary($public)))throw new RuntimeException('Account configuration must be outside the public website folder.');
    if(is_file($configPath)){
        $configured=vl_load_config($_SERVER);$svc=new VLAccounts($configured);
        $locked=(bool)$svc->db->query("SELECT user_id FROM roles WHERE role='admin' LIMIT 1")->fetch();
    }
    if(!$locked){
        $setup=vl_private_parent($public).'/vision-lab-setup-'.substr(hash('sha256',__DIR__),0,12);
        if(!is_dir($setup)&&!mkdir($setup,0700,true)&&!is_dir($setup))throw new RuntimeException('Create a writable private folder above public_html, then retry.');
        $private=realpath($setup);if(!$private||vl_is_within($private,vl_public_boundary($public)))throw new RuntimeException('The setup folder must be outside the public website folder.');
        $lock=fopen($private.'/install.lock','c');if(!$lock||!flock($lock,LOCK_EX))throw new RuntimeException('Setup is busy. Retry in a moment.');
        chmod($private.'/install.lock',0600);$codePath=$private.'/setup-code.txt';
        if(!is_file($codePath)){
            $ownerKey=$configured['setup_key']??vl_token();
            $f=fopen($codePath,'x');if(!$f)throw new RuntimeException('Could not create the private setup code.');chmod($codePath,0600);fwrite($f,$ownerKey."\n");fclose($f);
        }
        if(is_link($codePath))throw new RuntimeException('Setup code cannot be a symbolic link.');
        $ownerKey=trim((string)file_get_contents($codePath));
        session_name('vl_install_'.substr(hash('sha256',__DIR__),0,12));session_save_path($private);
        ini_set('session.use_strict_mode','1');ini_set('session.use_only_cookies','1');
        $secure=isset($_SERVER['HTTPS'])&&$_SERVER['HTTPS']!=='off';
        $scriptPath=rtrim(str_replace('\\','/',dirname($_SERVER['SCRIPT_NAME']??'/install.php')),'/');
        session_set_cookie_params(['httponly'=>true,'secure'=>$secure,'samesite'=>'Strict','path'=>($scriptPath?:'').'/']);session_start();
        if(!isset($_SESSION['csrf']))$_SESSION['csrf']=vl_token();$csrf=$_SESSION['csrf'];
        $host=$_SERVER['HTTP_HOST']??'';
        if(preg_match('/^[A-Za-z0-9.-]+(?::[0-9]+)?$/D',$host))$suggested=($secure?'https':'http').'://'.$host.($scriptPath?:'');
        if(($_SERVER['REQUEST_METHOD']??'GET')==='POST'){
            if(!is_string($_POST['csrf']??null)||!hash_equals($csrf,$_POST['csrf']))throw new RuntimeException('Refresh the installer and try again.');
            $now=time();$attempts=$_SESSION['attempts']??[];$attempts=array_values(array_filter($attempts,fn($t)=>$t>$now-900));
            if(count($attempts)>=10)throw new RuntimeException('Too many setup attempts. Retry in 15 minutes.');$attempts[]=$now;$_SESSION['attempts']=$attempts;
            // The owner code is generated on this server, outside the public folder, never in a release ZIP.
            if(!is_string($_POST['setup_key']??null)||!hash_equals($ownerKey,trim($_POST['setup_key'])))throw new RuntimeException('Copy the setup code from the private file shown below.');
            $name=vl_text($_POST['name']??null,80,'name');$email=vl_email($_POST['email']??null);$password=vl_password($_POST['password']??null);
            if($password!==($_POST['confirm_password']??null))throw new RuntimeException('The passwords do not match.');
            $base=vl_text($_POST['base_url']??null,300,'site URL');$from=vl_email($_POST['mail_from']??$email);
            $config=$configured??['base_url'=>rtrim($base,'/'),'state_dir'=>vl_private_parent($public).'/vision-lab-accounts-state-'.substr(hash('sha256',__DIR__),0,12),'setup_key'=>$ownerKey,'mail_from'=>$from];
            $service=new VLAccounts($config+['document_root'=>$public]);
            if(!$configured){
                $f=fopen($configPath,'x');if(!$f)throw new RuntimeException('Account configuration was created by another setup. Refresh this page.');chmod($configPath,0600);fwrite($f,"<?php\nreturn ".var_export($config,true).";\n");fclose($f);
            }
            $anon=$service->handle('GET','session',[],null,'','','installer');
            $result=$service->handle('POST','bootstrap',['setup_key'=>$ownerKey,'name'=>$name,'email'=>$email,'password'=>$password],$anon['cookie'],$anon['body']['session']['csrf'],'','installer');
            if($result['status']!==200)throw new RuntimeException($result['body']['error']['message']??'Admin setup could not finish.');
            setcookie($service->config['cookie_name'],$result['cookie'],['expires'=>0,'path'=>$service->config['cookie_path'],'secure'=>$service->config['secure'],'httponly'=>true,'samesite'=>'Lax']);
            unlink($codePath);$_SESSION=[];session_destroy();flock($lock,LOCK_UN);fclose($lock);
            header('Location: ./accounts-v1.30.0.html',true,303);exit;
        }
        session_write_close();flock($lock,LOCK_UN);fclose($lock);
    }
}catch(Throwable $e){if(session_status()===PHP_SESSION_ACTIVE)session_write_close();$error=$e instanceof VLAccountError?$e->getMessage():($e instanceof RuntimeException?$e->getMessage():'Setup is temporarily unavailable. Check PHP 8.1+ and PDO SQLite.');}
?>
<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Set up Vision Lab</title><link rel="stylesheet" href="./accounts.css"><style>body{overflow:auto}.install-card{max-width:620px;margin:5vh auto;padding:1.5rem}.install-card form{display:grid;gap:1rem}.install-card h1{font-size:1.6rem}.install-card code{overflow-wrap:anywhere}</style></head><body>
<main class="account-card install-card"><p class="account-eyebrow">VP3 Vision Lab</p><h1><?=$locked?'Accounts are ready':'Create your admin account'?></h1>
<?php if($locked): ?><p>The first-time installer is locked. Sign in to manage accounts and venues.</p><a class="account-button" href="./accounts-v1.30.0.html">Open accounts</a>
<?php else: ?>
<p>Open cPanel File Manager, go above <strong>public_html</strong>, and open this private file:</p><p><code><?=install_escape($codePath?:'Setup code will appear after the private folder is writable.')?></code></p><p>Copy its code into the form. This confirms you control the hosting account.</p>
<?php if($error): ?><p class="account-message error" role="alert"><?=install_escape($error)?></p><?php endif; ?>
<form method="post" autocomplete="on"><input type="hidden" name="csrf" value="<?=install_escape($csrf)?>">
<label>Setup code<input name="setup_key" required autocomplete="off" spellcheck="false" maxlength="100"></label>
<label>Your name<input name="name" required autocomplete="name" maxlength="80" value="<?=install_escape(is_string($_POST['name']??null)?$_POST['name']:'')?>"></label>
<label>Admin email<input type="email" name="email" required autocomplete="username" maxlength="254" value="<?=install_escape(is_string($_POST['email']??null)?$_POST['email']:'')?>"></label>
<label>Password<input type="password" name="password" required autocomplete="new-password" minlength="12" maxlength="72"></label>
<label>Confirm password<input type="password" name="confirm_password" required autocomplete="new-password" minlength="12" maxlength="72"></label>
<label>Installation URL<input type="url" name="base_url" required value="<?=install_escape(is_string($_POST['base_url']??null)?$_POST['base_url']:$suggested)?>" placeholder="https://your-site.example/pinch"></label>
<label>Account email sender<input type="email" name="mail_from" required maxlength="254" value="<?=install_escape(is_string($_POST['mail_from']??null)?$_POST['mail_from']:'')?>" placeholder="accounts@your-site.example"><small>Use a sender address permitted by your hosting account for verification and password recovery emails.</small></label>
<button type="submit">Create admin account</button></form>
<?php endif; ?></main></body></html>
