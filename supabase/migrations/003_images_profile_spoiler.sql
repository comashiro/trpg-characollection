-- =========================================================
-- 追加分 003：複数画像・プロフィール・ネタバレ防止メモ
-- SQL Editor に貼り付けて「Run」してください（何度実行してもOK）。
-- =========================================================
alter table public.characters add column if not exists images       text[] not null default '{}';  -- 画像（1枚目がメイン）
alter table public.characters add column if not exists profile      text;   -- プロフィール（閲覧画面の上部）
alter table public.characters add column if not exists spoiler_memo text;   -- ネタバレ防止メモ（クリックで表示）

-- これまでの1枚画像を images に移す
update public.characters
   set images = array[image_path]
 where image_path is not null and images = '{}';

alter table public.characters drop constraint if exists characters_images_check;
alter table public.characters add constraint characters_images_check check (cardinality(images) <= 12);
