// Text to speech for the teacher: runs the Kokoro voice model in this browser
// (free, no account) and encodes the result as MP3.
// The model (~90 MB) is downloaded from Hugging Face the first time and then
// kept in the browser's cache.
(function () {
  'use strict';

  const MODEL_ID = 'onnx-community/Kokoro-82M-v1.0-ONNX';

  const VOICES = [
    { id: 'af_heart', name: 'Heart — American woman' },
    { id: 'af_bella', name: 'Bella — American woman' },
    { id: 'am_michael', name: 'Michael — American man' },
    { id: 'am_fenrir', name: 'Fenrir — American man' },
    { id: 'bf_emma', name: 'Emma — British woman' },
    { id: 'bm_george', name: 'George — British man' },
  ];

  let ttsPromise = null;
  let lamePromise = null;

  function scriptBase() {
    const s = document.currentScript || document.querySelector('script[src*="js/tts.js"]');
    return new URL('..', s ? s.src : location.href).href;
  }
  const BASE = scriptBase();

  function loadLame() {
    if (window.lamejs) return Promise.resolve();
    if (!lamePromise) {
      lamePromise = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = `${BASE}vendor/lamejs-1.2.1.min.js`;
        s.onload = resolve;
        s.onerror = () => { lamePromise = null; reject(new Error('Could not load the MP3 encoder')); };
        document.head.appendChild(s);
      });
    }
    return lamePromise;
  }

  // onProgress(fraction 0..1) while the model downloads.
  function load(onProgress) {
    if (!ttsPromise) {
      const files = new Map();
      ttsPromise = (async () => {
        const mod = await import(`${BASE}vendor/kokoro-js-1.2.1.web.js`);
        const tts = await mod.KokoroTTS.from_pretrained(MODEL_ID, {
          dtype: 'q8',
          device: 'wasm',
          progress_callback: (p) => {
            if (!onProgress || p.status !== 'progress' || !p.total) return;
            files.set(p.file, { loaded: p.loaded, total: p.total });
            let loaded = 0; let total = 0;
            files.forEach((f) => { loaded += f.loaded; total += f.total; });
            onProgress(total ? loaded / total : 0);
          },
        });
        await loadLame();
        return tts;
      })();
      ttsPromise.catch(() => { ttsPromise = null; });
    }
    return ttsPromise;
  }

  function toMp3(samples, sampleRate) {
    const enc = new window.lamejs.Mp3Encoder(1, sampleRate, 64);
    const pcm = new Int16Array(samples.length);
    for (let i = 0; i < samples.length; i++) {
      const v = Math.max(-1, Math.min(1, samples[i]));
      pcm[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
    }
    const parts = [];
    const BLOCK = 1152;
    for (let i = 0; i < pcm.length; i += BLOCK) {
      const buf = enc.encodeBuffer(pcm.subarray(i, i + BLOCK));
      if (buf.length) parts.push(new Uint8Array(buf));
    }
    const end = enc.flush();
    if (end.length) parts.push(new Uint8Array(end));
    return new Blob(parts, { type: 'audio/mpeg' });
  }

  // Long texts are split into sentences, spoken one after another with a
  // short pause, and joined.
  async function speak(text, voice, speed, onProgress) {
    const tts = await load(onProgress);
    const sentences = String(text).replace(/\s+/g, ' ').trim()
      .match(/[^.!?]+[.!?]+["')\]]*|[^.!?]+$/g) || [];
    const chunks = [];
    let rate = 24000;
    for (const sentence of sentences.map((x) => x.trim()).filter(Boolean)) {
      const audio = await tts.generate(sentence, { voice, speed });
      rate = audio.sampling_rate;
      chunks.push(audio.audio);
      chunks.push(new Float32Array(Math.round(rate * 0.35)));
    }
    if (!chunks.length) throw new Error('Type the text to read out first.');
    const total = chunks.reduce((n, c) => n + c.length, 0);
    const all = new Float32Array(total);
    let off = 0;
    chunks.forEach((c) => { all.set(c, off); off += c.length; });
    return { blob: toMp3(all, rate), seconds: total / rate };
  }

  window.COBE = window.COBE || {};
  window.COBE.tts = { VOICES, load, speak, isLoaded: () => !!ttsPromise };
})();
