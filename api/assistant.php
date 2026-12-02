<?php
declare(strict_types=1);

/* Pinch Canvas standalone AI gateway. PHP 8.1+ and cURL. No provider key is sent to the browser. */
final class PinchAIException extends RuntimeException {
    public string $errorCode;
    public int $httpStatus;
    public function __construct(string $message, string $code = 'invalid_request', int $status = 400) {
        parent::__construct($message); $this->errorCode = $code; $this->httpStatus = $status;
    }
}

function pc_fail(string $message, string $code = 'invalid_request', int $status = 400): void { throw new PinchAIException($message, $code, $status); }
function pc_config(array $values = []): array {
    return array_merge(['api_key' => '', 'access_token' => '', 'allowed_origins' => [], 'image_model' => 'gpt-image-2.5-flare', 'chat_model' => 'gpt-4.1-mini', 'transcription_model' => 'gpt-transcribe', 'state_dir' => sys_get_temp_dir() . '/pinch-canvas-ai', 'requests_per_minute' => 12], $values);
}
function pc_outside_public(string $path, string $documentRoot): bool {
    $resolved = realpath($path); $public = realpath($documentRoot);
    return $resolved !== false && $public !== false && $resolved !== $public && !str_starts_with($resolved, rtrim($public, DIRECTORY_SEPARATOR) . DIRECTORY_SEPARATOR);
}
function pc_load_config(array $server): array {
    $root = $server['DOCUMENT_ROOT'] ?? '';
    $path = getenv('PINCH_AI_CONFIG') ?: ($root !== '' ? dirname($root) . '/pinch-canvas-private.php' : '');
    $values = [];
    if ($path !== '' && is_file($path)) {
        if (!pc_outside_public($path, $root)) pc_fail('The AI configuration must be outside the public website folder.', 'configuration_error', 503);
        $loaded = require $path;
        if (!is_array($loaded)) pc_fail('The AI configuration could not be read.', 'configuration_error', 503);
        $values = $loaded;
    }
    $mapping = ['PINCH_AI_OPENAI_KEY' => 'api_key', 'PINCH_AI_ACCESS_TOKEN' => 'access_token', 'PINCH_AI_IMAGE_MODEL' => 'image_model', 'PINCH_AI_CHAT_MODEL' => 'chat_model', 'PINCH_AI_TRANSCRIPTION_MODEL' => 'transcription_model', 'PINCH_AI_STATE_DIR' => 'state_dir'];
    foreach ($mapping as $env => $field) { $value = getenv($env); if ($value !== false && $value !== '') $values[$field] = $value; }
    $origins = getenv('PINCH_AI_ALLOWED_ORIGINS');
    if ($origins !== false) $values['allowed_origins'] = array_values(array_filter(array_map('trim', explode(',', $origins))));
    if (!isset($values['state_dir'])) $values['state_dir'] = ($root !== '' ? dirname($root) : sys_get_temp_dir()) . '/pinch-canvas-ai-state';
    return pc_config($values);
}
function pc_result(int $status, array $body, array $headers = []): array {
    return ['status' => $status, 'headers' => array_merge(['Content-Type' => 'application/json; charset=utf-8', 'Cache-Control' => 'no-store', 'X-Content-Type-Options' => 'nosniff', 'Referrer-Policy' => 'no-referrer'], $headers), 'body' => $body];
}
function pc_text($value, int $max, string $name, bool $empty = false): string {
    if (!is_string($value) || !preg_match('//u', $value)) pc_fail("The {$name} must be text.");
    $value = trim($value);
    $length = preg_match_all('/./us', $value);
    if ((!$empty && $length === 0) || $length > $max) pc_fail("The {$name} must contain " . ($empty ? 'up to' : '1–') . "{$max} characters.");
    return $value;
}
function pc_identifier($value): string {
    if (!is_string($value) || !preg_match('/^[A-Za-z0-9_-]{1,100}$/D', $value)) pc_fail('The item or request ID is invalid.');
    return $value;
}
function pc_media($value, string $kind): array {
    if (!is_string($value) || strlen($value) > 11200000 || !preg_match('/^data:([a-z]+\/[a-z0-9.+-]+);base64,([A-Za-z0-9+\/]+={0,2})$/D', $value, $match)) pc_fail('The uploaded media could not be read.', 'invalid_media');
    $allowed = $kind === 'image' ? ['image/png', 'image/jpeg', 'image/webp'] : ['audio/webm', 'audio/mp4', 'audio/ogg', 'audio/wav', 'audio/mpeg'];
    if (!in_array($match[1], $allowed, true)) pc_fail('That media format is not supported.', 'invalid_media');
    $bytes = base64_decode($match[2], true);
    if ($bytes === false || strlen($bytes) === 0 || strlen($bytes) > 8 * 1024 * 1024) pc_fail('Use media under 8 MB.', 'invalid_media');
    if ($kind === 'image') {
        $size = @getimagesizefromstring($bytes);
        if ($size === false || ($size['mime'] ?? '') !== $match[1] || $size[0] < 1 || $size[1] < 1 || $size[0] * $size[1] > 16777216) pc_fail('Use a valid PNG, JPEG, or WebP image up to 16 megapixels.', 'invalid_image');
    } else {
        $valid = match ($match[1]) {
            'audio/webm' => str_starts_with($bytes, "\x1a\x45\xdf\xa3"),
            'audio/mp4' => substr($bytes, 4, 4) === 'ftyp',
            'audio/ogg' => str_starts_with($bytes, 'OggS'),
            'audio/wav' => str_starts_with($bytes, 'RIFF') && substr($bytes, 8, 4) === 'WAVE',
            'audio/mpeg' => str_starts_with($bytes, 'ID3') || (ord($bytes[0]) === 255 && isset($bytes[1]) && (ord($bytes[1]) & 224) === 224),
            default => false,
        };
        if (!$valid) pc_fail('The audio does not match its recording format.', 'invalid_audio');
    }
    return ['mime' => $match[1], 'bytes' => $bytes, 'dataUrl' => 'data:' . $match[1] . ';base64,' . base64_encode($bytes)];
}
function pc_messages($messages): array {
    if (!is_array($messages)) return [];
    $clean = []; $total = 0;
    foreach (array_slice($messages, -24) as $entry) {
        if (!is_array($entry) || !in_array($entry['role'] ?? '', ['user', 'assistant'], true)) continue;
        $text = pc_text($entry['text'] ?? '', 4000, 'conversation message', true);
        if ($text === '') continue;
        $total += strlen($text);
        if ($total > 32000) pc_fail('This conversation is too long for one request. Start a shorter instruction.', 'context_too_large');
        $clean[] = ['role' => $entry['role'], 'content' => $text];
    }
    return $clean;
}
function pc_prepare(string $action, array $data, array $config): array {
    $base = ['itemId' => pc_identifier($data['itemId'] ?? null), 'requestId' => pc_identifier($data['requestId'] ?? null)];
    if ($action === 'transcribe') {
        $audio = pc_media($data['audio'] ?? null, 'audio');
        return $base + ['path' => '/audio/transcriptions', 'payload' => ['model' => $config['transcription_model']], 'audio' => $audio];
    }
    $prompt = pc_text($data['prompt'] ?? '', 4000, 'instruction');
    $shape = $data['shape'] ?? [];
    if (!is_array($shape) || !in_array($shape['type'] ?? '', ['circle', 'square', 'line'], true)) pc_fail('Select a line, circle, or square first.', 'invalid_shape');
    $messages = pc_messages($data['messages'] ?? []);
    $context = 'This conversation belongs to one ' . $shape['type'] . ' item in a drawing canvas. ';
    if ($shape['type'] === 'line') $context .= 'The line is a composition guide inside a rectangular image frame. ';
    else $context .= 'The app places the finished image inside the selected ' . $shape['type'] . ' boundary. ';
    if ($action === 'chat') {
        $last = $messages ? $messages[count($messages) - 1] : null;
        if (!$last || $last['role'] !== 'user' || $last['content'] !== $prompt) $messages[] = ['role' => 'user', 'content' => $prompt];
        array_unshift($messages, ['role' => 'system', 'content' => $context . 'Help the user describe or refine the artwork for this item. Be concise and specific. Discuss useful visual details. You cannot generate or modify the actual image in this chat action; the user has a separate Generate image button. Never claim that an image was created or changed.']);
        return $base + ['path' => '/chat/completions', 'payload' => ['model' => $config['chat_model'], 'messages' => $messages, 'max_completion_tokens' => 700, 'store' => false], 'prompt' => $prompt];
    }
    $last = $messages ? $messages[count($messages) - 1] : null;
    if ($last && $last['role'] === 'user' && $last['content'] === $prompt) array_pop($messages);
    $history = '';
    foreach (array_reverse($messages) as $message) {
        $line = $message['role'] . ': ' . $message['content'] . "\n";
        if (strlen($history) + strlen($line) + strlen($prompt) > 28000) break;
        $history = $line . $history;
    }
    $fullPrompt = $context . "Create only this item's artwork. Do not include the editor interface, selection handles, or labels. The last instruction takes priority. The outline reference describes placement, not a border to reproduce unless requested.\n" . ($history !== '' ? "Earlier conversation:\n{$history}\n" : '') . "Current instruction: {$prompt}";
    if (strlen($fullPrompt) > 30000) pc_fail('This conversation is too long to generate an image. Use a shorter instruction.', 'context_too_large');
    $payload = ['model' => $config['image_model'], 'prompt' => $fullPrompt, 'n' => 1, 'size' => '1024x1024', 'quality' => 'medium', 'output_format' => 'png'];
    $images = [];
    foreach (['currentImage', 'referenceImage'] as $key) if (!empty($data[$key])) $images[] = ['image_url' => pc_media($data[$key], 'image')['dataUrl']];
    if ($images) { $payload['images'] = $images; $path = '/images/edits'; }
    else $path = '/images/generations';
    return $base + ['path' => $path, 'payload' => $payload, 'prompt' => $prompt];
}
function pc_transport(string $path, array $payload, array $config, ?array $audio = null): array {
    if (!function_exists('curl_init')) pc_fail('The server needs the PHP cURL extension to connect AI.', 'configuration_error', 503);
    $headers = ['Authorization: Bearer ' . $config['api_key'], 'Accept: application/json']; $temporary = null;
    if ($audio !== null) {
        $temporary = tempnam(sys_get_temp_dir(), 'pinch-audio-');
        if ($temporary === false || file_put_contents($temporary, $audio['bytes']) === false) pc_fail('The recording could not be prepared on the server.', 'server_error', 503);
        @chmod($temporary, 0600);
        $extension = ['audio/webm' => 'webm', 'audio/mp4' => 'mp4', 'audio/ogg' => 'ogg', 'audio/wav' => 'wav', 'audio/mpeg' => 'mp3'][$audio['mime']];
        $payload['file'] = new CURLFile($temporary, $audio['mime'], 'instruction.' . $extension);
        $body = $payload;
    } else { $headers[] = 'Content-Type: application/json'; $body = json_encode($payload, JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR); }
    $curl = curl_init('https://api.openai.com/v1' . $path); $response = ''; $oversize = false;
    curl_setopt_array($curl, [CURLOPT_POST => true, CURLOPT_POSTFIELDS => $body, CURLOPT_HTTPHEADER => $headers, CURLOPT_CONNECTTIMEOUT => 15, CURLOPT_TIMEOUT => 180, CURLOPT_FOLLOWLOCATION => false, CURLOPT_PROTOCOLS => CURLPROTO_HTTPS, CURLOPT_SSL_VERIFYPEER => true, CURLOPT_SSL_VERIFYHOST => 2, CURLOPT_WRITEFUNCTION => static function ($curl, $chunk) use (&$response, &$oversize) { if (strlen($response) + strlen($chunk) > 16 * 1024 * 1024) { $oversize = true; return 0; } $response .= $chunk; return strlen($chunk); }]);
    try {
        $ok = curl_exec($curl); $status = (int)curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
        if ($ok === false) pc_fail($oversize ? 'The generated result was too large.' : 'The AI service did not complete the connection. Your item and instruction are kept.', 'upstream_unavailable', 502);
        $decoded = json_decode($response, true);
        if ($status < 200 || $status >= 300) {
            $code = $decoded['error']['code'] ?? '';
            if ($status === 401 || $status === 403) pc_fail('The AI provider rejected the server credentials or model access. Check the private configuration.', 'provider_access', 502);
            if ($status === 429) pc_fail('The AI provider is busy or its credit limit was reached. Check the provider account and try later.', 'provider_limit', 429);
            if (in_array($code, ['content_policy_violation', 'moderation_blocked', 'safety_violations'], true)) pc_fail('The image service could not fulfill that instruction. Revise the description and try again.', 'provider_refusal', 422);
            if ($status === 400 || $status === 404) pc_fail('The AI provider could not use that request or configured model. Check the model settings and your instruction.', 'provider_request', 502);
            pc_fail('The AI provider could not complete this request. Your item and instruction are kept.', 'upstream_unavailable', 502);
        }
        if (!is_array($decoded)) pc_fail('The AI provider returned an unreadable result.', 'invalid_response', 502);
        return $decoded;
    } finally { curl_close($curl); if ($temporary !== null) @unlink($temporary); }
}
function pc_interpret(string $action, array $request, array $result): array {
    $base = ['ok' => true, 'itemId' => $request['itemId'], 'requestId' => $request['requestId']];
    if ($action === 'generate') {
        $encoded = $result['data'][0]['b64_json'] ?? null;
        if (!is_string($encoded)) pc_fail('The image service returned no image.', 'invalid_response', 502);
        $media = pc_media('data:image/png;base64,' . $encoded, 'image');
        return $base + ['image' => ['mimeType' => 'image/png', 'dataUrl' => $media['dataUrl']], 'prompt' => $request['prompt']];
    }
    $text = $action === 'chat' ? ($result['choices'][0]['message']['content'] ?? null) : ($result['text'] ?? null);
    if (!is_string($text) || trim($text) === '' || strlen($text) > ($action === 'chat' ? 12000 : 16000)) pc_fail('The AI service returned no usable text. Try a shorter instruction.', 'invalid_response', 502);
    return $base + ['text' => trim($text)];
}
function pc_state_directory(array $config, array $server): string {
    $dir = (string)$config['state_dir'];
    if ($dir === '' || !str_starts_with($dir, DIRECTORY_SEPARATOR)) pc_fail('The gateway needs an absolute private state directory.', 'configuration_error', 503);
    if (!is_dir($dir) && !@mkdir($dir, 0700, true) && !is_dir($dir)) pc_fail('The AI request store is unavailable.', 'configuration_error', 503);
    if (!empty($server['DOCUMENT_ROOT']) && !pc_outside_public($dir, $server['DOCUMENT_ROOT'])) pc_fail('The AI request store must be outside the public website folder.', 'configuration_error', 503);
    @chmod($dir, 0700);
    return $dir;
}
function pc_write_record($file, array $record): void {
    $bytes = json_encode($record, JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
    rewind($file);
    if (!ftruncate($file, 0)) pc_fail('The AI request store could not save this request.', 'server_error', 503);
    $offset = 0;
    while ($offset < strlen($bytes)) {
        $written = fwrite($file, substr($bytes, $offset));
        if ($written === false || $written === 0) pc_fail('The AI request store could not save this request.', 'server_error', 503);
        $offset += $written;
    }
    if (!fflush($file)) pc_fail('The AI request store could not save this request.', 'server_error', 503);
}
function pc_prune_state(string $dir): void {
    $guard = @fopen($dir . '/cleanup.lock', 'c+');
    if ($guard === false) return;
    @chmod($dir . '/cleanup.lock', 0600);
    if (!flock($guard, LOCK_EX | LOCK_NB)) { fclose($guard); return; }
    try {
        $last = (int)stream_get_contents($guard);
        if ($last > time() - 60) return;
        rewind($guard); ftruncate($guard, 0); fwrite($guard, (string)time()); fflush($guard);
        $paths = glob($dir . '/*.json') ?: [];
        usort($paths, static fn($a, $b) => ((int)@filemtime($b)) <=> ((int)@filemtime($a)));
        $keptBytes = 0; $keptResponses = 0;
        foreach ($paths as $path) {
            if (str_starts_with(basename($path), 'rate-')) continue;
            $file = @fopen($path, 'r+');
            if ($file === false) continue;
            if (!flock($file, LOCK_EX | LOCK_NB)) { fclose($file); continue; }
            try {
                $modified = (int)@filemtime($path);
                if ($modified < time() - 7 * 86400) { @unlink($path); continue; }
                $size = (int)@filesize($path);
                if ($modified >= time() - 86400 && $keptResponses < 32 && $keptBytes + $size <= 64 * 1024 * 1024) { $keptResponses++; $keptBytes += $size; continue; }
                $record = json_decode(stream_get_contents($file), true);
                if (is_array($record) && isset($record['result'])) { unset($record['result']); $record['state'] = 'expired-result'; pc_write_record($file, $record); @touch($path, $modified); }
            } catch (Throwable $error) { /* A broken cache remains a refusal to repeat its ID. */ }
            finally { flock($file, LOCK_UN); fclose($file); }
        }
    } finally { flock($guard, LOCK_UN); fclose($guard); }
}
function pc_run_once(string $action, array $request, array $config, array $server, callable $transport): array {
    $dir = pc_state_directory($config, $server);
    pc_prune_state($dir);
    $scope = hash('sha256', $config['access_token']);
    $fingerprint = hash('sha256', json_encode([$action, $request], JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR));
    $path = $dir . '/' . hash('sha256', $scope . ':' . $request['requestId']) . '.json';
    $file = @fopen($path, 'x+'); $isNew = $file !== false;
    if (!$isNew) $file = @fopen($path, 'r+');
    if ($file === false) pc_fail('The AI request store is unavailable.', 'configuration_error', 503);
    @chmod($path, 0600);
    if (!flock($file, LOCK_EX | LOCK_NB)) { fclose($file); pc_fail('This request is already processing. Wait for its result.', 'in_progress', 409); }
    try {
        $existing = stream_get_contents($file);
        if (!$isNew && $existing === '') pc_fail('This earlier request has an uncertain result. It was not submitted a second time.', 'request_uncertain', 409);
        if ($existing !== '') {
            $saved = json_decode($existing, true);
            if (!is_array($saved) || ($saved['fingerprint'] ?? '') !== $fingerprint) pc_fail('That request ID has already been used. Start a new request.', 'request_conflict', 409);
            if (isset($saved['result']) && is_array($saved['result'])) return $saved['result'];
            pc_fail('This earlier request has an uncertain result. It was not submitted a second time. Start a new request only when you want to try again.', 'request_uncertain', 409);
        }
        $ratePath = $dir . '/rate-' . $scope . '.json'; $rate = @fopen($ratePath, 'c+');
        if ($rate === false || !flock($rate, LOCK_EX)) pc_fail('The AI request store is unavailable.', 'configuration_error', 503);
        @chmod($ratePath, 0600);
        try {
            $times = json_decode(stream_get_contents($rate), true);
            $times = array_values(array_filter(is_array($times) ? $times : [], static fn($time) => is_int($time) && $time > time() - 60));
            if (count($times) >= max(1, (int)$config['requests_per_minute'])) pc_fail('Too many AI requests. Wait a minute before trying again.', 'rate_limited', 429);
            $times[] = time(); pc_write_record($rate, $times);
        } finally { flock($rate, LOCK_UN); fclose($rate); }
        $record = ['fingerprint' => $fingerprint, 'created' => time(), 'state' => 'pending'];
        pc_write_record($file, $record);
        try { $body = pc_interpret($action, $request, $transport($request['path'], $request['payload'], $config, $request['audio'] ?? null)); $result = pc_result(200, $body); }
        catch (PinchAIException $error) { $result = pc_result($error->httpStatus, ['ok' => false, 'error' => ['code' => $error->errorCode, 'message' => $error->getMessage()]]); }
        $record['state'] = 'complete'; $record['result'] = $result;
        pc_write_record($file, $record);
        return $result;
    } finally { flock($file, LOCK_UN); fclose($file); }
}
function pc_gateway(array $config, string $method, array $headers, string $body, array $server = [], ?callable $transport = null): array {
    $cors = [];
    try {
        $config = pc_config($config);
        $headers = array_change_key_case($headers, CASE_LOWER);
        $origin = $headers['origin'] ?? '';
        $host = $server['HTTP_HOST'] ?? '';
        $scheme = (($server['HTTPS'] ?? '') === 'on' || ($server['HTTPS'] ?? '') === '1') ? 'https' : 'http';
        $sameOrigin = $host !== '' ? $scheme . '://' . $host : '';
        if ($origin !== '') {
            if ($origin === 'null' || ($origin !== $sameOrigin && !in_array($origin, $config['allowed_origins'], true))) pc_fail('This site address is not allowed by the AI gateway.', 'origin_not_allowed', 403);
            $cors = ['Access-Control-Allow-Origin' => $origin, 'Vary' => 'Origin'];
        }
        if ($method === 'OPTIONS') return pc_result(204, [], $cors + ['Access-Control-Allow-Methods' => 'POST, GET, OPTIONS', 'Access-Control-Allow-Headers' => 'Authorization, Content-Type', 'Access-Control-Max-Age' => '600']);
        if (!in_array($method, ['POST', 'GET'], true)) pc_fail('Use POST for this request.', 'method_not_allowed', 405);
        if (strlen($body) > 24 * 1024 * 1024) pc_fail('This request is too large.', 'request_too_large', 413);
        if ($method === 'POST' && !str_starts_with(strtolower($headers['content-type'] ?? ''), 'application/json')) pc_fail('Send a JSON request.', 'invalid_content_type', 415);
        $data = $method === 'GET' ? ['action' => 'status'] : json_decode($body, true);
        if (!is_array($data)) pc_fail('The request could not be read.');
        $action = $data['action'] ?? '';
        if (!in_array($action, ['status', 'chat', 'generate', 'transcribe'], true)) pc_fail('That AI action is not available.');
        $configured = is_string($config['api_key']) && $config['api_key'] !== '' && is_string($config['access_token']) && strlen($config['access_token']) >= 32;
        if (!$configured) {
            if ($action === 'status') return pc_result(200, ['ok' => true, 'configured' => false, 'message' => 'AI is not connected yet. Configure the included gateway on your server, then enter its access token here.'], $cors);
            pc_fail('AI is not connected yet. Add the server API key and gateway access token in the private configuration.', 'not_configured', 503);
        }
        $authorization = $headers['authorization'] ?? ($server['REDIRECT_HTTP_AUTHORIZATION'] ?? '');
        if (!str_starts_with($authorization, 'Bearer ') || !hash_equals($config['access_token'], substr($authorization, 7))) pc_fail('Enter the correct gateway access token in AI connection settings.', 'unauthorized', 401);
        if ($action === 'status') return pc_result(200, ['ok' => true, 'configured' => $transport !== null || function_exists('curl_init'), 'message' => ($transport !== null || function_exists('curl_init')) ? 'Server configured. Provider access is checked when you send a request.' : 'Enable the PHP cURL extension on the server to connect AI.', 'provider' => 'OpenAI'], $cors);
        $request = pc_prepare($action, $data, $config);
        $result = pc_run_once($action, $request, $config, $server, $transport ?? 'pc_transport');
        $result['headers'] = array_merge($result['headers'], $cors);
        return $result;
    } catch (PinchAIException $error) { return pc_result($error->httpStatus, ['ok' => false, 'error' => ['code' => $error->errorCode, 'message' => $error->getMessage()]], $cors); }
    catch (Throwable $error) { return pc_result(500, ['ok' => false, 'error' => ['code' => 'server_error', 'message' => 'The AI gateway could not complete this request. Your item and instruction are kept.']], $cors); }
}

if (!defined('PINCH_AI_TEST_MODE')) {
    ini_set('display_errors', '0');
    @set_time_limit(195);
    $headers = function_exists('getallheaders') ? getallheaders() : [];
    foreach (['HTTP_AUTHORIZATION' => 'Authorization', 'CONTENT_TYPE' => 'Content-Type', 'HTTP_ORIGIN' => 'Origin'] as $key => $header) if (isset($_SERVER[$key])) $headers[$header] = $_SERVER[$key];
    try {
        $config = pc_load_config($_SERVER);
        $raw = file_get_contents('php://input', false, null, 0, 24 * 1024 * 1024 + 1);
        $result = pc_gateway($config, $_SERVER['REQUEST_METHOD'] ?? 'GET', $headers, $raw === false ? '' : $raw, $_SERVER);
    } catch (PinchAIException $error) { $result = pc_result($error->httpStatus, ['ok' => false, 'error' => ['code' => $error->errorCode, 'message' => $error->getMessage()]]); }
    catch (Throwable $error) { $result = pc_result(503, ['ok' => false, 'error' => ['code' => 'configuration_error', 'message' => 'The AI gateway configuration could not be loaded.']]); }
    http_response_code($result['status']);
    foreach ($result['headers'] as $name => $value) header($name . ': ' . $value);
    if ($result['status'] !== 204) echo json_encode($result['body'], JSON_UNESCAPED_SLASHES);
}
