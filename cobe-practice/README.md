# COBE Practice

A small web app for COBE practice. Students open it on a phone or PC, watch your test videos, and record a spoken answer after each one. You listen to the recordings later and write feedback. Students then read the feedback with a code.

## How it works

**You (on a PC):**

1. Create a **class**. It gets a 6-character class code, e.g. `K7QM3X`.
2. Create a **test** in the class and upload its videos (several at once is fine; they are ordered by file name, e.g. `Q1-Q2` before `Q3-Q4`).
3. For each video set the answer time limit. A video can also get a **clip** shown above it (for COBE Part C: add the clip to the first question, then choose "A clip already in this test" for the second, so it is stored once).
4. Click **▶ Preview as student** to try the test exactly as students will see it (nothing is saved), then click **Open to students**.
5. Under **Student answers**, listen to each recording, write comments, a general note and a grade, tick **Show to the student**, and save.

**Students (phone or PC, no account):**

1. Type the class code (or open the class link you share), type their name, pick the test.
2. Allow the microphone and check that it works.
3. For each video, on one screen: watch the video as many times as they like, press **Record**, and answer. They can pause once and continue, and they can always start again from the beginning. The video is locked while recording so its sound doesn't end up in the answer. Recording stops at the time limit (pauses don't count). They listen to their answer and press **Submit answer**.
4. At the end they get a **feedback code**, e.g. `GBUB-N6ZU`. It is also saved on their device. With it they can see your feedback once you release it.

If a student's phone loses connection in the middle, they can enter the feedback code on the home page and continue from the video where they stopped.

## Try it first (demo mode)

With `config.js` left empty, the app runs in **demo mode**: everything is saved only in that browser. It is useful for trying the teacher and student screens on one computer, but students on other devices cannot reach your tests.

The microphone only works on `https://` pages or on `localhost`. To try it locally, run this in the `cobe-practice` folder and open http://localhost:8000:

```bash
python3 -m http.server 8000
```

## Going live (about 15 minutes, free)

### 1. Create the Supabase backend

1. Sign up at [supabase.com](https://supabase.com) and create a new project (free plan). Pick a region close to Israel, e.g. Frankfurt.
2. In the project, open **SQL Editor → New query**, paste the whole of [`supabase/schema.sql`](supabase/schema.sql) and click **Run**. This creates the tables, the security rules and the two storage buckets (`videos` and `recordings`).
3. Open **Project Settings → API** and copy the **Project URL** and the **anon public** key into [`config.js`](config.js). Never use the `service_role` key here.

### 2. Put the app online

This repository is public, so GitHub Pages can host it for free:

1. On GitHub: **Settings → Pages → Build and deployment → Deploy from a branch**, choose the branch that has the `cobe-practice` folder and `/ (root)`, and save.
2. After a minute the app is at `https://avbitran.github.io/Lesson-Plans/cobe-practice/`.

Netlify or Cloudflare Pages also work: just publish the `cobe-practice` folder.

### 3. Create your teacher account

Open the app, click **Teacher**, then **Create a teacher account**. The database accepts only this first account (no email confirmation needed) and refuses any later sign-up, so nobody else can create a teacher account.

## Spoken questions (AI voice or your own voice)

Under a test's videos, **Add a spoken question** makes an audio question in one of two ways:

- **Type it — an AI voice reads it out.** Type what the voice says, pick a voice (American or British, woman or man) and a speed, click **Create audio** and listen. The voice is the free [Kokoro](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX) model running in your own browser — no account, key or cost. The first time, the browser downloads it (about 90 MB) and keeps it; after that each question takes a few seconds. Use a computer, not a phone.
- **Record it yourself** with the computer's microphone. Record again as often as you like.

Either way you can add **Text shown on screen to students**, which does not have to match what is said — like the exam, which shows only part of the question. **Copy the script here** fills it with the AI script so you can shorten it.

You can also upload your own audio files (MP3, M4A, WAV) in **Add videos**, and any question can have on-screen text (**Edit** → *Text shown on screen to students*).

## Where files are stored, and the limits

Everything lives in your Supabase project: test videos and clips in the `videos` storage bucket, student recordings in the `recordings` bucket, and classes, tests, names and feedback in the database. On the free plan:

- **Storage: 1 GB in total.** A 2-minute spoken answer is about 0.7 MB, so you have room for roughly 1,000 answers plus your videos. Delete old submissions (or whole tests) when you no longer need them; their recordings are removed too.
- **Download traffic ("egress"): 5 GB a month.** Every time a student loads a video, its size counts. 30 students × a test with 20 MB of video ≈ 0.6 GB. Long clips add up fast, so use **YouTube links for long clips** (they cost no storage or traffic) and upload only the short question videos.
- **Videos: 50 MB per file.** Use MP4 (H.264), which plays on every phone.
- **Projects pause after a week with no activity.** Unpause the project from the Supabase dashboard before using the app after a break.

The free plan is never billed: if you go over a limit, Supabase warns you and may restrict the project until the next month or until you upgrade (Pro is $25/month with 100 GB storage and 250 GB traffic).

## Good to know

- **Phones:** students need an up-to-date browser. On iPhone that means iOS 14.3 or newer (Safari or Chrome). The first time, the browser asks for microphone permission.
- **Recordings** are saved as `.webm` (Chrome, Android, Edge, Firefox) or `.m4a` (iPhone, Safari). Both play in Chrome, Edge and Firefox on a PC. Each answer has a **Download recording** link.
- **YouTube links** can be used instead of uploads, but the video is not locked while the student records.
- **Codes:** class codes and feedback codes avoid look-alike characters (no `0/O` or `1/I`), and lowercase or a missing dash is accepted.

## Files

| File | What it is |
|---|---|
| `index.html`, `styles.css` | The page and its look |
| `config.js` | Your Supabase address and public key (empty = demo mode) |
| `js/app.js` | All screens: student, teacher, feedback |
| `js/recorder.js` | Microphone, level meter and recording |
| `js/tts.js` | Text to speech (Kokoro voice, runs in the teacher's browser) |
| `vendor/` | Bundled libraries: supabase-js, kokoro-js (Apache-2.0), lamejs MP3 encoder (LGPL-3.0) |
| `js/api-supabase.js` | Saving to Supabase (live mode) |
| `js/api-local.js` | Saving in the browser (demo mode) |
| `supabase/schema.sql` | Database tables, security rules and storage setup |
