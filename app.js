import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
import { SUPABASE_URL, SUPABASE_ANON_KEY, SITE_TITLE } from "./config.js";

const BUCKET = "character-images";
const STATUSES = ["生存", "ロスト", "引退", "発狂", "行方不明", "NPC化", "その他"];

const $app = document.getElementById("app");
const $userbox = document.getElementById("userbox");
const $modal = document.getElementById("modal");
const $modalBody = document.getElementById("modal-body");

document.getElementById("site-title").textContent = SITE_TITLE;
document.title = SITE_TITLE;

const state = {
  session: null,
  profile: null,
  profiles: [],
  characters: [],
  filters: JSON.parse(localStorage.getItem("chara-filters") || "{}"),
};

// ---------------- 共通ヘルパー ----------------
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const safeUrl = (u) => (/^https?:\/\//i.test(u || "") ? u : "");
const safeColor = (c) => (/^#[0-9a-f]{6}$/i.test(c || "") ? c : "#6b7bd6");
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString("ja-JP") : "");
const splitList = (s, re) => (s || "").split(re).map((x) => x.trim()).filter(Boolean);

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

const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

let booted = false;
sb.auth.onAuthStateChange((_event, session) => {
  const changed = !booted || session?.user?.id !== state.session?.user?.id;
  booted = true;
  state.session = session;
  // Supabase の推奨どおり、コールバック内で直接 await せず次のタイミングで処理する
  if (changed) setTimeout(boot, 0);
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
  const [p, c] = await Promise.all([
    sb.from("profiles").select("id, player_name").order("player_name"),
    sb.from("characters").select("*, profiles(player_name)").order("updated_at", { ascending: false }),
  ]);
  if (p.error) return renderError(p.error);
  if (c.error) return renderError(c.error);
  state.profiles = p.data;
  state.characters = c.data;
  renderList();
}

function renderError(err) {
  console.error(err);
  $app.innerHTML = `<div class="panel narrow"><h2>エラーが起きました</h2>
    <p class="muted">${esc(err.message || err)}</p>
    <p>Supabase の SQL（supabase/schema.sql）を実行済みか確認してください。</p></div>`;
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

// ---------------- 一覧 ----------------
function saveFilters() { localStorage.setItem("chara-filters", JSON.stringify(state.filters)); }

function filtered() {
  const f = state.filters;
  const q = (f.q || "").toLowerCase();
  let list = state.characters.filter((c) =>
    (!f.player || c.owner_id === f.player) &&
    (!f.system || c.system === f.system) &&
    (!f.status || c.status === f.status) &&
    (!q || [c.name, c.kana, c.occupation, c.catchphrase, ...(c.tags || []), ...(c.scenarios || [])]
      .some((v) => (v || "").toLowerCase().includes(q))));
  if (f.sort === "name") list = [...list].sort((a, b) => (a.kana || a.name).localeCompare(b.kana || b.name, "ja"));
  if (f.sort === "created") list = [...list].sort((a, b) => b.created_at.localeCompare(a.created_at));
  return list;
}

function renderList() {
  const f = state.filters;
  const systems = [...new Set(state.characters.map((c) => c.system))].sort((a, b) => a.localeCompare(b, "ja"));
  const opt = (v, label, cur) => `<option value="${esc(v)}" ${v === cur ? "selected" : ""}>${esc(label)}</option>`;

  $app.innerHTML = `
    <section class="filters">
      <input type="search" id="f-q" placeholder="名前・タグ・シナリオで検索" value="${esc(f.q || "")}">
      <select id="f-player">${opt("", "全プレイヤー", f.player || "")}
        ${opt(state.profile.id, "自分のキャラ", f.player)}
        ${state.profiles.filter((p) => p.id !== state.profile.id).map((p) => opt(p.id, p.player_name, f.player)).join("")}
      </select>
      <select id="f-system">${opt("", "全システム", f.system || "")}${systems.map((s) => opt(s, s, f.system)).join("")}</select>
      <select id="f-status">${opt("", "全ステータス", f.status || "")}${STATUSES.map((s) => opt(s, s, f.status)).join("")}</select>
      <select id="f-sort">${opt("", "更新が新しい順", f.sort || "")}${opt("created", "登録が新しい順", f.sort)}${opt("name", "名前順", f.sort)}</select>
    </section>
    <p class="muted small" id="count"></p>
    <section class="grid" id="grid"></section>`;

  const bind = (id, key, ev = "change") => $app.querySelector(id).addEventListener(ev, (e) => {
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
  if (!list.length) {
    $grid.innerHTML = `<p class="muted center span-all">${state.characters.length
      ? "条件に合うキャラがいません" : "まだキャラがいません。右上の「＋ キャラ登録」から追加しましょう"}</p>`;
    return;
  }
  $grid.innerHTML = list.map((c) => {
    const img = imageUrl(c.image_path);
    const url = safeUrl(c.sheet_url);
    return `<article class="card" data-id="${c.id}" style="--accent:${safeColor(c.color)}">
      <div class="card-img">${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : `<span class="noimg">${esc(c.name.slice(0, 1))}</span>`}
        ${c.status !== "生存" ? `<span class="status-badge">${esc(c.status)}</span>` : ""}
        ${!c.is_public ? `<span class="private-badge" title="非公開">🔒</span>` : ""}</div>
      <div class="card-body">
        <div class="sys">${esc(c.system)}</div>
        <h3>${esc(c.name)}</h3>
        ${c.kana ? `<div class="kana">${esc(c.kana)}</div>` : ""}
        ${c.catchphrase ? `<p class="catch">${esc(c.catchphrase)}</p>` : ""}
        <div class="card-foot">
          <span class="player">👤 ${esc(c.profiles?.player_name || "")}</span>
          ${url ? `<a class="btn small sheet" href="${esc(url)}" target="_blank" rel="noopener noreferrer">キャラシート ↗</a>` : ""}
        </div>
      </div></article>`;
  }).join("");
  $grid.querySelectorAll(".card").forEach((el) => el.addEventListener("click", (e) => {
    if (e.target.closest("a")) return;
    openDetail(el.dataset.id);
  }));
}

// ---------------- 詳細 ----------------
function openDetail(id) {
  const c = state.characters.find((x) => x.id === id);
  if (!c) return;
  const mine = c.owner_id === state.profile.id;
  const img = imageUrl(c.image_path);
  const url = safeUrl(c.sheet_url);
  const rows = [["年齢", c.age], ["性別", c.gender], ["職業", c.occupation], ["身長", c.height],
    ["出身・所属", c.origin], ["ステータス", c.status]].filter(([, v]) => v);
  openModal(`<div class="detail" style="--accent:${safeColor(c.color)}">
    <button class="close" data-close aria-label="閉じる">×</button>
    <div class="detail-top">
      <div class="detail-img">${img ? `<img src="${esc(img)}" alt="${esc(c.name)}">` : `<span class="noimg big">${esc(c.name.slice(0, 1))}</span>`}</div>
      <div class="detail-head">
        <div class="sys">${esc(c.system)}</div>
        <h2>${esc(c.name)}</h2>
        ${c.kana ? `<div class="kana">${esc(c.kana)}</div>` : ""}
        <div class="player">👤 ${esc(c.profiles?.player_name || "")}${!c.is_public ? "　🔒 非公開" : ""}</div>
        ${c.catchphrase ? `<p class="catch">${esc(c.catchphrase)}</p>` : ""}
        ${url ? `<a class="btn primary" href="${esc(url)}" target="_blank" rel="noopener noreferrer">キャラシートを開く ↗</a>` : `<p class="muted small">キャラシートURL未登録</p>`}
      </div>
    </div>
    ${rows.length ? `<dl class="info">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join("")}</dl>` : ""}
    ${c.tags?.length ? `<h4>タグ</h4><div class="chips">${c.tags.map((t) => `<button class="chip" data-tag="${esc(t)}">#${esc(t)}</button>`).join("")}</div>` : ""}
    ${c.scenarios?.length ? `<h4>通過シナリオ</h4><ul class="scenarios">${c.scenarios.map((s) => `<li>${esc(s)}</li>`).join("")}</ul>` : ""}
    ${c.memo ? `<h4>メモ</h4><div class="memo">${esc(c.memo)}</div>` : ""}
    <p class="muted small dates">登録 ${fmtDate(c.created_at)}　更新 ${fmtDate(c.updated_at)}</p>
    ${mine ? `<div class="row end"><button class="btn danger ghost" id="d-del">削除</button>
      <button class="btn primary" id="d-edit">編集</button></div>` : ""}
  </div>`);
  $modalBody.querySelectorAll(".chip").forEach((b) => b.addEventListener("click", () => {
    state.filters.q = b.dataset.tag; saveFilters(); closeModal(); renderList();
  }));
  if (mine) {
    $modalBody.querySelector("#d-edit").addEventListener("click", () => openForm(c));
    $modalBody.querySelector("#d-del").addEventListener("click", () => deleteChara(c));
  }
}

async function deleteChara(c) {
  if (!confirm(`「${c.name}」を削除します。元に戻せません。よろしいですか？`)) return;
  const { error } = await sb.from("characters").delete().eq("id", c.id);
  if (error) return toast(error.message, true);
  if (c.image_path) await sb.storage.from(BUCKET).remove([c.image_path]);
  closeModal(); toast("削除しました"); loadAll();
}

// ---------------- 登録・編集フォーム ----------------
function guessSystem(url) {
  if (/iachara\.com/i.test(url)) return "クトゥルフ神話TRPG";
  return "";
}

function openForm(c) {
  const isNew = !c;
  c = c || { status: "生存", color: "#6b7bd6", is_public: true, tags: [], scenarios: [] };
  // 一度登録されたシステム名は選択式に。まだ1件もなければ記入式。
  const systems = [...new Set(state.characters.map((x) => x.system))].sort((a, b) => a.localeCompare(b, "ja"));
  const img = imageUrl(c.image_path);
  const v = (k) => esc(c[k] ?? "");

  openModal(`<h2>${isNew ? "キャラ登録" : "キャラ編集"}</h2>
  <form id="cf" class="form two-col">
    <label><span>キャラ名 <em>*</em></span><input name="name" required maxlength="60" value="${v("name")}"></label>
    <label>ふりがな<input name="kana" value="${v("kana")}"></label>
    <label><span>システム名 <em>*</em></span>
      ${systems.length ? `<select name="system_select" required>
        <option value="" ${c.system ? "" : "selected"} disabled>選択してください</option>
        ${systems.map((s) => `<option value="${esc(s)}" ${s === c.system ? "selected" : ""}>${esc(s)}</option>`).join("")}
        <option value="__new__">＋ 新しいシステムを入力…</option></select>` : ""}
      <input name="system" ${systems.length ? "hidden" : "required"} maxlength="60" placeholder="例: クトゥルフ神話TRPG" value="${systems.length ? "" : v("system")}">
    </label>
    <label>キャラシートURL<input name="sheet_url" type="url" value="${v("sheet_url")}" placeholder="https://iachara.com/view/..."></label>

    <div class="full image-field">
      <div class="preview" id="preview">${img ? `<img src="${esc(img)}" alt="">` : `<span class="muted small">画像なし</span>`}</div>
      <div>
        <label>画像<input type="file" name="image" accept="image/png,image/jpeg,image/webp,image/gif"></label>
        ${img ? `<label class="check"><input type="checkbox" name="remove_image"> 画像を削除する</label>` : ""}
        <p class="muted small">大きい画像は自動で縮小されます。</p>
      </div>
    </div>

    <label>年齢<input name="age" value="${v("age")}"></label>
    <label>性別<input name="gender" value="${v("gender")}"></label>
    <label>職業<input name="occupation" value="${v("occupation")}"></label>
    <label>身長<input name="height" value="${v("height")}"></label>
    <label>出身・所属<input name="origin" value="${v("origin")}"></label>
    <label>ステータス<select name="status">${STATUSES.map((s) => `<option ${s === c.status ? "selected" : ""}>${s}</option>`).join("")}</select></label>
    <label class="full">一言紹介<input name="catchphrase" maxlength="100" value="${v("catchphrase")}"></label>
    <label class="full">タグ（スペースかカンマ区切り）<input name="tags" value="${esc((c.tags || []).join(" "))}" placeholder="例: 探索者 医者 継続中"></label>
    <label class="full">通過シナリオ（1行に1つ）<textarea name="scenarios" rows="3">${esc((c.scenarios || []).join("\n"))}</textarea></label>
    <label class="full">メモ<textarea name="memo" rows="4">${v("memo")}</textarea></label>
    <label>イメージカラー<input type="color" name="color" value="${safeColor(c.color)}"></label>
    <label class="check"><input type="checkbox" name="is_public" ${c.is_public ? "checked" : ""}> ほかのプレイヤーに公開する</label>

    <div class="row end full">
      <button type="button" class="btn ghost" data-close>キャンセル</button>
      <button class="btn primary" type="submit">${isNew ? "登録" : "保存"}</button>
    </div>
  </form>`);

  const form = $modalBody.querySelector("#cf");
  form.sheet_url.addEventListener("change", () => {
    const guess = guessSystem(form.sheet_url.value);
    if (!guess) return;
    const sel = form.system_select;
    if (sel && !sel.value) {
      if ([...sel.options].some((o) => o.value === guess)) sel.value = guess;
      else { sel.value = "__new__"; sel.dispatchEvent(new Event("change")); form.system.value = guess; }
    } else if (!sel && !form.system.value) form.system.value = guess;
  });
  form.system_select?.addEventListener("change", () => {
    const isNewSys = form.system_select.value === "__new__";
    form.system.hidden = !isNewSys;
    form.system.required = isNewSys;
    if (isNewSys) form.system.focus();
  });
  form.image.addEventListener("change", () => {
    const file = form.image.files[0];
    if (file) document.getElementById("preview").innerHTML = `<img src="${URL.createObjectURL(file)}" alt="">`;
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = form.querySelector("button[type=submit]");
    btn.disabled = true; btn.textContent = "保存中…";
    try {
      await saveChara(c, isNew, form);
      closeModal(); toast(isNew ? "登録しました" : "保存しました"); await loadAll();
    } catch (err) {
      console.error(err); toast(err.message || String(err), true);
      btn.disabled = false; btn.textContent = isNew ? "登録" : "保存";
    }
  });
}

async function saveChara(c, isNew, form) {
  const f = new FormData(form);
  const nz = (k) => (f.get(k) || "").toString().trim() || null;
  const row = {
    name: nz("name"), kana: nz("kana"), system: (f.get("system_select") && f.get("system_select") !== "__new__") ? f.get("system_select") : nz("system"), sheet_url: nz("sheet_url"),
    age: nz("age"), gender: nz("gender"), occupation: nz("occupation"), height: nz("height"),
    origin: nz("origin"), status: nz("status") || "生存", catchphrase: nz("catchphrase"),
    tags: [...new Set(splitList(f.get("tags"), /[\s,、，]+/))],
    scenarios: splitList(f.get("scenarios"), /\n/),
    memo: nz("memo"), color: safeColor(f.get("color")), is_public: f.get("is_public") === "on",
  };
  if (row.sheet_url && !safeUrl(row.sheet_url)) throw new Error("キャラシートURLは http(s):// で始めてください");

  const oldPath = c.image_path || null;
  const file = form.image.files[0];
  if (file) {
    const blob = await shrinkImage(file);
    const ext = blob.type === "image/gif" ? "gif" : "webp";
    const path = `${state.session.user.id}/${crypto.randomUUID()}.${ext}`;
    const { error } = await sb.storage.from(BUCKET).upload(path, blob, { contentType: blob.type });
    if (error) throw error;
    row.image_path = path;
  } else if (f.get("remove_image") === "on") {
    row.image_path = null;
  }

  const res = isNew
    ? await sb.from("characters").insert(row)
    : await sb.from("characters").update(row).eq("id", c.id);
  if (res.error) {
    if (row.image_path && row.image_path !== oldPath) await sb.storage.from(BUCKET).remove([row.image_path]);
    throw res.error;
  }
  if (oldPath && "image_path" in row && row.image_path !== oldPath) {
    await sb.storage.from(BUCKET).remove([oldPath]);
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
