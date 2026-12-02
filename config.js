// Supabase の接続情報。
// Supabase ダッシュボード → Project Settings → API（Data API）で確認できます。
// 「anon / publishable」キーは公開しても大丈夫なキーです（権限はRLSで守られます）。
// ※「service_role / secret」キーは絶対にここへ書かないでください。
export const SUPABASE_URL = "https://YOUR-PROJECT-ID.supabase.co";
export const SUPABASE_ANON_KEY = "YOUR-ANON-KEY";

// サイトの名前（画面上部に表示されます）
export const SITE_TITLE = "TRPGキャラ保管庫";
