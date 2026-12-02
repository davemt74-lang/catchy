/** Browser media preparation only. No camera, video capture, persistence,
 * landmark inference or event dispatch. All media positions remain seconds on
 * the source video timeline; wall time is used only as a cancellation bound. */
const finite = value => typeof value === 'number' && Number.isFinite(value);
const aborted = signal => signal?.reason instanceof Error ? signal.reason
  : new DOMException(typeof signal?.reason === 'string' ? signal.reason : 'Recorded media operation was cancelled.', 'AbortError');
const ranges = value => {
  const result = [];
  for (let i = 0; i < Math.min(value?.length || 0, 8); i++) {
    try { result.push({ start_ms: value.start(i) * 1000, end_ms: value.end(i) * 1000 }); } catch { break; }
  }
  return result;
};
export function recordedMediaDiagnostics(video) {
  return { current_time_ms: finite(video?.currentTime) ? video.currentTime * 1000 : null,
    duration_ms: finite(video?.duration) ? video.duration * 1000 : String(video?.duration),
    ready_state: video?.readyState ?? null, seeking: !!video?.seeking, ended: !!video?.ended,
    seekable: ranges(video?.seekable), buffered: ranges(video?.buffered) };
}
function failure(message, video, name = 'Error') {
  const error = new Error(`${message} Media diagnostics: ${JSON.stringify(recordedMediaDiagnostics(video))}`);
  error.name = name; return error;
}

/** Native MediaRecorder WebM can omit duration/cues until its tail has been
 * decoded. Warm it through once, muted and bounded, before repeated seeking.
 * This is indexing, not analysis or review completion. The caller retains its
 * Blob/URL and must still seek to the desired review position afterwards.
 * Resolves {durationMs, method:'metadata'|'warm-through', diagnostics}. */
export async function prepareRecordedMedia(video, { durationMs, signal, timeoutMs = 25000,
  setTimer = globalThis.setTimeout?.bind(globalThis), clearTimer = globalThis.clearTimeout?.bind(globalThis),
  onProgress = () => {} } = {}) {
  if (!video || video.srcObject || !finite(durationMs) || durationMs <= 0 || durationMs > 16000)
    throw new Error('Recorded media preparation requires one bounded local video.');
  if (signal?.aborted) throw aborted(signal);
  if (finite(video.duration) && video.duration > 0)
    return { durationMs: Math.min(durationMs, video.duration * 1000), method: 'metadata', diagnostics: recordedMediaDiagnostics(video) };
  if (typeof video.play !== 'function') throw failure('This browser cannot index the recorded video.', video);
  const previousRate = video.playbackRate, previousMuted = video.muted;
  return new Promise((resolve, reject) => {
    let settled = false, timer = null;
    const finish = error => {
      if (settled) return; settled = true;
      if (timer !== null) clearTimer(timer);
      video.removeEventListener('ended', onEnded); video.removeEventListener('timeupdate', onTime);
      video.removeEventListener('error', onError); signal?.removeEventListener('abort', onAbort);
      try { video.pause(); } catch { /* Caller still owns cleanup. */ }
      try { video.playbackRate = previousRate; video.muted = previousMuted; } catch { /* Detached media. */ }
      if (error) reject(error);
      else {
        const observedDuration = finite(video.duration) && video.duration > 0 ? video.duration * 1000
          : video.ended && finite(video.currentTime) && video.currentTime > 0 ? video.currentTime * 1000 : durationMs;
        resolve({ durationMs: Math.min(durationMs, observedDuration), method: 'warm-through', diagnostics: recordedMediaDiagnostics(video) });
      }
    };
    const onEnded = () => finish();
    const onError = () => finish(failure('The recorded video failed while preparing seekable frames.', video));
    const onAbort = () => finish(aborted(signal));
    const onTime = () => {
      try { onProgress({ state: 'indexing', mediaTimeMs: video.currentTime * 1000, durationMs }); } catch { /* Observer only. */ }
      // Do not decode beyond the bounded attachment even if its container
      // advertises an unbounded timeline. No position is fabricated here.
      if (finite(video.currentTime) && video.currentTime * 1000 >= durationMs + 250) finish();
    };
    video.addEventListener('ended', onEnded); video.addEventListener('timeupdate', onTime); video.addEventListener('error', onError);
    signal?.addEventListener('abort', onAbort, { once: true });
    timer = setTimer(() => finish(failure('Preparing the recorded video timed out.', video, 'TimeoutError')), timeoutMs);
    try {
      video.muted = true;
      try { video.playbackRate = 4; } catch { video.playbackRate = 1; }
      Promise.resolve(video.play()).catch(error => finish(failure(`Recorded-video indexing playback failed: ${error.message}`, video)));
      if (signal?.aborted) onAbort();
    } catch (error) { finish(error); }
  });
}

/** A completed seek may clamp to a nonzero first PTS or the media boundary.
 * That is valid: callers must use actual frame mediaTime, never assume target
 * equality. No whole-frame or exact-seek accuracy is implied by this helper. */
export async function seekRecordedMedia(video, timeMs, { signal, timeoutMs = 10000,
  setTimer = globalThis.setTimeout?.bind(globalThis), clearTimer = globalThis.clearTimeout?.bind(globalThis) } = {}) {
  if (!video || video.srcObject || !finite(timeMs) || timeMs < 0 || timeMs > 16000) throw new Error('Invalid bounded recorded-video seek.');
  if (signal?.aborted) throw aborted(signal);
  if (!video.seeking && video.readyState >= 2 && Math.abs(video.currentTime * 1000 - timeMs) < .001) return recordedMediaDiagnostics(video);
  return new Promise((resolve, reject) => {
    let settled = false, seeked = false, timer = null;
    const finish = error => {
      if (settled) return; settled = true;
      if (timer !== null) clearTimer(timer);
      video.removeEventListener('seeked', onSeeked); video.removeEventListener('loadeddata', onData); video.removeEventListener('canplay', onData);
      video.removeEventListener('error', onError); signal?.removeEventListener('abort', onAbort);
      if (error) reject(error); else resolve(recordedMediaDiagnostics(video));
    };
    const onData = () => { if (seeked && !video.seeking && video.readyState >= 2) finish(); };
    const onSeeked = () => { seeked = true; onData(); };
    const onError = () => finish(failure('The recorded video could not decode the requested frame.', video));
    const onAbort = () => finish(aborted(signal));
    video.addEventListener('seeked', onSeeked); video.addEventListener('loadeddata', onData); video.addEventListener('canplay', onData);
    video.addEventListener('error', onError); signal?.addEventListener('abort', onAbort, { once: true });
    timer = setTimer(() => finish(failure('Decoding a recorded-video frame timed out.', video, 'TimeoutError')), timeoutMs);
    try { video.pause(); video.currentTime = timeMs / 1000; if (signal?.aborted) onAbort(); } catch (error) { finish(error); }
  });
}
