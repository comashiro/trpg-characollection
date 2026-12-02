-- =========================================================
-- TRPGキャラ保管庫  Supabase 初期設定SQL
-- Supabase の「SQL Editor」に全部貼り付けて「Run」してください。
-- 何度実行しても壊れないように書いてあります。
-- =========================================================

-- ---------- プレイヤー（ログインユーザーごとに1件） ----------
create table if not exists public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  player_name text not null unique check (char_length(player_name) between 1 and 30),
  created_at  timestamptz not null default now()
);

-- ---------- キャラクター ----------
create table if not exists public.characters (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 60),
  kana        text,
  image_path  text,                        -- Storage 内のパス
  system      text not null,               -- システム名（例: クトゥルフ神話TRPG）
  sheet_url   text check (sheet_url is null or sheet_url ~* '^https?://'),
  age         text,
  gender      text,
  occupation  text,
  height      text,
  origin      text,                        -- 出身・所属
  catchphrase text,                        -- 一言紹介
  status      text not null default '生存',
  tags        text[] not null default '{}',
  scenarios   text[] not null default '{}',-- 通過シナリオ
  color       text default '#6b7bd6',      -- イメージカラー
  memo        text,
  is_public   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists characters_owner_idx  on public.characters(owner_id);
create index if not exists characters_system_idx on public.characters(system);

-- 更新日を自動で書き換える
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

drop trigger if exists characters_touch on public.characters;
create trigger characters_touch before update on public.characters
for each row execute function public.touch_updated_at();

-- ---------- 権限（RLS） ----------
-- ログインした人は全員のキャラを閲覧できる（非公開キャラは本人のみ）
-- 登録・編集・削除は自分のキャラだけ
alter table public.profiles   enable row level security;
alter table public.characters enable row level security;

drop policy if exists "profiles_read"   on public.profiles;
drop policy if exists "profiles_insert" on public.profiles;
drop policy if exists "profiles_update" on public.profiles;
create policy "profiles_read"   on public.profiles for select to authenticated using (true);
create policy "profiles_insert" on public.profiles for insert to authenticated with check (id = auth.uid());
create policy "profiles_update" on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists "characters_read"   on public.characters;
drop policy if exists "characters_insert" on public.characters;
drop policy if exists "characters_update" on public.characters;
drop policy if exists "characters_delete" on public.characters;
create policy "characters_read"   on public.characters for select to authenticated
  using (is_public or owner_id = auth.uid());
create policy "characters_insert" on public.characters for insert to authenticated
  with check (owner_id = auth.uid());
create policy "characters_update" on public.characters for update to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "characters_delete" on public.characters for delete to authenticated
  using (owner_id = auth.uid());

-- ---------- 画像保存（Storage） ----------
-- バケット「character-images」。画像は「<ユーザーID>/ファイル名」に保存され、
-- 自分のフォルダにだけアップロード・削除できます。
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('character-images', 'character-images', true, 5242880,
        array['image/png','image/jpeg','image/webp','image/gif'])
on conflict (id) do nothing;

drop policy if exists "chara_img_insert" on storage.objects;
drop policy if exists "chara_img_update" on storage.objects;
drop policy if exists "chara_img_delete" on storage.objects;
create policy "chara_img_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'character-images' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "chara_img_update" on storage.objects for update to authenticated
  using (bucket_id = 'character-images' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "chara_img_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'character-images' and (storage.foldername(name))[1] = auth.uid()::text);
