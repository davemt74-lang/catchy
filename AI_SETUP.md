# Connect item chat, voice, and image generation

The drawing and hand controls work without AI configuration. Each item's text draft and conversation stay on this browser. The app never invents an image or assistant reply when an API is unavailable.

The Full Deployment ZIP includes `api/assistant.php`, a standalone PHP gateway for your hosting account. It does not depend on VP3. The hosted static preview cannot execute PHP; it can use a separately hosted gateway with its exact origin allowed below.

## 1. Configure the server

Use PHP **8.1 or later**, with **cURL**, JSON, and the standard image-inspection functions enabled. Allow an outbound HTTPS connection to `https://api.openai.com`. Image requests can take several minutes; the gateway allows 180 seconds for the provider and 195 seconds for PHP. Your host's proxy/PHP timeout may need the same allowance.

Create `pinch-canvas-private.php` **outside every publicly served website folder**. For a normal cPanel installation whose document root is `/home/YOUR_ACCOUNT/public_html`, use `/home/YOUR_ACCOUNT/pinch-canvas-private.php`:

```php
<?php
return [
    'api_key' => 'YOUR_OPENAI_API_KEY',
    'access_token' => 'YOUR_RANDOM_GATEWAY_TOKEN_AT_LEAST_32_CHARACTERS',
    'state_dir' => '/home/YOUR_ACCOUNT/pinch-canvas-ai-state',
    'allowed_origins' => [],
    'image_model' => 'gpt-image-2.5-flare',
    'chat_model' => 'gpt-4.1-mini',
    'transcription_model' => 'gpt-transcribe',
    'requests_per_minute' => 12,
];
```

The gateway automatically looks one directory above the site's document root for that filename. For an addon domain, a different private location, or any parent directory that is itself publicly served, set the server environment variable `PINCH_AI_CONFIG` to the absolute private file path. Never put the real configuration file inside `public_html`, `dist`, the app's `api` directory, or a deployment ZIP. Use file permission `600` for the private configuration and directory permission `700` for its state directory, owned by the account that executes PHP.

Generate a separate random gateway token locally, for example with PHP:

```sh
php -r 'echo bin2hex(random_bytes(32)), PHP_EOL;'
```

This gateway token protects your AI endpoint. It is **not** the provider API key. Give it only to people you authorize to use this standalone installation. The gateway is a private single-owner service, not a public multi-account billing system.

You can also configure the server with environment variables: `PINCH_AI_OPENAI_KEY`, `PINCH_AI_ACCESS_TOKEN`, `PINCH_AI_STATE_DIR`, `PINCH_AI_IMAGE_MODEL`, `PINCH_AI_CHAT_MODEL`, `PINCH_AI_TRANSCRIPTION_MODEL`, and `PINCH_AI_ALLOWED_ORIGINS` (comma-separated exact origins). Environment values override the private file. No provider credentials are read from browser requests.

## 2. Connect from the app

1. Open **Layers**, then **AI connection**.
2. For the same hosting folder, keep the gateway URL `./api/assistant.php`.
3. Enter the gateway access token you generated.
4. Select **Save & check connection**. This checks gateway access and server configuration. Provider credentials, model access, and available credits are checked when you send an actual request.

The endpoint is remembered on this browser. The gateway token is kept only in this tab's session storage and is cleared when that session ends. The provider API key remains on the server. An invalid endpoint or unavailable AI service does not stop drawing or hand tracking.

If the app and gateway have different origins, use the gateway's complete HTTPS URL and add the app's exact origin to `allowed_origins`, for example:

```php
'allowed_origins' => ['https://pinch-canvas.clearstork19.chatgpt.site'],
```

Do not include a path or trailing slash in an origin. The gateway accepts its own origin automatically and never reflects arbitrary origins. Reverse proxies must pass the original HTTPS scheme correctly. The gateway uses an Authorization bearer header; on a PHP host that strips that header, enable its forwarding in the hosting configuration. Do not place the token in a URL.

## 3. Use an item

Draw a line, circle, or square. Open its microphone or smaller Chat button. Voice fills an editable draft; it does not automatically send an AI request or generate an image. **Send** discusses the selected item. **Generate image** creates artwork; **Update image** includes its previous artwork as a reference. Each request includes that item's stable ID and a unique request ID so the result stays with the intended layer.

Generation sends only the selected item's description/conversation, outline reference, and its previous image when updating. It does not send webcam frames, the user's face, other layers, or the complete canvas. Circles and squares are clipped by the editor; model interpretation of a sketch is guidance rather than exact geometric enforcement. A line uses its generation frame.

## Voice support

Where available, the app uses the browser's SpeechRecognition implementation. That service may process audio remotely according to the browser's settings. In browsers without that feature, the app records an audio-only clip and sends it to the configured gateway for transcription. Recording is limited to 60 seconds and 8 MB. Closing the item panel, stopping input, leaving the page, or cancelling releases the microphone. Typed input remains available if microphone permission or speech support is unavailable.

## Limits and recovery

- Instructions are limited to 4,000 characters. A request includes up to 24 recent conversation messages and a bounded total context.
- Reference/current images must be actual PNG, JPEG, or WebP files, under 8 MB each and at most 16 megapixels. Remote URLs and SVG uploads are not accepted.
- Each image operation requests one PNG at 1024 × 1024 with medium quality. Model names are configurable on the server; the chosen provider account must have access and credits.
- Cancel stops the browser from applying a result. A request already accepted by the provider may still finish and consume API credits. There are no automatic paid retries.
- The private state directory caches completed responses and request fingerprints. A repeated identical request ID returns its cached result, and a reused ID with different content is rejected. An interrupted/uncertain request is not submitted again automatically.
- Request records include image bytes and prompts. Keep the state directory private. The gateway trims cached response bodies to bound disk use while retaining recent request fingerprints; expired records are removed after seven days. Use a private directory dedicated to this application.
- The included tests use an injected fake provider for deterministic behavior. A successful local test is not a claim that your provider credentials, billing, hosting timeouts, or physical microphone have been exercised.

## API contract

All calls use JSON POSTs with `Content-Type: application/json` and `Authorization: Bearer YOUR_GATEWAY_TOKEN`. `status` returns `{ "ok": true, "configured": true|false, "message": "..." }`. A configured gateway requires authentication even for status.

`chat` and `generate` accept `itemId`, `requestId`, `prompt`, `messages` (`role` and `text`), and `shape.type` (`line`, `circle`, or `square`). Generation can also include `referenceImage` and `currentImage` as raster data URLs. `transcribe` accepts `itemId`, `requestId`, and an `audio` data URL. Success echoes both IDs. Errors return `{ "ok": false, "error": { "code": "...", "message": "..." } }` without provider secrets or raw provider error bodies.

## Provider references

The implementation was checked against these official API references on November 30, 2026:

- [Image generation and editing](https://developers.openai.com/api/docs/guides/image-generation)
- [Image edits API](https://developers.openai.com/api/reference/resources/images/methods/edit)
- [File transcription](https://developers.openai.com/api/docs/guides/speech-to-text)
- [Chat completions API](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create)

The gateway calls `/v1/images/edits` with JSON `images` when references are supplied, `/v1/images/generations` otherwise, `/v1/chat/completions` for text, and `/v1/audio/transcriptions` with a multipart audio upload. There is no browser-side OpenAI SDK or provider key.
