-- COBE Practice — Supabase schema
-- Paste this whole file into Supabase → SQL Editor → New query → Run.
-- It is safe to run again (it only creates what is missing / replaces functions).

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- Random code from an alphabet without look-alike characters (no 0/O, 1/I).
create or replace function public.random_code(len int)
returns text
language plpgsql
volatile
security definer
set search_path = public, extensions
as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; -- 32 chars
  bytes bytea := extensions.gen_random_bytes(len);
  result text := '';
begin
  for i in 0 .. len - 1 loop
    result := result || substr(alphabet, 1 + (get_byte(bytes, i) % 32), 1);
  end loop;
  return result;
end;
$$;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table if not exists public.classes (
  id          uuid primary key default gen_random_uuid(),
  teacher_id  uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 120),
  join_code   text not null unique default public.random_code(6),
  created_at  timestamptz not null default now()
);

create table if not exists public.tests (
  id           uuid primary key default gen_random_uuid(),
  class_id     uuid not null references public.classes (id) on delete cascade,
  teacher_id   uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title        text not null check (char_length(title) between 1 and 200),
  instructions text not null default '',
  published    boolean not null default false,
  allow_retry  boolean not null default false,
  created_at   timestamptz not null default now()
);

create table if not exists public.questions (
  id             uuid primary key default gen_random_uuid(),
  test_id        uuid not null references public.tests (id) on delete cascade,
  teacher_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  position       int  not null default 0,
  label          text not null default '',  -- teacher-only name, e.g. the video file name
  video_path     text,          -- file in the "videos" bucket
  video_url      text,          -- or an external link (mp4 / YouTube)
  clip_path      text,          -- optional extra video shown above the question (e.g. COBE Part C)
  clip_url       text,
  clip_label     text not null default '',
  screen_text    text not null default '',  -- optional text shown to students (e.g. for audio questions)
  max_plays      int  not null default 2   check (max_plays between 0 and 10),   -- 0 = unlimited
  prep_seconds   int  not null default 15  check (prep_seconds between 0 and 600),
  answer_seconds int  not null default 120 check (answer_seconds between 10 and 900),
  created_at     timestamptz not null default now()
);

create table if not exists public.submissions (
  id                uuid primary key default gen_random_uuid(),
  test_id           uuid not null references public.tests (id) on delete cascade,
  teacher_id        uuid not null references auth.users (id) on delete cascade,
  student_name      text not null check (char_length(student_name) between 1 and 80),
  feedback_code     text not null unique default public.random_code(8),
  status            text not null default 'in_progress' check (status in ('in_progress', 'submitted')),
  started_at        timestamptz not null default now(),
  submitted_at      timestamptz,
  overall_feedback  text not null default '',
  grade             text not null default '',
  feedback_released boolean not null default false
);

create table if not exists public.answers (
  id               uuid primary key default gen_random_uuid(),
  submission_id    uuid not null references public.submissions (id) on delete cascade,
  question_id      uuid not null references public.questions (id) on delete cascade,
  teacher_id       uuid not null references auth.users (id) on delete cascade,
  audio_path       text not null,
  mime_type        text,
  duration_seconds numeric,
  teacher_comment  text not null default '',
  created_at       timestamptz not null default now(),
  unique (submission_id, question_id)
);

-- Projects created before clips existed get the columns here.
alter table public.questions add column if not exists clip_path text;
alter table public.questions add column if not exists clip_url text;
alter table public.questions add column if not exists clip_label text not null default '';
alter table public.questions add column if not exists screen_text text not null default '';

create index if not exists tests_class_idx        on public.tests (class_id);
create index if not exists questions_test_idx     on public.questions (test_id, position);
create index if not exists submissions_test_idx   on public.submissions (test_id, started_at);
create index if not exists answers_submission_idx on public.answers (submission_id);

-- ---------------------------------------------------------------------------
-- Row level security: teachers see only their own rows.
-- Students never touch tables directly — they go through the functions below.
-- ---------------------------------------------------------------------------

