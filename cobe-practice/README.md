# COBE Practice

A small web app for COBE practice. Students open it on a phone or PC, watch your test videos, and record a spoken answer after each one. You listen to the recordings later and write feedback. Students then read the feedback with a code.

## How it works

**You (on a PC):**

1. Create a **class**. It gets a 6-character class code, e.g. `K7QM3X`.
2. Create a **test** in the class and upload its videos (several at once is fine; they are ordered by file name, e.g. `Q1-Q2` before `Q3-Q4`).
3. For each video set how many times it can be played, the thinking time, and the answer time limit.
4. Click **Open to students**.
5. Under **Student answers**, listen to each recording, write comments, a general note and a grade, tick **Show to the student**, and save.

**Students (phone or PC, no account):**

1. Type the class code (or open the class link you share), type their name, pick the test.
2. Allow the microphone and check that it works.
3. For each video: play it (limited plays, no pausing or skipping), get the thinking time, then recording starts by itself and stops at the time limit or when they press **Finish answer**.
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

### 3. Create your teacher account, then lock sign-ups

1. Open the app, click **Teacher**, then **Create a teacher account**. Supabase emails you a confirmation link.
2. Then, in Supabase, go to **Authentication → Sign In / Providers** and turn off **Allow new users to sign up**. Otherwise anyone who finds the site could create a teacher account and use your storage.

## Limits of the free Supabase plan

- **Storage: 1 GB in total.** A 2-minute spoken answer is about 0.5–1 MB, so you have room for roughly 1,000 answers plus your videos. Delete old submissions (or whole tests) when you no longer need them; their recordings are removed too.
- **Videos: 50 MB per file.** COBE clips are much smaller (the sample clip is 5 MB). Use MP4 (H.264), which plays on every phone.
- **Projects pause after a week with no activity.** Unpause the project from the Supabase dashboard before using the app after a break.

## Good to know

- **Phones:** students need an up-to-date browser. On iPhone that means iOS 14.3 or newer (Safari or Chrome). The first time, the browser asks for microphone permission.
- **Recordings** are saved as `.webm` (Chrome, Android, Edge, Firefox) or `.m4a` (iPhone, Safari). Both play in Chrome, Edge and Firefox on a PC. Each answer has a **Download recording** link.
- **Re-recording:** by default students get one recording per video, like the real exam. Under the test's **Settings** you can let them listen to their answer and record it again.
- **YouTube links** can be used instead of uploads, but then the app cannot limit how many times the video is played.
- **Codes:** class codes and feedback codes avoid look-alike characters (no `0/O` or `1/I`), and lowercase or a missing dash is accepted.

## Files

| File | What it is |
|---|---|
| `index.html`, `styles.css` | The page and its look |
| `config.js` | Your Supabase address and public key (empty = demo mode) |
| `js/app.js` | All screens: student, teacher, feedback |
| `js/recorder.js` | Microphone, level meter and recording |
| `js/api-supabase.js` | Saving to Supabase (live mode) |
| `js/api-local.js` | Saving in the browser (demo mode) |
| `supabase/schema.sql` | Database tables, security rules and storage setup |
