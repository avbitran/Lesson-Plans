// COBE Practice — app screens and routing.
(function () {
  'use strict';

  const C = window.COBE;
  const cfg = window.COBE_CONFIG || {};
  const LIVE = !!(cfg.supabaseUrl && cfg.supabaseAnonKey);
  let api = null;

  const root = document.getElementById('app');
  let cleanup = []; // functions to run when leaving a screen

  // ---------------------------------------------------------------------------
  // Small DOM helpers
  // ---------------------------------------------------------------------------

  function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v == null || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
        else if (k === 'value') el.value = v;
        else if (v === true) el.setAttribute(k, '');
        else el.setAttribute(k, v);
      }
    }
    for (const c of children.flat(Infinity)) {
      if (c == null || c === false) continue;
      el.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return el;
  }

  function mount(...nodes) {
    root.replaceChildren(...nodes.flat(Infinity).filter((n) => n != null && n !== false));
    window.scrollTo(0, 0);
    const first = root.querySelector('[autofocus]');
    if (first && window.matchMedia('(pointer: fine)').matches) first.focus();
  }

  function runCleanup() {
    const fns = cleanup; cleanup = [];
    fns.forEach((fn) => { try { fn(); } catch (e) { /* ignore */ } });
  }

  function go(hash) {
    if (location.hash === hash) route(); else location.hash = hash;
  }

  function errorText(e) {
    const msg = (e && e.message) || String(e);
    if (/Database error saving new user|sign-up is closed/i.test(msg)) return 'Teacher sign-up is closed. Use “I already have an account” to sign in.';
    if (/Failed to fetch|NetworkError|Load failed|did not answer in time/i.test(msg)) return 'No connection to the server. Check the internet and try again.';
    return msg;
  }

  function notice(kind, text) {
    return h('div', { class: `notice notice-${kind}`, role: kind === 'error' ? 'alert' : 'status' }, text);
  }

  function loading(text) {
    return h('div', { class: 'loading' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), text || 'Loading…');
  }

  function fmtCode(code) {
    const c = String(code || '');
    return c.length === 8 ? `${c.slice(0, 4)}-${c.slice(4)}` : c;
  }

  function fmtTime(s) {
    s = Math.max(0, Math.ceil(s));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  function fmtDate(iso) {
    if (!iso) return '';
    return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  }

  function isAudioFile(pathOrUrl) {
    return /\.(mp3|m4a|aac|wav|oga|ogg|opus|weba)(\?|$)/i.test(String(pathOrUrl || ''));
  }

  function youtubeId(url) {
    const m = String(url || '').match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/);
    return m ? m[1] : null;
  }

  // Chrome's recordings carry no duration, which breaks the seek bar.
  // Jumping far ahead once makes the browser work out the real length.
  function audioPlayer(src) {
    const a = h('audio', { controls: true, preload: 'metadata', src, class: 'audio' });
    a.addEventListener('loadedmetadata', function fix() {
      a.removeEventListener('loadedmetadata', fix);
      if (a.duration !== Infinity && !Number.isNaN(a.duration)) return;
      const reset = () => { a.removeEventListener('timeupdate', reset); a.currentTime = 0; };
      a.addEventListener('timeupdate', reset);
      a.currentTime = 1e101;
    });
    return a;
  }

  function copyButton(text, label) {
    const btn = h('button', { class: 'btn btn-quiet btn-small', type: 'button' }, label || 'Copy');
    btn.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(text); btn.textContent = 'Copied'; }
      catch (e) { btn.textContent = 'Copy failed'; }
      setTimeout(() => { btn.textContent = label || 'Copy'; }, 1500);
    });
    return btn;
  }

  function header(opts) {
    opts = opts || {};
    return h('header', { class: 'topbar' },
      h('a', { class: 'brand', href: opts.teacher ? '#/teacher' : '#/' },
        h('span', { class: 'brand-mark', 'aria-hidden': 'true' }, '●'), 'COBE Practice'),
      opts.right || null);
  }

  function demoBanner() {
    if (LIVE) return null;
    return h('div', { class: 'demo-banner' },
      h('strong', null, 'Demo mode'),
      ' — everything is saved only in this browser. Connect Supabase in config.js so students can use their own phones.');
  }

  function page(...children) {
    return h('div', { class: 'page' }, ...children);
  }

  // Remember feedback codes on this device so students can find them again.
  const MY_CODES_KEY = 'cobe-my-codes';
  function myCodes() {
    try { return JSON.parse(localStorage.getItem(MY_CODES_KEY)) || []; } catch (e) { return []; }
  }
  function rememberCode(entry) {
    try {
      const list = myCodes().filter((x) => x.code !== entry.code);
      list.unshift(entry);
      localStorage.setItem(MY_CODES_KEY, JSON.stringify(list.slice(0, 10)));
    } catch (e) { /* storage unavailable */ }
  }

  // ---------------------------------------------------------------------------
  // Student: home
  // ---------------------------------------------------------------------------

  function viewHome() {
    const classInput = h('input', {
      id: 'class-code', class: 'code-input', autocomplete: 'off', autocapitalize: 'characters',
      spellcheck: 'false', maxlength: '8', placeholder: 'ABC123', autofocus: true, 'aria-label': 'Class code',
    });
    const fbInput = h('input', {
      id: 'feedback-code', class: 'code-input', autocomplete: 'off', autocapitalize: 'characters',
      spellcheck: 'false', maxlength: '9', placeholder: 'ABCD-EFGH', 'aria-label': 'Feedback code',
    });

    const recent = myCodes();

    mount(
      header({ right: h('a', { class: 'link-quiet', href: '#/teacher' }, 'Teacher') }),
      demoBanner(),
      page(
        h('h1', { class: 'hero-title' }, 'Practise for the COBE'),
        h('p', { class: 'lead' }, 'Watch the video, answer out loud, and your teacher will listen and give you feedback.'),

        h('form', {
          class: 'card stack',
          onsubmit: (e) => {
            e.preventDefault();
            const v = classInput.value.trim().toUpperCase();
            if (v) go(`#/join/${encodeURIComponent(v)}`);
          },
        },
        h('label', { for: 'class-code', class: 'card-title' }, 'Start a test'),
        h('p', { class: 'muted' }, 'Type the class code your teacher gave you.'),
        classInput,
        h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, 'Continue')),

        h('form', {
          class: 'card stack',
          onsubmit: (e) => {
            e.preventDefault();
            const v = fbInput.value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
            if (v) go(`#/feedback/${encodeURIComponent(v)}`);
          },
        },
        h('label', { for: 'feedback-code', class: 'card-title' }, 'See my feedback'),
        h('p', { class: 'muted' }, 'Type the feedback code you got when you finished a test.'),
        fbInput,
        h('button', { class: 'btn btn-secondary btn-block', type: 'submit' }, 'Show feedback')),

        recent.length ? h('section', { class: 'card stack' },
          h('h2', { class: 'card-title' }, 'Tests done on this device'),
          h('ul', { class: 'plain-list' }, recent.map((r) => h('li', null,
            h('a', { class: 'row-link', href: `#/feedback/${r.code}` },
              h('span', null, h('strong', null, r.title || 'Test'), h('br'), h('span', { class: 'muted small' }, r.name || '')),
              h('span', { class: 'mono' }, fmtCode(r.code))))))) : null,
      ),
    );
  }

  // ---------------------------------------------------------------------------
  // Student: join a class
  // ---------------------------------------------------------------------------

  async function viewJoin(code) {
    mount(header(), demoBanner(), page(loading('Finding your class…')));
    let cls;
    try { cls = await api.classByCode(code); }
    catch (e) { return mount(header(), page(notice('error', errorText(e)), h('a', { class: 'btn btn-secondary', href: '#/' }, 'Back'))); }

    if (!cls) {
      return mount(header(), demoBanner(), page(
        notice('error', `No class has the code “${code}”. Check the code and try again.`),
        h('a', { class: 'btn btn-secondary', href: '#/' }, 'Back')));
    }

    const nameInput = h('input', {
      id: 'student-name', autocomplete: 'name', maxlength: '80', placeholder: 'First and last name', autofocus: true,
    });
    const msg = h('div');

    const start = async (test, btn) => {
      const name = nameInput.value.trim();
      msg.replaceChildren();
      if (!name) {
        msg.append(notice('error', 'Write your name first, so your teacher knows whose answers these are.'));
        nameInput.focus();
        return;
      }
      btn.disabled = true; btn.textContent = 'Starting…';
      try {
        const s = await api.startSubmission(code, test.id, name);
        rememberCode({ code: s.feedback_code, title: s.test.title, name: s.student_name });
        go(`#/take/${s.submission_id}`);
      } catch (e) {
        msg.append(notice('error', errorText(e)));
        btn.disabled = false; btn.textContent = 'Start';
      }
    };

    mount(
      header(), demoBanner(),
      page(
        h('p', { class: 'eyebrow' }, 'Class'),
        h('h1', null, cls.class_name),
        h('div', { class: 'card stack' },
          h('label', { for: 'student-name', class: 'card-title' }, 'Your name'),
          nameInput),
        msg,
        h('h2', null, 'Choose a test'),
        cls.tests.length === 0
          ? notice('info', 'There are no open tests in this class yet. Ask your teacher.')
          : h('div', { class: 'stack' }, cls.tests.map((t) => {
            const btn = h('button', { class: 'btn btn-primary', type: 'button' }, 'Start');
            btn.addEventListener('click', () => start(t, btn));
            return h('div', { class: 'card test-card' },
              h('div', null,
                h('h3', null, t.title),
                h('p', { class: 'muted small' }, `${t.question_count} video${t.question_count === 1 ? '' : 's'}`)),
              btn);
          })),
      ),
    );
  }

  // ---------------------------------------------------------------------------
  // Student: take a test
  // ---------------------------------------------------------------------------

  // A video (uploaded file, direct link or YouTube) that can be locked while
  // the student records. Returns { el, lock(bool) }.
  async function lockableMedia(path, url, title, isLocked, onEnd) {
    const yt = url && youtubeId(url);
    if (yt) {
      const frame = h('iframe', {
        src: `https://www.youtube-nocookie.com/embed/${yt}?rel=0&modestbranding=1&playsinline=1&enablejsapi=1`,
        title, allow: 'autoplay; encrypted-media; picture-in-picture', allowfullscreen: true,
      });
      const cover = h('div', { class: 'media-cover', hidden: true });
      return {
        el: h('div', { class: 'video-frame' }, frame, cover),
        lock(locked) {
          cover.hidden = !locked;
          if (locked && frame.contentWindow) {
            frame.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'pauseVideo', args: [] }), '*');
          }
        },
      };
    }
    let src = null;
    try { src = path ? await api.videoUrl(path) : url; } catch (e) { /* shown below */ }
    if (!src) return { el: notice('error', 'The video could not be loaded. Tell your teacher.'), lock() {} };
    if (isAudioFile(path || url)) {
      const audio = audioPlayer(src); // fixes the unknown length of browser-recorded audio
      audio.preload = 'auto'; audio.title = title; audio.setAttribute('controlslist', 'nodownload');
      audio.addEventListener('play', () => { if (isLocked()) audio.pause(); });
      onEnd(() => { audio.pause(); audio.removeAttribute('src'); audio.load(); });
      const box = h('div', { class: 'card stack audio-q' }, h('p', { class: 'audio-q-title' }, '🔊 Listen to the question'), audio);
      return {
        el: box,
        lock(locked) {
          if (locked) audio.pause();
          audio.classList.toggle('locked', locked);
        },
      };
    }
    const video = h('video', { src, controls: true, playsinline: true, 'webkit-playsinline': true, preload: 'auto', controlslist: 'nodownload', class: 'video-el', title });
    video.addEventListener('play', () => { if (isLocked()) video.pause(); });
    onEnd(() => { video.pause(); video.removeAttribute('src'); video.load(); });
    return {
      el: h('div', { class: 'video-frame' }, video),
      lock(locked) {
        if (locked) video.pause();
        video.controls = !locked;
        video.classList.toggle('locked', locked);
      },
    };
  }

  // preview = { test, questions } when the teacher tries a test: same screens,
  // nothing is sent to the server.
  async function viewTake(subId, preview) {
    let s;
    if (preview) {
      s = {
        submission_id: null, feedback_code: '', student_name: 'Preview', status: 'in_progress',
        test: preview.test, questions: preview.questions, answered: [],
      };
    } else {
      mount(header(), page(loading('Loading the test…')));
      try { s = await api.getSession(subId); }
      catch (e) { return mount(header(), page(notice('error', errorText(e)), h('a', { class: 'btn btn-secondary', href: '#/' }, 'Home'))); }
      if (!s) return mount(header(), page(notice('error', 'This test could not be found.'), h('a', { class: 'btn btn-secondary', href: '#/' }, 'Home')));
      if (s.status === 'submitted') return go(`#/done/${s.feedback_code}`);
    }

    const answered = new Set(s.answered);
    const total = s.questions.length;
    const previewAnswers = [];
    let mic = null;
    let meterRaf = 0;
    cleanup.push(() => {
      cancelAnimationFrame(meterRaf);
      if (mic) mic.close();
    });

    // Resources made for one exam step (video, recorder, timers) are released
    // when the next step is shown; resources for the whole test on leaving.
    let stepFns = [];
    let pendingFns = [];
    const onStepEnd = (fn) => pendingFns.push(fn);
    cleanup.push(() => { stepFns.concat(pendingFns).forEach((fn) => { try { fn(); } catch (e) { /* ignore */ } }); });

    const backToTest = preview ? h('a', { class: 'btn btn-quiet btn-small', href: `#/teacher/test/${preview.test.id}` }, 'Exit preview') : null;

    const shell = (stepLabel, ...body) => {
      const prev = stepFns;
      stepFns = pendingFns;
      pendingFns = [];
      prev.forEach((fn) => { try { fn(); } catch (e) { /* ignore */ } });
      mount(
        header({ teacher: !!preview, right: preview ? backToTest : h('span', { class: 'muted small' }, s.student_name) }),
        preview ? h('div', { class: 'demo-banner' }, h('strong', null, 'Preview'), ' — this is what students see. Nothing is saved.') : null,
        page(
          h('div', { class: 'exam-head' },
            h('p', { class: 'eyebrow' }, s.test.title),
            stepLabel ? h('p', { class: 'step' }, stepLabel) : null,
            total ? h('div', { class: 'progress', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(total), 'aria-valuenow': String(answered.size) },
              h('span', { style: `width:${(answered.size / total) * 100}%` })) : null),
          ...body));
    };

    function meter() {
      const bar = h('span');
      const el = h('div', { class: 'meter', 'aria-hidden': 'true' }, bar);
      const tick = () => {
        if (mic) bar.style.width = `${Math.round(mic.level() * 100)}%`;
        meterRaf = requestAnimationFrame(tick);
      };
      cancelAnimationFrame(meterRaf);
      meterRaf = requestAnimationFrame(tick);
      return el;
    }

    // ----- intro + microphone check -----
    function intro() {
      const problem = C.supportProblem();
      const resumeNote = answered.size
        ? notice('info', `Welcome back. You already answered ${answered.size} of ${total} videos; you will continue from where you stopped.`)
        : null;
      const msg = h('div');
      const startBtn = h('button', { class: 'btn btn-primary btn-block btn-large', type: 'button' }, 'Allow microphone and start');

      startBtn.addEventListener('click', async () => {
        msg.replaceChildren();
        startBtn.disabled = true; startBtn.textContent = 'Asking for the microphone…';
        try {
          mic = await C.openMic();
          micCheck();
        } catch (e) {
          startBtn.disabled = false; startBtn.textContent = 'Try again';
          msg.append(notice('error', e && e.name === 'NotAllowedError'
            ? 'The microphone is blocked. Allow microphone access for this site in the browser settings, then try again.'
            : `The microphone could not start: ${errorText(e)}`));
        }
      });

      shell(null,
        h('h1', null, s.test.title),
        resumeNote,
        s.test.instructions ? h('div', { class: 'card prose' }, s.test.instructions) : null,
        h('div', { class: 'card stack' },
          h('h2', { class: 'card-title' }, 'How it works'),
          h('ol', { class: 'steps' },
            h('li', null, 'Watch the video and listen to the question. You can watch it as many times as you like.'),
            h('li', null, 'Press “Record” and answer. You can pause once and continue, or start again from the beginning.'),
            h('li', null, 'Listen to your answer, then press “Submit answer”.')),
          h('p', { class: 'muted small' }, 'Use headphones if you can, and find a quiet place.')),
        preview ? null : h('div', { class: 'card stack' },
          h('p', { class: 'small muted' }, 'Your feedback code (write it down):'),
          h('p', { class: 'code-display' }, fmtCode(s.feedback_code))),
        problem ? notice('error', problem) : startBtn,
        preview ? h('button', {
          class: 'btn btn-secondary btn-block', type: 'button',
          onclick: () => { mic = null; nextQuestion(); },
        }, 'Continue without a microphone (preview only)') : null,
        msg);
    }

    function micCheck() {
      const next = h('button', { class: 'btn btn-primary btn-block btn-large', type: 'button', onclick: () => nextQuestion() }, 'My microphone works — start the test');
      shell('Microphone check',
        h('div', { class: 'card stack center' },
          h('h2', { class: 'card-title' }, 'Say something'),
          h('p', { class: 'muted' }, 'Count from one to five out loud. The bar should move when you speak.'),
          meter()),
        next);
    }

    function nextQuestion() {
      const idx = s.questions.findIndex((q) => !answered.has(q.id));
      if (idx === -1) return finish();
      answerScreen(idx);
    }

    // ----- one video + its answer, on one screen -----
    async function answerScreen(idx) {
      const q = s.questions[idx];
      const limit = q.answer_seconds;

      // Videos (an optional clip, then the question): free to replay, but
      // locked while recording so their sound does not end up in the answer.
      const lockNote = h('div', { class: 'video-lock', hidden: true }, 'The video or audio is paused while you record. Pause or stop the recording to play it again.');
      const clip = (q.clip_path || q.clip_url)
        ? await lockableMedia(q.clip_path, q.clip_url, 'Clip', () => state === 'recording', onStepEnd) : null;
      const main = (q.video_path || q.video_url)
        ? await lockableMedia(q.video_path, q.video_url, 'Question video', () => state === 'recording', onStepEnd) : null;
      const medias = [clip, main].filter(Boolean);
      const media = clip
        ? [h('div', { class: 'media-block' }, h('span', { class: 'media-tag' }, 'Clip'), clip.el),
          main ? h('div', { class: 'media-block' }, h('span', { class: 'media-tag' }, `Question ${idx + 1}`), main.el) : null]
        : main && main.el;
      const setVideoLocked = (locked) => {
        medias.forEach((m) => m.lock(locked));
        lockNote.hidden = !locked || medias.length === 0;
      };

      // Recorder state machine: idle → recording ⇄ paused → done → (submit)
      let state = 'idle';
      let rec = null;
      let pausesLeft = 1;
      let result = null;
      let tick = null;
      let audioUrl = null;
      const panel = h('div', { class: 'card stack center recorder' });
      const stopTick = () => { if (tick) { clearInterval(tick); tick = null; } };
      onStepEnd(() => {
        stopTick();
        if (rec) rec.discard();
        if (audioUrl) URL.revokeObjectURL(audioUrl);
      });

      const btn = (cls, text, onclick) => h('button', { class: `btn ${cls}`, type: 'button', onclick }, text);

      function startOver() {
        if (state !== 'idle' && !confirm('Delete this recording and start again from the beginning?')) return;
        stopTick();
        if (rec) { rec.discard(); rec = null; }
        result = null;
        pausesLeft = 1;
        render('idle');
      }

      function startRecording() {
        try { rec = C.startRecording(mic); }
        catch (e) { panel.replaceChildren(notice('error', `Recording could not start: ${errorText(e)}`), btn('btn-primary', 'Try again', () => render('idle'))); return; }
        render('recording');
      }

      async function stopRecording() {
        stopTick();
        const r = rec;
        rec = null;
        panel.replaceChildren(loading('Finishing the recording…'));
        try {
          result = await r.stop();
          render('done');
        } catch (e) {
          panel.replaceChildren(notice('error', `Recording failed: ${errorText(e)}`), btn('btn-primary', 'Record again', () => render('idle')));
        }
      }

      function timeLeftText() { return fmtTime(limit - (rec ? rec.elapsed() : 0)); }

      function render(next) {
        state = next;
        stopTick();
        panel.toggleAttribute('data-unsaved', state !== 'idle');
        setVideoLocked(state === 'recording');

        if (state === 'idle' && !mic) {
          const last = answered.size === total - 1;
          panel.replaceChildren(
            h('p', { class: 'muted' }, 'No microphone — recording is skipped in this preview. Students see the Record button here.'),
            btn('btn-primary btn-block btn-large', last ? 'Finish preview' : 'Next video', () => { answered.add(q.id); nextQuestion(); }));
          return;
        }

        if (state === 'idle') {
          panel.replaceChildren(
            h('p', { class: 'muted' }, `When you are ready, press Record. You have up to ${fmtTime(limit)}.`),
            btn('btn-danger btn-large btn-record', '● Record', startRecording));
          return;
        }

        if (state === 'recording' || state === 'paused') {
          const time = h('p', { class: 'countdown recording' }, timeLeftText());
          const update = () => {
            const left = limit - rec.elapsed();
            time.textContent = fmtTime(left);
            time.classList.toggle('warn', left <= 15 && state === 'recording');
            if (left <= 0) stopRecording();
          };
          if (state === 'recording') tick = setInterval(update, 250);

          const pauseBtn = state === 'recording'
            ? (pausesLeft > 0 && rec.canPause
              ? btn('btn-secondary', 'Ⅱ Pause', () => { rec.pause(); pausesLeft -= 1; render('paused'); })
              : null)
            : btn('btn-primary', '● Continue recording', () => { rec.resume(); render('recording'); });

          panel.replaceChildren(
            state === 'recording'
              ? h('p', { class: 'rec-label' }, h('span', { class: 'rec-dot', 'aria-hidden': 'true' }), 'Recording')
              : h('p', { class: 'rec-label paused' }, 'Paused — you can watch the video again'),
            h('p', { class: 'muted small' }, 'Time left'),
            time,
            state === 'recording' ? meter() : h('div', { class: 'meter-space' }),
            h('div', { class: 'btn-row center' },
              pauseBtn,
              btn('btn-primary', '■ Stop', stopRecording)),
            h('p', { class: 'muted small' },
              state === 'recording' && pausesLeft === 0 ? 'You already used your pause. ' : '',
              state === 'recording' && pausesLeft > 0 ? 'You can pause once. ' : ''),
            btn('btn-quiet btn-small', '↺ Start again from the beginning', startOver));
          return;
        }

        // done: listen back, then submit or start again
        if (audioUrl) URL.revokeObjectURL(audioUrl);
        audioUrl = URL.createObjectURL(result.blob);
        const submitBtn = btn('btn-primary btn-block btn-large', idx === total - 1 && answered.size === total - 1 ? 'Submit answer and finish' : 'Submit answer', submit);
        const msg = h('div');
        panel.replaceChildren(
          h('p', { class: 'card-title' }, 'Listen to your answer'),
          audioPlayer(audioUrl),
          h('p', { class: 'muted small' }, `Length ${fmtTime(Math.floor(result.duration))}`),
          submitBtn,
          btn('btn-secondary btn-block', '↺ Record again from the beginning', startOver),
          msg);

        async function submit() {
          submitBtn.disabled = true;
          submitBtn.textContent = 'Saving your answer…';
          msg.replaceChildren();
          try {
            if (preview) previewAnswers[idx] = result;
            else await api.uploadRecording(s.submission_id, q.id, result.blob, result.mime, result.duration);
            answered.add(q.id);
            panel.removeAttribute('data-unsaved');
            nextQuestion();
          } catch (e) {
            const text = errorText(e);
            if (/already answered/i.test(text)) { answered.add(q.id); return nextQuestion(); }
            msg.append(notice('error', `Your answer was not saved: ${text} Your recording is still here — check the internet and press Submit again.`));
            submitBtn.disabled = false;
            submitBtn.textContent = 'Submit answer';
          }
        }
      }

      render('idle');
      const screenText = q.screen_text ? h('div', { class: 'card question-text' }, q.screen_text) : null;
      shell(`Question ${idx + 1} of ${total}`, media, screenText, lockNote, panel);
    }

    // ----- finish -----
    async function finish() {
      if (preview) {
        return shell('End of preview',
          notice('success', 'This is where a student would get their feedback code. Nothing was saved.'),
          h('div', { class: 'stack' }, s.questions.map((q, i) => h('div', { class: 'card stack' },
            h('p', { class: 'eyebrow' }, `Your answer to video ${i + 1}`),
            previewAnswers[i] ? audioPlayer(URL.createObjectURL(previewAnswers[i].blob)) : h('p', { class: 'muted' }, mic ? 'No answer.' : 'Not recorded (no microphone).')))),
          h('a', { class: 'btn btn-primary', href: `#/teacher/test/${preview.test.id}` }, 'Back to the test'));
      }
      shell('Finishing', h('div', { class: 'card' }, loading('Sending your test to the teacher…')));
      try {
        const code = await api.finishSubmission(s.submission_id);
        go(`#/done/${code}`);
      } catch (e) {
        shell('Finishing',
          notice('error', `The test could not be sent: ${errorText(e)}`),
          h('button', { class: 'btn btn-primary btn-block', type: 'button', onclick: finish }, 'Try again'));
      }
    }

    if (total === 0) {
      return shell(null, notice('info', preview ? 'This test has no videos yet.' : 'This test has no videos yet. Ask your teacher.'));
    }
    intro();
  }

  // ---------------------------------------------------------------------------
  // Student: done + feedback
  // ---------------------------------------------------------------------------

  function viewDone(code) {
    mount(header(), page(
      h('div', { class: 'card stack center done' },
        h('div', { class: 'big-check', 'aria-hidden': 'true' }, '✓'),
        h('h1', null, 'Well done — your test was sent'),
        h('p', null, 'Your teacher will listen to your answers. Use this code to see the feedback later:'),
        h('p', { class: 'code-display' }, fmtCode(code)),
        h('div', { class: 'btn-row center' }, copyButton(fmtCode(code), 'Copy code')),
        h('p', { class: 'muted small' }, 'Write it down or take a screenshot. It is also saved on this device.')),
      h('div', { class: 'btn-row' },
        h('a', { class: 'btn btn-secondary', href: '#/' }, 'Home'),
        h('a', { class: 'btn btn-primary', href: `#/feedback/${code}` }, 'Check feedback'))));
  }

  async function viewFeedback(code) {
    mount(header(), demoBanner(), page(loading('Looking up your feedback…')));
    let fb;
    try { fb = await api.getFeedback(code); }
    catch (e) { return mount(header(), page(notice('error', errorText(e)), h('a', { class: 'btn btn-secondary', href: '#/' }, 'Back'))); }
    if (!fb) {
      return mount(header(), demoBanner(), page(
        notice('error', `No test has the feedback code “${fmtCode(code)}”. Check the code and try again.`),
        h('a', { class: 'btn btn-secondary', href: '#/' }, 'Back')));
    }

    let body;
    if (fb.status !== 'submitted') {
      body = [
        notice('info', 'This test was started but not finished.'),
        h('button', {
          class: 'btn btn-primary btn-block', type: 'button',
          onclick: async () => {
            const sess = await api.resumeSubmission(code);
            if (sess) go(`#/take/${sess.submission_id}`);
          },
        }, 'Continue the test'),
      ];
    } else if (!fb.released) {
      body = [notice('info', 'Your teacher has not finished checking this test yet. Come back later.')];
    } else {
      body = [
        fb.grade ? h('div', { class: 'card grade-card' }, h('span', { class: 'muted' }, 'Grade'), h('strong', { class: 'grade' }, fb.grade)) : null,
        fb.overall_feedback ? h('div', { class: 'card stack' },
          h('h2', { class: 'card-title' }, 'Teacher’s feedback'),
          h('div', { class: 'prose' }, fb.overall_feedback)) : null,
        h('h2', null, 'Your answers'),
        h('div', { class: 'stack' }, fb.answers.map((a, i) => h('div', { class: 'card stack' },
          h('p', { class: 'eyebrow' }, `Video ${i + 1}`),
          !a.answered ? h('p', { class: 'muted' }, 'No answer recorded.')
            : a.comment ? h('div', { class: 'prose comment' }, a.comment)
              : h('p', { class: 'muted' }, 'No comment on this answer.')))),
      ];
    }

    mount(header(), demoBanner(), page(
      h('p', { class: 'eyebrow' }, fb.test_title),
      h('h1', null, `Feedback for ${fb.student_name}`),
      fb.submitted_at ? h('p', { class: 'muted small' }, `Sent ${fmtDate(fb.submitted_at)}`) : null,
      ...body,
      h('a', { class: 'btn btn-secondary', href: '#/' }, 'Home')));
  }

  // ---------------------------------------------------------------------------
  // Teacher
  // ---------------------------------------------------------------------------

  function teacherHeader(teacher) {
    return header({
      teacher: true,
      right: h('div', { class: 'topbar-right' },
        h('span', { class: 'muted small hide-narrow' }, teacher.email),
        h('button', {
          class: 'btn btn-quiet btn-small', type: 'button',
          onclick: async () => { await api.signOut(); go('#/teacher'); },
        }, 'Sign out')),
    });
  }

  function crumbs(...items) {
    return h('nav', { class: 'crumbs', 'aria-label': 'Breadcrumb' },
      items.map((it, i) => [i ? h('span', { 'aria-hidden': 'true' }, ' / ') : null,
        it.href ? h('a', { href: it.href }, it.label) : h('span', null, it.label)]));
  }

  async function requireTeacher() {
    const t = await api.getTeacher();
    if (!t) { viewSignIn(); return null; }
    return t;
  }

  function viewSignIn() {
    if (!LIVE) {
      return mount(header({ teacher: true }), demoBanner(), page(
        h('h1', null, 'Teacher area'),
        h('div', { class: 'card stack' },
          h('p', null, 'In demo mode there is no password. Your classes and the students’ answers stay in this browser.'),
          h('button', {
            class: 'btn btn-primary', type: 'button',
            onclick: async () => { await api.signIn(); go('#/teacher'); },
          }, 'Enter the demo teacher area'))));
    }

    let mode = 'in';
    const email = h('input', { type: 'email', id: 't-email', autocomplete: 'email', required: true, autofocus: true });
    const pw = h('input', { type: 'password', id: 't-pw', autocomplete: 'current-password', required: true, minlength: '8' });
    const msg = h('div');
    const submit = h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, 'Sign in');
    const toggle = h('button', { class: 'btn btn-quiet', type: 'button' }, 'First time? Create a teacher account');
    const title = h('h1', null, 'Teacher sign in');

    toggle.addEventListener('click', () => {
      mode = mode === 'in' ? 'up' : 'in';
      title.textContent = mode === 'in' ? 'Teacher sign in' : 'Create a teacher account';
      submit.textContent = mode === 'in' ? 'Sign in' : 'Create account';
      toggle.textContent = mode === 'in' ? 'First time? Create a teacher account' : 'I already have an account';
      pw.setAttribute('autocomplete', mode === 'in' ? 'current-password' : 'new-password');
      msg.replaceChildren();
    });

    const form = h('form', {
      class: 'card stack narrow',
      onsubmit: async (e) => {
        e.preventDefault();
        msg.replaceChildren();
        submit.disabled = true;
        try {
          if (mode === 'in') {
            await api.signIn(email.value.trim(), pw.value);
            go('#/teacher');
          } else {
            const r = await api.signUp(email.value.trim(), pw.value);
            if (r.needsConfirmation) msg.append(notice('success', 'Check your email and click the confirmation link, then sign in here.'));
            else go('#/teacher');
          }
        } catch (err) {
          msg.append(notice('error', errorText(err)));
        } finally { submit.disabled = false; }
      },
    },
    h('label', { for: 't-email' }, 'Email'), email,
    h('label', { for: 't-pw' }, 'Password'), pw,
    submit, msg, toggle);

    mount(header({ teacher: true }), page(title, form));
  }

  // ----- classes -----
  async function viewTeacherHome() {
    const teacher = await requireTeacher();
    if (!teacher) return;
    mount(teacherHeader(teacher), demoBanner(), page(loading()));
    let classes;
    try { classes = await api.listClasses(); }
    catch (e) { return mount(teacherHeader(teacher), page(notice('error', errorText(e)))); }

    const nameInput = h('input', { id: 'new-class', placeholder: 'e.g. 12th grade, 5 points – group B', maxlength: '120' });
    const msg = h('div');

    mount(teacherHeader(teacher), demoBanner(), page(
      h('h1', null, 'My classes'),
      classes.length === 0 ? notice('info', 'Create your first class. Each class gets a code that students type to see its tests.') : null,
      h('div', { class: 'grid' }, classes.map((c) => h('a', { class: 'card class-card', href: `#/teacher/class/${c.id}` },
        h('h2', { class: 'card-title' }, c.name),
        h('p', { class: 'muted small' }, 'Class code'),
        h('p', { class: 'mono big' }, c.join_code)))),
      h('form', {
        class: 'card stack',
        onsubmit: async (e) => {
          e.preventDefault();
          const name = nameInput.value.trim();
          if (!name) return;
          try { const c = await api.createClass(name); go(`#/teacher/class/${c.id}`); }
          catch (err) { msg.replaceChildren(notice('error', errorText(err))); }
        },
      },
      h('label', { for: 'new-class', class: 'card-title' }, 'New class'),
      h('div', { class: 'inline-form' }, nameInput, h('button', { class: 'btn btn-primary', type: 'submit' }, 'Create class')),
      msg)));
  }

  async function viewTeacherClass(id) {
    const teacher = await requireTeacher();
    if (!teacher) return;
    mount(teacherHeader(teacher), page(loading()));
    let cls, tests;
    try { [cls, tests] = await Promise.all([api.getClass(id), api.listTests(id)]); }
    catch (e) { return mount(teacherHeader(teacher), page(notice('error', errorText(e)))); }

    const link = `${location.origin}${location.pathname}#/join/${cls.join_code}`;
    const titleInput = h('input', { id: 'new-test', placeholder: 'e.g. Practice test 1 – Technology', maxlength: '200' });
    const msg = h('div');

    mount(teacherHeader(teacher), demoBanner(), page(
      crumbs({ label: 'My classes', href: '#/teacher' }, { label: cls.name }),
      h('div', { class: 'title-row' },
        h('h1', null, cls.name),
        h('div', { class: 'btn-row' },
          h('button', {
            class: 'btn btn-quiet btn-small', type: 'button',
            onclick: async () => {
              const n = prompt('Class name', cls.name);
              if (n && n.trim()) { await api.updateClass(id, { name: n.trim() }); route(); }
            },
          }, 'Rename'),
          h('button', {
            class: 'btn btn-quiet btn-small danger-text', type: 'button',
            onclick: async () => {
              if (!confirm(`Delete “${cls.name}” with all its tests and all student recordings? This cannot be undone.`)) return;
              await api.deleteClass(id); go('#/teacher');
            },
          }, 'Delete class'))),

      h('div', { class: 'card join-card' },
        h('div', null,
          h('p', { class: 'muted small' }, 'Students type this class code'),
          h('p', { class: 'code-display' }, cls.join_code)),
        h('div', { class: 'stack' },
          h('p', { class: 'muted small' }, 'or open this link:'),
          h('p', { class: 'mono small break' }, link),
          h('div', { class: 'btn-row' }, copyButton(cls.join_code, 'Copy code'), copyButton(link, 'Copy link')))),

      h('h2', null, 'Tests'),
      tests.length === 0 ? notice('info', 'No tests yet. Create one below. Students only see tests you mark as open.') : null,
      h('div', { class: 'stack' }, tests.map((t) => h('a', { class: 'card row-link', href: `#/teacher/test/${t.id}` },
        h('span', null, h('strong', null, t.title)),
        h('span', { class: `pill ${t.published ? 'pill-on' : ''}` }, t.published ? 'Open to students' : 'Hidden')))),

      h('form', {
        class: 'card stack',
        onsubmit: async (e) => {
          e.preventDefault();
          const title = titleInput.value.trim();
          if (!title) return;
          try { const t = await api.createTest(id, title); go(`#/teacher/test/${t.id}`); }
          catch (err) { msg.replaceChildren(notice('error', errorText(err))); }
        },
      },
      h('label', { for: 'new-test', class: 'card-title' }, 'New test'),
      h('div', { class: 'inline-form' }, titleInput, h('button', { class: 'btn btn-primary', type: 'submit' }, 'Create test')),
      msg)));
  }

  // ----- test editor -----
  async function viewTeacherTest(id, tab) {
    const teacher = await requireTeacher();
    if (!teacher) return;
    tab = tab || 'questions';
    mount(teacherHeader(teacher), page(loading()));
    let test, cls, questions, subs;
    try {
      test = await api.getTest(id);
      [cls, questions, subs] = await Promise.all([api.getClass(test.class_id), api.listQuestions(id), api.listSubmissions(id)]);
    } catch (e) { return mount(teacherHeader(teacher), page(notice('error', errorText(e)))); }

    const tabs = h('div', { class: 'tabs', role: 'tablist' },
      h('a', { role: 'tab', class: tab === 'questions' ? 'active' : '', 'aria-selected': String(tab === 'questions'), href: `#/teacher/test/${id}` }, `Videos (${questions.length})`),
      h('a', { role: 'tab', class: tab === 'settings' ? 'active' : '', 'aria-selected': String(tab === 'settings'), href: `#/teacher/test/${id}/settings` }, 'Settings'),
      h('a', { role: 'tab', class: tab === 'results' ? 'active' : '', 'aria-selected': String(tab === 'results'), href: `#/teacher/test/${id}/results` }, `Student answers (${subs.length})`));

    const publishBtn = h('button', {
      class: `btn ${test.published ? 'btn-secondary' : 'btn-primary'}`, type: 'button',
      onclick: async () => {
        if (!test.published && questions.length === 0) { alert('Add at least one video first.'); return; }
        await api.updateTest(id, { published: !test.published }); route();
      },
    }, test.published ? 'Hide from students' : 'Open to students');

    let body;
    if (tab === 'settings') body = testSettings(test);
    else if (tab === 'results') body = testResults(test, questions, subs);
    else body = questionList(test, questions, subs.length);

    mount(teacherHeader(teacher), demoBanner(), page(
      crumbs({ label: 'My classes', href: '#/teacher' }, { label: cls.name, href: `#/teacher/class/${cls.id}` }, { label: test.title }),
      h('div', { class: 'title-row' },
        h('div', null,
          h('h1', null, test.title),
          h('span', { class: `pill ${test.published ? 'pill-on' : ''}` }, test.published ? `Open to students · class code ${cls.join_code}` : 'Hidden from students')),
        h('div', { class: 'btn-row' },
          h('a', { class: 'btn btn-secondary', href: `#/teacher/preview/${id}` }, '▶ Preview as student'),
          publishBtn)),
      tabs,
      body));
  }

  function testSettings(test) {
    const title = h('input', { id: 's-title', value: test.title, maxlength: '200' });
    const instr = h('textarea', { id: 's-instr', rows: '4', placeholder: 'Shown to students before they start (optional).' });
    instr.value = test.instructions || '';
    const msg = h('div');
    return h('form', {
      class: 'card stack',
      onsubmit: async (e) => {
        e.preventDefault();
        try {
          await api.updateTest(test.id, { title: title.value.trim() || test.title, instructions: instr.value.trim() });
          msg.replaceChildren(notice('success', 'Saved.'));
        } catch (err) { msg.replaceChildren(notice('error', errorText(err))); }
      },
    },
    h('label', { for: 's-title' }, 'Test title'), title,
    h('label', { for: 's-instr' }, 'Instructions for students'), instr,
    h('div', { class: 'btn-row' },
      h('button', { class: 'btn btn-primary', type: 'submit' }, 'Save settings'),
      h('button', {
        class: 'btn btn-quiet danger-text', type: 'button',
        onclick: async () => {
          if (!confirm(`Delete the test “${test.title}” and all student recordings for it? This cannot be undone.`)) return;
          await api.deleteTest(test.id); go(`#/teacher/class/${test.class_id}`);
        },
      }, 'Delete test')),
    msg);
  }

  const MAX_VIDEO_MB = 50;

  function timingInputs(prefix, q) {
    const ans = h('input', { type: 'number', id: `${prefix}-ans`, value: String(q.answer_seconds), min: '10', max: '900', inputmode: 'numeric' });
    return {
      el: h('div', { class: 'num-grid one' },
        h('div', null, h('label', { for: ans.id }, 'Answer time limit (seconds)'), ans,
          h('p', { class: 'muted small' }, 'Recording stops by itself at this limit. Pauses do not count.'))),
      values: () => ({
        answer_seconds: Math.min(900, Math.max(10, parseInt(ans.value, 10) || 0)),
        max_plays: 0, prep_seconds: 0,
      }),
    };
  }

  function videoName(q) {
    if (q.label) return q.label;
    if (q.video_url) return q.video_url;
    return 'Video';
  }

  function questionList(test, questions, subCount) {
    const list = h('div', { class: 'stack' });
    questions.forEach((q, i) => {
      const summary = [
        isAudioFile(q.video_path || q.video_url) ? 'Audio' : q.video_url ? (youtubeId(q.video_url) ? 'YouTube link' : 'Video link') : 'Uploaded video',
        q.screen_text ? 'text on screen' : null,
        `up to ${fmtTime(q.answer_seconds)} to answer`,
        (q.clip_path || q.clip_url) ? `with clip: ${q.clip_label || 'clip'}` : null,
      ].filter(Boolean).join(' · ');
      const move = async (dir) => {
        const ids = questions.map((x) => x.id);
        const j = i + dir;
        [ids[i], ids[j]] = [ids[j], ids[i]];
        await api.reorderQuestions(ids); route();
      };
      const editorSlot = h('div');
      list.append(h('div', { class: 'stack' },
        h('div', { class: 'card q-card' },
          h('div', { class: 'q-num' }, String(i + 1)),
          h('div', { class: 'q-body' },
            h('p', { class: 'q-prompt break' }, videoName(q)),
            h('p', { class: 'muted small' }, summary)),
          h('div', { class: 'q-actions' },
            h('button', { class: 'btn btn-quiet btn-small', type: 'button', 'aria-label': 'Move up', disabled: i === 0, onclick: () => move(-1) }, '↑'),
            h('button', { class: 'btn btn-quiet btn-small', type: 'button', 'aria-label': 'Move down', disabled: i === questions.length - 1, onclick: () => move(1) }, '↓'),
            h('button', {
              class: 'btn btn-secondary btn-small', type: 'button',
              onclick: () => {
                if (editorSlot.firstChild) editorSlot.replaceChildren();
                else editorSlot.replaceChildren(videoEditor(q, () => editorSlot.replaceChildren(), questions));
              },
            }, 'Edit'),
            h('button', {
              class: 'btn btn-quiet btn-small danger-text', type: 'button',
              onclick: async () => {
                const warn = subCount ? ' Students’ recorded answers to this video will be deleted too.' : '';
                if (!confirm(`Delete video ${i + 1}?${warn}`)) return;
                await api.deleteQuestion(q); route();
              },
            }, 'Delete'))),
        editorSlot));
    });

    return h('div', { class: 'stack' },
      questions.length === 0
        ? notice('info', 'Add the test videos in the order students should answer them. After each video the student records one answer.')
        : null,
      list,
      addVideos(test, questions),
      addSpoken(test, questions));
  }

  // Upload one or more video files at once; each becomes one item of the test.
  function addVideos(test, questions) {
    const last = questions[questions.length - 1];
    const defaults = last || { answer_seconds: 120 };
    const fileInput = h('input', { type: 'file', accept: 'video/*,audio/*', multiple: true, id: 'add-files' });
    const fileList = h('ul', { class: 'file-list small' });
    const timing = timingInputs('add', defaults);
    const msg = h('div');
    const uploadBtn = h('button', { class: 'btn btn-primary', type: 'submit', disabled: true }, 'Add videos');
    let files = [];

    fileInput.addEventListener('change', () => {
      msg.replaceChildren();
      files = Array.from(fileInput.files)
        .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
      const tooBig = files.filter((f) => f.size > MAX_VIDEO_MB * 1024 * 1024);
      if (tooBig.length) {
        msg.append(notice('error', `Larger than ${MAX_VIDEO_MB} MB, so they will be skipped: ${tooBig.map((f) => f.name).join(', ')}`));
        files = files.filter((f) => !tooBig.includes(f));
      }
      fileList.replaceChildren(...files.map((f) => h('li', null, f.name, h('span', { class: 'muted' }, ` · ${(f.size / 1048576).toFixed(1)} MB`))));
      uploadBtn.disabled = files.length === 0;
      uploadBtn.textContent = files.length > 1 ? `Add ${files.length} videos` : 'Add video';
    });

    const linkInput = h('input', { type: 'url', id: 'add-link', placeholder: 'https://… (.mp4 file or YouTube link)' });

    async function addItems(items) {
      const t = timing.values();
      let pos = questions.length;
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        let path = null;
        if (it.file) {
          uploadBtn.textContent = items.length > 1 ? `Uploading ${i + 1} of ${items.length}…` : 'Uploading…';
          path = await api.uploadVideo(it.file);
        }
        await api.saveQuestion({
          test_id: test.id, position: pos++, label: it.label,
          video_path: path, video_url: it.url || null, ...t,
        });
      }
    }

    const form = h('form', {
      class: 'card stack',
      onsubmit: async (e) => {
        e.preventDefault();
        if (!files.length) return;
        uploadBtn.disabled = true; fileInput.disabled = true;
        try {
          await addItems(files.map((f) => ({ file: f, label: f.name })));
          route();
        } catch (err) {
          msg.replaceChildren(notice('error', `Upload stopped: ${errorText(err)}`));
          uploadBtn.disabled = false; fileInput.disabled = false; uploadBtn.textContent = 'Try again';
        }
      },
    },
    h('h2', { class: 'card-title' }, questions.length ? 'Add more videos' : 'Add videos'),
    h('label', { for: 'add-files' }, `Video files — you can choose several at once (MP4, up to ${MAX_VIDEO_MB} MB each)`),
    fileInput,
    h('p', { class: 'muted small' }, 'They are added in file-name order, e.g. Q1-Q2 before Q3-Q4. You can reorder them afterwards.'),
    fileList,
    timing.el,
    msg,
    h('div', { class: 'btn-row' }, uploadBtn));

    const linkMsg = h('div');
    const linkForm = h('form', {
      class: 'stack',
      onsubmit: async (e) => {
        e.preventDefault();
        const url = linkInput.value.trim();
        if (!/^https:\/\//i.test(url)) { linkMsg.replaceChildren(notice('error', 'The link must start with https://')); return; }
        try { await addItems([{ url, label: '' }]); route(); }
        catch (err) { linkMsg.replaceChildren(notice('error', errorText(err))); }
      },
    },
    h('label', { for: 'add-link' }, 'Or add a video by link'),
    h('div', { class: 'inline-form' }, linkInput, h('button', { class: 'btn btn-secondary', type: 'submit' }, 'Add link')),
    h('p', { class: 'muted small' }, 'With a YouTube link the video is not locked while the student records, so uploading the file is better.'),
    linkMsg);

    form.append(h('hr', { class: 'sep' }), linkForm);
    return form;
  }

  // A spoken question: either typed and read out by the AI voice (Kokoro,
  // runs in this browser) or recorded by the teacher. Either way it can have
  // its own on-screen text, which need not match what is said.
  function addSpoken(test, questions) {
    const tts = window.COBE.tts;
    const last = questions[questions.length - 1];
    const defaults = last || { answer_seconds: 120 };
    let mode = 'ai';
    let made = null; // { blob, seconds, ext, script }

    // ---- shared parts
    const result = h('div', { class: 'stack' });
    const status = h('div', { class: 'stack' });
    const msg = h('div');
    const screenText = h('textarea', { id: 'sp-screen', rows: '3', placeholder: 'Optional. e.g. "Habits — agree or disagree?" Leave empty for no text.' });
    const label = h('input', { type: 'text', id: 'sp-label', placeholder: 'Optional, only you see it' });
    const timing = timingInputs('tts', defaults);
    const saveBtn = h('button', { class: 'btn btn-primary', type: 'submit', disabled: true }, 'Add to test');

    function setMade(m) {
      made = m;
      saveBtn.disabled = !m;
      if (!m) { result.replaceChildren(); screenText.form && screenText.form.removeAttribute('data-unsaved'); return; }
      const url = URL.createObjectURL(m.blob);
      cleanup.push(() => URL.revokeObjectURL(url));
      result.replaceChildren(audioPlayer(url),
        h('p', { class: 'muted small' }, `${Math.round(m.seconds)} seconds. Listen, then add it to the test.`));
      form.setAttribute('data-unsaved', '');
    }

    // ---- AI voice
    const script = h('textarea', { id: 'tts-text', rows: '4', placeholder: 'What the voice says, e.g. "Habits. Some people say habits are hard to change. Do you agree? Explain why."' });
    const voice = h('select', { id: 'tts-voice' }, ...tts.VOICES.map((v) => h('option', { value: v.id }, v.name)));
    const speed = h('select', { id: 'tts-speed' },
      h('option', { value: '0.85' }, 'Slower'),
      h('option', { value: '1', selected: true }, 'Normal'),
      h('option', { value: '1.1' }, 'Faster'));
    try { const saved = localStorage.getItem('cobe-tts-voice'); if (saved) voice.value = saved; } catch (e) { /* ignore */ }
    const genBtn = h('button', { class: 'btn btn-secondary', type: 'button' }, '🔊 Create audio');
    [script, voice, speed].forEach((el) => el.addEventListener(el === script ? 'input' : 'change', () => { if (made) setMade(null); }));

    genBtn.addEventListener('click', async () => {
      const t = script.value.trim();
      if (!t) { status.replaceChildren(notice('error', 'Type what the voice should say first.')); return; }
      genBtn.disabled = true; setMade(null);
      const fill = h('span', { style: 'width:0%' });
      const firstTime = !tts.isLoaded();
      status.replaceChildren(h('p', { class: 'muted small' },
        firstTime ? 'Downloading the voice (about 90 MB, only the first time)…' : 'Creating the audio… (a few seconds per sentence)'),
      firstTime ? h('div', { class: 'progress' }, fill) : null);
      try {
        try { localStorage.setItem('cobe-tts-voice', voice.value); } catch (e) { /* ignore */ }
        const out = await tts.speak(t, voice.value, Number(speed.value), (f) => {
          fill.style.width = `${Math.round(f * 100)}%`;
          if (f >= 1) status.replaceChildren(h('p', { class: 'muted small' }, 'Creating the audio… (a few seconds per sentence)'));
        });
        status.replaceChildren();
        setMade({ blob: out.blob, seconds: out.seconds, ext: 'mp3', script: t });
      } catch (err) {
        status.replaceChildren(notice('error', `The audio could not be created: ${errorText(err)}`));
      } finally {
        genBtn.disabled = false;
      }
    });

    const copyScript = h('button', { class: 'btn btn-quiet btn-small', type: 'button', onclick: () => { screenText.value = script.value.trim(); } }, 'Copy the script here');

    const aiPart = h('div', { class: 'stack' },
      h('label', { for: 'tts-text' }, 'What the voice says'), script,
      h('div', { class: 'num-grid two' },
        h('div', null, h('label', { for: 'tts-voice' }, 'Voice'), voice),
        h('div', null, h('label', { for: 'tts-speed' }, 'Speed'), speed)),
      h('div', { class: 'btn-row' }, genBtn));

    // ---- teacher recording
    let mic = null; let rec = null; let tick = null;
    const recTime = h('span', { class: 'rec-time' }, '0:00');
    const meterFill = h('span');
    const meter = h('div', { class: 'meter' }, meterFill);
    const recBtn = h('button', { class: 'btn btn-danger btn-record', type: 'button' }, '● Record');
    const recHint = h('p', { class: 'muted small' }, 'Uses this computer\u2019s microphone. You can record again as many times as you like.');

    function stopTick() { if (tick) { cancelAnimationFrame(tick); tick = null; } }
    function closeMic() { stopTick(); if (rec) { rec.discard(); rec = null; } if (mic) { mic.close(); mic = null; } }
    cleanup.push(closeMic);

    recBtn.addEventListener('click', async () => {
      if (rec) { // stop
        recBtn.disabled = true;
        stopTick();
        try {
          const out = await rec.stop();
          rec = null;
          const ext = /mp4|m4a|aac/.test(out.mime) ? 'm4a' : /ogg/.test(out.mime) ? 'ogg' : 'weba';
          if (out.duration < 1) throw new Error('The recording is too short.');
          setMade({ blob: out.blob, seconds: out.duration, ext, script: '' });
          status.replaceChildren();
        } catch (err) {
          status.replaceChildren(notice('error', errorText(err)));
        } finally {
          if (mic) { mic.close(); mic = null; }
          meterFill.style.width = '0%';
          recBtn.textContent = made ? '● Record again' : '● Record';
          recBtn.disabled = false;
        }
        return;
      }
      setMade(null); status.replaceChildren();
      const problem = C.supportProblem && C.supportProblem();
      if (problem) { status.replaceChildren(notice('error', problem)); return; }
      try {
        mic = await C.openMic();
        rec = C.startRecording(mic);
      } catch (err) {
        closeMic();
        status.replaceChildren(notice('error', 'The microphone could not be opened. Check that this computer has one and that the browser may use it.'));
        return;
      }
      recBtn.textContent = '■ Stop';
      const loop = () => {
        if (!rec) return;
        const s = Math.floor(rec.elapsed());
        recTime.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
        meterFill.style.width = `${Math.round(mic.level() * 100)}%`;
        tick = requestAnimationFrame(loop);
      };
      loop();
    });

    const recPart = h('div', { class: 'stack' },
      recHint,
      h('div', { class: 'recorder' }, h('div', { class: 'btn-row' }, recBtn, recTime), meter));

    // ---- mode switch
    const radio = (v, text) => {
      const input = h('input', { type: 'radio', name: 'sp-mode', value: v, checked: v === mode });
      input.addEventListener('change', () => { if (input.checked) setMode(v); });
      return h('label', { class: 'check' }, input, text);
    };
    const copyRow = h('div', { class: 'btn-row' }, copyScript);
    function setMode(v) {
      mode = v;
      closeMic(); setMade(null); status.replaceChildren();
      recBtn.textContent = '● Record'; recTime.textContent = '0:00';
      aiPart.hidden = v !== 'ai'; recPart.hidden = v !== 'rec'; copyRow.hidden = v !== 'ai';
    }

    const form = h('form', {
      class: 'card stack',
      onsubmit: async (e) => {
        e.preventDefault();
        if (!made) return;
        saveBtn.disabled = true; saveBtn.textContent = 'Saving…';
        try {
          const shown = screenText.value.trim();
          const name = label.value.trim() || shown.slice(0, 60) || made.script.slice(0, 60) || 'Recorded question';
          const fileName = `${name.replace(/[^\w\- ]+/g, '').trim().slice(0, 40) || 'question'}.${made.ext}`;
          const type = made.ext === 'mp3' ? 'audio/mpeg' : made.blob.type || 'audio/webm';
          const path = await api.uploadVideo(new File([made.blob], fileName, { type }));
          await api.saveQuestion({
            test_id: test.id, position: questions.length, label: name,
            video_path: path, video_url: null, screen_text: shown,
            ...timing.values(),
          });
          form.removeAttribute('data-unsaved');
          route();
        } catch (err) {
          msg.replaceChildren(notice('error', `Saving failed: ${errorText(err)}`));
          saveBtn.disabled = false; saveBtn.textContent = 'Add to test';
        }
      },
    },
    h('h2', { class: 'card-title' }, 'Add a spoken question'),
    h('div', { class: 'stack-tight' },
      radio('ai', 'Type it — an AI voice reads it out (free, runs in this browser; the first time it downloads the voice, about a minute)'),
      radio('rec', 'Record it yourself')),
    aiPart, recPart, status, result,
    h('label', { for: 'sp-screen' }, 'Text shown on screen to students'),
    h('p', { class: 'muted small' }, 'Can differ from what is said — like the exam, which shows only part of it.'),
    screenText, copyRow,
    h('label', { for: 'sp-label' }, 'Name in your list'), label,
    timing.el,
    msg,
    h('div', { class: 'btn-row' }, saveBtn));
    setMode('ai');
    return form;
  }

  // Distinct clips used in a test, so a clip can be shared by several questions.
  function clipsInTest(questions) {
    const seen = new Map();
    questions.forEach((x, i) => {
      const key = x.clip_path || x.clip_url;
      if (key && !seen.has(key)) {
        seen.set(key, { key, clip_path: x.clip_path || null, clip_url: x.clip_url || null, clip_label: x.clip_label || '', firstVideo: i + 1 });
      }
    });
    return [...seen.values()];
  }

  function clipSection(q, questions) {
    const id = q.id;
    const clips = clipsInTest(questions);
    const currentKey = q.clip_path || q.clip_url || '';
    const mode = currentKey ? 'existing' : 'none';
    const radio = (v, text) => {
      const input = h('input', { type: 'radio', name: `clip-${id}`, value: v, checked: v === mode });
      return { input, label: h('label', null, input, text) };
    };
    const rNone = radio('none', 'No clip');
    const rExisting = clips.length ? radio('existing', 'A clip already in this test') : null;
    const rUpload = radio('upload', 'Upload a clip');
    const rLink = radio('link', 'Clip link (YouTube or .mp4)');
    const radios = [rNone, rExisting, rUpload, rLink].filter(Boolean);

    const select = h('select', { id: `clip-sel-${id}` }, clips.map((c) => h('option', { value: c.key, selected: c.key === currentKey },
      `${c.clip_label || (c.clip_url ? c.clip_url : 'Clip')} — used with video ${c.firstVideo}`)));
    const file = h('input', { type: 'file', accept: 'video/*', id: `clip-file-${id}` });
    const url = h('input', { type: 'url', id: `clip-url-${id}`, placeholder: 'https://www.youtube.com/watch?v=…' });
    const panels = {
      existing: h('div', { class: 'stack' }, select),
      upload: h('div', { class: 'stack' }, file, h('p', { class: 'muted small' }, `Up to ${MAX_VIDEO_MB} MB. For long clips a YouTube link saves storage.`)),
      link: h('div', { class: 'stack' }, url),
    };
    const sync = () => {
      const v = radios.find((x) => x.input.checked).input.value;
      Object.entries(panels).forEach(([k, el]) => { el.hidden = k !== v; });
    };
    radios.forEach((x) => x.input.addEventListener('change', sync));
    sync();

    return {
      el: h('fieldset', { class: 'stack clip-box' },
        h('legend', null, 'Clip shown above this question (optional)'),
        h('p', { class: 'muted small' }, 'For COBE Part C: add the clip to the first question, then pick “A clip already in this test” for the next one.'),
        h('div', { class: 'radio-row' }, radios.map((x) => x.label)),
        panels.existing, panels.upload, panels.link),
      // Returns the clip fields to save, uploading a new file if needed.
      async values(setStatus) {
        const v = radios.find((x) => x.input.checked).input.value;
        if (v === 'none') return { clip_path: null, clip_url: null, clip_label: '' };
        if (v === 'existing') {
          const c = clips.find((x) => x.key === select.value);
          return { clip_path: c.clip_path, clip_url: c.clip_url, clip_label: c.clip_label };
        }
        if (v === 'link') {
          const u = url.value.trim();
          if (!/^https:\/\//i.test(u)) throw new Error('The clip link must start with https://');
          return { clip_path: null, clip_url: u, clip_label: youtubeId(u) ? 'YouTube clip' : 'Clip link' };
        }
        const f = file.files[0];
        if (!f) throw new Error('Choose a clip file, or pick “No clip”.');
        if (f.size > MAX_VIDEO_MB * 1024 * 1024) throw new Error(`The clip is larger than ${MAX_VIDEO_MB} MB. Use a YouTube link instead.`);
        setStatus('Uploading the clip…');
        return { clip_path: await api.uploadVideo(f), clip_url: null, clip_label: f.name };
      },
    };
  }

  function videoEditor(q, close, questions) {
    const clipBox = clipSection(q, questions);
    const screenText = h('textarea', { id: `e-text-${q.id}`, rows: '2', placeholder: 'Optional — e.g. key words, like Alphi shows' });
    screenText.value = q.screen_text || '';
    const name = h('input', { id: `e-name-${q.id}`, value: q.label || '', maxlength: '200', placeholder: 'Only you see this name' });
    const fileInput = h('input', { type: 'file', accept: 'video/*', id: `e-file-${q.id}` });
    const urlInput = h('input', { type: 'url', id: `e-url-${q.id}`, value: q.video_url || '' });
    const preview = h('div', { class: 'video-preview' });
    const timing = timingInputs(`e-${q.id}`, q);
    const msg = h('div');
    const saveBtn = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Save');

    (async () => {
      try {
        const src = q.video_path ? await api.videoUrl(q.video_path) : null;
        if (src) preview.append(h('video', { src, controls: true, playsinline: true, preload: 'metadata', class: 'video' }));
      } catch (e) { preview.append(notice('error', 'Could not load the video preview.')); }
    })();

    return h('form', {
      class: 'card stack editor',
      onsubmit: async (e) => {
        e.preventDefault();
        msg.replaceChildren();
        const file = fileInput.files[0];
        if (file && file.size > MAX_VIDEO_MB * 1024 * 1024) { msg.append(notice('error', `The video is larger than ${MAX_VIDEO_MB} MB.`)); return; }
        if (q.video_url && !/^https:\/\//i.test(urlInput.value.trim())) { msg.append(notice('error', 'The link must start with https://')); return; }
        saveBtn.disabled = true;
        try {
          let path = q.video_path;
          let url = q.video_url ? urlInput.value.trim() : null;
          if (file) {
            saveBtn.textContent = 'Uploading…';
            path = await api.uploadVideo(file);
            url = null;
          }
          const clipFields = await clipBox.values((t) => { saveBtn.textContent = t; });
          saveBtn.textContent = 'Saving…';
          await api.saveQuestion({
            ...q, ...timing.values(), ...clipFields,
            screen_text: screenText.value.trim(),
            label: name.value.trim() || (file ? file.name : q.label),
            video_path: path, video_url: url,
          });
          if (file && q.video_path) await api.deleteVideo(q.video_path);
          if (q.clip_path && q.clip_path !== clipFields.clip_path) await api.deleteClipIfUnused(q.test_id, q.clip_path);
          route();
        } catch (err) {
          msg.append(notice('error', errorText(err)));
          saveBtn.disabled = false; saveBtn.textContent = 'Save';
        }
      },
    },
    preview,
    h('label', { for: name.id }, 'Name'), name,
    q.video_url ? [h('label', { for: urlInput.id }, 'Video link'), urlInput] : null,
    h('label', { for: fileInput.id }, q.video_url ? 'Or replace with an uploaded file' : 'Replace the video (optional)'), fileInput,
    h('label', { for: screenText.id }, 'Text shown on screen to students'), screenText,
    timing.el,
    clipBox.el,
    msg,
    h('div', { class: 'btn-row' }, saveBtn, h('button', { class: 'btn btn-quiet', type: 'button', onclick: close }, 'Cancel')));
  }

  function testResults(test, questions, subs) {
    if (subs.length === 0) {
      return notice('info', test.published
        ? 'No student has started this test yet.'
        : 'No answers yet. Open the test to students so they can take it.');
    }
    const status = (s) => {
      if (s.status !== 'submitted') return h('span', { class: 'pill' }, `In progress · ${s.answer_count}/${questions.length}`);
      if (s.feedback_released) return h('span', { class: 'pill pill-on' }, 'Feedback sent');
      return h('span', { class: 'pill pill-todo' }, 'To check');
    };
    return h('div', { class: 'stack' },
      h('div', { class: 'table-wrap' },
        h('table', { class: 'table' },
          h('thead', null, h('tr', null,
            h('th', null, 'Student'), h('th', null, 'Started'), h('th', null, 'Status'), h('th', null, 'Grade'), h('th', null, ''))),
          h('tbody', null, subs.map((s) => h('tr', null,
            h('td', null, h('strong', null, s.student_name)),
            h('td', { class: 'small' }, fmtDate(s.started_at)),
            h('td', null, status(s)),
            h('td', null, s.grade || '—'),
            h('td', { class: 'right' }, h('a', { class: 'btn btn-secondary btn-small', href: `#/teacher/submission/${s.id}` }, 'Open'))))))));
  }

  // ----- try a test as a student would -----
  async function viewTeacherPreview(id) {
    const teacher = await requireTeacher();
    if (!teacher) return;
    mount(teacherHeader(teacher), page(loading()));
    let test, questions;
    try { [test, questions] = await Promise.all([api.getTest(id), api.listQuestions(id)]); }
    catch (e) { return mount(teacherHeader(teacher), page(notice('error', errorText(e)))); }
    viewTake(null, { test, questions });
  }

  // ----- check one student's answers -----
  async function viewTeacherSubmission(id) {
    const teacher = await requireTeacher();
    if (!teacher) return;
    mount(teacherHeader(teacher), page(loading()));
    let data, cls;
    try {
      data = await api.getSubmission(id);
      cls = await api.getClass(data.test.class_id);
    } catch (e) { return mount(teacherHeader(teacher), page(notice('error', errorText(e)))); }
    const { submission: sub, answers, test, questions } = data;
    const byQ = new Map(answers.map((a) => [a.question_id, a]));

    const comments = new Map();
    const answerCards = questions.map((q, i) => {
      const a = byQ.get(q.id);
      const audioSlot = h('div');
      if (a) {
        api.recordingUrl(a.audio_path).then((url) => {
          audioSlot.replaceChildren(
            audioPlayer(url),
            h('a', { class: 'small', href: url, download: `${sub.student_name} - video ${i + 1}.${C.extForMime(a.mime_type)}` }, 'Download recording'));
        }).catch((e) => audioSlot.replaceChildren(notice('error', `Recording could not be loaded: ${errorText(e)}`)));
        audioSlot.append(loading('Loading recording…'));
        const ta = h('textarea', { rows: '3', placeholder: 'Comment on this answer (the student will see it)', 'aria-label': `Comment on video ${i + 1}` });
        ta.value = a.teacher_comment || '';
        comments.set(a.id, ta);
      }
      return h('div', { class: 'card stack' },
        h('p', { class: 'eyebrow' }, `Video ${i + 1}`, q.label ? ` · ${q.label}` : ''),
        a ? [audioSlot, a.duration_seconds ? h('p', { class: 'muted small' }, `Length ${fmtTime(Math.floor(a.duration_seconds))}`) : null, comments.get(a.id)]
          : h('p', { class: 'muted' }, 'Not answered.'));
    });

    const overall = h('textarea', { id: 'fb-overall', rows: '5', placeholder: 'General feedback: strengths, what to improve…' });
    overall.value = sub.overall_feedback || '';
    const grade = h('input', { id: 'fb-grade', value: sub.grade || '', maxlength: '40', placeholder: 'e.g. 85' });
    const release = h('input', { type: 'checkbox', id: 'fb-release' });
    release.checked = !!sub.feedback_released;
    const msg = h('div');
    const saveBtn = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Save feedback');

    mount(teacherHeader(teacher), demoBanner(), page(
      crumbs({ label: 'My classes', href: '#/teacher' }, { label: cls.name, href: `#/teacher/class/${cls.id}` },
        { label: test.title, href: `#/teacher/test/${test.id}/results` }, { label: sub.student_name }),
      h('div', { class: 'title-row' },
        h('div', null,
          h('h1', null, sub.student_name),
          h('p', { class: 'muted small' },
            sub.status === 'submitted' ? `Sent ${fmtDate(sub.submitted_at)}` : `Started ${fmtDate(sub.started_at)} — not finished`,
            ' · Feedback code ', h('span', { class: 'mono' }, fmtCode(sub.feedback_code)))),
        h('button', {
          class: 'btn btn-quiet btn-small danger-text', type: 'button',
          onclick: async () => {
            if (!confirm(`Delete ${sub.student_name}'s answers? This cannot be undone.`)) return;
            await api.deleteSubmission(id); go(`#/teacher/test/${test.id}/results`);
          },
        }, 'Delete')),
      h('form', {
        class: 'stack',
        onsubmit: async (e) => {
          e.preventDefault();
          msg.replaceChildren();
          saveBtn.disabled = true;
          try {
            for (const [answerId, ta] of comments) await api.saveAnswerComment(answerId, ta.value.trim());
            await api.saveFeedback(id, { overall_feedback: overall.value.trim(), grade: grade.value.trim(), feedback_released: release.checked });
            msg.append(notice('success', release.checked
              ? `Saved. The student can see it with code ${fmtCode(sub.feedback_code)}.`
              : 'Saved. The student cannot see it until you tick “Show to the student”.'));
          } catch (err) { msg.append(notice('error', errorText(err))); }
          finally { saveBtn.disabled = false; }
        },
      },
      ...answerCards,
      h('div', { class: 'card stack sticky-feedback' },
        h('h2', { class: 'card-title' }, 'Feedback'),
        h('label', { for: 'fb-overall' }, 'General feedback'), overall,
        h('label', { for: 'fb-grade' }, 'Grade (optional)'), grade,
        h('label', { class: 'check' }, release, h('span', null, h('strong', null, 'Show to the student'),
          h('br'), h('span', { class: 'muted small' }, 'They see it when they enter their feedback code.'))),
        h('div', { class: 'btn-row' }, saveBtn),
        msg))));
  }

  // ---------------------------------------------------------------------------
  // Router
  // ---------------------------------------------------------------------------

  function route() {
    runCleanup();
    const parts = location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
    const [a, b, c, d] = parts;
    try {
      if (!a) return viewHome();
      if (a === 'join' && b) return viewJoin(b.toUpperCase());
      if (a === 'take' && b) return viewTake(b);
      if (a === 'done' && b) return viewDone(b);
      if (a === 'feedback' && b) return viewFeedback(b.toUpperCase().replace(/[^A-Z0-9]/g, ''));
      if (a === 'teacher') {
        if (!b) return viewTeacherHome();
        if (b === 'class' && c) return viewTeacherClass(c);
        if (b === 'test' && c) return viewTeacherTest(c, d);
        if (b === 'submission' && c) return viewTeacherSubmission(c);
        if (b === 'preview' && c) return viewTeacherPreview(c);
      }
      viewHome();
    } catch (e) {
      mount(header(), page(notice('error', errorText(e))));
    }
  }

  // Warn before leaving in the middle of a recording.
  window.addEventListener('beforeunload', (e) => {
    if (document.querySelector('[data-unsaved]')) { e.preventDefault(); e.returnValue = ''; }
  });

  async function boot() {
    if (LIVE) {
      if (!window.supabase || !window.supabase.createClient) {
        root.replaceChildren(notice('error', 'Could not load the Supabase library. Check the internet connection and reload.'));
        return;
      }
      api = C.createSupabaseApi(cfg.supabaseUrl, cfg.supabaseAnonKey);
    } else {
      api = C.createLocalApi();
    }
    window.addEventListener('hashchange', route);
    route();
  }

  boot();
})();
