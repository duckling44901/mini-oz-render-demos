-- MINI OZ 데이터베이스 (기획서 5.3)
-- Supabase 대시보드 → SQL Editor 에 통째로 붙여넣고 Run 하세요. 여러 번 실행해도 안전해요.

-- 1) 회전 링 방명록
create table if not exists public.guestbook_notes (
  id bigint generated always as identity primary key,
  author_nickname text not null check (char_length(author_nickname) between 1 and 12),
  author_color text not null check (author_color ~ '^#[0-9a-fA-F]{6}$'),
  content text not null check (char_length(content) between 1 and 140),
  created_at timestamptz not null default now()
);
alter table public.guestbook_notes enable row level security;

drop policy if exists "guestbook readable by everyone" on public.guestbook_notes;
create policy "guestbook readable by everyone"
  on public.guestbook_notes for select to anon, authenticated using (true);

drop policy if exists "guestbook writable by everyone" on public.guestbook_notes;
create policy "guestbook writable by everyone"
  on public.guestbook_notes for insert to anon, authenticated with check (true);
-- 수정/삭제 정책은 일부러 만들지 않음 → 방문자는 남기기만 가능, 지우기는 대시보드에서만

-- 2) 중앙 타워 공지
create table if not exists public.world_announcements (
  id bigint generated always as identity primary key,
  title text not null,
  body text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.world_announcements enable row level security;

drop policy if exists "active announcements readable" on public.world_announcements;
create policy "active announcements readable"
  on public.world_announcements for select to anon, authenticated using (is_active);
-- 공지 추가/수정은 대시보드 Table Editor 에서

insert into public.world_announcements (title, body)
select * from (values
  ('미니 OZ 오픈', '순백의 광장에 오신 걸 환영해요. 타워, 회전 링, 방명록을 둘러보세요.'),
  ('함께 유영하기', '같은 링크로 들어온 사람들은 서로의 아바타와 말풍선이 실시간으로 보여요.'),
  ('방명록', '회전 링 위 노란 구슬을 눌러 한마디 남겨주세요.')
) as v(title, body)
where not exists (select 1 from public.world_announcements);

-- 3) 브라우저(anon)에서 읽고 쓸 수 있도록 API 권한 부여 (RLS 정책과 함께 동작)
grant usage on schema public to anon, authenticated;
grant select, insert on public.guestbook_notes to anon, authenticated;
grant select on public.world_announcements to anon, authenticated;

-- 참고: 아바타 이동·채팅·귓속말·파동은 Realtime Broadcast/Presence 채널(room:mini-oz-main)로
-- 주고받기 때문에 별도 테이블이 필요 없어요.

-- 4) 이미지 아바타 저장소 (공개 읽기, 업로드는 PNG 1MB 이하만)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 1048576, array['image/png'])
on conflict (id) do nothing;

drop policy if exists "avatar images uploadable" on storage.objects;
create policy "avatar images uploadable"
  on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'avatars' and name like '%.png');
-- 덮어쓰기·삭제 정책은 만들지 않음 → 올린 그림은 바꿀 수 없고, 지우기는 대시보드에서만
