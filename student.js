/* Student exam page */
(() => {
  const CFG = window.QUIZ_CONFIG;
  const sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY);
  const app = document.getElementById("app");

  const ERRORS = {
    WRONG_DOMAIN: `Please sign in with your university account (@${CFG.ALLOWED_DOMAIN}).`,
    NOT_ON_ROSTER: "Your student ID is not on this course's list. Contact your instructor.",
    NOT_SIGNED_IN: "Please sign in.",
    ALREADY_TAKEN: "You have already taken this exam.",
    NOT_OPEN_YET: "This exam is not open for your section yet.",
    WINDOW_CLOSED: "Your section's time for this exam has ended.",
    NOT_FOR_YOUR_SECTION: "This exam is not scheduled for your section.",
    NO_QUESTIONS: "This exam has no questions yet. Contact your instructor.",
    EXAM_NOT_FOUND: "Exam not found.",
    SESSION_REPLACED: "This exam was opened in another tab or device. Only the newest one can continue.",
    ATTEMPT_NOT_FOUND: "Exam session not found.",
  };
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const errText = (e) => { const m = (e && (e.message || e.error_description || e)) + ""; const k = Object.keys(ERRORS).find((k) => m.includes(k)); return k ? ERRORS[k] : "Something went wrong: " + m; };
  const fmt = (d) => new Date(d).toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

  let serverOffset = 0;           // serverTime - clientTime (ms)
  const now = () => Date.now() + serverOffset;
  const syncClock = (serverNow) => { if (serverNow) serverOffset = new Date(serverNow).getTime() - Date.now(); };

  async function rpc(name, args, retries = 0) {
    for (let i = 0; ; i++) {
      const { data, error } = await sb.rpc(name, args || {});
      if (!error) return data;
      const network = !error.code && /fetch|network|Failed/i.test(error.message || "");
      if (network && i < retries) { showToast("Connection problem — retrying…"); await new Promise((r) => setTimeout(r, 1200 * (i + 1))); continue; }
      throw error;
    }
  }

  function showToast(msg, ms = 2500) {
    const t = document.createElement("div"); t.className = "toast"; t.textContent = msg;
    document.body.appendChild(t); setTimeout(() => t.remove(), ms);
  }

  // ---------------- auth ----------------
  async function signIn() {
    await sb.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: location.origin + location.pathname, queryParams: { hd: CFG.ALLOWED_DOMAIN, prompt: "select_account" } },
    });
  }
  async function signOut() { await sb.auth.signOut(); location.reload(); }

  function header(student) {
    return `<header class="top"><h1>${esc(CFG.COURSE_NAME)} — Quizzes</h1>
      <div class="who">${student ? `<div dir="auto"><b>${esc(student.name)}</b></div><div>${esc(student.id)} · ${student.section ? "Section " + student.section : "No section"}</div>` : ""}
      <a href="#" id="so" class="small">Sign out</a></div></header>`;
  }

  function renderSignIn(message) {
    app.innerHTML = `<div class="wrap"><div class="card center" style="margin-top:12vh">
      <h2>${esc(CFG.COURSE_NAME)}</h2>
      <p class="muted">Sign in with your university Google account<br><b>@${esc(CFG.ALLOWED_DOMAIN)}</b></p>
      ${message ? `<div class="notice bad">${esc(message)}</div>` : ""}
      <button class="primary" id="si">Sign in with Google</button></div></div>`;
    document.getElementById("si").onclick = signIn;
  }

  // ---------------- home ----------------
  let homeTimer = null;
  async function renderHome() {
    stopExamGuards();
    clearInterval(homeTimer);
    let data;
    try { data = await rpc("student_home", {}, 2); }
    catch (e) {
      const msg = errText(e);
      app.innerHTML = `<div class="wrap">${header()}<div class="card"><div class="notice bad">${esc(msg)}</div>
        <p class="small muted">Signed in as ${esc((await sb.auth.getUser()).data.user?.email || "")}</p>
        <button id="so2">Sign out and use another account</button></div></div>`;
      document.getElementById("so").onclick = (ev) => { ev.preventDefault(); signOut(); };
      document.getElementById("so2").onclick = signOut;
      return;
    }
    syncClock(data.server_now);
    const st = data.student;
    const cards = data.exams.map((x) => {
      const win = x.opens_at || x.closes_at
        ? `${x.opens_at ? fmt(x.opens_at) : "Any time"} → ${x.closes_at ? fmt(x.closes_at) : "no end"}`
        : "Available any time (one attempt)";
      let action = "", status = "";
      if (x.state === "open") { status = `<span class="pill ok">Open now</span>`; action = `<button class="primary" data-start="${x.id}">Start exam</button>`; }
      else if (x.state === "not_yet") { status = `<span class="pill">Opens <span data-countdown="${x.opens_at}"></span></span>`; }
      else if (x.state === "missed") { status = `<span class="pill bad">Closed</span>`; }
      else if (x.state === "in_progress") { status = `<span class="pill warn">In progress</span>`; action = `<button class="primary" data-start="${x.id}" data-resume="1">Continue exam</button>`; }
      else if (x.state === "done") { status = `<span class="pill ok">Done</span>`; }
      const res = x.result ? resultHtml(x.result) : "";
      return `<div class="card"><div class="row"><h2>${esc(x.title)}</h2><span class="spacer"></span>${status}</div>
        <div class="muted small">${x.questions} questions · ${x.duration_minutes} minutes · ${esc(win)}</div>
        ${res}<div style="margin-top:12px">${action}</div></div>`;
    }).join("");
    app.innerHTML = `<div class="wrap">${header(st)}${cards || `<div class="card muted">No quizzes for you right now.</div>`}</div>`;
    document.getElementById("so").onclick = (ev) => { ev.preventDefault(); signOut(); };
    app.querySelectorAll("[data-start]").forEach((b) => b.onclick = () => confirmStart(data.exams.find((x) => x.id == b.dataset.start), !!b.dataset.resume, st));
    const tick = () => {
      let reload = false;
      app.querySelectorAll("[data-countdown]").forEach((el) => {
        const ms = new Date(el.dataset.countdown).getTime() - now();
        if (ms <= 0) reload = true;
        el.textContent = ms > 86400000 ? fmt(el.dataset.countdown) : "in " + clock(ms);
      });
      if (reload) { clearInterval(homeTimer); renderHome(); }
    };
    tick(); homeTimer = setInterval(tick, 1000);
  }

  function resultHtml(r) {
    const label = { submitted: ["ok", "Submitted"], expired: ["warn", "Time ran out — your answers were submitted"], closed: ["bad", "Closed: " + (r.reason || "too many warnings")] }[r.status] || ["", r.status];
    const score = r.score != null ? `<div style="font-size:28px;font-weight:700;margin-top:6px">${r.grade} / ${r.marks_out_of}</div><div class="muted small">${r.score} of ${r.max_score} points</div>` : `<div class="muted small">Your grade will be published by your instructor.</div>`;
    return `<div class="notice ${label[0]}">${esc(label[1])}</div>${score}`;
  }

  function confirmStart(exam, resume, student) {
    const back = document.createElement("div"); back.className = "modal-back";
    back.innerHTML = `<div class="modal"><h3>${resume ? "Continue" : "Before you start"}: ${esc(exam.title)}</h3>
      <ul class="rules small">
        <li>You have <b>${exam.duration_minutes} minutes</b> for ${exam.questions} questions. The timer keeps running even if you leave.</li>
        <li>Questions come <b>one at a time</b>. You can't go back to a previous question.</li>
        <li>Leaving this page, switching apps or tabs, exiting full screen, or pressing the screenshot key gives you a <b>warning</b>.</li>
        <li><b>${exam.max_warnings} warnings close your exam</b> and it is graded as it is.</li>
        <li>Reloading or reopening the exam also counts as a warning. ${resume ? "<b>Continuing now counts as one.</b>" : ""}</li>
        <li>You only get <b>one attempt</b>.</li>
      </ul>
      <label class="row small"><input type="checkbox" id="agree"> I understand the rules</label>
      <div class="row" style="margin-top:14px"><span class="spacer"></span><button id="cx">Cancel</button>
      <button class="primary" id="go" disabled>${resume ? "Continue" : "Start now"}</button></div></div>`;
    document.body.appendChild(back);
    back.querySelector("#agree").onchange = (e) => (back.querySelector("#go").disabled = !e.target.checked);
    back.querySelector("#cx").onclick = () => back.remove();
    back.querySelector("#go").onclick = async (e) => {
      e.target.disabled = true;
      enterFullscreen();                       // must run inside the click
      try {
        const st = await rpc("start_exam", { p_exam: exam.id }, 2);
        back.remove();
        runExam(st, student);
      } catch (err) { back.remove(); alertBox("Can't start", errText(err), renderHome); }
    };
  }

  function alertBox(title, msg, then) {
    const back = document.createElement("div"); back.className = "modal-back";
    back.innerHTML = `<div class="modal"><h3>${esc(title)}</h3><p>${esc(msg)}</p><div class="row"><span class="spacer"></span><button class="primary">OK</button></div></div>`;
    document.body.appendChild(back);
    back.querySelector("button").onclick = () => { back.remove(); then && then(); };
  }

  // ---------------- exam ----------------
  let session = null;         // {attempt_id, token}
  let state = null;           // last state from server
  let examTimer = null;
  let guardsOn = false;
  let ignoreUntil = 0;
  let lastWarnings = 0;
  let busy = false;

  function clock(ms) {
    ms = Math.max(0, ms); const s = Math.floor(ms / 1000);
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
    return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(x).padStart(2, "0");
  }

  function runExam(st, student) {
    session = { attempt_id: st.attempt_id, token: st.token };
    lastWarnings = st.warnings || 0;
    ignoreUntil = Date.now() + 1500;
    startExamGuards(student);
    applyState(st);
    if (st.resumed && !st.finished && st.warnings > 0) warnModal(st.warnings, st.max_warnings, "You reopened the exam.");
  }

  function applyState(st) {
    syncClock(st.server_now);
    state = st;
    if (st.finished) return finish(st);
    if (st.warnings > lastWarnings) { lastWarnings = st.warnings; }
    renderQuestion(st);
  }

  function renderQuestion(st) {
    const q = st.question, multi = q.type === "multi";
    const dots = Array.from({ length: st.max_warnings }, (_, i) => `<span class="dot ${i < st.warnings ? "on" : ""}"></span>`).join("");
    app.innerHTML = `
      <div class="exam-bar"><div><div class="small muted">${esc(st.exam_title)}</div><b>Question ${st.index + 1} of ${st.total}</b></div>
        <span class="spacer"></span><div class="center small muted">Warnings<div class="dots" title="${st.warnings} of ${st.max_warnings}">${dots}</div></div>
        <div class="timer" id="timer">--:--</div></div>
      <div class="progress"><div style="width:${(st.index / st.total) * 100}%"></div></div>
      <div class="wrap"><div class="card">
        <div class="small muted">${multi ? "Choose <b>all</b> correct answers" : "Choose one answer"} · ${q.points} point${q.points == 1 ? "" : "s"}</div>
        <div class="qbody" dir="auto">${esc(q.body)}</div>
        <div id="opts">${q.options.map((o) => `<label class="opt"><input type="${multi ? "checkbox" : "radio"}" name="a" value="${o.key}"><span dir="auto">${esc(o.text)}</span></label>`).join("")}</div>
        <div class="row" style="margin-top:16px"><span class="small muted" id="hint"></span><span class="spacer"></span>
          <button class="primary" id="next">${st.index + 1 === st.total ? "Submit exam" : "Next"}</button></div>
      </div></div>`;
    app.querySelectorAll(".opt input").forEach((i) => i.onchange = () => app.querySelectorAll(".opt").forEach((l) => l.classList.toggle("sel", l.querySelector("input").checked)));
    const nextBtn = document.getElementById("next");
    let confirmedBlank = false;
    nextBtn.onclick = async () => {
      const ans = [...app.querySelectorAll(".opt input:checked")].map((i) => +i.value);
      if (!ans.length && !confirmedBlank) { confirmedBlank = true; document.getElementById("hint").textContent = "No answer selected — press again to skip this question."; return; }
      if (st.index + 1 === st.total && nextBtn.dataset.sure !== "1") {   // in-page confirm (a browser dialog would count as leaving)
        nextBtn.dataset.sure = "1"; nextBtn.textContent = "Yes, submit my exam"; document.getElementById("hint").textContent = "This is the last question. Press again to submit.";
        return;
      }
      nextBtn.disabled = true; busy = true;
      try { applyState(await rpc("submit_answer", { p_attempt: session.attempt_id, p_token: session.token, p_index: st.index, p_answer: ans }, 4)); }
      catch (e) { nextBtn.disabled = false; fatal(e); }
      finally { busy = false; }
    };
    startTimer(st.deadline);
  }

  function startTimer(deadline) {
    clearInterval(examTimer);
    const end = new Date(deadline).getTime();
    const tick = async () => {
      const left = end - now(); const el = document.getElementById("timer");
      if (el) { el.textContent = clock(left); el.classList.toggle("low", left < 60000); }
      if (left <= 0) {
        clearInterval(examTimer);
        setTimeout(async () => { try { applyState(await rpc("get_state", { p_attempt: session.attempt_id, p_token: session.token }, 4)); } catch (e) { fatal(e); } }, 6000);
        app.querySelectorAll("button, input").forEach((b) => (b.disabled = true));
        showToast("Time is up — submitting…", 5000);
      }
    };
    tick(); examTimer = setInterval(tick, 500);
  }

  function finish(st) {
    clearInterval(examTimer); stopExamGuards(); session = null;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    app.innerHTML = `<div class="wrap"><div class="card center" style="margin-top:8vh"><h2>Exam finished</h2>${resultHtml(st)}
      <div style="margin-top:16px"><button id="home">Back to quizzes</button></div></div></div>`;
    document.getElementById("home").onclick = renderHome;
  }

  function fatal(e) {
    const m = errText(e);
    if (/SESSION_REPLACED|ATTEMPT_NOT_FOUND/.test((e && e.message) || "")) { clearInterval(examTimer); stopExamGuards(); session = null; alertBox("Exam stopped here", m, renderHome); }
    else showToast(m, 4000);
  }

  // ---------------- anti-cheat guards ----------------
  async function violation(kind) {
    if (!session || !guardsOn || Date.now() < ignoreUntil) return;
    ignoreUntil = Date.now() + 2500;           // one action fires several events; count once
    try {
      const st = await rpc("report_violation", { p_attempt: session.attempt_id, p_token: session.token, p_kind: kind }, 4);
      syncClock(st.server_now);
      if (st.finished) { warnModal(null, null, null); return applyState(st); }
      if (st.warnings > lastWarnings) {
        lastWarnings = st.warnings; state = { ...state, warnings: st.warnings };
        app.querySelectorAll(".dot").forEach((d, i) => d.classList.toggle("on", i < st.warnings));
        warnModal(st.warnings, st.max_warnings, kind);
      }
    } catch (e) { fatal(e); }
  }

  function warnModal(n, max, kind) {
    document.querySelectorAll(".modal-back.warn").forEach((m) => m.remove());
    if (n == null) return;
    const back = document.createElement("div"); back.className = "modal-back warn";
    const left = max - n;
    back.innerHTML = `<div class="modal"><h3 style="color:var(--bad)">Warning ${n} of ${max}</h3>
      <p>${esc(kindText(kind))}</p>
      <p><b>${left === 1 ? "One more warning will close your exam." : left + " more warnings will close your exam."}</b></p>
      <div class="row"><span class="spacer"></span><button class="primary">Back to the exam</button></div></div>`;
    document.body.appendChild(back);
    back.querySelector("button").onclick = () => { back.remove(); ignoreUntil = Date.now() + 1500; enterFullscreen(); };
  }
  const kindText = (k) => ({ "left the page": "You left the exam page (switched tab, app or window).",
    "exited full screen": "You exited full screen.", "screenshot key": "A screenshot key was pressed.",
    "window lost focus": "The exam window lost focus (another window or tool was opened)." }[k] || k || "");

  function enterFullscreen() {
    const el = document.documentElement;
    const fn = el.requestFullscreen || el.webkitRequestFullscreen;
    if (fn && !document.fullscreenElement) { try { const p = fn.call(el); p && p.catch && p.catch(() => {}); } catch (_) {} }
  }

  let wmEl = null;
  function watermark(student) {
    const c = document.createElement("canvas"); c.width = 360; c.height = 200;
    const g = c.getContext("2d"); g.translate(180, 100); g.rotate(-Math.PI / 8);
    g.fillStyle = "#000"; g.font = "16px system-ui, Tahoma, sans-serif"; g.textAlign = "center";
    g.fillText(student.name, 0, -6); g.fillText(student.id, 0, 16);
    wmEl = document.createElement("div"); wmEl.className = "watermark";
    wmEl.style.backgroundImage = `url(${c.toDataURL()})`;
    document.body.appendChild(wmEl);
  }

  const H = {
    vis: () => { if (document.visibilityState === "hidden") violation("left the page"); },
    blur: () => { setTimeout(() => { if (!document.hasFocus() && document.visibilityState === "visible") violation("window lost focus"); }, 300); },
    fs: () => { if (!document.fullscreenElement && !document.webkitFullscreenElement) violation("exited full screen"); },
    key: (e) => {
      const k = (e.key || "").toLowerCase();
      if (k === "printscreen" || e.keyCode === 44) {
        e.preventDefault?.();
        try { navigator.clipboard && navigator.clipboard.writeText(" "); } catch (_) {}
        violation("screenshot key");
      }
      if (e.metaKey && e.shiftKey && ["3", "4", "5", "s"].includes(k)) violation("screenshot key");
      if ((e.ctrlKey || e.metaKey) && ["c", "x", "v", "a", "p", "s", "u"].includes(k)) e.preventDefault();
      if (k === "f12") e.preventDefault();
    },
    block: (e) => e.preventDefault(),
  };

  function startExamGuards(student) {
    if (guardsOn) return; guardsOn = true;
    document.body.classList.add("exam-active");
    document.addEventListener("visibilitychange", H.vis);
    window.addEventListener("blur", H.blur);
    document.addEventListener("fullscreenchange", H.fs);
    document.addEventListener("webkitfullscreenchange", H.fs);
    window.addEventListener("keydown", H.key, true);
    window.addEventListener("keyup", H.key, true);
    ["copy", "cut", "paste", "contextmenu", "dragstart", "selectstart"].forEach((t) => document.addEventListener(t, H.block));
    watermark(student);
  }
  function stopExamGuards() {
    if (!guardsOn) return; guardsOn = false;
    document.body.classList.remove("exam-active");
    document.removeEventListener("visibilitychange", H.vis);
    window.removeEventListener("blur", H.blur);
    document.removeEventListener("fullscreenchange", H.fs);
    document.removeEventListener("webkitfullscreenchange", H.fs);
    window.removeEventListener("keydown", H.key, true);
    window.removeEventListener("keyup", H.key, true);
    ["copy", "cut", "paste", "contextmenu", "dragstart", "selectstart"].forEach((t) => document.removeEventListener(t, H.block));
    wmEl && wmEl.remove(); wmEl = null;
  }

  // ---------------- boot ----------------
  (async () => {
    if (!CFG.SUPABASE_URL || CFG.SUPABASE_URL.includes("YOUR-PROJECT")) {
      app.innerHTML = `<div class="wrap"><div class="card notice bad">Setup needed: fill in config.js with your Supabase URL and key.</div></div>`; return;
    }
    const { data } = await sb.auth.getSession();
    if (!data.session) return renderSignIn(new URLSearchParams(location.hash.slice(1)).get("error_description"));
    renderHome();
  })();
})();
