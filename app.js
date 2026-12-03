import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
import * as CONFIG from "./config.js";
const { SUPABASE_URL, SUPABASE_ANON_KEY, SITE_TITLE } = CONFIG;
const NAV_LINKS = Array.isArray(CONFIG.NAV_LINKS) ? CONFIG.NAV_LINKS : [];

const BUCKET = "character-images";
const MAX_IMAGES = 12;
const STATUSES = ["生存", "ロスト", "引退", "発狂", "行方不明", "NPC化", "その他"];

const $app = document.getElementById("app");
const $userbox = document.getElementById("userbox");
const $modal = document.getElementById("modal");
const $modalBody = document.getElementById("modal-body");

document.getElementById("site-title").innerHTML = `<a href="#/" id="home-link">${SITE_TITLE.replace(/[&<>"']/g, "")}</a>`;
document.getElementById("site-title").addEventListener("click", () => {
  // すでにホームにいるときも一番上・キャラ一覧に戻す
  if (location.hash === "#/" || location.hash === "") { state.homeTab = "chars"; localStorage.setItem("chara-home-tab", "chars"); if (state.profile) render(); }
  window.scrollTo(0, 0);
});
document.title = SITE_TITLE;

const state = {
  session: null,
  profile: null,
  profiles: [],
  characters: [],
  rooms: [],             // 自分の個室 [{id, name, created_at, members:Set<character_id>}]
  homeTab: localStorage.getItem("chara-home-tab") || "chars",
  filters: JSON.parse(localStorage.getItem("chara-filters") || "{}"),
};

