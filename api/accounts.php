<?php
declare(strict_types=1);
require_once __DIR__.'/accounts-core.php';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: no-referrer');
header("Content-Security-Policy: default-src 'none'; frame-ancestors 'none'");
try {
    $service=new VLAccounts(vl_load_config($_SERVER));
    $method=$_SERVER['REQUEST_METHOD']??'GET';$action=$_GET['action']??'session';
    if(!is_string($action)||!preg_match('/^[a-z_]{1,40}$/D',$action))vl_fail('invalid_action','Choose a valid account action.');
    $input=$_GET;
    if($method==='POST'){
        if(strtolower(trim(explode(';',$_SERVER['CONTENT_TYPE']??'')[0]))!=='application/json')vl_fail('content_type','Send account requests as JSON.',415);
        $limit=match($action){'program_save','program_prepare_draft'=>7600000,'program_contribute'=>1400000,default=>32768};
        $raw=file_get_contents('php://input',false,null,0,$limit+1);if($raw===false||strlen($raw)>$limit)vl_fail('request_too_large','This account request is too large.',413);
        try{$decoded=json_decode($raw,true,32,JSON_THROW_ON_ERROR);}catch(JsonException){vl_fail('invalid_json','Send a valid account request.');}
        if(!is_array($decoded)||!str_starts_with(ltrim($raw),'{'))vl_fail('invalid_json','Send a valid account request.');$input=$decoded;
    }
    $cookie=$_COOKIE[$service->config['cookie_name']]??null;
    $result=$service->handle($method,$action,$input,is_string($cookie)?$cookie:null,$_SERVER['HTTP_X_VISION_CSRF']??'',$_SERVER['HTTP_ORIGIN']??'',$_SERVER['REMOTE_ADDR']??'');
    if($result['cookie']!==null)setcookie($service->config['cookie_name'],$result['cookie'],['expires'=>0,'path'=>$service->config['cookie_path'],'secure'=>$service->config['secure'],'httponly'=>true,'samesite'=>'Lax']);
    http_response_code($result['status']);echo json_encode($result['body'],JSON_THROW_ON_ERROR|JSON_UNESCAPED_UNICODE);
}catch(Throwable $e){
    if(!$e instanceof VLAccountError)error_log('Vision Lab account service failed: '.get_class($e));
    http_response_code($e instanceof VLAccountError?$e->httpStatus:503);
    echo json_encode(['ok'=>false,'configured'=>false,'error'=>['code'=>$e instanceof VLAccountError?$e->errorCode:'service_unavailable','message'=>$e instanceof VLAccountError?$e->getMessage():'Accounts are temporarily unavailable. Please retry.']]);
}
