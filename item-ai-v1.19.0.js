// Standalone item conversations. Provider credentials belong only on the gateway.
export const AI_LIMITS = Object.freeze({ prompt: 4000, messages: 24, imageBytes: 8 * 1024 * 1024, audioBytes: 8 * 1024 * 1024, recordingMs: 60000 });

export class ItemAIError extends Error {
  constructor(message, code = 'unavailable', status = 0) { super(message); this.name = 'ItemAIError'; this.code = code; this.status = status; }
}

export function validateGatewayEndpoint(value, base = globalThis.location?.href || 'http://localhost/') {
  let url;
  try { url = new URL(String(value || './api/assistant.php').trim(), base); } catch { throw new ItemAIError('Enter a valid AI gateway URL.', 'invalid_endpoint'); }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) || url.username || url.password || url.hash) {
    throw new ItemAIError('Use an HTTPS gateway URL, or localhost for development.', 'invalid_endpoint');
  }
  if (url.search) throw new ItemAIError('The gateway URL must not include query parameters. Use the access-token field.', 'invalid_endpoint');
  return url.href;
}

function requireId(value, name) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(value)) throw new ItemAIError(`The ${name} is invalid.`, 'invalid_request');
  return value;
}

function boundedMessages(messages) {
  const valid = (Array.isArray(messages) ? messages : []).slice(-AI_LIMITS.messages).filter(m => m && ['user', 'assistant'].includes(m.role) && typeof m.text === 'string').map(m => ({ role: m.role, text: m.text.slice(0, AI_LIMITS.prompt) }));
  const recent = []; let size = 0;
  for (const message of valid.reverse()) {
    const bytes = new TextEncoder().encode(message.text).length;
    if (size + bytes > 20000) break;
    size += bytes; recent.unshift(message);
  }
  return recent;
}

async function boundedResponseText(response, maximum) {
  if (!response.body?.getReader) {
    const text = await response.text();
    if (text.length > maximum) throw new ItemAIError('The image response is too large.', 'invalid_response');
    return text;
  }
  const reader = response.body.getReader(); const decoder = new TextDecoder(); let size = 0, text = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maximum) { await reader.cancel(); throw new ItemAIError('The image response is too large.', 'invalid_response'); }
      text += decoder.decode(value, { stream: true });
    }
    return text + decoder.decode();
  } finally { reader.releaseLock(); }
}

export function validateImageDataURL(value) {
  if (value == null || value === '') return null;
  if (typeof value !== 'string' || value.length > Math.ceil(AI_LIMITS.imageBytes * 4 / 3) + 100) throw new ItemAIError('The reference image is too large. Use an image under 8 MB.', 'invalid_image');
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match || match[2].length % 4 !== 0) throw new ItemAIError('Use a PNG, JPEG, or WebP reference image.', 'invalid_image');
  let bytes;
  try { bytes = atob(match[2]); } catch { throw new ItemAIError('The reference image could not be read.', 'invalid_image'); }
  if (!bytes.length || bytes.length > AI_LIMITS.imageBytes) throw new ItemAIError('The reference image is too large or empty.', 'invalid_image');
  const valid = match[1] === 'image/png' ? bytes.startsWith('\x89PNG\r\n\x1a\n') : match[1] === 'image/jpeg' ? bytes.startsWith('\xff\xd8\xff') : bytes.startsWith('RIFF') && bytes.slice(8, 12) === 'WEBP';
  if (!valid) throw new ItemAIError('The reference image does not match its file type.', 'invalid_image');
  return value;
}

function requestPayload(input) {
  const prompt = typeof input.prompt === 'string' ? input.prompt.trim() : '';
  if (!prompt || prompt.length > AI_LIMITS.prompt) throw new ItemAIError('Enter an instruction of 1–4,000 characters.', 'invalid_prompt');
  const shape = typeof input.shape === 'string' ? { type: input.shape } : input.shape;
  if (!shape || !['line', 'circle', 'square'].includes(shape.type)) throw new ItemAIError('Select a line, circle, or square first.', 'invalid_shape');
  return {
    itemId: requireId(input.itemId, 'item ID'), requestId: requireId(input.requestId, 'request ID'), prompt,
    messages: boundedMessages(input.messages),
    shape: { type: shape.type, label: typeof shape.label === 'string' ? shape.label.slice(0, 100) : '', width: Number.isFinite(shape.width) ? shape.width : null, height: Number.isFinite(shape.height) ? shape.height : null },
  };
}