// ---------------- 共通ヘルパー ----------------
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const safeUrl = (u) => (/^https?:\/\//i.test(u || "") ? u : "");
const safeColor = (c) => (/^#[0-9a-f]{6}$/i.test(c || "") ? c : "#6b7bd6");
// YouTube の動画IDを取り出す（watch?v= / youtu.be / shorts / live / embed に対応）
function youtubeId(url) {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^(www\.|m\.|music\.)/, "");
    let id = null;
    if (host === "youtu.be") id = u.pathname.slice(1).split("/")[0];
    else if (host === "youtube.com" || host === "youtube-nocookie.com") {
      id = u.searchParams.get("v") || (u.pathname.match(/^\/(shorts|live|embed)\/([^/?#]+)/) || [])[2];
    }
    return id && /^[\w-]{6,20}$/.test(id) ? id : null;
  } catch { return null; }
}

// イメージカラーの上に乗せる文字色（明るい色なら黒、暗い色なら白）
function inkFor(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? "#1d1d24" : "#ffffff";
}
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString("ja-JP") : "");
const splitList = (s, re) => (s || "").split(re).map((x) => x.trim()).filter(Boolean);
const byJa = (a, b) => a.localeCompare(b, "ja");

// ほかのサイトへのリンク（config.js の NAV_LINKS）
if (NAV_LINKS.length) {
  const nav = document.createElement("nav");
  nav.className = "site-nav";
  nav.innerHTML = NAV_LINKS.filter((l) => /^(https?:\/\/|\.{0,2}\/)/.test(l.href || ""))
    .map((l) => `<a href="${esc(l.href)}">${esc(l.label)}</a>`).join("");
  document.getElementById("site-title").after(nav);
}

// キャラのシステム＋URLの組（旧データ system/sheet_url にも対応）
function sheetsOf(c) {
  if (Array.isArray(c.sheets) && c.sheets.length) return c.sheets.filter((s) => s && s.system);
  return c.system ? [{ system: c.system, url: c.sheet_url }] : [];
}
// 画像（1枚目がメイン。旧データ image_path にも対応）
function imagesOf(c) {
  if (Array.isArray(c.images) && c.images.length) return c.images;
  return c.image_path ? [c.image_path] : [];
}
const mainImage = (c) => imagesOf(c)[0] || null;
const systemsOf = (c) => sheetsOf(c).map((s) => s.system);
const allSystems = () => [...new Set(state.characters.flatMap(systemsOf))].sort(byJa);

function toast(msg, isError = false) {
  const t = document.getElementById("toast");
  t.textContent = msg;
  t.className = "toast" + (isError ? " error" : "");
  t.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => (t.hidden = true), 3500);
}

function openModal(html) {
  $modalBody.innerHTML = html;
  if (!$modal.open) $modal.showModal();
}
function closeModal() { $modal.close(); }
$modal.addEventListener("click", (e) => {
  if (e.target === $modal || e.target.closest("[data-close]")) closeModal();
});

function imageUrl(path) {
  if (!path) return "";
  return sb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

// ---------------- 起動 ----------------
if (SUPABASE_URL.includes("YOUR-PROJECT-ID") || SUPABASE_ANON_KEY.includes("YOUR-ANON-KEY")) {
  $app.innerHTML = `<div class="panel narrow">
    <h2>初期設定がまだです</h2>
    <p><code>config.js</code> に Supabase の URL と anon キーを書き込んでください。
    手順は README.md にあります。</p></div>`;
  throw new Error("config.js が未設定です");
}

// URL の末尾に /rest/v1/ などが付いていても動くようにする
const sb = createClient(SUPABASE_URL.replace(/\/(rest|auth|storage)\/v1\/?$/, "").replace(/\/+$/, ""), SUPABASE_ANON_KEY);

let booted = false;
sb.auth.onAuthStateChange((_event, session) => {
  const changed = !booted || session?.user?.id !== state.session?.user?.id;
  booted = true;
  state.session = session;
  if (changed) setTimeout(boot, 0);
});
window.addEventListener("hashchange", () => { if (state.profile) render(); });
// 閲覧ページではキーボードの ← → でも前後のキャラへ
document.addEventListener("keydown", (e) => {
  if ($modal.open || e.target.closest?.("input, textarea, select") || e.altKey || e.metaKey || e.ctrlKey) return;
  const a = e.key === "ArrowLeft" ? document.querySelector(".cp-nav.prev")
    : e.key === "ArrowRight" ? document.querySelector(".cp-nav.next") : null;
  if (a) location.hash = a.getAttribute("href");
});

async function boot() {
  if (!state.session) { renderUserbox(); return renderLogin(); }
  const uid = state.session.user.id;
  const { data, error } = await sb.from("profiles").select("*").eq("id", uid).maybeSingle();
  if (error) return renderError(error);
  state.profile = data;
  renderUserbox();
  if (!state.profile) return renderProfileSetup();
  await loadAll();
}

async function loadAll() {
  const [p, c, r] = await Promise.all([
    sb.from("profiles").select("id, player_name").order("player_name"),
    sb.from("characters").select("*, profiles(player_name)").order("updated_at", { ascending: false }),
    sb.from("rooms").select("id, name, created_at, room_members(character_id, added_at)").order("created_at"),
  ]);
  if (p.error) return renderError(p.error);
  if (c.error) return renderError(c.error);
  if (r.error) return renderError(r.error, true);
  state.profiles = p.data;
  state.characters = c.data;
  state.rooms = r.data.map((x) => ({
    id: x.id, name: x.name, created_at: x.created_at,
    members: new Set((x.room_members || [])
      .sort((a, b) => a.added_at.localeCompare(b.added_at)).map((m) => m.character_id)),
  }));
  render();
}

function renderError(err, needsMigration = false) {
  console.error(err);
  $app.innerHTML = `<div class="panel narrow"><h2>エラーが起きました</h2>
    <p class="muted">${esc(err.message || err)}</p>
    <p>${needsMigration
      ? "Supabase の SQL Editor で <code>supabase/migrations/</code> の中のSQL（002〜005）を実行してください。"
      : "Supabase の SQL（supabase/schema.sql）を実行済みか確認してください。"}</p></div>`;
}

// ---------------- 画面の切り替え ----------------
function render() {
  const m = location.hash.match(/^#\/(room|chara)\/([\w-]+)$/i);
  $app.classList.toggle("wide", m?.[1] === "chara");
  if (m?.[1] === "chara") return renderCharaPage(m[2]);
  window.scrollTo(0, 0);
  if (m?.[1] === "room") return renderRoom(m[2]);
  renderHome();
}

// ---------------- ヘッダー ----------------
function renderUserbox() {
  if (!state.session) { $userbox.innerHTML = ""; return; }
  $userbox.innerHTML = `
    ${state.profile ? `<button class="btn primary" id="btn-new">＋ キャラ登録</button>
      <button class="btn ghost" id="btn-me" title="プレイヤー名を変更">👤 ${esc(state.profile.player_name)}</button>` : ""}
    <button class="btn ghost" id="btn-logout">ログアウト</button>`;
  $userbox.querySelector("#btn-new")?.addEventListener("click", () => openForm(null));
  $userbox.querySelector("#btn-me")?.addEventListener("click", openProfileEdit);
  $userbox.querySelector("#btn-logout").addEventListener("click", () => sb.auth.signOut());
}

// ---------------- ログイン ----------------
function renderLogin(mode = "login") {
  const isLogin = mode === "login";
  $app.innerHTML = `<div class="panel narrow">
    <div class="tabs">
      <button class="tab ${isLogin ? "active" : ""}" data-mode="login">ログイン</button>
      <button class="tab ${!isLogin ? "active" : ""}" data-mode="signup">新規登録</button>
    </div>
    <form id="auth-form" class="form">
      <label>メールアドレス<input type="email" name="email" required autocomplete="email"></label>
      <label>パスワード<input type="password" name="password" required minlength="6"
        autocomplete="${isLogin ? "current-password" : "new-password"}"></label>
      <button class="btn primary wide" type="submit">${isLogin ? "ログイン" : "登録する"}</button>
    </form>
    ${isLogin ? "" : `<p class="muted small">登録後、確認メールが届く設定の場合はメール内のリンクを開いてからログインしてください。</p>`}
  </div>`;
  $app.querySelectorAll(".tab").forEach((b) => b.addEventListener("click", () => renderLogin(b.dataset.mode)));
  $app.querySelector("#auth-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const email = f.get("email"), password = f.get("password");
    const btn = e.target.querySelector("button[type=submit]");
    btn.disabled = true;
    const res = isLogin
      ? await sb.auth.signInWithPassword({ email, password })
      : await sb.auth.signUp({ email, password, options: { emailRedirectTo: location.href.split("#")[0] } });
    btn.disabled = false;
    if (res.error) return toast(translateAuthError(res.error.message), true);
    if (!isLogin && !res.data.session) toast("確認メールを送りました。メールのリンクを開いてください。");
  });
}

function translateAuthError(msg) {
  if (/Invalid login credentials/i.test(msg)) return "メールアドレスかパスワードが違います";
  if (/Email not confirmed/i.test(msg)) return "メールアドレスの確認がまだです。確認メールのリンクを開いてください";
  if (/already registered/i.test(msg)) return "このメールアドレスはすでに登録されています";
  if (/Signups not allowed/i.test(msg)) return "新規登録は現在受け付けていません（管理者に招待を頼んでください）";
  return msg;
}

// ---------------- プレイヤー名 ----------------
function renderProfileSetup() {
  $app.innerHTML = `<div class="panel narrow">
    <h2>プレイヤー名を決めてください</h2>
    <p class="muted">キャラクターはこの名前で分けて表示されます。あとから変更できます。</p>
    <form id="pf" class="form">
      <label>プレイヤー名<input name="player_name" required maxlength="30"></label>
      <button class="btn primary wide">はじめる</button>
    </form></div>`;
  $app.querySelector("#pf").addEventListener("submit", async (e) => {
    e.preventDefault();
    const player_name = new FormData(e.target).get("player_name").trim();
    const { error } = await sb.from("profiles").insert({ id: state.session.user.id, player_name });
    if (error) return toast(error.code === "23505" ? "その名前はもう使われています" : error.message, true);
    boot();
  });
}

function openProfileEdit() {
  openModal(`<h2>プレイヤー名の変更</h2>
    <form id="pe" class="form">
      <label>プレイヤー名<input name="player_name" required maxlength="30" value="${esc(state.profile.player_name)}"></label>
      <div class="row end"><button type="button" class="btn ghost" data-close>キャンセル</button>
      <button class="btn primary">保存</button></div>
    </form>`);
  $modalBody.querySelector("#pe").addEventListener("submit", async (e) => {
    e.preventDefault();
    const player_name = new FormData(e.target).get("player_name").trim();
    const { error } = await sb.from("profiles").update({ player_name }).eq("id", state.profile.id);
    if (error) return toast(error.code === "23505" ? "その名前はもう使われています" : error.message, true);
    state.profile.player_name = player_name;
    closeModal(); renderUserbox(); loadAll(); toast("変更しました");
  });
}

// ---------------- カード（ホーム・個室で共通） ----------------
// short=true（ホームのカード）ではシステム名を5文字までにして「…」で省略
function systemButtons(c, cls = "", short = false) {
  return sheetsOf(c).map((s, i) => {
    const url = safeUrl(s.url);
    const chars = [...s.system];
    const label = short && chars.length > 5 ? chars.slice(0, 5).join("") + "…" : s.system;
    const btn = url
      ? `<a class="sys-btn ${cls}" href="${esc(url)}" target="_blank" rel="noopener noreferrer" title="${esc(s.system)}のキャラシートを開く">${esc(label)} ↗</a>`
      : `<span class="sys-btn nolink ${cls}" title="${esc(s.system)}（URL未登録）">${esc(label)}</span>`;
    const pal = s.palette && s.palette.trim()
      ? `<button type="button" class="pal-btn ${cls}" data-pal-char="${c.id}" data-pal-idx="${i}" title="${esc(s.system)}のチャットパレットをコピー"><span class="pal-ico">📋 </span>チャパレ</button>` : "";
    return pal ? `<span class="sys-item">${btn}${pal}</span>` : btn;
  }).join("");
}

// チャットパレットをクリップボードへ（ココフォリアなどにそのまま貼れる）
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {
    const ta = document.createElement("textarea");
    ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    const ok = document.execCommand("copy"); ta.remove(); return ok;
  }
}
document.addEventListener("click", async (e) => {
  const b = e.target.closest(".pal-btn");
  if (!b) return;
  e.preventDefault(); e.stopPropagation();
  const c = state.characters.find((x) => x.id === b.dataset.palChar);
  const sheet = c && sheetsOf(c)[+b.dataset.palIdx];
  if (!sheet?.palette) return;
  if (await copyText(sheet.palette)) {
    toast(`${c.name}（${sheet.system}）のチャットパレットをコピーしました`);
    b.classList.add("copied"); setTimeout(() => b.classList.remove("copied"), 1200);
  } else toast("コピーできませんでした", true);
}, true);

function cardHtml(c, { removable = false } = {}) {
  const img = imageUrl(mainImage(c));
  return `<article class="card" data-id="${c.id}" style="--accent:${safeColor(c.color)}">
    <div class="card-img">${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : `<span class="noimg">${esc(c.name.slice(0, 1))}</span>`}
      ${c.status && c.status !== "生存" ? `<span class="status-badge">${esc(c.status)}</span>` : ""}
      ${!c.is_public ? `<span class="private-badge" title="非公開">🔒</span>` : ""}
      ${removable ? `<button class="remove-btn" data-remove="${c.id}" title="この個室から外す">×</button>` : ""}</div>
    <div class="card-body">
      <div class="sys-list">${systemButtons(c, "", true)}</div>
      <h3>${esc(c.name)}</h3>
      ${c.profile ? `<p class="memo-line">${esc(c.profile)}</p>` : ""}
      <div class="card-foot"><span class="player">👤 ${esc(c.profiles?.player_name || "")}</span></div>
    </div></article>`;
}

function bindCards($root) {
  $root.querySelectorAll(".card").forEach((el) => el.addEventListener("click", (e) => {
    if (e.target.closest("a, button")) return;
    state.backHash = location.hash || "#/";
    // 左右ボタンで移動する順番（今見ている一覧の並び）
    state.navList = [...$root.querySelectorAll(".card")].map((x) => x.dataset.id);
    location.hash = `#/chara/${el.dataset.id}`;
  }));
}

// ---------------- ホーム ----------------
function saveFilters() { localStorage.setItem("chara-filters", JSON.stringify(state.filters)); }

function filtered() {
  const f = state.filters;
  const q = (f.q || "").toLowerCase();
  let list = state.characters.filter((c) =>
    (!f.player || c.owner_id === f.player) &&
    (!f.system || systemsOf(c).includes(f.system)) &&
    (!f.status || c.status === f.status) &&
    (!q || [c.name, c.kana, c.occupation, c.catchphrase, c.memo, c.profile, ...(c.tags || []), ...(c.scenarios || [])]
      .some((v) => (v || "").toLowerCase().includes(q))));
  if (f.sort === "name") list = [...list].sort((a, b) => byJa(a.kana || a.name, b.kana || b.name));
  if (f.sort === "created") list = [...list].sort((a, b) => b.created_at.localeCompare(a.created_at));
  return list;
}

function renderHome() {
  const tab = state.homeTab;
  $app.innerHTML = `
    <nav class="home-tabs">
      <button class="htab ${tab === "chars" ? "active" : ""}" data-tab="chars">キャラ一覧</button>
      <button class="htab ${tab === "rooms" ? "active" : ""}" data-tab="rooms">個室 <span class="count">${state.rooms.length}</span></button>
    </nav>
    <div id="home-body"></div>`;
  $app.querySelectorAll(".htab").forEach((b) => b.addEventListener("click", () => {
    state.homeTab = b.dataset.tab; localStorage.setItem("chara-home-tab", state.homeTab); renderHome();
  }));
  if (tab === "rooms") renderRoomsTab(); else renderCharsTab();
}

function renderCharsTab() {
  const f = state.filters;
  const opt = (v, label, cur) => `<option value="${esc(v)}" ${v === cur ? "selected" : ""}>${esc(label)}</option>`;
  const $body = document.getElementById("home-body");
  $body.innerHTML = `
    <section class="filters">
      <input type="search" id="f-q" placeholder="名前・メモ・タグで検索" value="${esc(f.q || "")}">
      <select id="f-player">${opt("", "全プレイヤー", f.player || "")}
        ${opt(state.profile.id, "自分のキャラ", f.player)}
        ${state.profiles.filter((p) => p.id !== state.profile.id).map((p) => opt(p.id, p.player_name, f.player)).join("")}
      </select>
      <select id="f-system">${opt("", "全システム", f.system || "")}${allSystems().map((s) => opt(s, s, f.system)).join("")}</select>
      <select id="f-status">${opt("", "全ステータス", f.status || "")}${STATUSES.map((s) => opt(s, s, f.status)).join("")}</select>
      <select id="f-sort">${opt("", "更新が新しい順", f.sort || "")}${opt("created", "登録が新しい順", f.sort)}${opt("name", "名前順", f.sort)}</select>
    </section>
    <p class="muted small" id="count"></p>
    <section class="grid" id="grid"></section>`;
  const bind = (id, key, ev = "change") => $body.querySelector(id).addEventListener(ev, (e) => {
    state.filters[key] = e.target.value; saveFilters(); renderGrid();
  });
  bind("#f-q", "q", "input"); bind("#f-player", "player"); bind("#f-system", "system");
  bind("#f-status", "status"); bind("#f-sort", "sort");
  renderGrid();
}

function renderGrid() {
  const list = filtered();
  const $grid = document.getElementById("grid");
  document.getElementById("count").textContent = `${list.length} 人 / 全 ${state.characters.length} 人`;
  $grid.innerHTML = list.length ? list.map((c) => cardHtml(c)).join("")
    : `<p class="muted center span-all">${state.characters.length
      ? "条件に合うキャラがいません" : "まだキャラがいません。右上の「＋ キャラ登録」から追加しましょう"}</p>`;
  bindCards($grid);
}

// ---------------- 個室一覧（ホームのタブ） ----------------
function roomChars(room) {
  return [...room.members].map((id) => state.characters.find((c) => c.id === id)).filter(Boolean);
}

function renderRoomsTab() {
  const $body = document.getElementById("home-body");
  $body.innerHTML = `
    <p class="muted small">個室はあなただけに見えるキャラのまとめ置き場です。名前も中身も他のプレイヤーには表示されません。</p>
    <form id="new-room" class="new-room">
      <input name="name" maxlength="40" placeholder="新しい個室の名前（例：○○卓、継続探索者）" required>
      <button class="btn primary">＋ 個室を作る</button>
    </form>
    <section class="room-grid">${state.rooms.length ? state.rooms.map((r) => {
      const chars = roomChars(r);
      return `<a class="room-tile" href="#/room/${r.id}">
        <div class="room-thumbs">${chars.slice(0, 4).map((c) => {
          const img = imageUrl(mainImage(c));
          return `<span style="--accent:${safeColor(c.color)}">${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : esc(c.name.slice(0, 1))}</span>`;
        }).join("") || `<span class="empty">空</span>`}</div>
        <div class="room-name">🚪 ${esc(r.name)}</div>
        <div class="muted small">${chars.length} 人</div></a>`;
    }).join("") : `<p class="muted center span-all">まだ個室がありません</p>`}</section>`;
  $body.querySelector("#new-room").addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = new FormData(e.target).get("name").trim();
    const room = await createRoom(name);
    if (room) location.hash = `#/room/${room.id}`;
  });
}