alter table public.classes     enable row level security;
alter table public.tests       enable row level security;
alter table public.questions   enable row level security;
alter table public.submissions enable row level security;
alter table public.answers     enable row level security;

drop policy if exists "teacher owns classes" on public.classes;
create policy "teacher owns classes" on public.classes
  for all to authenticated
  using (teacher_id = auth.uid())
  with check (teacher_id = auth.uid());

drop policy if exists "teacher owns tests" on public.tests;
create policy "teacher owns tests" on public.tests
  for all to authenticated
  using (teacher_id = auth.uid())
  with check (
    teacher_id = auth.uid()
    and exists (select 1 from public.classes c where c.id = class_id and c.teacher_id = auth.uid())
  );

drop policy if exists "teacher owns questions" on public.questions;
create policy "teacher owns questions" on public.questions
  for all to authenticated
  using (teacher_id = auth.uid())
  with check (
    teacher_id = auth.uid()
    and exists (select 1 from public.tests t where t.id = test_id and t.teacher_id = auth.uid())
  );

drop policy if exists "teacher reads submissions" on public.submissions;
create policy "teacher reads submissions" on public.submissions
  for select to authenticated using (teacher_id = auth.uid());
drop policy if exists "teacher updates submissions" on public.submissions;
create policy "teacher updates submissions" on public.submissions
  for update to authenticated using (teacher_id = auth.uid()) with check (teacher_id = auth.uid());
drop policy if exists "teacher deletes submissions" on public.submissions;
create policy "teacher deletes submissions" on public.submissions
  for delete to authenticated using (teacher_id = auth.uid());

drop policy if exists "teacher reads answers" on public.answers;
create policy "teacher reads answers" on public.answers
  for select to authenticated using (teacher_id = auth.uid());
drop policy if exists "teacher updates answers" on public.answers;
create policy "teacher updates answers" on public.answers
  for update to authenticated using (teacher_id = auth.uid()) with check (teacher_id = auth.uid());
drop policy if exists "teacher deletes answers" on public.answers;
create policy "teacher deletes answers" on public.answers
  for delete to authenticated using (teacher_id = auth.uid());

-- ---------------------------------------------------------------------------
-- Student functions (callable without an account)
-- ---------------------------------------------------------------------------

-- Class code → class name + published tests.
create or replace function public.class_by_code(p_code text)
returns json
language sql
stable
security definer
set search_path = public
as $$
  select json_build_object(
    'class_name', c.name,
    'tests', coalesce((
      select json_agg(json_build_object(
               'id', t.id,
               'title', t.title,
               'instructions', t.instructions,
               'question_count', (select count(*) from public.questions q where q.test_id = t.id)
             ) order by t.created_at)
      from public.tests t
      where t.class_id = c.id and t.published
    ), '[]'::json)
  )
  from public.classes c
  where c.join_code = upper(trim(p_code));
$$;

-- Everything the exam screen needs for one submission.
create or replace function public.submission_session(p_submission_id uuid)
returns json
language sql
stable
security definer
set search_path = public
as $$
  select json_build_object(
    'submission_id', s.id,
    'feedback_code', s.feedback_code,
    'student_name', s.student_name,
    'status', s.status,
    'test', json_build_object('id', t.id, 'title', t.title, 'instructions', t.instructions, 'allow_retry', t.allow_retry),
    'questions', coalesce((
      select json_agg(json_build_object(
               'id', q.id, 'position', q.position,
               'video_path', q.video_path, 'video_url', q.video_url,
               'clip_path', q.clip_path, 'clip_url', q.clip_url,
               'screen_text', q.screen_text,
               'max_plays', q.max_plays, 'prep_seconds', q.prep_seconds, 'answer_seconds', q.answer_seconds
             ) order by q.position, q.created_at)
      from public.questions q where q.test_id = t.id
    ), '[]'::json),
    'answered', coalesce((
      select json_agg(a.question_id) from public.answers a where a.submission_id = s.id
    ), '[]'::json)
  )
  from public.submissions s
  join public.tests t on t.id = s.test_id
  where s.id = p_submission_id;