export class ItemAIClient {
  constructor({ endpoint = './api/assistant.php', token = '', fetchImpl = globalThis.fetch?.bind(globalThis), baseURL, timeoutMs = 200000 } = {}) {
    this.fetchImpl = fetchImpl; this.baseURL = baseURL; this.timeoutMs = timeoutMs; this.configure({ endpoint, token });
  }
  configure({ endpoint = this.endpoint, token = this.token } = {}) {
    const checked = validateGatewayEndpoint(endpoint, this.baseURL);
    if (typeof token !== 'string' || token.length > 512 || /[\r\n]/.test(token)) throw new ItemAIError('The gateway access token is invalid.', 'invalid_token');
    this.endpoint = checked; this.token = token.trim();
  }
  async request(action, payload = {}, { signal } = {}) {
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    if (typeof this.fetchImpl !== 'function') throw new ItemAIError('This browser cannot connect to the AI gateway.');
    const controller = new AbortController();
    let timedOut = false;
    const abort = () => controller.abort();
    signal?.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, action === 'status' ? Math.min(15000, this.timeoutMs) : this.timeoutMs);
    try {
      const response = await this.fetchImpl(this.endpoint, {
        method: 'POST', credentials: 'omit', mode: 'cors', cache: 'no-store', redirect: 'error', signal: controller.signal,
        headers: { 'Content-Type': 'application/json', ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}) },
        body: JSON.stringify({ action, ...payload }),
      });
      const declaredSize = Number(response.headers?.get('content-length') || 0);
      if (declaredSize > 16 * 1024 * 1024) throw new ItemAIError('The image response is too large.', 'invalid_response');
      const raw = await boundedResponseText(response, 16 * 1024 * 1024);
      let data;
      try { data = JSON.parse(raw); } catch { throw new ItemAIError('AI is not connected here yet. Install the included PHP gateway on your server, then use AI connection settings.', 'not_configured', response.status); }
      if (!response.ok || data?.ok === false || data?.error) {
        const error = data?.error;
        throw new ItemAIError(typeof error?.message === 'string' ? error.message.slice(0, 400) : 'The AI gateway could not complete this request.', typeof error?.code === 'string' ? error.code : 'unavailable', response.status);
      }
      if (!data || data.ok !== true) throw new ItemAIError('The gateway returned an unexpected response.', 'invalid_response');
      if (action !== 'status' && (data.itemId !== payload.itemId || data.requestId !== payload.requestId)) throw new ItemAIError('The response did not match this item. It was not applied.', 'mismatched_response');
      return data;
    } catch (error) {
      if (timedOut) throw new ItemAIError('The AI request timed out. It may still be processing on the server. Your item and instructions are kept.', 'timeout');
      if (signal?.aborted || error?.name === 'AbortError') throw new DOMException('Cancelled', 'AbortError');
      if (error instanceof ItemAIError) throw error;
      throw new ItemAIError('Could not reach the AI gateway. Check its URL, access token, and allowed site address.', 'network_error');
    } finally { clearTimeout(timer); signal?.removeEventListener('abort', abort); }
  }
  async status(options) { return this.request('status', {}, options); }
  async chat(input, options) {
    const result = await this.request('chat', requestPayload(input), options);
    if (typeof result.text !== 'string' || !result.text.trim() || result.text.length > 12000) throw new ItemAIError('The assistant returned no usable message.', 'invalid_response');
    return result;
  }
  async generate(input, options) {
    const payload = requestPayload(input);
    payload.referenceImage = validateImageDataURL(input.referenceImage);
    payload.currentImage = validateImageDataURL(input.currentImage);
    const result = await this.request('generate', payload, options);
    if (!result.image || !validateImageDataURL(result.image.dataUrl)) throw new ItemAIError('The image service returned no usable image.', 'invalid_response');
    return result;
  }
  async transcribe({ itemId, requestId, audio }, options) {
    if (!(audio instanceof Blob) || audio.size < 1 || audio.size > AI_LIMITS.audioBytes) throw new ItemAIError('Record a short voice instruction under 8 MB.', 'invalid_audio');
    const mime = audio.type.split(';')[0].toLowerCase();
    if (!['audio/webm', 'audio/mp4', 'audio/ogg', 'audio/wav', 'audio/mpeg'].includes(mime)) throw new ItemAIError('This recording format is not supported. Type the instruction instead.', 'invalid_audio');
    const bytes = new Uint8Array(await audio.arrayBuffer());
    if (options?.signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    let binary = '';
    for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
    const data = await this.request('transcribe', { itemId: requireId(itemId, 'item ID'), requestId: requireId(requestId, 'request ID'), audio: `data:${mime};base64,${btoa(binary)}` }, options);
    if (typeof data.text !== 'string' || data.text.length > AI_LIMITS.prompt) throw new ItemAIError('The recording returned no usable transcript. Try a shorter instruction.', 'invalid_response');
    return data;
  }
}