async function createRoom(name) {
  if (!name) return null;
  const { data, error } = await sb.from("rooms").insert({ name }).select("id, name, created_at").single();
  if (error) { toast(error.message, true); return null; }
  const room = { ...data, members: new Set() };
  state.rooms.push(room);
  return room;
}

// ---------------- 個室ページ ----------------
function renderRoom(id) {
  const room = state.rooms.find((r) => r.id === id);
  if (!room) {
    $app.innerHTML = `<div class="panel narrow"><h2>個室が見つかりません</h2>
      <p class="muted">削除されたか、あなたの個室ではありません。</p><a class="btn" href="#/">ホームへ戻る</a></div>`;
    return;
  }
  const chars = roomChars(room);
  $app.innerHTML = `
    <div class="room-head">
      <a class="btn ghost" href="#/">← ホーム</a>
      <h2>🚪 ${esc(room.name)}</h2>
      <span class="muted">${chars.length} 人</span>
      <span class="spacer"></span>
      <button class="btn ghost small" id="room-rename">名前を変更</button>
      <button class="btn danger ghost small" id="room-delete">個室を削除</button>
    </div>
    <section class="grid" id="room-grid">${chars.length ? chars.map((c) => cardHtml(c, { removable: true })).join("")
      : `<p class="muted center span-all">まだだれもいません。右下の「＋」からキャラを入れましょう</p>`}</section>
    <button class="fab" id="room-add" title="キャラを追加">＋</button>`;
  const $grid = document.getElementById("room-grid");
  bindCards($grid);
  $grid.querySelectorAll("[data-remove]").forEach((b) => b.addEventListener("click", async () => {
    const { error } = await sb.from("room_members").delete().eq("room_id", room.id).eq("character_id", b.dataset.remove);
    if (error) return toast(error.message, true);
    room.members.delete(b.dataset.remove); renderRoom(room.id); toast("個室から外しました");
  }));
  document.getElementById("room-add").addEventListener("click", () => openRoomPicker(room));
  document.getElementById("room-rename").addEventListener("click", async () => {
    const name = prompt("新しい個室の名前", room.name)?.trim();
    if (!name || name === room.name) return;
    const { error } = await sb.from("rooms").update({ name }).eq("id", room.id);
    if (error) return toast(error.message, true);
    room.name = name; renderRoom(room.id);
  });
  document.getElementById("room-delete").addEventListener("click", async () => {
    if (!confirm(`個室「${room.name}」を削除します。中のキャラ自体は消えません。よろしいですか？`)) return;
    const { error } = await sb.from("rooms").delete().eq("id", room.id);
    if (error) return toast(error.message, true);
    state.rooms = state.rooms.filter((r) => r.id !== room.id);
    location.hash = "#/"; toast("個室を削除しました");
  });
}

