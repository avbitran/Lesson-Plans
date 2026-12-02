// Microphone access, level meter and audio recording.
(function () {
  'use strict';

  const MIME_CANDIDATES = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];

  function pickMime() {
    if (!window.MediaRecorder) return null;
    for (const m of MIME_CANDIDATES) {
      try { if (MediaRecorder.isTypeSupported(m)) return m; } catch (e) { /* ignore */ }
    }
    return ''; // let the browser choose
  }

  function extForMime(mime) {
    const m = String(mime || '');
    if (m.includes('mp4') || m.includes('aac')) return 'm4a';
    if (m.includes('ogg')) return 'ogg';
    if (m.includes('wav')) return 'wav';
    return 'webm';
  }

  function supportProblem() {
    if (!window.isSecureContext) {
      return 'Recording needs a secure (https://) page. Open the app from its https:// address.';
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return 'This browser cannot use the microphone. Try an up-to-date Chrome, Safari, Edge or Firefox.';
    }
    if (!window.MediaRecorder) {
      return 'This browser cannot record audio. Update the browser (on iPhone: iOS 14.3 or newer).';
    }
    return null;
  }

  // Opens the microphone once for the whole test.
  async function openMic() {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });

    let ctx = null;
    let analyser = null;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      ctx = new AC();
      const src = ctx.createMediaStreamSource(stream);
      analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      src.connect(analyser);
    } catch (e) { /* the meter is optional */ }

    const buf = analyser ? new Uint8Array(analyser.fftSize) : null;

    return {
      stream,
      // 0..1 loudness, for the level meter
      level() {
        if (!analyser) return 0;
        if (ctx.state === 'suspended') ctx.resume();
        analyser.getByteTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) { const v = (buf[i] - 128) / 128; sum += v * v; }
        return Math.min(1, Math.sqrt(sum / buf.length) * 4);
      },
      close() {
        stream.getTracks().forEach((t) => t.stop());
        if (ctx) ctx.close().catch(() => {});
      },
    };
  }

  // Records one answer from an open mic. Resolves {blob, mime, duration} on stop().
  function startRecording(mic) {
    const preferred = pickMime();
    const opts = { audioBitsPerSecond: 48000 };
    if (preferred) opts.mimeType = preferred;
    let rec;
    try { rec = new MediaRecorder(mic.stream, opts); } catch (e) { rec = new MediaRecorder(mic.stream); }

    const chunks = [];
    const started = performance.now();
    let resolveDone, rejectDone;
    const done = new Promise((res, rej) => { resolveDone = res; rejectDone = rej; });

    rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    rec.onerror = (e) => rejectDone(e.error || new Error('Recording failed'));
    rec.onstop = () => {
      const mime = rec.mimeType || preferred || 'audio/webm';
      const blob = new Blob(chunks, { type: mime });
      resolveDone({ blob, mime, duration: (performance.now() - started) / 1000 });
    };
    rec.start(1000);

    return {
      elapsed: () => (performance.now() - started) / 1000,
      stop() {
        if (rec.state !== 'inactive') rec.stop();
        return done;
      },
      done,
    };
  }

  window.COBE = window.COBE || {};
  Object.assign(window.COBE, { openMic, startRecording, supportProblem, extForMime });
})();
