-- =========================================================
-- 追加分 005：YouTube動画のURL
-- SQL Editor に貼り付けて「Run」してください（何度実行してもOK）。
-- =========================================================
alter table public.characters add column if not exists youtube_urls text[] not null default '{}';