$$;

create or replace function public.get_session(p_submission_id uuid)
returns json
language sql
stable
security definer
set search_path = public
as $$ select public.submission_session(p_submission_id); $$;

create or replace function public.start_submission(p_code text, p_test_id uuid, p_name text)
returns json
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_test public.tests;
  v_id uuid;
begin
  select t.* into v_test
  from public.tests t
  join public.classes c on c.id = t.class_id
  where t.id = p_test_id and t.published and c.join_code = upper(trim(p_code));

  if not found then
    raise exception 'Test not found or not open';
  end if;
  if char_length(trim(coalesce(p_name, ''))) = 0 then
    raise exception 'Please enter your name';
  end if;

  insert into public.submissions (test_id, teacher_id, student_name)
  values (v_test.id, v_test.teacher_id, left(trim(p_name), 80))
  returning id into v_id;

  return public.submission_session(v_id);
end;
$$;

-- Continue an unfinished test (e.g. after the phone lost connection).
create or replace function public.resume_submission(p_feedback_code text)
returns json
language sql
stable
security definer
set search_path = public
as $$
  select public.submission_session(s.id)
  from public.submissions s
  where s.feedback_code = upper(replace(trim(p_feedback_code), '-', ''));
$$;

create or replace function public.save_answer(
  p_submission_id uuid, p_question_id uuid, p_audio_path text, p_mime text, p_duration numeric)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_sub public.submissions;
  v_allow_retry boolean;
begin
  select * into v_sub from public.submissions where id = p_submission_id;
  if not found or v_sub.status <> 'in_progress' then
    raise exception 'This test is already finished';
  end if;
  if not exists (select 1 from public.questions q where q.id = p_question_id and q.test_id = v_sub.test_id) then
    raise exception 'Unknown question';
  end if;
  if p_audio_path is null or split_part(p_audio_path, '/', 1) <> p_submission_id::text then
    raise exception 'Bad recording path';
  end if;

  select t.allow_retry into v_allow_retry from public.tests t where t.id = v_sub.test_id;

  if exists (select 1 from public.answers a where a.submission_id = p_submission_id and a.question_id = p_question_id) then
    if not v_allow_retry then
      raise exception 'This question was already answered';
    end if;
    update public.answers
       set audio_path = p_audio_path, mime_type = p_mime, duration_seconds = p_duration, created_at = now()
     where submission_id = p_submission_id and question_id = p_question_id;
  else
    insert into public.answers (submission_id, question_id, teacher_id, audio_path, mime_type, duration_seconds)
    values (p_submission_id, p_question_id, v_sub.teacher_id, p_audio_path, p_mime, p_duration);
  end if;
end;
$$;

create or replace function public.finish_submission(p_submission_id uuid)
returns text
language plpgsql
volatile
security definer
set search_path = public
as $$
declare v_code text;
begin
  update public.submissions
     set status = 'submitted', submitted_at = coalesce(submitted_at, now())
   where id = p_submission_id
  returning feedback_code into v_code;
  if v_code is null then
    raise exception 'Submission not found';
  end if;
  return v_code;
end;
$$;

-- Feedback code → feedback (only the parts the teacher has released).
create or replace function public.get_feedback(p_code text)
returns json
language sql
stable
security definer
set search_path = public
as $$
  select json_build_object(
    'student_name', s.student_name,
    'test_title', t.title,
    'status', s.status,
    'submitted_at', s.submitted_at,
    'released', s.feedback_released,
    'grade', case when s.feedback_released then s.grade end,
    'overall_feedback', case when s.feedback_released then s.overall_feedback end,
    'answers', coalesce((
      select json_agg(json_build_object(
               'position', q.position,
               'answered', a.id is not null,
               'comment', case when s.feedback_released then a.teacher_comment end
             ) order by q.position, q.created_at)
      from public.questions q
      left join public.answers a on a.question_id = q.id and a.submission_id = s.id
      where q.test_id = s.test_id
    ), '[]'::json)
  )
  from public.submissions s
  join public.tests t on t.id = s.test_id
  where s.feedback_code = upper(replace(trim(p_code), '-', ''));
