// Supabase の接続情報。
// Supabase ダッシュボード → Project Settings → API（Data API）で確認できます。
// 「anon / publishable」キーは公開しても大丈夫なキーです（権限はRLSで守られます）。
// ※「service_role / secret」キーは絶対にここへ書かないでください。
export const SUPABASE_URL = "https://tqvwfnrbyfedxrkfryyl.supabase.co";
export const SUPABASE_ANON_KEY = "sb_publishable_8BmxJcpk9554RMd0QRn2rw_F0pzBiDe";

// サイトの名前（画面上部に表示されます）
export const SITE_TITLE = "TRPGキャラ保管庫";

// 画面上部に出す、ほかのサイトへのリンク（不要なら [] にする）
export const NAV_LINKS = [
  { label: "録画再生リスト", href: "https://playlist-matome.vercel.app/" },
];
