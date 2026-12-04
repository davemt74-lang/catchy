<?php
declare(strict_types=1);
require_once __DIR__.'/../api/accounts-core.php';

$root='/tmp/vision-lab-browser';
$config=['base_url'=>'http://127.0.0.1:18765/pinch','document_root'=>$root.'/public','state_dir'=>$root.'/private',
    'setup_key'=>bin2hex(random_bytes(32)),'mail_enabled'=>false];
$path=$root.'/vision-lab-accounts.php';
if (!is_dir($config['document_root']) || file_exists($path)) throw new RuntimeException('Prepare a fresh private browser fixture first.');
file_put_contents($path,"<?php\nreturn ".var_export($config,true).";\n");
chmod($path,0600);
$links=[];
$server=new VLAccounts($config,static function($email,$subject,$message)use(&$links){
    preg_match('/#verify=([a-f0-9]{64})/',$message,$match);
    $links[$email]=$match[1]??null;
    return true;
});
$password='Program test password 123!';
$call=static function(string $action,array $data, array $session, string $ip)use($server):array{
    $result=$server->handle('POST',$action,$data,$session['token'],$session['csrf'],'http://127.0.0.1:18765',$ip);
    if($result['status']!==200)throw new RuntimeException($action.' fixture failed with '.$result['status'].': '.json_encode($result['body']));
    return ['token'=>$result['cookie']??$session['token'],'csrf'=>$result['body']['session']['csrf'],'body'=>$result['body']];
};
$anonymous=static function(string $ip)use($server):array{
    $s=$server->handle('GET','session',[],null,'','',$ip);
    return ['token'=>$s['cookie'],'csrf'=>$s['body']['session']['csrf']];
};
$call('bootstrap',['setup_key'=>$config['setup_key'],'name'=>'Fixture admin','email'=>'admin@program.example','password'=>$password],$anonymous('admin'),'admin');
foreach(['chromium','webkit'] as $engine)foreach([1366,390] as $width) {
    $tag=$engine.'-'.$width;
    $trainerEmail='trainer-'.$tag.'@program.example';
    $customerEmail='customer-'.$tag.'@program.example';
    $trainer=$call('register',['name'=>'Program trainer','email'=>$trainerEmail,'password'=>$password,'trainer'=>true],$anonymous($trainerEmail),$trainerEmail);
    $customer=$call('register',['name'=>'Program customer','email'=>$customerEmail,'password'=>$password],$anonymous($customerEmail),$customerEmail);
    $trainer=$call('verify',['token'=>$links[$trainerEmail]],$trainer,$trainerEmail);
    $customer=$call('verify',['token'=>$links[$customerEmail]],$customer,$customerEmail);
    $invite=$call('invite_customer',['email'=>$customerEmail],$trainer,$trainerEmail)['body']['invitation']['url'];
    parse_str(parse_url($invite,PHP_URL_FRAGMENT),$parts);
    $call('accept_invitation',['token'=>$parts['invite']],$customer,$customerEmail);
}
