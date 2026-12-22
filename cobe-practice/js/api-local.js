// Data layer that keeps everything in this browser (demo mode).
// Same functions and behaviour as api-supabase.js, so the app can be tried
// before a Supabase project exists. Records live in localStorage and media
// files in IndexedDB.
(function () {
  'use strict';

  const DB_KEY = 'cobe-demo-db-v1';
  const TEACHER = { id: 'demo-teacher', email: 'demo@example.com' };
  const SIGNED_IN_KEY = 'cobe-demo-signed-in';

  // ---------- IndexedDB blob store ----------
  let idbPromise = null;
  function idb() {
    if (!idbPromise) {
      idbPromise = new Promise((resolve, reject) => {
        const req = indexedDB.open('cobe-demo-files', 1);
        req.onupgradeneeded = () => req.result.createObjectStore('files');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }
    return idbPromise;
  }
  async function idbOp(mode, fn) {
    const db = await idb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('files', mode);
      const req = fn(tx.objectStore('files'));
      tx.oncomplete = () => resolve(req && req.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('Storage failed (is the browser storage full?)'));
    });
  }
  const putFile = (path, blob) => idbOp('readwrite', (s) => s.put(blob, path));
  const getFile = (path) => idbOp('readonly', (s) => s.get(path));
  const delFile = (path) => idbOp('readwrite', (s) => s.delete(path));

  const urlCache = new Map();
  async function fileUrl(path) {
    if (urlCache.has(path)) return urlCache.get(path);
    const blob = await getFile(path);
    if (!blob) throw new Error('File not found');
    const url = URL.createObjectURL(blob);
    urlCache.set(path, url);
    return url;
  }

  // ---------- JSON record store ----------
  function load() {
    try {
      const raw = localStorage.getItem(DB_KEY);
      if (raw) return JSON.parse(raw);
    } catch (e) { /* fall through to empty */ }
    return { classes: [], tests: [], questions: [], submissions: [], answers: [] };
  }
  function save(db) { localStorage.setItem(DB_KEY, JSON.stringify(db)); }

  function uuid() {
    return crypto.randomUUID ? crypto.randomUUID()
      : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
      });
  }
  function code(len) {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const bytes = new Uint8Array(len);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => alphabet[b % 32]).join('');
  }
  const now = () => new Date().toISOString();
  const norm = (c) => String(c || '').trim().toUpperCase().replace(/-/g, '');
  const sortQ = (a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at);
  const delay = () => new Promise((r) => setTimeout(r, 60)); // feel a little like a network

  function must(row, what) {
    if (!row) throw new Error(`${what} not found`);
    return row;
  }

  function session(db, subId) {
    const s = db.submissions.find((x) => x.id === subId);
    if (!s) return null;
    const t = db.tests.find((x) => x.id === s.test_id);
    return {
      submission_id: s.id,
      feedback_code: s.feedback_code,
      student_name: s.student_name,
      status: s.status,
      test: { id: t.id, title: t.title, instructions: t.instructions, allow_retry: t.allow_retry },
      questions: db.questions.filter((q) => q.test_id === t.id).sort(sortQ).map((q) => ({
        id: q.id, position: q.position, video_path: q.video_path,
        clip_path: q.clip_path || null, clip_url: q.clip_url || null, screen_text: q.screen_text || '',
        video_url: q.video_url, max_plays: q.max_plays, prep_seconds: q.prep_seconds,
        answer_seconds: q.answer_seconds,
      })),
      answered: db.answers.filter((a) => a.submission_id === s.id).map((a) => a.question_id),
    };
  }

  function createLocalApi() {
    return {
      mode: 'demo',

      async getTeacher() {
        return localStorage.getItem(SIGNED_IN_KEY) ? TEACHER : null;
      },
      async signIn() { localStorage.setItem(SIGNED_IN_KEY, '1'); },
      async signUp() { localStorage.setItem(SIGNED_IN_KEY, '1'); return { needsConfirmation: false }; },
      async signOut() { localStorage.removeItem(SIGNED_IN_KEY); },

      // ---------- classes ----------
      async listClasses() { await delay(); return load().classes; },
      async getClass(id) { return must(load().classes.find((c) => c.id === id), 'Class'); },
      async createClass(name) {
        const db = load();
        let join;
        do { join = code(6); } while (db.classes.some((c) => c.join_code === join));
        const row = { id: uuid(), teacher_id: TEACHER.id, name, join_code: join, created_at: now() };
        db.classes.push(row); save(db); return row;
      },
      async updateClass(id, patch) {
        const db = load();
        const row = must(db.classes.find((c) => c.id === id), 'Class');
        Object.assign(row, patch); save(db); return row;
      },
      async deleteClass(id) {
        for (const t of load().tests.filter((x) => x.class_id === id)) await this.deleteTest(t.id);
        const db = load();
        db.classes = db.classes.filter((c) => c.id !== id); save(db);
      },

      // ---------- tests ----------
      async listTests(classId) { await delay(); return load().tests.filter((t) => t.class_id === classId); },
      async getTest(id) { return must(load().tests.find((t) => t.id === id), 'Test'); },
      async createTest(classId, title) {
        const db = load();
        const row = {
          id: uuid(), class_id: classId, teacher_id: TEACHER.id, title, instructions: '',
          published: false, allow_retry: false, created_at: now(),
        };
        db.tests.push(row); save(db); return row;
      },
      async updateTest(id, patch) {
        const db = load();
        const row = must(db.tests.find((t) => t.id === id), 'Test');
        Object.assign(row, patch); save(db); return row;
      },
      async deleteTest(id) {
        for (const s of load().submissions.filter((x) => x.test_id === id)) await this.deleteSubmission(s.id);
        for (const q of load().questions.filter((x) => x.test_id === id)) await this.deleteQuestion(q);
        const db = load();
        db.tests = db.tests.filter((t) => t.id !== id); save(db);
      },

      // ---------- questions ----------
      async listQuestions(testId) {
        await delay();
        return load().questions.filter((q) => q.test_id === testId).sort(sortQ);
      },
      async saveQuestion(q) {
        const db = load();
        const fields = {
          test_id: q.test_id, position: q.position, label: q.label || '',
          video_path: q.video_path || null, video_url: q.video_url || null,
          clip_path: q.clip_path || null, clip_url: q.clip_url || null, clip_label: q.clip_label || '',
          screen_text: q.screen_text || '',
          max_plays: q.max_plays, prep_seconds: q.prep_seconds, answer_seconds: q.answer_seconds,
        };
        if (q.id) {
          const row = must(db.questions.find((x) => x.id === q.id), 'Question');
          Object.assign(row, fields); save(db); return row;
        }
        const row = { id: uuid(), teacher_id: TEACHER.id, created_at: now(), ...fields };
        db.questions.push(row); save(db); return row;
      },
      async deleteQuestion(q) {
        if (q.video_path) await delFile(q.video_path);
        if (q.clip_path && !load().questions.some((x) => x.id !== q.id && x.clip_path === q.clip_path)) await delFile(q.clip_path);
        const db = load();
        for (const a of db.answers.filter((x) => x.question_id === q.id)) await delFile(a.audio_path);
        db.answers = db.answers.filter((a) => a.question_id !== q.id);
        db.questions = db.questions.filter((x) => x.id !== q.id); save(db);
      },
      async reorderQuestions(ids) {
        const db = load();
        ids.forEach((id, i) => { const q = db.questions.find((x) => x.id === id); if (q) q.position = i; });
        save(db);
      },
      async uploadVideo(file) {
        const ext = (file.name.split('.').pop() || 'mp4').toLowerCase().replace(/[^a-z0-9]/g, '');
        const path = `videos/${uuid()}.${ext}`;
        await putFile(path, file);
        return path;
      },
      async deleteVideo(path) { if (path) await delFile(path); },
      async deleteClipIfUnused(testId, path) {
        if (path && !load().questions.some((x) => x.test_id === testId && x.clip_path === path)) await delFile(path);
      },
      videoUrl: fileUrl,

      // ---------- submissions (teacher side) ----------
      async listSubmissions(testId) {
        await delay();
        const db = load();
        return db.submissions.filter((s) => s.test_id === testId)
          .sort((a, b) => b.started_at.localeCompare(a.started_at))
          .map((s) => ({ ...s, answer_count: db.answers.filter((a) => a.submission_id === s.id).length }));
      },
      async getSubmission(id) {
        const db = load();
        const submission = must(db.submissions.find((s) => s.id === id), 'Submission');
        return {
          submission,
          answers: db.answers.filter((a) => a.submission_id === id),
          test: db.tests.find((t) => t.id === submission.test_id),
          questions: db.questions.filter((q) => q.test_id === submission.test_id).sort(sortQ),
        };
      },
      recordingUrl: fileUrl,
      async saveFeedback(id, patch) {
        const db = load();
        const row = must(db.submissions.find((s) => s.id === id), 'Submission');
        Object.assign(row, patch); save(db); return row;
      },
      async saveAnswerComment(answerId, comment) {
        const db = load();
        must(db.answers.find((a) => a.id === answerId), 'Answer').teacher_comment = comment;
        save(db);
      },
      async deleteSubmission(id) {
        const db = load();
        for (const a of db.answers.filter((x) => x.submission_id === id)) await delFile(a.audio_path);
        db.answers = db.answers.filter((a) => a.submission_id !== id);
        db.submissions = db.submissions.filter((s) => s.id !== id); save(db);
      },

      // ---------- student side ----------
      async classByCode(c) {
        await delay();
        const db = load();
        const cls = db.classes.find((x) => x.join_code === norm(c));
        if (!cls) return null;
        return {
          class_name: cls.name,
          tests: db.tests.filter((t) => t.class_id === cls.id && t.published).map((t) => ({
            id: t.id, title: t.title, instructions: t.instructions,
            question_count: db.questions.filter((q) => q.test_id === t.id).length,
          })),
        };
      },
      async startSubmission(c, testId, name) {
        const db = load();
        const cls = db.classes.find((x) => x.join_code === norm(c));
        const test = cls && db.tests.find((t) => t.id === testId && t.class_id === cls.id && t.published);
        if (!test) throw new Error('Test not found or not open');
        if (!String(name || '').trim()) throw new Error('Please enter your name');
        let fb;
        do { fb = code(8); } while (db.submissions.some((s) => s.feedback_code === fb));
        const row = {
          id: uuid(), test_id: test.id, teacher_id: TEACHER.id, student_name: name.trim().slice(0, 80),
          feedback_code: fb, status: 'in_progress', started_at: now(), submitted_at: null,
          overall_feedback: '', grade: '', feedback_released: false,
        };
        db.submissions.push(row); save(db);
        return session(db, row.id);
      },
      async getSession(id) { return session(load(), id); },
      async resumeSubmission(fb) {
        const db = load();
        const s = db.submissions.find((x) => x.feedback_code === norm(fb));
        return s ? session(db, s.id) : null;
      },
      async uploadRecording(subId, questionId, blob, mime, duration) {
        let db = load();
        const s = db.submissions.find((x) => x.id === subId);
        if (!s || s.status !== 'in_progress') throw new Error('This test is already finished');
        const test = db.tests.find((t) => t.id === s.test_id);
        const path = `recordings/${subId}/${questionId}-${Date.now()}`;
        const existing = db.answers.find((a) => a.submission_id === subId && a.question_id === questionId);
        if (existing && !test.allow_retry) throw new Error('This question was already answered');
        await putFile(path, blob);
        db = load();
        const prev = db.answers.find((a) => a.submission_id === subId && a.question_id === questionId);
        if (prev) {
          await delFile(prev.audio_path);
          Object.assign(prev, { audio_path: path, mime_type: mime, duration_seconds: duration, created_at: now() });
        } else {
          db.answers.push({
            id: uuid(), submission_id: subId, question_id: questionId, teacher_id: TEACHER.id,
            audio_path: path, mime_type: mime, duration_seconds: Math.round(duration * 10) / 10,
            teacher_comment: '', created_at: now(),
          });
        }
        save(db);
      },
      async finishSubmission(subId) {
        const db = load();
        const s = must(db.submissions.find((x) => x.id === subId), 'Submission');
        s.status = 'submitted'; s.submitted_at = s.submitted_at || now(); save(db);
        return s.feedback_code;
      },
      async getFeedback(fb) {
        await delay();
        const db = load();
        const s = db.submissions.find((x) => x.feedback_code === norm(fb));
        if (!s) return null;
        const t = db.tests.find((x) => x.id === s.test_id);
        const rel = s.feedback_released;
        return {
          student_name: s.student_name, test_title: t.title, status: s.status,
          submitted_at: s.submitted_at, released: rel,
          grade: rel ? s.grade : null, overall_feedback: rel ? s.overall_feedback : null,
          answers: db.questions.filter((q) => q.test_id === s.test_id).sort(sortQ).map((q) => {
            const a = db.answers.find((x) => x.submission_id === s.id && x.question_id === q.id);
            return { position: q.position, answered: !!a, comment: rel && a ? a.teacher_comment : null };
          }),
        };
      },
    };
  }

  window.COBE = window.COBE || {};
  window.COBE.createLocalApi = createLocalApi;
})();
