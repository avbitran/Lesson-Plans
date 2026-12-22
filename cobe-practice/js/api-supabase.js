// Data layer backed by Supabase (live mode).
(function () {
  'use strict';

  function ok(res) {
    if (res.error) throw new Error(res.error.message || String(res.error));
    return res.data;
  }

  function createSupabaseApi(url, key) {
    // Give up on a request that hangs, so the page shows an error instead of
    // loading forever. Uploads get much longer than other requests.
    const timedFetch = (input, init) => {
      const href = typeof input === 'string' ? input : input.url;
      const method = ((init && init.method) || 'GET').toUpperCase();
      const isUpload = /\/storage\/v1\/object\//.test(href) && method !== 'GET';
      const ms = isUpload ? 10 * 60 * 1000 : 30 * 1000;
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), ms);
      if (init && init.signal) init.signal.addEventListener('abort', () => ctrl.abort());
      return fetch(input, { ...init, signal: ctrl.signal })
        .catch((e) => { throw e.name === 'AbortError' ? new Error('The server did not answer in time') : e; })
        .finally(() => clearTimeout(timer));
    };

    const sb = window.supabase.createClient(url, key, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        // The default cross-tab lock can deadlock and leave the page loading
        // forever; the app does not need it.
        lock: async (name, acquireTimeout, fn) => fn(),
      },
      global: { fetch: timedFetch },
    });
    const SIGNED_URL_SECONDS = 60 * 60;

    return {
      mode: 'live',

      // ---------- teacher auth ----------
      async getTeacher() {
        const { data } = await sb.auth.getSession();
        const u = data.session && data.session.user;
        return u ? { id: u.id, email: u.email } : null;
      },
      async signIn(email, password) {
        ok(await sb.auth.signInWithPassword({ email, password }));
      },
      async signUp(email, password) {
        const data = ok(await sb.auth.signUp({ email, password }));
        if (data.session) return { needsConfirmation: false };
        // The database confirms the first teacher at once, so try signing in.
        const res = await sb.auth.signInWithPassword({ email, password });
        return { needsConfirmation: !!res.error };
      },
      async signOut() { await sb.auth.signOut(); },

      // ---------- classes ----------
      async listClasses() {
        return ok(await sb.from('classes').select('*').order('created_at'));
      },
      async getClass(id) {
        return ok(await sb.from('classes').select('*').eq('id', id).single());
      },
      async createClass(name) {
        return ok(await sb.from('classes').insert({ name }).select().single());
      },
      async updateClass(id, patch) {
        return ok(await sb.from('classes').update(patch).eq('id', id).select().single());
      },
      async deleteClass(id) {
        const tests = await this.listTests(id);
        for (const t of tests) await this.deleteTest(t.id);
        ok(await sb.from('classes').delete().eq('id', id));
      },

      // ---------- tests ----------
      async listTests(classId) {
        return ok(await sb.from('tests').select('*').eq('class_id', classId).order('created_at'));
      },
      async getTest(id) {
        return ok(await sb.from('tests').select('*').eq('id', id).single());
      },
      async createTest(classId, title) {
        return ok(await sb.from('tests').insert({ class_id: classId, title }).select().single());
      },
      async updateTest(id, patch) {
        return ok(await sb.from('tests').update(patch).eq('id', id).select().single());
      },
      async deleteTest(id) {
        const subs = await this.listSubmissions(id);
        for (const s of subs) await this.deleteSubmission(s.id);
        const qs = await this.listQuestions(id);
        const videos = [...new Set(qs.flatMap((q) => [q.video_path, q.clip_path]).filter(Boolean))];
        if (videos.length) await sb.storage.from('videos').remove(videos);
        ok(await sb.from('tests').delete().eq('id', id));
      },

      // ---------- questions ----------
      async listQuestions(testId) {
        return ok(await sb.from('questions').select('*').eq('test_id', testId)
          .order('position').order('created_at'));
      },
      async saveQuestion(q) {
        const row = {
          test_id: q.test_id, position: q.position, label: q.label || '',
          video_path: q.video_path || null, video_url: q.video_url || null,
          clip_path: q.clip_path || null, clip_url: q.clip_url || null, clip_label: q.clip_label || '',
          screen_text: q.screen_text || '',
          max_plays: q.max_plays, prep_seconds: q.prep_seconds, answer_seconds: q.answer_seconds,
        };
        if (q.id) return ok(await sb.from('questions').update(row).eq('id', q.id).select().single());
        return ok(await sb.from('questions').insert(row).select().single());
      },
      async deleteQuestion(q) {
        ok(await sb.from('questions').delete().eq('id', q.id));
        if (q.video_path) await sb.storage.from('videos').remove([q.video_path]);
        await this.deleteClipIfUnused(q.test_id, q.clip_path);
      },
      // A clip can be shared by several questions; remove the file only when none uses it.
      async deleteClipIfUnused(testId, path) {
        if (!path) return;
        const users = ok(await sb.from('questions').select('id').eq('test_id', testId).eq('clip_path', path));
        if (!users.length) await sb.storage.from('videos').remove([path]);
      },
      async reorderQuestions(ids) {
        for (let i = 0; i < ids.length; i++) {
          ok(await sb.from('questions').update({ position: i }).eq('id', ids[i]));
        }
      },
      async uploadVideo(file) {
        const t = await this.getTeacher();
        const ext = (file.name.split('.').pop() || 'mp4').toLowerCase().replace(/[^a-z0-9]/g, '');
        const path = `${t.id}/${crypto.randomUUID()}.${ext}`;
        ok(await sb.storage.from('videos').upload(path, file, {
          contentType: file.type || 'video/mp4', upsert: false,
        }));
        return path;
      },
      async deleteVideo(path) {
        if (path) await sb.storage.from('videos').remove([path]);
      },
      async videoUrl(path) {
        return sb.storage.from('videos').getPublicUrl(path).data.publicUrl;
      },

      // ---------- submissions (teacher side) ----------
      async listSubmissions(testId) {
        const rows = ok(await sb.from('submissions')
          .select('*, answers(count)').eq('test_id', testId).order('started_at', { ascending: false }));
        return rows.map((r) => ({ ...r, answer_count: r.answers && r.answers[0] ? r.answers[0].count : 0 }));
      },
      async getSubmission(id) {
        const sub = ok(await sb.from('submissions').select('*').eq('id', id).single());
        const answers = ok(await sb.from('answers').select('*').eq('submission_id', id));
        const test = await this.getTest(sub.test_id);
        const questions = await this.listQuestions(sub.test_id);
        return { submission: sub, answers, test, questions };
      },
      async recordingUrl(path) {
        const data = ok(await sb.storage.from('recordings').createSignedUrl(path, SIGNED_URL_SECONDS));
        return data.signedUrl;
      },
      async saveFeedback(id, patch) {
        return ok(await sb.from('submissions').update(patch).eq('id', id).select().single());
      },
      async saveAnswerComment(answerId, comment) {
        ok(await sb.from('answers').update({ teacher_comment: comment }).eq('id', answerId));
      },
      async deleteSubmission(id) {
        const answers = ok(await sb.from('answers').select('audio_path').eq('submission_id', id));
        const listed = ok(await sb.storage.from('recordings').list(id, { limit: 1000 }));
        const paths = new Set(answers.map((a) => a.audio_path));
        listed.forEach((f) => paths.add(`${id}/${f.name}`));
        if (paths.size) await sb.storage.from('recordings').remove([...paths]);
        ok(await sb.from('submissions').delete().eq('id', id));
      },

      // ---------- student side (no account) ----------
      async classByCode(code) {
        return ok(await sb.rpc('class_by_code', { p_code: code }));
      },
      async startSubmission(code, testId, name) {
        return ok(await sb.rpc('start_submission', { p_code: code, p_test_id: testId, p_name: name }));
      },
      async getSession(submissionId) {
        return ok(await sb.rpc('get_session', { p_submission_id: submissionId }));
      },
      async resumeSubmission(feedbackCode) {
        return ok(await sb.rpc('resume_submission', { p_feedback_code: feedbackCode }));
      },
      async uploadRecording(submissionId, questionId, blob, mime, duration) {
        const ext = window.COBE.extForMime(mime);
        const path = `${submissionId}/${questionId}-${Date.now()}.${ext}`;
        ok(await sb.storage.from('recordings').upload(path, blob, {
          contentType: mime.split(';')[0], upsert: false,
        }));
        ok(await sb.rpc('save_answer', {
          p_submission_id: submissionId, p_question_id: questionId,
          p_audio_path: path, p_mime: mime, p_duration: Math.round(duration * 10) / 10,
        }));
      },
      async finishSubmission(submissionId) {
        return ok(await sb.rpc('finish_submission', { p_submission_id: submissionId }));
      },
      async getFeedback(code) {
        return ok(await sb.rpc('get_feedback', { p_code: code }));
      },
    };
  }

  window.COBE = window.COBE || {};
  window.COBE.createSupabaseApi = createSupabaseApi;
})();
