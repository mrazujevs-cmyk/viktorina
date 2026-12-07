// Viktorīna – spēlētāja lapa telefonam.
// Šeit nav neviena jautājuma: tos pa vienam atsūta vadītāja dators.
(function () {
const PREFIX = "viktorina-lv-";
const SHAPES = [
  '<svg viewBox="0 0 40 40"><path d="M20 4 37 35H3z" fill="#fff"/></svg>',
  '<svg viewBox="0 0 40 40"><path d="M20 2 38 20 20 38 2 20z" fill="#fff"/></svg>',
  '<svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="17" fill="#fff"/></svg>',
  '<svg viewBox="0 0 40 40"><rect x="4" y="4" width="32" height="32" rx="3" fill="#fff"/></svg>'
];
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const qs = new URLSearchParams(location.search);
const TEST = qs.has("test");
const store = TEST ? sessionStorage : localStorage;
if (qs.get("s")) window.BINGO_SERVERIS = +qs.get("s");

let pin = (qs.get("pin") || "").replace(/\D/g, "");
let me = null, S = null, peer = null, conn = null, retryT = null, openT = null, resendT = null;
let everJoined = false, stopped = false, sent = null, deadline = 0, shownKey = "";

const key = () => "viktorina-tel-" + pin;
const loadMe = () => { try { return JSON.parse(store.getItem(key())); } catch (e) { return null; } };
const saveMe = () => { try { store.setItem(key(), JSON.stringify(me)); } catch (e) {} };
const newToken = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, "0")).join("");

function show(id) {
  document.querySelectorAll(".scr").forEach(s => s.classList.toggle("on", s.id === id));
  $("top").hidden = id === "sJoin";
}
function status(kind, text) { $("dot").className = "dot " + kind; $("stat").textContent = text; }
function overlay(big, small, btn, cb) {
  $("oBig").textContent = big; $("oSmall").textContent = small || "";
  $("oBtn").textContent = btn || "Labi";
  $("oBtn").onclick = () => { $("over").classList.remove("on"); cb && cb(); };
  $("over").classList.add("on");
}
function mood(m) { document.body.classList.toggle("good", m === "good"); document.body.classList.toggle("bad", m === "bad"); }

// ---------- savienojums ----------
function send(m) { try { if (conn && conn.open) conn.send(m); } catch (e) {} }
function cleanup() {
  clearTimeout(openT); clearTimeout(retryT);
  const c = conn, p = peer; conn = null; peer = null;
  if (c) { try { c.close(); } catch (e) {} }
  if (p) { try { p.destroy(); } catch (e) {} }
}
function lost(why) {
  if (stopped || (conn && conn.open)) return;
  clearTimeout(retryT);
  if (!everJoined && why === "nohost") {
    cleanup(); show("sJoin"); $("join").disabled = false;
    $("jerr").textContent = "Viktorīna ar šo PIN nav atrasta. Pārbaudi PIN un vai vadītāja dators ir ieslēgts.";
    return;
  }
  status("wait", "Nav savienojuma, mēģinu vēlreiz…");
  retryT = setTimeout(connect, 3000);
}
function connect() {
  cleanup();
  status("wait", "Savienojas…");
  const p = peer = new Peer({ debug: 1 });
  p.on("open", () => {
    if (p !== peer) return;
    const c = conn = p.connect(PREFIX + pin);
    c.on("open", () => {
      if (c !== conn) return;
      clearTimeout(openT);
      status("ok", "Savienots");
      send({ t: "hello", token: me.token, name: me.name });
    });
    c.on("data", onData);
    c.on("close", () => { if (c === conn) lost(); });
  });
  p.on("error", e => {
    if (p !== peer) return;
    if (e.type === "peer-unavailable") lost("nohost");
    else if (e.type === "browser-incompatible") { stopped = true; status("bad", "Šis pārlūks neder. Atver ar Chrome vai Safari."); }
    else lost();
  });
  clearTimeout(openT);
  openT = setTimeout(() => { if (!(conn && conn.open)) lost(); }, 15000);
}
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible" || !me || stopped) return;
  if (!(conn && conn.open)) connect();
  keepAwake();
});
let lock = null;
async function keepAwake() {
  try { if ("wakeLock" in navigator && !lock && document.visibilityState === "visible") { lock = await navigator.wakeLock.request("screen"); lock.addEventListener("release", () => lock = null); } } catch (e) {}
}

// ---------- ziņas no vadītāja ----------
function onData(d) {
  if (!d || typeof d !== "object") return;
  if (d.t === "state") {
    everJoined = true; S = d;
    me.name = d.name; saveMe();
    $("who").textContent = d.name;
    $("pts").textContent = d.score + " p.";
    if (d.title) document.title = d.title;
    if (d.q && d.q.left != null) deadline = Date.now() + d.q.left;
    if (sent && (d.phase !== "q" || !d.q || d.q.k !== sent.k)) { sent = null; clearTimeout(resendT); }
    if (sent && d.my) sent.a.forEach((a, i) => { if (a != null && d.my.a[i] != null) sent.a[i] = null; });
    render();
  } else if (d.t === "err") {
    $("jerr").textContent = d.msg; show("sJoin"); $("join").disabled = false;
  } else if (d.t === "removed") {
    stopped = true; cleanup();
    try { store.removeItem(key()); } catch (e) {}
    overlay("Tu esi noņemts no spēles", "Vari pievienoties vēlreiz.", "Pievienoties vēlreiz", () => location.reload());
  }
}

