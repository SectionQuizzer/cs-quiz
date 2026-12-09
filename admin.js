/* Instructor admin page */
(() => {
  const CFG = window.QUIZ_CONFIG;
  const sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY);
  const app = document.getElementById("app");
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (d) => (d ? new Date(d).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "");
  const pad = (n) => String(n).padStart(2, "0");
  const localDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const localTime = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const toast = (msg, ms = 2600) => { const t = document.createElement("div"); t.className = "toast"; t.textContent = msg; document.body.appendChild(t); setTimeout(() => t.remove(), ms); };
  const must = ({ data, error }) => { if (error) throw error; return data; };
  const download = (blob, name) => { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); };

  let tab = "exams", exams = [], sections = [], refreshTimer = null;
  let selectedExam = Number(localStorage.getItem("adminExam") || 0) || null;
  const setSelected = (id) => { selectedExam = Number(id) || null; try { localStorage.setItem("adminExam", selectedExam || ""); } catch (_) {} };

  // ---------------- boot / auth ----------------
  async function boot() {
    if (!CFG.SUPABASE_URL || CFG.SUPABASE_URL.includes("YOUR-PROJECT")) {
      app.innerHTML = `<div class="wrap"><div class="card notice bad">Setup needed: fill in config.js with your Supabase URL and key.</div></div>`; return;
    }
    const { data } = await sb.auth.getSession();
    if (!data.session) {
      app.innerHTML = `<div class="wrap"><div class="card center" style="margin-top:12vh"><h2>Quiz admin</h2>
        <p class="muted">Sign in with the Google account listed as admin.</p><button class="primary" id="si">Sign in with Google</button></div></div>`;
      $("#si").onclick = () => sb.auth.signInWithOAuth({ provider: "google", options: { redirectTo: location.origin + location.pathname, queryParams: { prompt: "select_account" } } });
      return;
    }
    const me = must(await sb.rpc("admin_check"));
    if (!me.is_admin) {
      app.innerHTML = `<div class="wrap"><div class="card"><div class="notice bad">${esc(me.email)} is not an admin.</div>
        <p class="small muted">Add it in Supabase → SQL Editor:<br><code>insert into admins(email) values ('${esc(me.email)}');</code></p>
        <button id="so">Sign out</button></div></div>`;
      $("#so").onclick = async () => { await sb.auth.signOut(); location.reload(); };
      return;
    }
    app.innerHTML = `<div class="wrap wide"><header class="top"><h1>${esc(CFG.COURSE_NAME)} — Quiz admin</h1>
      <div class="who">${esc(me.email)} · <a href="#" id="so">Sign out</a></div></header>
      <div class="tabs">${[["exams", "Exams & times"], ["questions", "Question bank"], ["results", "Live & results"], ["roster", "Students"]]
        .map(([k, l]) => `<button data-tab="${k}">${l}</button>`).join("")}</div><div id="view"></div></div>`;
    $("#so").onclick = async (e) => { e.preventDefault(); await sb.auth.signOut(); location.reload(); };
    $$("[data-tab]").forEach((b) => (b.onclick = () => show(b.dataset.tab)));
    await loadBasics();
    show(tab);
  }

  async function loadBasics() {
    exams = must(await sb.from("exams").select("*").order("id", { ascending: false }));
    const st = must(await sb.from("students").select("section").limit(5000));
    sections = [...new Set(st.map((s) => s.section).filter((s) => s != null))].sort((a, b) => a - b);
    if (!exams.find((e) => e.id === selectedExam)) setSelected(exams[0]?.id);
  }

  function show(t) {
    tab = t; clearInterval(refreshTimer);
    $$("[data-tab]").forEach((b) => b.classList.toggle("on", b.dataset.tab === t));
    ({ exams: viewExams, questions: viewQuestions, results: viewResults, roster: viewRoster })[t]().catch((e) => { console.error(e); toast("Error: " + (e.message || e), 5000); });
  }

  const examSelect = () => `<select id="examSel" style="max-width:340px">${exams.map((e) => `<option value="${e.id}" ${e.id === selectedExam ? "selected" : ""}>${esc(e.title)}</option>`).join("")}</select>`;
  const bindExamSelect = (rerender) => { const s = $("#examSel"); if (s) s.onchange = () => { setSelected(s.value); rerender(); }; };

  // ---------------- EXAMS ----------------
  async function viewExams() {
    await loadBasics();
    const v = $("#view");
    v.innerHTML = `<div class="row" style="margin-bottom:12px"><span class="spacer"></span><button class="primary" id="new">New exam</button></div>
      ${exams.length ? "" : `<div class="card muted">No exams yet. Create one.</div>`}
      ${exams.map((e) => `<div class="card"><div class="row"><h2>${esc(e.title)}</h2>
        ${e.is_published ? `<span class="pill ok">Published</span>` : `<span class="pill">Draft (hidden from students)</span>`}<span class="spacer"></span>
        <button class="small" data-edit="${e.id}">Edit</button><button class="small danger" data-del="${e.id}">Delete</button></div>
        <div class="small muted">${e.duration_minutes} min · ${e.questions_per_student} questions per student · closes at ${e.max_warnings} warnings · grade out of ${e.marks_out_of}</div>
        <div id="sec-${e.id}" class="small" style="margin-top:6px"></div></div>`).join("")}`;
    $("#new").onclick = () => editExam(null);
    $$("[data-edit]").forEach((b) => (b.onclick = () => editExam(exams.find((e) => e.id == b.dataset.edit))));
    $$("[data-del]").forEach((b) => (b.onclick = async () => {
      if (!confirm("Delete this exam, its questions AND all student attempts/grades?")) return;
      must(await sb.from("exams").delete().eq("id", b.dataset.del)); toast("Deleted"); viewExams();
    }));
    const secs = must(await sb.from("exam_sections").select("*").order("section"));
    exams.forEach((e) => {
      const el = $("#sec-" + e.id); const rows = secs.filter((s) => s.exam_id === e.id);
      el.innerHTML = rows.map((s) => `<span class="pill live" style="margin:2px">Sec ${s.section}: ${new Date(s.opens_at).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" })}, ${localTime(new Date(s.opens_at))}–${localTime(new Date(s.closes_at))}</span>`).join("") +
        `<span class="pill" style="margin:2px">No section: ${e.unassigned_opens_at || e.unassigned_closes_at ? (fmt(e.unassigned_opens_at) || "any") + " – " + (fmt(e.unassigned_closes_at) || "no end") : "any time"}</span>`;
    });
  }

  async function editExam(e) {
    const isNew = !e;
    e = e || { title: "", duration_minutes: 10, questions_per_student: 10, max_warnings: 3, marks_out_of: 5, show_score: true, is_published: false };
    const secs = isNew ? [] : must(await sb.from("exam_sections").select("*").eq("exam_id", e.id));
    const dtl = (d) => (d ? `${localDate(new Date(d))}T${localTime(new Date(d))}` : "");
    const v = $("#view");
    v.innerHTML = `<div class="card"><h2>${isNew ? "New exam" : "Edit exam"}</h2>
      <div class="grid">
        <div style="grid-column:1/-1"><label class="f">Title</label><input type="text" id="title" value="${esc(e.title)}" placeholder="Quiz 1 — Number systems"></div>
        <div><label class="f">Duration (minutes)</label><input type="number" id="dur" min="1" value="${e.duration_minutes}"></div>
        <div><label class="f">Questions per student (picked randomly)</label><input type="number" id="qps" min="1" value="${e.questions_per_student}"></div>
        <div><label class="f">Warnings that close the exam</label><input type="number" id="mw" min="1" value="${e.max_warnings}"></div>
        <div><label class="f">Grade out of (written to Excel)</label><input type="number" id="mo" min="0" step="0.5" value="${e.marks_out_of}"></div>
      </div>
      <div class="row" style="margin-top:10px"><label class="row small"><input type="checkbox" id="ss" ${e.show_score ? "checked" : ""}> Show students their grade when they finish</label>
        <label class="row small"><input type="checkbox" id="pub" ${e.is_published ? "checked" : ""}> Published (visible to students)</label></div>

      <h2 style="margin-top:22px">Section times</h2>
      <p class="small muted">Students can only <b>start</b> during their section's window. If they start late, the exam still ends when the window ends. Leave a section empty to hide the exam from it.</p>
      <div class="row small" style="margin-bottom:8px">Fill all with date <input type="date" id="fillDate" style="width:auto">
        <button class="small" id="fillBtn">Apply date to all</button></div>
      <table><thead><tr><th>Section</th><th>Date</th><th>Opens</th><th>Closes</th></tr></thead><tbody>
      ${sections.map((n) => { const s = secs.find((x) => x.section === n); const o = s && new Date(s.opens_at), c = s && new Date(s.closes_at);
        return `<tr data-sec="${n}"><td>Section ${n}</td><td><input type="date" class="d" value="${o ? localDate(o) : ""}"></td>
          <td><input type="time" class="o" value="${o ? localTime(o) : ""}"></td><td><input type="time" class="c" value="${c ? localTime(c) : ""}"></td></tr>`; }).join("")}
      </tbody></table>
      <h2 style="margin-top:22px">Students with no section</h2>
      <p class="small muted">They can take it once, any time between these (leave empty for no limit).</p>
      <div class="grid"><div><label class="f">From</label><input type="datetime-local" id="uo" value="${dtl(e.unassigned_opens_at)}"></div>
        <div><label class="f">Until</label><input type="datetime-local" id="uc" value="${dtl(e.unassigned_closes_at)}"></div></div>
      <div class="row" style="margin-top:18px"><span class="spacer"></span><button id="cancel">Cancel</button><button class="primary" id="save">Save</button></div></div>`;
    $("#fillBtn").onclick = () => $$("tr[data-sec] .d").forEach((i) => (i.value = $("#fillDate").value));
    $("#cancel").onclick = viewExams;
    $("#save").onclick = async () => {
      try {
        const rec = { title: $("#title").value.trim(), duration_minutes: +$("#dur").value, questions_per_student: +$("#qps").value,
          max_warnings: +$("#mw").value, marks_out_of: +$("#mo").value, show_score: $("#ss").checked, is_published: $("#pub").checked,
          unassigned_opens_at: $("#uo").value ? new Date($("#uo").value).toISOString() : null,
          unassigned_closes_at: $("#uc").value ? new Date($("#uc").value).toISOString() : null };
        if (!rec.title) return toast("Give the exam a title");
        const rows = [];
        for (const tr of $$("tr[data-sec]")) {
          const d = $(".d", tr).value, o = $(".o", tr).value, c = $(".c", tr).value;
          if (!d && !o && !c) continue;
          if (!d || !o || !c) return toast(`Section ${tr.dataset.sec}: fill date, opens and closes`);
          const oo = new Date(`${d}T${o}`), cc = new Date(`${d}T${c}`);
          if (cc <= oo) return toast(`Section ${tr.dataset.sec}: closing time must be after opening time`);
          rows.push({ section: +tr.dataset.sec, opens_at: oo.toISOString(), closes_at: cc.toISOString() });
        }
        let id = e.id;
        if (isNew) id = must(await sb.from("exams").insert(rec).select("id").single()).id;
        else must(await sb.from("exams").update(rec).eq("id", id));
        must(await sb.from("exam_sections").delete().eq("exam_id", id));
        if (rows.length) must(await sb.from("exam_sections").insert(rows.map((r) => ({ ...r, exam_id: id }))));
        setSelected(id); toast("Saved"); viewExams();
      } catch (err) { toast("Error: " + err.message, 5000); }
    };
  }

  // ---------------- QUESTIONS ----------------
  async function viewQuestions() {
    const v = $("#view");
    if (!exams.length) { v.innerHTML = `<div class="card muted">Create an exam first.</div>`; return; }
    const qs = must(await sb.from("questions").select("*").eq("exam_id", selectedExam).order("id"));
    const ex = exams.find((e) => e.id === selectedExam);
    v.innerHTML = `<div class="card"><div class="row">${examSelect()}<span class="spacer"></span>
        <button id="tpl">Download Excel template</button><label class="btn primary">Upload questions (.xlsx)<input type="file" id="up" accept=".xlsx,.xls,.csv" hidden></label></div>
      <p class="small muted" style="margin-bottom:0">${qs.length} questions in the bank · each student gets ${ex.questions_per_student} at random${qs.length < ex.questions_per_student ? ` · <b style="color:var(--bad)">add more questions: the bank is smaller than the number per student</b>` : ""}</p>
      <div id="upmsg"></div></div>
      <div class="card"><div class="row"><h2>Questions</h2><span class="spacer"></span>${qs.length ? `<button class="small danger" id="delAll">Delete all</button>` : ""}</div>
      <div class="scroll"><table><thead><tr><th>#</th><th>Question</th><th>Type</th><th>Options (correct in bold)</th><th>Pts</th><th></th></tr></thead><tbody>
      ${qs.map((q, i) => `<tr><td>${i + 1}</td><td dir="auto" style="white-space:pre-wrap;max-width:380px">${esc(q.body)}</td><td>${q.qtype}</td>
        <td dir="auto">${q.options.map((o, k) => `<div>${String.fromCharCode(65 + k)}. ${q.correct.includes(k) ? `<b style="color:var(--ok)">${esc(o)}</b>` : esc(o)}</div>`).join("")}</td>
        <td>${q.points}</td><td><button class="small danger" data-dq="${q.id}">✕</button></td></tr>`).join("")}
      </tbody></table></div></div>`;
    bindExamSelect(viewQuestions);
    $("#tpl").onclick = downloadTemplate;
    $("#up").onchange = (ev) => uploadQuestions(ev.target.files[0]);
    $$("[data-dq]").forEach((b) => (b.onclick = async () => { must(await sb.from("questions").delete().eq("id", b.dataset.dq)); viewQuestions(); }));
    if ($("#delAll")) $("#delAll").onclick = async () => { if (!confirm("Delete ALL questions of this exam?")) return; must(await sb.from("questions").delete().eq("exam_id", selectedExam)); viewQuestions(); };
  }

  function downloadTemplate() {
    const rows = [
      ["Question", "Type", "A", "B", "C", "D", "E", "F", "Correct", "Points"],
      ["What is the binary of decimal 5?", "single", "100", "101", "110", "111", "", "", "B", 1],
      ["Which of these are input devices?", "multi", "Keyboard", "Monitor", "Mouse", "Printer", "", "", "A,C", 2],
      ["RAM is volatile memory.", "tf", "", "", "", "", "", "", "True", 1],
      ["Which unit performs arithmetic operations?", "", "CU", "ALU", "RAM", "ROM", "", "", "B", 1],
    ];
    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws["!cols"] = [{ wch: 50 }, { wch: 8 }, ...Array(6).fill({ wch: 16 }), { wch: 9 }, { wch: 7 }];
    const help = XLSX.utils.aoa_to_sheet([
      ["How to fill the question bank"],
      ["Type: single = one correct answer, multi = several correct answers (student must pick exactly all of them), tf = True/False. Leave empty to auto-detect."],
      ["A–F: the options (2 to 6). For tf leave them empty."],
      ["Correct: the letter(s) of the correct option(s), e.g. B or A,C. For tf write True or False."],
      ["Points: optional, default 1."],
      ["Options are shuffled for every student (except True/False)."],
    ]);
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Questions"); XLSX.utils.book_append_sheet(wb, help, "Help");
    XLSX.writeFile(wb, "question_bank_template.xlsx");
  }

  function parseQuestions(aoa) {
    const hi = aoa.findIndex((r) => /question|السؤال/i.test(String(r[0] ?? "")));
    if (hi < 0) throw new Error('Could not find the header row (first column must be "Question"). Use the template.');
    const head = aoa[hi].map((h) => String(h ?? "").trim().toLowerCase());
    const col = (name) => head.indexOf(name);
    const optCols = ["a", "b", "c", "d", "e", "f"].map(col).filter((i) => i >= 0);
    const ok = [], bad = [];
    aoa.slice(hi + 1).forEach((r, i) => {
      const line = hi + i + 2;
      const body = String(r[0] ?? "").trim(); if (!body) return;
      let type = String(r[col("type")] ?? "").trim().toLowerCase();
      let options = optCols.map((c) => String(r[c] ?? "").trim()).filter((x) => x !== "");
      const corrRaw = String(r[col("correct")] ?? "").trim();
      const points = Number(r[col("points")]) || 1;
      const isTF = /^(true|false|t|f|صح|خطأ|خطا)$/i.test(corrRaw);
      if (!type) type = isTF && options.length === 0 ? "tf" : /[,;\s]/.test(corrRaw) ? "multi" : "single";
      if (type === "tf") {
        if (!options.length) options = ["True", "False"];
        const v = corrRaw.toLowerCase();
        const idx = /^(true|t|صح|a)$/.test(v) ? 0 : /^(false|f|خطأ|خطا|b)$/.test(v) ? 1 : -1;
        if (idx < 0) return bad.push(`Row ${line}: Correct must be True or False`);
        return ok.push({ qtype: "tf", body, options, correct: [idx], points });
      }
      if (!["single", "multi"].includes(type)) return bad.push(`Row ${line}: Type must be single, multi or tf`);
      if (options.length < 2) return bad.push(`Row ${line}: needs at least 2 options`);
      const letters = corrRaw.toUpperCase().split(/[,;\s]+/).filter(Boolean);
      const correct = [...new Set(letters.map((l) => l.charCodeAt(0) - 65))].sort();
      if (!correct.length || correct.some((k) => k < 0 || k >= options.length)) return bad.push(`Row ${line}: Correct "${corrRaw}" doesn't match the options`);
      if (type === "single" && correct.length > 1) type = "multi";
      ok.push({ qtype: type, body, options, correct, points });
    });
    return { ok, bad };
  }

  async function uploadQuestions(file) {
    if (!file) return;
    const msg = $("#upmsg");
    try {
      const wb = XLSX.read(await file.arrayBuffer());
      const aoa = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: "" });
      const { ok, bad } = parseQuestions(aoa);
      if (!ok.length) { msg.innerHTML = `<div class="notice bad">No valid questions found.<br>${bad.map(esc).join("<br>")}</div>`; return; }
      must(await sb.from("questions").insert(ok.map((q) => ({ ...q, exam_id: selectedExam }))));
      toast(`Added ${ok.length} questions`);
      await viewQuestions();
      if (bad.length) $("#upmsg").innerHTML = `<div class="notice warn">Added ${ok.length}. Skipped ${bad.length}:<br>${bad.map(esc).join("<br>")}</div>`;
    } catch (e) { msg.innerHTML = `<div class="notice bad">${esc(e.message)}</div>`; }
  }

  // ---------------- RESULTS ----------------
  let resultsCache = { rows: [], exam: null };
  let editedAttempts = new Set();
  async function viewResults() {
    const v = $("#view");
    if (!exams.length) { v.innerHTML = `<div class="card muted">Create an exam first.</div>`; return; }
    v.innerHTML = `<div class="card"><div class="row">${examSelect()}
        <select id="secF" style="width:auto"><option value="">All sections</option>${sections.map((s) => `<option value="${s}">Section ${s}</option>`).join("")}<option value="none">No section</option></select>
        <input type="text" id="q" placeholder="Search ID or name" style="width:200px">
        <label class="row small"><input type="checkbox" id="auto" checked> Auto-refresh</label><span class="spacer"></span>
        <button id="ref">Refresh</button></div><div class="stats" id="stats" style="margin-top:12px"></div></div>
      <div class="card"><div class="row"><h2>Export</h2></div>
        <div class="row small" style="margin-top:6px">
          <button id="xres">Download results (.xlsx)</button>
          <label class="btn">1. Choose your grades sheet<input type="file" id="gfile" accept=".xlsx" hidden></label>
          <span id="gname" class="muted"></span>
          <select id="gcol" style="width:auto" disabled><option>2. column…</option></select>
          <label class="row"><input type="checkbox" id="gzero"> write 0 for students who didn't take it</label>
          <button class="primary" id="gwrite" disabled>3. Fill grades &amp; download</button></div>
        <div id="gmsg"></div></div>
      <div class="card"><div class="scroll"><table><thead><tr><th>ID</th><th>Name</th><th>Sec</th><th>Status</th><th>Warnings</th><th>Grade</th><th>Points</th><th>Started</th><th>Finished</th><th></th></tr></thead><tbody id="tb"></tbody></table></div></div>`;
    bindExamSelect(viewResults);
    $("#ref").onclick = loadResults;
    $("#secF").onchange = drawResults; $("#q").oninput = drawResults;
    $("#xres").onclick = exportResults;
    setupGradeWriter();
    await loadResults();
    refreshTimer = setInterval(() => { if ($("#auto")?.checked && document.visibilityState === "visible") loadResults(); }, 10000);
  }

  async function loadResults() {
    await sb.rpc("admin_finalize_expired");
    const ex = exams.find((e) => e.id === selectedExam);
    const [students, attempts, secRows] = await Promise.all([
      sb.from("students").select("*").order("student_id").limit(5000).then(must),
      sb.from("attempts").select("id,student_id,status,close_reason,warnings,score,max_score,grade,started_at,submitted_at,deadline,current_index,question_ids").eq("exam_id", selectedExam).limit(5000).then(must),
      sb.from("exam_sections").select("section").eq("exam_id", selectedExam).then(must),
    ]);
    const edits = must(await sb.from("attempt_events").select("attempt_id").eq("kind", "grade_edit").limit(10000));
    editedAttempts = new Set(edits.map((e) => e.attempt_id));
    const scheduled = new Set(secRows.map((r) => r.section));
    const byId = Object.fromEntries(attempts.map((a) => [a.student_id, a]));
    resultsCache = { exam: ex, rows: students.map((s) => ({ ...s, a: byId[s.student_id] || null, eligible: s.section == null || scheduled.has(s.section) })) };
    drawResults();
  }

  function drawResults() {
    const { rows, exam } = resultsCache; if (!exam) return;
    const sf = $("#secF").value, q = $("#q").value.trim().toLowerCase();
    const list = rows.filter((r) => (sf === "" || (sf === "none" ? r.section == null : r.section == sf)) && (!q || r.student_id.includes(q) || r.name.toLowerCase().includes(q)));
    const cnt = (f) => list.filter(f).length;
    const graded = list.filter((r) => r.a && r.a.status !== "in_progress");
    const avg = graded.length ? (graded.reduce((s, r) => s + Number(r.a.grade || 0), 0) / graded.length).toFixed(2) : "–";
    $("#stats").innerHTML = [["Students", list.length], ["Not started", cnt((r) => !r.a)], ["In progress", cnt((r) => r.a?.status === "in_progress")],
      ["Submitted", cnt((r) => r.a?.status === "submitted")], ["Time ran out", cnt((r) => r.a?.status === "expired")],
      ["Closed (warnings)", cnt((r) => r.a?.status === "closed")], [`Average / ${exam.marks_out_of}`, avg]]
      .map(([l, n]) => `<div class="stat"><b>${n}</b><span class="small muted">${l}</span></div>`).join("");
    const pill = (a) => !a ? `<span class="pill">not started</span>` : ({ in_progress: `<span class="pill live">in progress ${a.current_index}/${a.question_ids.length}</span>`,
      submitted: `<span class="pill ok">submitted</span>`, expired: `<span class="pill warn">time ran out</span>`, closed: `<span class="pill bad">closed</span>` }[a.status]);
    $("#tb").innerHTML = list.map((r) => `<tr><td>${r.student_id}</td><td class="rtl">${esc(r.name)}</td><td>${r.section ?? "–"}</td><td>${pill(r.a)}</td>
      <td>${r.a ? `<a href="#" data-ev="${r.a.id}">${r.a.warnings}</a>` : ""}</td><td><b>${r.a?.grade ?? ""}</b>${r.a && editedAttempts.has(r.a.id) ? ` <span title="Grade changed by instructor — see the activity log" style="color:var(--warn)">✎</span>` : ""}</td><td>${r.a && r.a.score != null ? `${r.a.score}/${r.a.max_score}` : ""}</td>
      <td>${fmt(r.a?.started_at)}</td><td>${fmt(r.a?.submitted_at)}</td>
      <td style="white-space:nowrap">${r.a && r.a.question_ids.length ? `<button class="small" data-ans="${r.a.id}">Answers</button>` : ""}
        ${r.a?.status !== "in_progress" ? `<button class="small" data-grade="${r.student_id}">Grade</button>` : ""}
        ${r.a ? `${r.a.status === "in_progress" ? `<button class="small" data-end="${r.a.id}">End now</button>` : ""}<button class="small danger" data-retake="${r.a.id}" title="Delete this attempt so the student can take the exam again">Allow retake</button>` : ""}</td></tr>`).join("");
    $$("[data-ans]").forEach((b) => (b.onclick = () => showAnswers(b.dataset.ans)));
    $$("[data-grade]").forEach((b) => (b.onclick = () => editGrade(resultsCache.rows.find((r) => r.student_id === b.dataset.grade))));
    $$("[data-ev]").forEach((a) => (a.onclick = (e) => { e.preventDefault(); showEvents(a.dataset.ev); }));
    $$("[data-end]").forEach((b) => (b.onclick = async () => { if (!confirm("End this student's exam now and grade what they answered?")) return; must(await sb.rpc("admin_force_submit", { p_attempt: b.dataset.end })); loadResults(); }));
    $$("[data-retake]").forEach((b) => (b.onclick = async () => { if (!confirm("Delete this attempt? The student will be able to start again (with new random questions), as long as their section window is open.")) return; must(await sb.from("attempts").delete().eq("id", b.dataset.retake)); loadResults(); }));
  }

  function modal(html, wide) {
    const back = document.createElement("div"); back.className = "modal-back";
    back.innerHTML = `<div class="modal" style="${wide ? "max-width:820px;max-height:90vh;overflow:auto" : ""}">${html}</div>`;
    document.body.appendChild(back);
    back.addEventListener("click", (e) => { if (e.target === back) back.remove(); });
    return back;
  }

  // What the student saw, what they chose, and what was correct.
  async function showAnswers(attemptId) {
    const a = must(await sb.from("attempts").select("*").eq("id", attemptId).single());
    const qs = must(await sb.from("questions").select("*").eq("exam_id", a.exam_id).limit(5000));
    const byId = Object.fromEntries(qs.map((q) => [String(q.id), q]));
    const st = resultsCache.rows.find((r) => r.student_id === a.student_id) || { name: "", student_id: a.student_id };
    const ex = exams.find((e) => e.id === a.exam_id);
    let right = 0, wrong = 0, blank = 0;
    const items = a.question_ids.map((qid, i) => {
      const q = byId[String(qid)];
      if (!q) return `<div class="card"><b>Q${i + 1}</b> <span class="muted">— this question was deleted from the bank after the exam.</span></div>`;
      const order = (a.option_orders && a.option_orders[qid]) || q.options.map((_, k) => k);
      const ans = (a.answers && a.answers[qid]) || null;
      const chosen = new Set(ans || []);
      const correct = new Set(q.correct);
      const isRight = ans && ans.length && ans.length === correct.size && ans.every((k) => correct.has(k));
      let verdict;
      if (!ans) verdict = i >= a.current_index ? `<span class="pill">not reached</span>` : `<span class="pill">no answer</span>`;
      else if (!ans.length) verdict = `<span class="pill warn">skipped</span>`;
      else verdict = isRight ? `<span class="pill ok">correct · +${q.points}</span>` : `<span class="pill bad">wrong · 0/${q.points}</span>`;
      if (isRight) right++; else if (ans && ans.length) wrong++; else blank++;
      const opts = order.map((k, pos) => {
        const c = correct.has(k), ch = chosen.has(k);
        const mark = ch && c ? "✔" : ch && !c ? "✘" : c ? "✔" : "";
        const style = c ? "border-color:var(--ok);background:var(--ok-bg)" : ch ? "border-color:var(--bad);background:var(--bad-bg)" : "";
        return `<div class="opt" style="cursor:default;${style}"><b style="width:18px">${String.fromCharCode(65 + pos)}</b>
          <span dir="auto" style="flex:1">${esc(q.options[k])}</span>
          <span class="small" style="white-space:nowrap">${ch ? "<b>student's answer</b> " : ""}${c ? `<span style="color:var(--ok)">correct</span> ` : ""}${mark}</span></div>`;
      }).join("");
      return `<div class="card" style="margin-bottom:10px"><div class="row"><b>Q${i + 1}</b><span class="small muted">${q.qtype === "multi" ? "choose all correct" : q.qtype === "tf" ? "true / false" : "one answer"}</span><span class="spacer"></span>${verdict}</div>
        <div dir="auto" style="white-space:pre-wrap;margin:6px 0 8px">${esc(q.body)}</div>${opts}</div>`;
    });
    const back = modal(`<div class="row"><h3 style="margin:0" dir="auto">${esc(st.name)}</h3><span class="spacer"></span><button id="mx">Close</button></div>
      <div class="small muted" style="margin:4px 0 12px">${esc(a.student_id)} · ${esc(ex?.title || "")} · status: ${esc(a.status)}${a.close_reason ? " (" + esc(a.close_reason) + ")" : ""} · warnings: ${a.warnings}</div>
      <div class="stats" style="margin-bottom:12px"><div class="stat"><b>${a.grade ?? "–"}</b><span class="small muted">grade / ${ex?.marks_out_of ?? ""}${editedAttempts.has(a.id) ? " (edited)" : ""}</span></div>
        <div class="stat"><b>${a.score ?? "–"} / ${a.max_score ?? "–"}</b><span class="small muted">points</span></div>
        <div class="stat"><b style="color:var(--ok)">${right}</b><span class="small muted">correct</span></div>
        <div class="stat"><b style="color:var(--bad)">${wrong}</b><span class="small muted">wrong</span></div>
        <div class="stat"><b>${blank}</b><span class="small muted">skipped / not reached</span></div></div>
      ${items.join("")}`, true);
    $("#mx", back).onclick = () => back.remove();
  }

  function editGrade(r) {
    const ex = resultsCache.exam; const a = r.a;
    const back = modal(`<h3>Grade — <span dir="auto">${esc(r.name)}</span></h3>
      <div class="small muted">${esc(r.student_id)} · ${esc(ex.title)}</div>
      ${a ? `<p class="small">Current grade: <b>${a.grade ?? "–"}</b> / ${ex.marks_out_of} (${a.score ?? "–"} of ${a.max_score ?? "–"} points)</p>`
          : `<div class="notice warn small">This student hasn't taken the exam. Setting a grade records it as finished, so they <b>won't be able to take it</b> (unless you click "Allow retake" later).</div>`}
      <label class="f">New grade (out of ${ex.marks_out_of})</label><input type="number" id="gv" min="0" step="0.25" value="${a?.grade ?? ""}">
      <label class="f">Note (optional, saved in the activity log)</label><input type="text" id="gn" placeholder="e.g. re-marked question 3, medical excuse…">
      <div id="gerr"></div>
      <div class="row" style="margin-top:14px"><span class="spacer"></span><button id="gc">Cancel</button><button class="primary" id="gs">Save grade</button></div>`);
    $("#gc", back).onclick = () => back.remove();
    $("#gs", back).onclick = async () => {
      const g = $("#gv", back).value.trim();
      if (g === "" || isNaN(+g) || +g < 0) { $("#gerr", back).innerHTML = `<div class="notice bad small">Enter a grade of 0 or more.</div>`; return; }
      if (+g > +ex.marks_out_of && !confirm(`${g} is more than the maximum (${ex.marks_out_of}). Save anyway?`)) return;
      const { error } = await sb.rpc("admin_set_grade", { p_exam: ex.id, p_student: r.student_id, p_grade: +g, p_note: $("#gn", back).value });
      if (error) {
        const m = /STILL_IN_EXAM/.test(error.message) ? "The student is still in the exam. Wait until they finish, or click \"End now\" first."
          : /function .*admin_set_grade|Could not find the function/i.test(error.message) ? "The database update hasn't been run yet: run supabase/update_grades_and_review.sql in the Supabase SQL Editor."
          : error.message;
        $("#gerr", back).innerHTML = `<div class="notice bad small">${esc(m)}</div>`; return;
      }
      back.remove(); toast("Grade saved"); loadResults();
    };
  }

  async function showEvents(id) {
    const ev = must(await sb.from("attempt_events").select("*").eq("attempt_id", id).order("at"));
    const back = document.createElement("div"); back.className = "modal-back";
    back.innerHTML = `<div class="modal"><h3>Activity log</h3><table>${ev.map((e) => `<tr><td>${fmt(e.at)}</td><td>${e.kind === "violation" ? `<b style="color:var(--bad)">warning</b>` : e.kind === "grade_edit" ? `<b style="color:var(--warn)">grade changed</b>` : esc(e.kind)}</td><td>${esc(e.detail || "")}</td></tr>`).join("")}</table>
      <div class="row" style="margin-top:12px"><span class="spacer"></span><button>Close</button></div></div>`;
    document.body.appendChild(back); $("button", back).onclick = () => back.remove();
  }

  function exportResults() {
    const { rows, exam } = resultsCache;
    const aoa = [["Student ID", "Name", "Section", "Status", "Warnings", `Grade (/${exam.marks_out_of})`, "Points", "Max points", "Started", "Finished", "Note"]];
    rows.forEach((r) => aoa.push([r.student_id, r.name, r.section ?? "", r.a ? r.a.status : "not started", r.a?.warnings ?? "", r.a?.grade ?? "", r.a?.score ?? "", r.a?.max_score ?? "",
      r.a ? new Date(r.a.started_at).toLocaleString() : "", r.a?.submitted_at ? new Date(r.a.submitted_at).toLocaleString() : "", r.a?.close_reason || ""]));
    const ws = XLSX.utils.aoa_to_sheet(aoa); ws["!cols"] = [{ wch: 12 }, { wch: 34 }, { wch: 8 }, { wch: 12 }, { wch: 9 }, { wch: 10 }, { wch: 8 }, { wch: 10 }, { wch: 20 }, { wch: 20 }, { wch: 18 }];
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Results");
    XLSX.writeFile(wb, `${exam.title.replace(/[\\/:*?"<>|]/g, "_")} - results.xlsx`);
  }

  // Fill the instructor's own grades workbook, keeping its formatting (ExcelJS).
  function setupGradeWriter() {
    let wbx = null, ws = null, headerRow = 0, idCol = 0, fileName = "";
    $("#gfile").onchange = async (ev) => {
      const f = ev.target.files[0]; if (!f) return; fileName = f.name;
      try {
        wbx = new ExcelJS.Workbook(); await wbx.xlsx.load(await f.arrayBuffer());
        ws = wbx.worksheets[0]; headerRow = 0; idCol = 0;
        for (let r = 1; r <= Math.min(40, ws.rowCount) && !headerRow; r++) {
          ws.getRow(r).eachCell((c, ci) => { const t = cellText(c); if (/كود الطالب|student id|^id$|^code$/i.test(t)) { headerRow = r; idCol = ci; } });
        }
        if (!headerRow) throw new Error('Could not find the "كود الطالب" / "Student ID" header in the first sheet.');
        const opts = []; ws.getRow(headerRow).eachCell((c, ci) => { if (ci !== idCol) opts.push(`<option value="${ci}">${esc(cellText(c))}</option>`); });
        $("#gcol").innerHTML = `<option value="">2. column…</option>` + opts.join(""); $("#gcol").disabled = false;
        $("#gname").textContent = f.name; $("#gmsg").innerHTML = "";
      } catch (e) { $("#gmsg").innerHTML = `<div class="notice bad">${esc(e.message)}</div>`; }
    };
    $("#gcol").onchange = () => ($("#gwrite").disabled = !$("#gcol").value);
    $("#gwrite").onclick = async () => {
      const col = +$("#gcol").value, zero = $("#gzero").checked;
      const byId = Object.fromEntries(resultsCache.rows.map((r) => [r.student_id, r]));
      let written = 0, zeros = 0, inProgress = 0; const notFound = [];
      const seen = new Set();
      for (let r = headerRow + 1; r <= ws.rowCount; r++) {
        const id = cellText(ws.getRow(r).getCell(idCol)).replace(/\.0$/, ""); if (!/^\d{5,}$/.test(id)) continue;
        seen.add(id);
        const row = byId[id]; const a = row?.a;
        const cell = ws.getRow(r).getCell(col);
        if (a && a.status !== "in_progress") { cell.value = Number(a.grade); written++; }
        else if (a) inProgress++;
        else if (zero) { cell.value = 0; zeros++; }
      }
      resultsCache.rows.forEach((r) => { if (r.a && !seen.has(r.student_id)) notFound.push(`${r.student_id} (${r.name}) — grade ${r.a.grade ?? "in progress"}`); });
      const buf = await wbx.xlsx.writeBuffer();
      download(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), fileName.replace(/\.xlsx$/i, "") + " (filled).xlsx");
      $("#gmsg").innerHTML = `<div class="notice ok">Wrote ${written} grades${zeros ? ` and ${zeros} zeros` : ""} into column "${esc($("#gcol").selectedOptions[0].text)}".${inProgress ? ` ${inProgress} still in progress (left empty).` : ""}</div>` +
        (notFound.length ? `<div class="notice warn">These students took the exam but are not in your grades sheet:<br>${notFound.map(esc).join("<br>")}</div>` : "");
    };
  }
  const cellText = (c) => { const v = c.value; if (v == null) return ""; if (typeof v === "object") { if (v.richText) return v.richText.map((t) => t.text).join("").trim(); if ("result" in v) return String(v.result ?? "").trim(); if (v.text) return String(v.text).trim(); } return String(v).trim(); };

  // ---------------- ROSTER ----------------
  async function viewRoster() {
    const [st, att] = await Promise.all([
      sb.from("students").select("*").order("student_id").limit(5000).then(must),
      sb.from("attempts").select("student_id,exam_id,status,grade").limit(20000).then(must),
    ]);
    const counts = {}; st.forEach((s) => (counts[s.section ?? "none"] = (counts[s.section ?? "none"] || 0) + 1));
    const attBy = {}; att.forEach((a) => (attBy[a.student_id] = (attBy[a.student_id] || 0) + 1));
    const secOpts = (cur) => `<option value="" ${cur == null ? "selected" : ""}>No section</option>` +
      [...new Set([...sections, ...(cur != null ? [cur] : [])])].sort((a, b) => a - b).map((n) => `<option value="${n}" ${cur == n ? "selected" : ""}>Section ${n}</option>`).join("");
    const v = $("#view");
    v.innerHTML = `<div class="card"><h2>Current list</h2><div class="stats">${Object.entries(counts).sort().map(([k, n]) => `<div class="stat"><b>${n}</b><span class="small muted">${k === "none" ? "No section" : "Section " + k}</span></div>`).join("")}
      <div class="stat"><b>${st.length}</b><span class="small muted">Total</span></div></div>
      <p class="small muted">Students sign in with <b>&lt;student ID&gt;@${esc(CFG.ALLOWED_DOMAIN)}</b>. Anyone not on this list is refused.</p></div>

      <div class="card"><h2>Add a student</h2>
        <div class="grid" style="grid-template-columns: 160px 1fr 160px auto; align-items:end">
          <div><label class="f">Student ID</label><input type="text" id="nid" inputmode="numeric" placeholder="420260000"></div>
          <div><label class="f">Name</label><input type="text" id="nname" dir="auto"></div>
          <div><label class="f">Section</label><select id="nsec">${secOpts(null)}</select></div>
          <div><button class="primary" id="nadd">Add</button></div>
        </div><div id="nmsg"></div></div>

      <div class="card"><div class="row"><h2>Students</h2><span class="spacer"></span>
        <select id="sf" style="width:auto"><option value="">All sections</option>${sections.map((n) => `<option value="${n}">Section ${n}</option>`).join("")}<option value="none">No section</option></select>
        <input type="text" id="sq" placeholder="Search ID or name" style="width:220px"></div>
        <p class="small muted" style="margin:6px 0 10px">Changing a section takes effect right away for exams the student hasn't started. It does not change an exam they already took.</p>
        <div class="scroll"><table><thead><tr><th>ID</th><th>Name</th><th>Section</th><th>Exams taken</th><th></th></tr></thead><tbody id="stb"></tbody></table></div></div>

      <div class="card"><h2>Replace the whole list (new term)</h2>
      <p class="small muted">Select the course grades sheet (everyone, gives "no section" to those missing from the section lists) and the section files from the student system, together. Section numbers are read from "اسم السكشن: سكشن N" or the file name.</p>
      <label class="btn">Choose files<input type="file" id="rf" multiple accept=".xls,.xlsx" hidden></label>
      <div id="rprev" style="margin-top:12px"></div></div>`;
    $("#rf").onchange = (ev) => previewRoster([...ev.target.files]);

    const draw = () => {
      const f = $("#sf").value, q = $("#sq").value.trim().toLowerCase();
      const list = st.filter((s) => (f === "" || (f === "none" ? s.section == null : s.section == f)) && (!q || s.student_id.includes(q) || s.name.toLowerCase().includes(q)));
      $("#stb").innerHTML = list.slice(0, 700).map((s) => `<tr><td>${esc(s.student_id)}</td><td class="rtl">${esc(s.name)}</td>
        <td><select data-sec="${esc(s.student_id)}" style="width:auto">${secOpts(s.section)}</select></td>
        <td>${attBy[s.student_id] || ""}</td>
        <td><button class="small danger" data-del="${esc(s.student_id)}">Remove</button></td></tr>`).join("");
      $$("[data-sec]").forEach((sel) => (sel.onchange = async () => {
        const id = sel.dataset.sec, val = sel.value === "" ? null : +sel.value;
        const { error } = await sb.from("students").update({ section: val }).eq("student_id", id);
        if (error) { toast("Error: " + error.message, 5000); return; }
        const s = st.find((x) => x.student_id === id); if (s) s.section = val;
        toast(`${id} → ${val == null ? "no section" : "section " + val}`);
      }));
      $$("[data-del]").forEach((b) => (b.onclick = async () => {
        const id = b.dataset.del, s = st.find((x) => x.student_id === id), n = attBy[id] || 0;
        if (!confirm(`Remove ${id} (${s?.name || ""}) from the list?` + (n ? `\n\nWARNING: this also deletes their ${n} exam attempt(s) and grade(s).` : "") + "\n\nThey will no longer be able to sign in.")) return;
        const { error } = await sb.from("students").delete().eq("student_id", id);
        if (error) { toast("Error: " + error.message, 5000); return; }
        toast(`Removed ${id}`); viewRoster();
      }));
    };
    $("#sf").onchange = draw; $("#sq").oninput = draw; draw();

    $("#nadd").onclick = async () => {
      const id = $("#nid").value.trim(), name = $("#nname").value.trim(), sec = $("#nsec").value;
      const msg = (t, k = "bad") => ($("#nmsg").innerHTML = `<div class="notice ${k} small">${esc(t)}</div>`);
      if (!/^\d{5,}$/.test(id)) return msg("Student ID must be digits only (the part before @ in their university email).");
      if (!name) return msg("Enter the student's name.");
      const { error } = await sb.from("students").insert({ student_id: id, name, section: sec === "" ? null : +sec });
      if (error) return msg(/duplicate|unique/i.test(error.message) ? `${id} is already on the list — search for it below to change the section.` : error.message);
      await viewRoster(); $("#nmsg").innerHTML = `<div class="notice ok small">Added ${esc(id)} — they can sign in with ${esc(id)}@${esc(CFG.ALLOWED_DOMAIN)}</div>`;
    };
  }

  async function previewRoster(files) {
    const all = new Map(); const report = [];
    const sectionFiles = [], otherFiles = [];
    for (const f of files) {
      const wb = XLSX.read(await f.arrayBuffer());
      const aoa = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: "", raw: false });
      let sec = null;
      for (const r of aoa) for (const c of r) { const m = String(c).match(/سكشن\s*(\d+)|section\s*(\d+)/i); if (m && sec == null) sec = +(m[1] || m[2]); }
      if (sec == null) { const m = f.name.match(/sec(?:tion)?[_\s-]*(\d+)/i); if (m) sec = +m[1]; }
      const hi = aoa.findIndex((r) => r.some((c) => /كود الطالب|student id/i.test(String(c))));
      if (hi < 0) { report.push(`${f.name}: no "كود الطالب" column — skipped`); continue; }
      const idC = aoa[hi].findIndex((c) => /كود الطالب|student id/i.test(String(c)));
      const nmC = aoa[hi].findIndex((c) => /اسم الطالب|name/i.test(String(c)));
      const list = aoa.slice(hi + 1).map((r) => ({ id: String(r[idC]).trim().replace(/\.0$/, ""), name: String(r[nmC] ?? "").trim() })).filter((x) => /^\d{5,}$/.test(x.id));
      (sec != null && !/grade|درجات/i.test(f.name) ? sectionFiles : otherFiles).push({ f, sec, list });
    }
    otherFiles.forEach(({ f, list }) => { list.forEach((x) => all.set(x.id, { student_id: x.id, name: x.name, section: null })); report.push(`${f.name}: ${list.length} students (full course list)`); });
    sectionFiles.forEach(({ f, sec, list }) => { list.forEach((x) => all.set(x.id, { student_id: x.id, name: all.get(x.id)?.name || x.name, section: sec })); report.push(`${f.name}: section ${sec}, ${list.length} students`); });
    const rows = [...all.values()];
    const none = rows.filter((r) => r.section == null).length;
    $("#rprev").innerHTML = `<div class="notice ok">${report.map(esc).join("<br>")}</div>
      <p><b>${rows.length}</b> students total · <b>${none}</b> without a section.</p>
      <p class="small muted">Students not in these files will be removed (unless they already have an exam attempt).</p>
      <button class="primary" id="rimp" ${rows.length ? "" : "disabled"}>Replace list</button>`;
    $("#rimp").onclick = async () => {
      try { const r = must(await sb.rpc("admin_import_roster", { p_rows: rows })); toast(`Saved — ${r.total} students`); await loadBasics(); viewRoster(); }
      catch (e) { toast("Error: " + e.message, 5000); }
    };
  }

  boot().catch((e) => { console.error(e); app.innerHTML = `<div class="wrap"><div class="card notice bad">${esc(e.message || e)}</div></div>`; });
})();