// 個室にキャラを追加（自分・他プレイヤーのキャラどちらも選べる）
function openRoomPicker(room) {
  const candidates = state.characters.filter((c) => !room.members.has(c.id));
  openModal(`<h2>「${esc(room.name)}」にキャラを追加</h2>
    <div class="picker-filters">
      <input type="search" id="pk-q" placeholder="名前で検索">
      <select id="pk-player"><option value="">全プレイヤー</option>
        ${state.profiles.map((p) => `<option value="${p.id}">${esc(p.player_name)}${p.id === state.profile.id ? "（自分）" : ""}</option>`).join("")}</select>
    </div>
    <div class="picker" id="pk-list">${candidates.length ? candidates.map((c) => {
      const img = imageUrl(mainImage(c));
      return `<label class="pick" data-owner="${c.owner_id}" data-name="${esc((c.name + " " + (c.kana || "")).toLowerCase())}">
        <input type="checkbox" value="${c.id}">
        <span class="pick-img" style="--accent:${safeColor(c.color)}">${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : esc(c.name.slice(0, 1))}</span>
        <span class="pick-text"><b>${esc(c.name)}</b><small>👤 ${esc(c.profiles?.player_name || "")}・${esc(systemsOf(c).join(" / "))}</small></span>
      </label>`;
    }).join("") : `<p class="muted center">追加できるキャラがいません</p>`}</div>
    <div class="row end"><span class="muted small" id="pk-count">0 人選択中</span><span class="spacer"></span>
      <button class="btn ghost" data-close>キャンセル</button>
      <button class="btn primary" id="pk-add">追加する</button></div>`);
  const $list = document.getElementById("pk-list");
  const applyFilter = () => {
    const q = document.getElementById("pk-q").value.toLowerCase();
    const p = document.getElementById("pk-player").value;
    $list.querySelectorAll(".pick").forEach((el) => {
      el.hidden = (p && el.dataset.owner !== p) || (q && !el.dataset.name.includes(q));
    });
  };
  document.getElementById("pk-q").addEventListener("input", applyFilter);
  document.getElementById("pk-player").addEventListener("change", applyFilter);
  $list.addEventListener("change", () => {
    document.getElementById("pk-count").textContent = `${$list.querySelectorAll("input:checked").length} 人選択中`;
  });
  document.getElementById("pk-add").addEventListener("click", async () => {
    const ids = [...$list.querySelectorAll("input:checked")].map((i) => i.value);
    if (!ids.length) return toast("キャラを選んでください", true);
    const { error } = await sb.from("room_members").insert(ids.map((character_id) => ({ room_id: room.id, character_id })));
    if (error) return toast(error.message, true);
    ids.forEach((id) => room.members.add(id));
    closeModal(); renderRoom(room.id); toast(`${ids.length} 人を追加しました`);
  });
}

