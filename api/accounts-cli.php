<?php
declare(strict_types=1);
if(PHP_SAPI!=='cli'){http_response_code(404);exit;}
require_once __DIR__.'/accounts-core.php';
try{
    if(($argv[1]??'')!=='init'||count($argv)!==4)throw new RuntimeException('Usage: php api/accounts-cli.php init https://your-site.example/pinch /absolute/path/to/public_html');
    $base=rtrim($argv[2],'/');$public=realpath($argv[3]);
    if(!$public||!is_dir($public)||!vl_is_within(realpath(__DIR__),$public))throw new RuntimeException('Pass the document root containing this installation.');
    $path=vl_private_parent($public).'/vision-lab-accounts.php';$key=vl_token();$state=vl_private_parent($public).'/vision-lab-accounts-state-'.substr(hash('sha256',$base),0,12);
    if(file_exists($path))throw new RuntimeException('Account configuration already exists; it has been preserved.');
    $config=['base_url'=>$base,'state_dir'=>$state,'setup_key'=>$key,'mail_from'=>'accounts@'.(parse_url($base,PHP_URL_HOST)?:'example.com')];
    new VLAccounts($config+['document_root'=>$public]);
    $file=fopen($path,'x');if(!$file)throw new RuntimeException('Cannot create private account configuration.');chmod($path,0600);fwrite($file,"<?php\nreturn ".var_export($config,true).";\n");fclose($file);
    echo "Created private account configuration.\nOpen $base/accounts-v1.29.0.html and choose Set up owner account.\nOne-time setup code: $key\nCheck mail_from in the private configuration before inviting users.\n";
}catch(Throwable $e){fwrite(STDERR,$e->getMessage()."\n");exit(1);}