$$;

-- Used by the storage policies below.
create or replace function public.can_upload_recording(p_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.submissions s
    where s.id::text = split_part(p_name, '/', 1)
      and s.status = 'in_progress'
      and s.started_at > now() - interval '2 days'
  );
$$;

create or replace function public.owns_recording(p_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.submissions s
    where s.id::text = split_part(p_name, '/', 1)
      and s.teacher_id = auth.uid()
  );
$$;

revoke execute on function public.submission_session(uuid) from public, anon, authenticated;
revoke execute on function public.random_code(int) from public, anon, authenticated;
grant execute on function public.class_by_code(text)                          to anon, authenticated;
grant execute on function public.get_session(uuid)                            to anon, authenticated;
grant execute on function public.start_submission(text, uuid, text)           to anon, authenticated;
grant execute on function public.resume_submission(text)                      to anon, authenticated;
grant execute on function public.save_answer(uuid, uuid, text, text, numeric) to anon, authenticated;
grant execute on function public.finish_submission(uuid)                      to anon, authenticated;
grant execute on function public.get_feedback(text)                           to anon, authenticated;
grant execute on function public.can_upload_recording(text)                   to anon, authenticated;
grant execute on function public.owns_recording(text)                         to authenticated;

-- The table defaults call random_code, so the owner keeps it; teachers insert rows that use it.
grant execute on function public.random_code(int) to authenticated;

-- ---------------------------------------------------------------------------
-- Storage
--   videos     — public bucket, the teacher's question videos (folder = teacher id)
--   recordings — private bucket, student answers (folder = submission id)
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit)
values ('videos', 'videos', true, 52428800)       -- 50 MB per video (Supabase free-plan maximum)
on conflict (id) do nothing;

insert into storage.buckets (id, name, public, file_size_limit)
values ('recordings', 'recordings', false, 20971520) -- 20 MB per answer
on conflict (id) do nothing;

drop policy if exists "teacher uploads videos" on storage.objects;
create policy "teacher uploads videos" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'videos' and split_part(name, '/', 1) = auth.uid()::text);

drop policy if exists "teacher manages videos" on storage.objects;
create policy "teacher manages videos" on storage.objects
  for delete to authenticated
  using (bucket_id = 'videos' and split_part(name, '/', 1) = auth.uid()::text);

drop policy if exists "teacher lists videos" on storage.objects;
create policy "teacher lists videos" on storage.objects
  for select to authenticated
  using (bucket_id = 'videos' and split_part(name, '/', 1) = auth.uid()::text);

drop policy if exists "students upload recordings" on storage.objects;
create policy "students upload recordings" on storage.objects
  for insert to anon, authenticated
  with check (bucket_id = 'recordings' and public.can_upload_recording(name));

drop policy if exists "teacher reads recordings" on storage.objects;
create policy "teacher reads recordings" on storage.objects
  for select to authenticated
  using (bucket_id = 'recordings' and public.owns_recording(name));

drop policy if exists "teacher deletes recordings" on storage.objects;
create policy "teacher deletes recordings" on storage.objects
  for delete to authenticated
  using (bucket_id = 'recordings' and public.owns_recording(name));

-- ---------------------------------------------------------------------------
-- Only one teacher account may exist. The first sign-up is accepted and
-- confirmed at once (no email link needed); every later sign-up is refused.
-- ---------------------------------------------------------------------------

create or replace function public.only_first_teacher()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if exists (select 1 from auth.users) then
    raise exception 'Teacher sign-up is closed';
  end if;
  new.email_confirmed_at := coalesce(new.email_confirmed_at, now());
  return new;
end;
$$;

revoke execute on function public.only_first_teacher() from public, anon, authenticated;

drop trigger if exists only_first_teacher on auth.users;
create trigger only_first_teacher
  before insert on auth.users
  for each row execute function public.only_first_teacher();