// ---------------- キャラ閲覧ページ ----------------
// 整理用メモ（左）と YouTube（右）
function memoVideoHtml(c) {
  const vids = (c.youtube_urls || []).map((u) => ({ u, id: youtubeId(u) })).filter((v) => v.id);
  if (!c.memo && !vids.length) return "";
  return `<div class="cp-row ${c.memo && vids.length ? "two" : ""}">
    ${c.memo ? `<section><h3>整理用メモ</h3><div class="memo">${esc(c.memo)}</div></section>` : ""}
    ${vids.length ? `<section><h3>動画</h3><div class="yt-list">${vids.map((v) =>
      `<a class="yt" href="https://www.youtube.com/watch?v=${v.id}" target="_blank" rel="noopener noreferrer" title="YouTubeで開く">
        <img src="https://i.ytimg.com/vi/${v.id}/hqdefault.jpg" alt="YouTube動画" loading="lazy">
        <span class="yt-play">▶</span></a>`).join("")}</div></section>` : ""}
  </div>`;
}

function renderCharaPage(id) {
  const c = state.characters.find((x) => x.id === id);
  if (!c) {
    $app.innerHTML = `<div class="panel narrow"><h2>キャラが見つかりません</h2>
      <p class="muted">削除されたか、非公開です。</p><a class="btn" href="#/">ホームへ戻る</a></div>`;
    return;
  }
  window.scrollTo(0, 0);
  const mine = c.owner_id === state.profile.id;
  const imgs = imagesOf(c).map(imageUrl);
  // 前後のキャラ（一覧の並び順。最後まで行ったら最初に戻る）
  const visible = new Set(state.characters.map((x) => x.id));
  const nav = (state.navList || []).filter((x) => visible.has(x));
  const list = nav.includes(c.id) ? nav : filtered().map((x) => x.id);
  const idx = list.indexOf(c.id);
  const prevId = list.length > 1 && idx >= 0 ? list[(idx - 1 + list.length) % list.length] : null;
  const nextId = list.length > 1 && idx >= 0 ? list[(idx + 1) % list.length] : null;
  const nameOf = (x) => state.characters.find((y) => y.id === x)?.name || "";
  const color = safeColor(c.color);
  const rows = [["年齢", c.age], ["性別", c.gender], ["身長", c.height], ["職業", c.occupation],
    ["出身・所属", c.origin], ["誕生日", c.birthday]].filter(([, v]) => v);
  const inRooms = state.rooms.filter((r) => r.members.has(c.id));
  const back = state.backHash && !state.backHash.startsWith("#/chara/") ? state.backHash : "#/";
  const pill = (k, v) => `<div class="cp-pill"><span class="cp-pill-k">${k}</span><div class="cp-pill-v">${v}</div></div>`;

  $app.innerHTML = `<div class="cp" style="--accent:${color};--ink:${inkFor(color)}">
    <aside class="cp-strip">
      <div class="cp-avatar">${imgs[0] ? `<img src="${esc(imgs[0])}" alt="">` : `<span>${esc(c.name.slice(0, 1))}</span>`}</div>
      <div class="cp-vname">${esc(c.kana || c.name)}</div>
    </aside>

    ${prevId ? `<a class="cp-nav prev" href="#/chara/${prevId}" title="前のキャラ：${esc(nameOf(prevId))}" aria-label="前のキャラ">‹</a>` : ""}
    ${nextId ? `<a class="cp-nav next" href="#/chara/${nextId}" title="次のキャラ：${esc(nameOf(nextId))}" aria-label="次のキャラ">›</a>` : ""}
    <div class="cp-body">
      <div class="cp-toolbar">
        <a class="btn ghost small" href="${esc(back)}">← もどる</a>
        ${idx >= 0 && list.length > 1 ? `<span class="muted small">${idx + 1} / ${list.length}</span>` : ""}
        <span class="spacer"></span>
        ${mine ? `<button class="btn danger ghost small" id="d-del">削除</button>
          <button class="btn primary small" id="d-edit">編集</button>` : ""}
      </div>

      <div class="cp-hero">
        <div class="cp-gallery">
          ${imgs.length > 1 ? `<div class="cp-thumbs">${imgs.map((u, i) =>
            `<button class="cp-thumb ${i === 0 ? "active" : ""}" data-src="${esc(u)}"><img src="${esc(u)}" alt="" loading="lazy"></button>`).join("")}</div>` : ""}
          <div class="cp-image">${imgs[0] ? `<img id="cp-main" src="${esc(imgs[0])}" alt="${esc(c.name)}">`
            : `<span class="noimg big">${esc(c.name.slice(0, 1))}</span>`}</div>
          ${c.catchphrase ? `<div class="cp-catch">${c.catchphrase.split(/\n/).map((l) => l.trim()).filter(Boolean)
            .map((l) => `<span class="cp-catch-line">${esc(l)}</span>`).join("")}</div>` : ""}
        </div>

        <div class="cp-info">
          <h1 class="cp-name">${esc(c.name)}</h1>
          ${c.kana ? `<div class="cp-kana">${esc(c.kana)}</div>` : ""}
          ${rows.length ? `<dl class="cp-box">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>` : ""}
          <div class="cp-pills">
            ${pill("システム", `<div class="sys-list big">${systemButtons(c) || `<span class="muted small">未登録</span>`}</div>`)}
            ${pill("プレイヤー", `👤 ${esc(c.profiles?.player_name || "")}`)}
            ${pill("ステータス", esc(c.status || "生存"))}
            ${pill("イメージカラー", `<span class="swatch"></span> ${color.toUpperCase()}`)}
            ${c.tags?.length ? pill("タグ", `<div class="chips">${c.tags.map((t) => `<button class="chip" data-tag="${esc(t)}">#${esc(t)}</button>`).join("")}</div>`) : ""}
          </div>
          ${c.profile ? `<div class="cp-profile">${esc(c.profile)}</div>` : ""}
          <hr class="cp-rule">
        </div>
      </div>

      ${memoVideoHtml(c)}
      <section class="cp-more">
        <h3>その他の情報</h3>
        <dl class="info">
          ${c.scenarios?.length ? `<dt>通過シナリオ</dt><dd><ul class="scenarios">${c.scenarios.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></dd>` : ""}
          <dt>公開</dt><dd>${c.is_public ? "ほかのプレイヤーに公開" : "🔒 非公開（本人のみ）"}</dd>
          ${inRooms.length ? `<dt>個室</dt><dd><div class="chips">${inRooms.map((r) => `<a class="chip" href="#/room/${r.id}">🚪 ${esc(r.name)}</a>`).join("")}</div>
            <small class="muted">※個室はあなたにだけ表示されています</small></dd>` : ""}
          <dt>登録日</dt><dd>${fmtDate(c.created_at)}</dd>
          <dt>更新日</dt><dd>${fmtDate(c.updated_at)}</dd>
        </dl>
        ${c.spoiler_memo ? `<h3>ネタバレ防止メモ</h3>
          <details class="spoiler"><summary>⚠ ネタバレを含みます。クリックで表示</summary>
          <div class="memo">${esc(c.spoiler_memo)}</div></details>` : ""}
      </section>
    </div>
  </div>`;

  $app.querySelectorAll(".cp-thumb").forEach((t) => t.addEventListener("click", () => {
    document.getElementById("cp-main").src = t.dataset.src;
    $app.querySelectorAll(".cp-thumb").forEach((x) => x.classList.toggle("active", x === t));
  }));
  $app.querySelectorAll("button.chip").forEach((b) => b.addEventListener("click", () => {
    state.filters.q = b.dataset.tag; saveFilters();
    state.homeTab = "chars"; location.hash = "#/";
  }));
  if (mine) {
    document.getElementById("d-edit").addEventListener("click", () => openForm(c));
    document.getElementById("d-del").addEventListener("click", () => deleteChara(c));
  }
}

async function deleteChara(c) {
  if (!confirm(`「${c.name}」を削除します。元に戻せません。よろしいですか？`)) return;
  const { error } = await sb.from("characters").delete().eq("id", c.id);
  if (error) return toast(error.message, true);
  if (imagesOf(c).length) await sb.storage.from(BUCKET).remove(imagesOf(c));
  toast("削除しました"); location.hash = "#/"; loadAll();
}

// ---------------- 登録・編集フォーム ----------------
function guessSystem(url) {
  if (/iachara\.com/i.test(url)) return "クトゥルフ神話TRPG";
  return "";
}

// システム名＋URL の1行。登録済みのシステムがあれば選択式、なければ記入式。
function sheetRowHtml(sheet, systems) {
  const known = sheet.system && systems.includes(sheet.system);
  const useSelect = systems.length > 0;
  const typing = !useSelect || (sheet.system && !known); // 記入欄を出すかどうか
  return `<div class="sheet-row">
    <div class="sheet-sys">
      ${useSelect ? `<select class="sys-sel" ${typing ? "hidden" : ""}>
        <option value="" ${sheet.system ? "" : "selected"}>システムを選択</option>
        ${systems.map((s) => `<option value="${esc(s)}" ${s === sheet.system ? "selected" : ""}>${esc(s)}</option>`).join("")}
        <option value="__new__" ${typing ? "selected" : ""}>＋ 新しいシステムを入力…</option></select>` : ""}
      <input class="sys-new" maxlength="60" placeholder="システム名（例: クトゥルフ神話TRPG）"
        value="${typing ? esc(sheet.system || "") : ""}" ${typing ? "" : "hidden"}>
      ${useSelect ? `<button type="button" class="icon-btn sys-back" title="登録済みのシステムから選ぶ" ${typing ? "" : "hidden"}>☰</button>` : ""}
    </div>
    <input class="sys-url" type="url" placeholder="キャラシートURL（https://...）" value="${esc(sheet.url || "")}">
    <button type="button" class="icon-btn sheet-rm" title="この行を削除">×</button>
    <details class="palette-box" ${sheet.palette ? "" : ""}>
      <summary>チャットパレット${sheet.palette ? "（登録済み）" : "（任意）"}</summary>
      <textarea class="sys-palette" rows="6" placeholder="例：\nCCB<=70 【目星】\nCCB<=50 【聞き耳】\n1d100<={SAN} 【SANチェック】">${esc(sheet.palette || "")}</textarea>
    </details>
  </div>`;
}

// 選択式 ⇔ 記入式 を同じ枠の中で切り替える（行の高さが変わらないように）
function setSysTyping(row, typing) {
  const sel = row.querySelector(".sys-sel"), nu = row.querySelector(".sys-new"), back = row.querySelector(".sys-back");
  if (!sel) return;
  sel.hidden = typing; nu.hidden = !typing; back.hidden = !typing;
  if (typing) { sel.value = "__new__"; nu.focus(); } else { sel.value = ""; nu.value = ""; sel.focus(); }
}

function openForm(c) {
  const isNew = !c;
  c = c || { status: "生存", color: "#6b7bd6", is_public: true, tags: [], scenarios: [] };
  const systems = allSystems();
  const v = (k) => esc(c[k] ?? "");
  // 画像リスト：{path}（保存済み）または {file, url}（これから追加）
  const imgItems = imagesOf(c).map((path) => ({ path, url: imageUrl(path) }));
  const sheets = sheetsOf(c).length ? sheetsOf(c) : [{ system: "", url: "" }];
  const roomIds = new Set(state.rooms.filter((r) => c.id && r.members.has(c.id)).map((r) => r.id));

  openModal(`<h2>${isNew ? "キャラ登録" : "キャラ編集"}</h2>
  <nav class="form-tabs">
    <button type="button" class="ftab active" data-pane="basic">基本情報</button>
    <button type="button" class="ftab" data-pane="rooms">個室</button>
  </nav>
  <form id="cf" class="form" novalidate>
   <div class="pane two-col" data-pane="basic">
    <label><span>キャラ名 <em>*</em></span><input name="name" required maxlength="60" value="${v("name")}"></label>
    <label>ふりがな<input name="kana" value="${v("kana")}"></label>

    <div class="full sheets-field">
      <span class="field-label">システム名・キャラシートURL・チャットパレット <em>*</em></span>
      <div id="sheet-rows">${sheets.map((s) => sheetRowHtml(s, systems)).join("")}</div>
      <button type="button" class="btn small ghost" id="sheet-add">＋ システムを追加</button>
    </div>

    <div class="full images-field">
      <span class="field-label">画像（最大${MAX_IMAGES}枚。1枚目がメイン画像になります）</span>
      <div class="img-list" id="img-list"></div>
      <label class="btn small ghost img-add">＋ 画像を追加<input type="file" id="img-input" multiple hidden
        accept="image/png,image/jpeg,image/webp,image/gif"></label>
      <p class="muted small">大きい画像は自動で縮小されます。◀ ▶ で並べ替えできます。</p>
    </div>

    <label>年齢<input name="age" value="${v("age")}"></label>
    <label>性別<input name="gender" value="${v("gender")}"></label>
    <label>職業<input name="occupation" value="${v("occupation")}"></label>
    <label>身長<input name="height" value="${v("height")}"></label>
    <label>出身・所属<input name="origin" value="${v("origin")}"></label>
    <label>誕生日<input name="birthday" value="${v("birthday")}" placeholder="例: 6/1"></label>
    <label>ステータス<select name="status">${STATUSES.map((s) => `<option ${s === c.status ? "selected" : ""}>${s}</option>`).join("")}</select></label>
    <label class="full">キャッチコピー（閲覧画面で画像の横に縦書き。改行するとそこで枠が分かれます）<textarea name="catchphrase" rows="2" maxlength="120">${v("catchphrase")}</textarea></label>
    <label class="full">プロフィール（閲覧画面の上部に表示）<textarea name="profile" rows="5">${v("profile")}</textarea></label>
    <label class="full">タグ（スペースかカンマ区切り）<input name="tags" value="${esc((c.tags || []).join(" "))}" placeholder="例: 探索者 医者 継続中"></label>
    <label class="full">通過シナリオ（1行に1つ）<textarea name="scenarios" rows="3">${esc((c.scenarios || []).join("\n"))}</textarea></label>
    <label class="full">整理用メモ（一覧のカードにも表示）<textarea name="memo" rows="3">${v("memo")}</textarea></label>
    <label class="full">YouTube動画のURL（1行に1つ。閲覧画面で整理用メモの右に表示）<textarea name="youtube_urls" rows="2" placeholder="https://www.youtube.com/watch?v=...">${esc((c.youtube_urls || []).join("\n"))}</textarea></label>
    <label class="full">ネタバレ防止メモ（閲覧画面でクリックするまで隠れます）<textarea name="spoiler_memo" rows="3">${v("spoiler_memo")}</textarea></label>
    <label>イメージカラー<input type="color" name="color" value="${safeColor(c.color)}"></label>
    <label class="check"><input type="checkbox" name="is_public" ${c.is_public ? "checked" : ""}> ほかのプレイヤーに公開する</label>
   </div>

   <div class="pane" data-pane="rooms" hidden>
    <p class="muted small">このキャラを入れる個室を選んでください（複数可）。個室の名前はあなたにしか表示されません。</p>
    <div id="room-checks" class="room-checks">${roomChecksHtml(roomIds)}</div>
    <div class="new-room">
      <input id="new-room-name" maxlength="40" placeholder="新しい個室の名前">
      <button type="button" class="btn small" id="new-room-btn">＋ 作成して選択</button>
    </div>
   </div>

    <div class="row end">
      <button type="button" class="btn ghost" data-close>キャンセル</button>
      <button class="btn primary" type="submit">${isNew ? "登録" : "保存"}</button>
    </div>
  </form>`);

  const form = $modalBody.querySelector("#cf");
  const $rows = form.querySelector("#sheet-rows");

  // タブ切り替え
  $modalBody.querySelectorAll(".ftab").forEach((t) => t.addEventListener("click", () => {
    $modalBody.querySelectorAll(".ftab").forEach((x) => x.classList.toggle("active", x === t));
    form.querySelectorAll(".pane").forEach((p) => (p.hidden = p.dataset.pane !== t.dataset.pane));
  }));

  // システム行の操作
  form.querySelector("#sheet-add").addEventListener("click", () => {
    $rows.insertAdjacentHTML("beforeend", sheetRowHtml({ system: "", url: "" }, allSystems()));
  });
  $rows.addEventListener("click", (e) => {
    const back = e.target.closest(".sys-back");
    if (back) return setSysTyping(back.closest(".sheet-row"), false);
    const rm = e.target.closest(".sheet-rm");
    if (!rm) return;
    if ($rows.children.length > 1) rm.closest(".sheet-row").remove();
    else rm.closest(".sheet-row").querySelectorAll("input").forEach((i) => (i.value = ""));
  });
  $rows.addEventListener("change", (e) => {
    const row = e.target.closest(".sheet-row");
    const sel = row.querySelector(".sys-sel"), nu = row.querySelector(".sys-new");
    if (e.target === sel && sel.value === "__new__") setSysTyping(row, true);
    if (e.target.classList.contains("sys-url")) {
      const guess = guessSystem(e.target.value);
      if (!guess) return;
      if (sel && !sel.value) {
        if ([...sel.options].some((o) => o.value === guess)) sel.value = guess;
        else { setSysTyping(row, true); nu.value = guess; }
      } else if (!sel && !nu.value) nu.value = guess;
    }
  });

  // 個室タブ
  form.querySelector("#new-room-btn").addEventListener("click", async () => {
    const $name = form.querySelector("#new-room-name");
    const room = await createRoom($name.value.trim());
    if (!room) return;
    $name.value = "";
    const checked = new Set([...form.querySelectorAll("#room-checks input:checked")].map((i) => i.value));
    checked.add(room.id);
    form.querySelector("#room-checks").innerHTML = roomChecksHtml(checked);
    toast(`個室「${room.name}」を作りました`);
  });

  const $imgList = form.querySelector("#img-list");
  const drawImages = () => {
    $imgList.innerHTML = imgItems.length ? imgItems.map((it, i) => `<div class="img-item">
        <img src="${esc(it.url)}" alt="">
        ${i === 0 ? `<span class="img-main">メイン</span>` : ""}
        <div class="img-ops">
          <button type="button" data-move="-1" data-i="${i}" ${i === 0 ? "disabled" : ""} title="前へ">◀</button>
          <button type="button" data-del data-i="${i}" title="削除">×</button>
          <button type="button" data-move="1" data-i="${i}" ${i === imgItems.length - 1 ? "disabled" : ""} title="後ろへ">▶</button>
        </div></div>`).join("")
      : `<div class="img-empty muted small">画像なし</div>`;
  };
  drawImages();
  $imgList.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-i]");
    if (!b) return;
    const i = +b.dataset.i;
    if (b.hasAttribute("data-del")) imgItems.splice(i, 1);
    else { const j = i + +b.dataset.move; [imgItems[i], imgItems[j]] = [imgItems[j], imgItems[i]]; }
    drawImages();
  });
  form.querySelector("#img-input").addEventListener("change", (e) => {
    const files = [...e.target.files];
    const room = MAX_IMAGES - imgItems.length;
    if (files.length > room) toast(`画像は${MAX_IMAGES}枚までです`, true);
    files.slice(0, Math.max(0, room)).forEach((file) => imgItems.push({ file, url: URL.createObjectURL(file) }));
    e.target.value = "";
    drawImages();
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = form.querySelector("button[type=submit]");
    btn.disabled = true; btn.textContent = "保存中…";
    try {
      await saveChara(c, isNew, form, roomIds, imgItems);
      closeModal(); toast(isNew ? "登録しました" : "保存しました"); await loadAll();
    } catch (err) {
      console.error(err); toast(err.message || String(err), true);
      btn.disabled = false; btn.textContent = isNew ? "登録" : "保存";
    }
  });
}