// ---------- attēlošana ----------
const place = r => r + ". vietā";
function info(html, m) { mood(m || ""); $("info").innerHTML = html; show("sInfo"); }
// ko šis telefons jau ir atbildējis (apstiprināts vai vēl ceļā)
function chosen() {
  const s = S, out = [];
  (s.q.parts || [{}]).forEach((_, i) => {
    const h = s.my && s.my.a ? s.my.a[i] : null;
    const l = sent && sent.k === s.q.k ? sent.a[i] : null;
    out[i] = h != null ? h : l != null ? l : null;
  });
  return out;
}
const notesHtml = n => (n && n.length) ? `<div class="notes">${n.map(t => `<div>${esc(t)}</div>`).join("")}</div>` : "";
function render() {
  if (!S) return;
  const s = S;
  const rk = `<div class="box"><div>Tu esi <b>${place(s.rank)}</b> no ${s.n}</div><div class="mut">Kopā ${s.score} punkti</div></div>`;
  switch (s.phase) {
    case "lobby":
      return info(`<div class="pill">Tu esi iekšā!</div><div class="big">${esc(s.name)}</div><div class="mut">Skaties uz lielo ekrānu – drīz sāksim 🎄</div>`);
    case "intro":
      return info(`<div class="pill">${s.round.nr}. kārta no ${s.round.of}</div><div class="big">${esc(s.round.name)}</div>` + (s.round.mult > 1 ? `<div class="pill" style="color:#2a0f1e;background:var(--gold)">×${s.round.mult} punkti!</div>` : "") + `<div class="mut">Gatavojies!</div>`);
    case "pre":
      return info(`<div class="pill">${s.q.music ? "🎵 " : ""}Jautājums ${s.q.nr} no ${s.q.of}</div><div class="qtext">${esc(s.q.text)}</div><div class="spin"></div><div class="mut">${s.q.music ? "Klausies! Atbildes parādīsies pēc mirkļa…" : "Atbildes parādīsies pēc mirkļa…"}</div>`);
    case "q": {
      const ch = chosen();
      if (ch.every(a => a != null)) {
        const parts = s.q.parts;
        const sel = ch.map((a, i) => `<div class="selrow">${parts[i].lbl ? `<span class="mut">${esc(parts[i].lbl)}:</span>` : ""}<span class="ab c${a} mini">${SHAPES[a]}</span><b>${esc(parts[i].ans[a])}</b></div>`).join("");
        const ok = s.my && s.my.a && ch.every((_, i) => s.my.a[i] != null);
        return info(`<div class="big">Atbilde nosūtīta!</div>${sel}<div class="mut">${ok ? "Gaidām pārējos…" : "Sūtu…"}</div>`);
      }
      return renderAnswers(ch);
    }
    case "reveal": case "board": {
      const k = s.q ? s.q.k : "";
      const parts = s.q && s.q.parts || [];
      const two = parts.length > 1;
      const right = parts.map((pt, i) => {
        const mine = s.my && s.my.a ? s.my.a[i] : null, ok = s.my && s.my.ok && s.my.ok[i];
        const mark = mine == null ? "–" : ok ? "✓" : "✗";
        return `<div class="selrow">${two ? `<span class="mut">${esc(pt.lbl)}:</span> <span>${mark}</span>` : ""}<span>${two || !ok ? "Pareizi: " : ""}<b>${esc(pt.ans[s.correct[i]])}</b></span></div>`;
      }).join("");
      const extra = (s.info ? `<div class="infob">💡 ${esc(s.info)}${s.avots ? `<div class="mut small">Avots: ${esc(s.avots)}</div>` : ""}</div>` : s.avots ? `<div class="mut small">Avots: ${esc(s.avots)}</div>` : "");
      const got = s.my && s.my.pts > 0;
      const partly = got && s.my.ok.some(x => !x);
      if (got) {
        info(`<div class="huge">${partly ? "½" : "✓"}</div><div class="big">${partly ? "Daļēji pareizi!" : "Pareizi!"}</div><div class="res"><div class="pts">+${s.my.pts}</div>${s.streak > 1 ? `<div class="pill">🔥 ${s.streak} pēc kārtas</div>` : ""}</div>${two || partly ? right : ""}${notesHtml(s.notes)}${rk}${extra}`, "good");
        if (shownKey !== k) { shownKey = k; vibrate([60, 40, 60]); }
      } else {
        info(`<div class="huge">✗</div><div class="big">${s.my ? "Nepareizi" : "Laiks beidzās"}</div>${right}${notesHtml(s.notes)}${rk}${extra}`, "bad");
        if (shownKey !== k) { shownKey = k; vibrate(200); }
      }
      return;
    }
    case "final": {
      const medal = s.rank === 1 ? "🏆" : s.rank === 2 ? "🥈" : s.rank === 3 ? "🥉" : "🎄";
      info(`<div class="huge">${medal}</div><div class="big">${s.rank <= 3 ? "Apsveicam!" : "Paldies par spēli!"}</div>${rk}${notesHtml(s.notes)}`, s.rank <= 3 ? "good" : "");
      if (s.rank <= 3 && shownKey !== "final") { shownKey = "final"; confetti(); }
      return;
    }
  }
}
function renderAnswers(ch) {
  mood("");
  const q = S.q, two = q.parts.length > 1;
  $("aNr").textContent = (q.music ? "🎵 " : "") + `Jautājums ${q.nr} no ${q.of}`;
  $("aText").textContent = q.text;
  const g = $("grid");
  g.className = "agrid" + (two ? " two" : "");
  g.innerHTML = q.parts.map((pt, pi) => {
    const done = ch[pi] != null;
    return `<div class="part">${pt.lbl ? `<div class="plbl">${esc(pt.lbl)}${done ? " ✓" : ""}</div>` : ""}<div class="grid${pt.ans.length === 2 && !two ? " twoans" : ""}">` +
      pt.ans.map((a, i) => `<button class="ab c${i}${done ? (ch[pi] === i ? " picked" : " off") : ""}" data-p="${pi}" data-i="${i}"${done ? " disabled" : ""}>${SHAPES[i]}<span>${esc(a)}</span></button>`).join("") + `</div></div>`;
  }).join("");
  g.querySelectorAll("button").forEach(b => b.onclick = () => answer(+b.dataset.p, +b.dataset.i));
  show("sAns");
  timer();
}
function answer(p, a) {
  if (!S || S.phase !== "q") return;
  if (chosen()[p] != null) return;
  if (!sent || sent.k !== S.q.k) sent = { k: S.q.k, a: [] };
  sent.a[p] = a;
  vibrate(30);
  const go = () => {
    if (!sent) return;
    sent.a.forEach((x, i) => { if (x != null) send({ t: "ans", k: sent.k, p: i, a: x }); });
    clearTimeout(resendT);
    resendT = setTimeout(() => { if (sent && sent.a.some(x => x != null)) go(); }, 3000);
  };
  go();
  render();
}
function timer() {
  if (!S || S.phase !== "q" || !S.q || !S.q.lim) return;
  const left = Math.max(0, deadline - Date.now());
  $("aLeft").textContent = Math.ceil(left / 1000) + " s";
  $("aBar").style.width = (left / S.q.lim * 100) + "%";
}
setInterval(timer, 200);
function vibrate(p) { try { navigator.vibrate && navigator.vibrate(p); } catch (e) {} }
function confetti() {
  const em = ["🎉", "✨", "🎄", "⭐", "🎁"];
  for (let i = 0; i < 40; i++) {
    const s = document.createElement("div"); s.className = "conf";
    s.textContent = em[i % em.length];
    s.style.left = Math.random() * 100 + "vw";
    s.style.animationDuration = 2.5 + Math.random() * 2.5 + "s";
    s.style.animationDelay = Math.random() * 1.5 + "s";
    document.body.appendChild(s); setTimeout(() => s.remove(), 6000);
  }
}