// Voice input never submits an image request. It fills the captured item's draft.
export class ItemVoiceInput {
  constructor({ client, onState = () => {}, onTranscript = () => {}, onError = () => {}, scope = globalThis, maxDurationMs = AI_LIMITS.recordingMs } = {}) {
    this.client = client; this.onState = onState; this.onTranscript = onTranscript; this.onError = onError; this.scope = scope; this.maxDurationMs = Math.min(AI_LIMITS.recordingMs, maxDurationMs); this.current = null; this.serial = 0;
  }
  get active() { return !!this.current; }
  get itemId() { return this.current?.itemId || null; }
  state(session, state, message = '') {
    if (this.current !== session) return;
    this.onState({ state, active: !['idle', 'error'].includes(state), itemId: session.itemId, requestId: session.requestId, message });
  }
  async start({ itemId, requestId }) {
    requireId(itemId, 'item ID'); requireId(requestId, 'request ID');
    this.cancel();
    const session = { itemId, requestId, serial: ++this.serial, transcript: '', chunks: [], bytes: 0, controller: new AbortController(), stream: null, recorder: null, recognition: null, timer: null, failed: false };
    this.current = session; this.state(session, 'requesting', 'Starting microphone…');
    const Recognition = this.scope.SpeechRecognition || this.scope.webkitSpeechRecognition;
    if (Recognition) {
      try {
        const recognition = new Recognition(); session.recognition = recognition;
        recognition.continuous = true; recognition.interimResults = false; recognition.maxAlternatives = 1;
        recognition.lang = this.scope.navigator?.language || 'en-US';
        recognition.onstart = () => { this.state(session, 'listening', 'Listening. Pinch the microphone again to finish.'); };
        recognition.onresult = event => {
          if (this.current !== session) return;
          for (let i = event.resultIndex || 0; i < event.results.length; i++) if (event.results[i].isFinal) session.transcript += `${event.results[i][0]?.transcript || ''} `;
          if (session.transcript.length >= AI_LIMITS.prompt) this.stop();
        };
        recognition.onerror = event => {
          if (this.current !== session || event.error === 'aborted') return;
          const message = event.error === 'not-allowed' || event.error === 'service-not-allowed' ? 'Microphone access was not granted. You can type your instruction in Chat.' : event.error === 'no-speech' ? 'No speech was detected. Try again or type your instruction.' : 'Voice recognition could not finish. Try again or use the Chat button.';
          this.fail(session, new ItemAIError(message, 'voice_error'));
        };
        recognition.onend = () => this.finishRecognition(session);
        recognition.start();
        session.timer = setTimeout(() => this.stop(), this.maxDurationMs);
        return;
      } catch (error) { this.fail(session, new ItemAIError('Voice recognition is unavailable. Use Chat to type your instruction.', 'voice_unavailable')); return; }
    }
    try {
      if (!this.scope.navigator?.mediaDevices?.getUserMedia || !this.scope.MediaRecorder) throw new ItemAIError('This browser cannot record voice here. Use the Chat button to type.', 'voice_unavailable');
      const status = await this.client.status({ signal: session.controller.signal });
      if (this.current !== session) return;
      if (!status.configured) throw new ItemAIError('Connect the AI gateway before recording in this browser, or type in Chat.', 'not_configured');
      const stream = await this.scope.navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      if (this.current !== session) { stream.getTracks().forEach(track => track.stop()); return; }
      session.stream = stream;
      const Recorder = this.scope.MediaRecorder;
      const mimeType = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find(type => Recorder.isTypeSupported?.(type));
      const recorder = new Recorder(stream, mimeType ? { mimeType } : undefined); session.recorder = recorder;
      recorder.ondataavailable = event => {
        if (this.current !== session || !event.data?.size) return;
        session.bytes += event.data.size;
        if (session.bytes > AI_LIMITS.audioBytes) { this.fail(session, new ItemAIError('That recording is too large. Try a shorter instruction.', 'invalid_audio')); return; }
        session.chunks.push(event.data);
      };
      recorder.onerror = () => this.fail(session, new ItemAIError('The microphone recording stopped unexpectedly. Your typed instructions are kept.', 'voice_error'));
      recorder.onstop = () => this.finishRecording(session);
      recorder.start(1000);
      this.state(session, 'listening', 'Recording. Pinch the microphone again to transcribe.');
      session.timer = setTimeout(() => this.stop(), this.maxDurationMs);
    } catch (error) {
      if (this.current !== session) return;
      this.fail(session, error instanceof ItemAIError ? error : new ItemAIError('Microphone access was not granted. You can type your instruction in Chat.', 'voice_error'));
    }
  }
  stop() {
    const session = this.current; if (!session) return;
    clearTimeout(session.timer);
    if (session.recognition) { try { session.recognition.stop(); } catch { this.finishRecognition(session); } return; }
    if (session.recorder?.state !== 'inactive') { this.state(session, 'transcribing', 'Finishing your recording…'); try { session.recorder?.stop(); } catch { this.cancel(); } }
    else this.cancel();
  }
  finishRecognition(session) {
    if (this.current !== session) return;
    const text = session.transcript.trim().slice(0, AI_LIMITS.prompt);
    if (text) this.onTranscript({ itemId: session.itemId, requestId: session.requestId, text });
    if (this.current !== session) return;
    this.state(session, 'idle', text ? 'Voice instruction added. Review it before sending.' : 'No speech captured. Try again or type in Chat.');
    this.cleanup(session); this.current = null;
  }
  async finishRecording(session) {
    if (this.current !== session) return;
    session.stream?.getTracks().forEach(track => track.stop()); session.stream = null;
    clearTimeout(session.timer); this.state(session, 'transcribing', 'Transcribing your instruction…');
    try {
      const audio = new Blob(session.chunks, { type: session.recorder.mimeType || session.chunks[0]?.type || 'audio/webm' });
      const result = await this.client.transcribe({ itemId: session.itemId, requestId: session.requestId, audio }, { signal: session.controller.signal });
      if (this.current !== session) return;
      if (result.text.trim()) this.onTranscript({ itemId: session.itemId, requestId: session.requestId, text: result.text.trim() });
      if (this.current !== session) return;
      this.state(session, 'idle', 'Voice instruction added. Review it before sending.'); this.cleanup(session); this.current = null;
    } catch (error) { if (this.current === session) this.fail(session, error); }
  }
  fail(session, error) {
    if (this.current !== session) return;
    this.state(session, 'error', error.message); this.onError(error, { itemId: session.itemId, requestId: session.requestId });
    this.current = null; this.cleanup(session);
  }
  cleanup(session) {
    clearTimeout(session.timer); session.controller.abort();
    if (session.recognition) { session.recognition.onstart = session.recognition.onresult = session.recognition.onerror = session.recognition.onend = null; try { session.recognition.abort(); } catch { /* Already stopped. */ } }
    if (session.recorder) { session.recorder.ondataavailable = session.recorder.onerror = session.recorder.onstop = null; if (session.recorder.state !== 'inactive') try { session.recorder.stop(); } catch { /* Already stopped. */ } }
    session.stream?.getTracks().forEach(track => track.stop()); session.stream = null; session.chunks = [];
  }
  cancel() {
    const session = this.current; if (!session) return;
    this.state(session, 'idle', 'Voice input stopped.'); this.current = null; this.cleanup(session);
  }
}