function roomChecksHtml(checkedIds) {
  return state.rooms.length
    ? state.rooms.map((r) => `<label class="check room-check"><input type="checkbox" value="${r.id}" ${checkedIds.has(r.id) ? "checked" : ""}> 🚪 ${esc(r.name)}</label>`).join("")
    : `<p class="muted small">まだ個室がありません。下で作れます。</p>`;
}

function readSheets(form) {
  const out = [];
  for (const row of form.querySelectorAll(".sheet-row")) {
    const sel = row.querySelector(".sys-sel");
    const system = (sel && sel.value && sel.value !== "__new__" ? sel.value : row.querySelector(".sys-new").value).trim();
    const url = row.querySelector(".sys-url").value.trim();
    if (!system && !url && !row.querySelector(".sys-palette")?.value.trim()) continue;
    if (!system) throw new Error("URLやチャットパレットを入れた行にはシステム名も入れてください");
    if (url && !safeUrl(url)) throw new Error("キャラシートURLは http(s):// で始めてください");
    const palette = row.querySelector(".sys-palette")?.value.replace(/\s+$/, "") || null;
    out.push({ system, url: url || null, palette });
  }
  if (!out.length) throw new Error("システム名を1つ以上入れてください");
  return out;
}

async function saveChara(c, isNew, form, oldRoomIds, imgItems) {
  const f = new FormData(form);
  const nz = (k) => (f.get(k) || "").toString().trim() || null;
  if (!nz("name")) throw new Error("キャラ名を入れてください");
  const badYt = splitList(f.get("youtube_urls"), /\n/).find((u) => !youtubeId(u));
  if (badYt) throw new Error(`YouTubeのURLとして読み取れません：${badYt}`);
  const sheets = readSheets(form);
  const row = {
    name: nz("name"), kana: nz("kana"),
    sheets, system: sheets[0].system, sheet_url: sheets.find((s) => s.url)?.url || null,
    age: nz("age"), gender: nz("gender"), occupation: nz("occupation"), height: nz("height"),
    youtube_urls: splitList(f.get("youtube_urls"), /\n/),
    origin: nz("origin"), birthday: nz("birthday"), status: nz("status") || "生存", catchphrase: nz("catchphrase"),
    tags: [...new Set(splitList(f.get("tags"), /[\s,、，]+/))],
    scenarios: splitList(f.get("scenarios"), /\n/),
    memo: nz("memo"), profile: nz("profile"), spoiler_memo: nz("spoiler_memo"),
    color: safeColor(f.get("color")), is_public: f.get("is_public") === "on",
  };

  // 新しい画像をアップロード（並び順はそのまま）
  const oldPaths = imagesOf(c);
  const uploaded = [];
  const finalPaths = [];
  try {
    for (const it of imgItems) {
      if (it.path) { finalPaths.push(it.path); continue; }
      const blob = await shrinkImage(it.file);
      const ext = blob.type === "image/gif" ? "gif" : "webp";
      const path = `${state.session.user.id}/${crypto.randomUUID()}.${ext}`;
      const { error } = await sb.storage.from(BUCKET).upload(path, blob, { contentType: blob.type });
      if (error) throw error;
      uploaded.push(path); finalPaths.push(path);
    }
  } catch (err) {
    if (uploaded.length) await sb.storage.from(BUCKET).remove(uploaded);
    throw err;
  }
  row.images = finalPaths;
  row.image_path = finalPaths[0] || null;

  const res = isNew
    ? await sb.from("characters").insert(row).select("id").single()
    : await sb.from("characters").update(row).eq("id", c.id).select("id").single();
  if (res.error) {
    if (uploaded.length) await sb.storage.from(BUCKET).remove(uploaded);
    throw res.error;
  }
  const removed = oldPaths.filter((p) => !finalPaths.includes(p));
  if (removed.length) await sb.storage.from(BUCKET).remove(removed);

  // 個室の出し入れ
  const charId = res.data.id;
  const newRoomIds = new Set([...form.querySelectorAll("#room-checks input:checked")].map((i) => i.value));
  const add = [...newRoomIds].filter((id) => !oldRoomIds.has(id));
  const del = [...oldRoomIds].filter((id) => !newRoomIds.has(id));
  if (add.length) {
    const { error } = await sb.from("room_members").insert(add.map((room_id) => ({ room_id, character_id: charId })));
    if (error) throw error;
  }
  if (del.length) {
    const { error } = await sb.from("room_members").delete().eq("character_id", charId).in("room_id", del);
    if (error) throw error;
  }
}

// 画像を長辺1000pxまで縮小してWebPにする（GIFはアニメ保持のためそのまま）
async function shrinkImage(file, max = 1000) {
  if (file.type === "image/gif") {
    if (file.size > 5 * 1024 * 1024) throw new Error("GIFは5MBまでです");
    return file;
  }
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext("2d").drawImage(bmp, 0, 0, canvas.width, canvas.height);
  return await new Promise((ok, ng) => canvas.toBlob((b) => (b ? ok(b) : ng(new Error("画像の変換に失敗しました"))), "image/webp", 0.88));
}