// ---------- pievienošanās ----------
function fmtPin(v) { v = v.replace(/\D/g, "").slice(0, 6); return v.length > 3 ? v.slice(0, 3) + " " + v.slice(3) : v; }
$("pin").addEventListener("input", e => { e.target.value = fmtPin(e.target.value); });
$("pin").value = fmtPin(pin);
function doJoin() {
  const p = $("pin").value.replace(/\D/g, ""), n = $("name").value.replace(/\s+/g, " ").trim();
  if (p.length !== 6) { $("jerr").textContent = "PIN ir 6 cipari."; return; }
  if (!n) { $("jerr").textContent = "Ievadi savu vārdu."; $("name").focus(); return; }
  pin = p; $("jerr").textContent = "";
  const old = loadMe();
  me = old && old.token ? old : { token: newToken() };
  me.name = n; saveMe();
  $("join").disabled = true;
  stopped = false; everJoined = false;
  show("sInfo"); info(`<div class="spin"></div><div class="mut">Pievienojos…</div>`);
  connect(); keepAwake();
}
$("join").onclick = doJoin;
$("name").addEventListener("keydown", e => { if (e.key === "Enter") doJoin(); });

// ja šis telefons jau bija pievienojies šai viktorīnai – turpina uzreiz
if (pin) {
  const old = loadMe();
  if (old && old.token && old.name) {
    me = old; $("name").value = old.name;
    show("sInfo"); info(`<div class="spin"></div><div class="mut">Atjaunoju savienojumu…</div>`);
    connect(); keepAwake();
  } else setTimeout(() => $("name").focus(), 300);
}
})();
