-- =========================================================
-- 追加分 002：複数システム/キャラシートURL と「個室」
-- すでに schema.sql を実行済みの場合は、このファイルだけを
-- SQL Editor に貼り付けて「Run」してください（何度実行してもOK）。
-- =========================================================

-- ---------- 複数のシステム名＋キャラシートURL ----------
-- sheets = [{"system": "クトゥルフ神話TRPG", "url": "https://..."}, ...]
alter table public.characters add column if not exists sheets jsonb not null default '[]'::jsonb;

-- 既存キャラの「システム名・キャラシートURL」を sheets に移す
update public.characters
   set sheets = jsonb_build_array(jsonb_build_object('system', system, 'url', sheet_url))
 where sheets = '[]'::jsonb and system is not null;

alter table public.characters drop constraint if exists characters_sheets_check;
alter table public.characters add constraint characters_sheets_check check (
  jsonb_typeof(sheets) = 'array'
  and not jsonb_path_exists(sheets, '$[*] ? (@.url != null && @.url != "" && !(@.url like_regex "^https?://" flag "i"))')
);

-- ---------- 個室 ----------
-- 個室は作った本人にしか見えません（名前も中身も）。
create table if not exists public.rooms (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  name       text not null check (char_length(name) between 1 and 40),
  created_at timestamptz not null default now()
);
create index if not exists rooms_owner_idx on public.rooms(owner_id);

create table if not exists public.room_members (
  room_id      uuid not null references public.rooms(id) on delete cascade,
  character_id uuid not null references public.characters(id) on delete cascade,
  added_at     timestamptz not null default now(),
  primary key (room_id, character_id)
);

alter table public.rooms        enable row level security;
alter table public.room_members enable row level security;

drop policy if exists "rooms_owner" on public.rooms;
create policy "rooms_owner" on public.rooms for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

-- 自分の個室にだけ、自分が見られるキャラ（他プレイヤーの公開キャラも含む）を入れられる
drop policy if exists "room_members_owner" on public.room_members;
create policy "room_members_owner" on public.room_members for all to authenticated
  using (exists (select 1 from public.rooms r where r.id = room_id and r.owner_id = auth.uid()))
  with check (
    exists (select 1 from public.rooms r where r.id = room_id and r.owner_id = auth.uid())
    and exists (select 1 from public.characters c where c.id = character_id)
  );
