// End of call + report page. Owner: C.
//
// Flow (contract/api.md):
//   End call -> "Did it work?" buttons -> POST /api/decision (the user's tap is the final status)
//   -> POST /api/summary (with transcript) -> GET /case/{id}/report -> report page.
//
// Also:
//   /app/?case=<id>   opens the report of an earlier call (shareable link for plumber or landlord)
//   /app/?demo        shows the report with example data, no backend needed
//
// Needs in index.html after app.js: report.js
// Listens for: "call:finished" (detail: { sessionId, transcript }) sent by app.js when the user ends the call.

(function () {
  const $ = (id) => document.getElementById(id);

  const STATUS = {
    solved:     { title: "Fixed",           sub: "You checked it yourself. No plumber needed." },
    not_solved: { title: "Needs a plumber", sub: "Send this summary, so they come once and with the right parts." },
    unsure:     { title: "Not sure yet",    sub: "Send this summary to your plumber or landlord to be safe." },
    in_progress:{ title: "Not finished",    sub: "The call ended before a decision." },
  };
  const URGENCY = {
    high:    "Urgent",
    medium:  "Plumber soon",
    low:     "Can wait",
    unknown: "Urgency unknown",
  };

  let current = { sessionId: null, transcript: [] };

  // ---------- helpers ----------
  function show(id) {
    ["welcome-screen", "setup-screen", "persona-screen", "call-screen", "safety-screen", "emergency-screen",
     "decision-screen", "report-loading", "report-screen"].forEach((s) => {
      const el = $(s);
      if (el) el.hidden = s !== id;
    });
    window.scrollTo(0, 0);
  }

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = text;
    return e;
  }

  async function post(url, body) {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`${url} answered ${res.status}`);
    return res.json().catch(() => ({}));
  }

  async function get(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url} answered ${res.status}`);
    return res.json();
  }

  // ---------- 1. Decision ----------
  window.addEventListener("call:finished", (e) => {
    current = { sessionId: e.detail.sessionId, transcript: e.detail.transcript || [] };
    show("decision-screen");
  });

  document.querySelectorAll("[data-decision]").forEach((btn) => {
    btn.addEventListener("click", () => finish(btn.dataset.decision));
  });

  async function finish(status) {
    show("report-loading");
    $("loading-text").textContent = "Mama is writing the summary for your plumber…";
    const id = current.sessionId;
    try {
      await post("/api/decision", { session_id: id, status });
    } catch (err) {
      console.warn("Decision not saved:", err.message);
    }
    let summaryFailed = false;
    try {
      await post("/api/summary", { session_id: id, transcript: current.transcript });
    } catch (err) {
      console.warn("Summary failed:", err.message);
      summaryFailed = true;
    }
    await loadReport(id, { summaryFailed, retryStatus: status });
  }

  // Used by mama.js: after a safety stop the report is made without the "Did it work?" screen.
  window.Report = {
    show,
    renderTenant(report) { render(report, {}); },
    finishWith(sessionId, transcript, status) {
      current = { sessionId, transcript: transcript || [] };
      return finish(status);
    },
  };

  // ---------- 2. Load ----------
  async function loadReport(id, opts = {}) {
    try {
      const report = await get(`/case/${encodeURIComponent(id)}/report`);
      // ?case=<id>&for=landlord|plumber opens B's handover report instead of the tenant's report
      if (window.Handover && window.Handover.mode()) window.Handover.render(report);
      else render(report, opts);
    } catch (err) {
      show("report-loading");
      $("loading-text").textContent = "Could not load the report. Check that the backend is running, then try again.";
      const retry = $("loading-retry");
      retry.hidden = false;
      retry.onclick = () => { retry.hidden = true; loadReport(id, opts); };
    }
  }

  // ---------- 3. Render ----------
  function render(r, opts = {}) {
    const s = r.summary || {};
    const status = r.final_status || s.status || "unsure";
    const info = STATUS[status] || STATUS.unsure;
    const urgency = s.urgency || "unknown";
    const safety = (r.events || []).filter((e) => e.type === "escalate_safety");
    const root = $("report-content");
    root.replaceChildren();

    // Header
    const head = el("header", `report-head status-${status}`);
    head.append(el("p", "report-kicker", "Your repair summary"));
    head.append(el("h1", "report-title", info.title));
    head.append(el("p", "report-sub", info.sub));
    const pills = el("div", "pills");
    if (!(status === "solved" && urgency === "unknown")) {
      pills.append(el("span", `pill urgency-${urgency}`, URGENCY[urgency] || urgency));
    }
    if (s.location) pills.append(el("span", "pill pill-plain", s.location));
    head.append(pills);
    root.append(head);

    // Money (C). Solved: what the user saved. Not solved: B's price checklist below (impact.js) replaces
    // the old "Fair price check" text, so the report does not say the same thing twice.
    // €126 = AK OÖ survey Nov 2025: average €90 per working hour + average €36 travel.
    if (status === "solved") {
      const money = el("section", "money money-saved");
      money.append(el("p", "money-big", "You saved about €126"));
      money.append(el("p", null, "That's a typical plumber call-out in Austria: about one hour of work plus travel. You fixed it yourself."));
      root.append(money);
    }

    // "Before you call a plumber" price checklist (B, impact.js)
    if (window.Impact) {
      const tips = window.Impact.section(status);
      if (tips) root.append(tips);
    }

    // Safety stop
    if (safety.length) {
      const box = el("section", "safety-note");
      box.append(el("h2", null, "Mama stopped the repair for your safety"));
      safety.forEach((e) => box.append(el("p", null, e.reason || "Safety stop")));
      root.append(box);
    }

    // AI and user disagree
    if (r.ai_status && r.user_status && r.ai_status !== r.user_status) {
      root.append(el("p", "disagree",
        `Mama thought: ${label(r.ai_status)}. You decided: ${label(r.user_status)}. Your answer counts.`));
    }

    // Summary failed: say so, offer retry, still show what we have
    if (opts.summaryFailed || !r.summary) {
      const warn = el("section", "warn");
      warn.append(el("p", null, "The written summary is not ready yet. Below is everything Mama recorded during the call."));
      if (current.sessionId) {
        const b = el("button", "btn-secondary", "Try the summary again");
        b.onclick = () => finish(opts.retryStatus || r.user_status || "unsure");
        warn.append(b);
      }
      root.append(warn);
    }

    // What's wrong
    if (s.problem_summary || s.current_state) {
      const sec = section("What's going on");
      if (s.problem_summary) sec.append(el("p", "lead", s.problem_summary));
      if (s.current_state) sec.append(el("p", "muted", `Right now: ${s.current_state}`));
      root.append(sec);
    }

    // Photos
    const frames = (r.keyframes && r.keyframes.length ? r.keyframes : s.keyframes || []).filter((k) => k.url || k.file);
    if (frames.length) {
      const sec = section("Photos from the call");
      const grid = el("div", "frames");
      frames.forEach((k) => {
        const fig = el("figure");
        const img = el("img");
        img.alt = k.caption || "Photo from the call";
        img.loading = "lazy";
        img.src = k.url || "";
        img.onerror = () => { img.replaceWith(el("div", "frame-missing", "Photo not available")); };
        img.loading = "eager";   // marks are drawn when the image has loaded
        if (window.FrameMarks && k.marks && k.marks.length) window.FrameMarks.draw(img, k.marks);
        fig.append(img);
        fig.append(el("figcaption", null, [k.time, k.caption].filter(Boolean).join("  ")));
        grid.append(fig);
      });
      sec.append(grid);
      if (frames.some((k) => k.marks && k.marks.length)) {
        sec.append(el("p", "muted", "Red circles: where the AI thinks the problem is. Position approximate, please check on site."));
      }
      root.append(sec);
    }

    // What was tried
    const tried = s.tried && s.tried.length ? s.tried
      : (r.events || []).filter((e) => e.type === "user_action").map((e) => e.what);
    if (tried.length) root.append(listSection("What you already tried", tried));

    // Timeline
    const timeline = s.timeline && s.timeline.length ? s.timeline : eventsToTimeline(r.events || []);
    if (timeline.length) {
      const sec = section("What happened");
      const ol = el("ol", "timeline");
      timeline.forEach((t) => {
        const li = el("li");
        li.append(el("span", "t", t.time || ""));
        li.append(el("span", null, t.event || ""));
        ol.append(li);
      });
      sec.append(ol);
      root.append(sec);
    }

    // (The technical part for the plumber is in the landlord/plumber report, handover.js.)

    // Unknowns
    if (s.uncertainties && s.uncertainties.length) {
      root.append(listSection("What Mama could not check", s.uncertainties, "unknowns"));
    }

    // Actions
    const actions = el("div", "report-actions");
    actions.style.gridTemplateColumns = "repeat(2, minmax(0, 1fr))";
    // Each button opens the report for that person first (B, handover.js); it is sent from there
    const sendTo = (who) => () => {
      if (!window.Handover) { shareReport(r, info, urgency); return; }
      window.Handover.open(r, who);
    };
    const toLandlord = el("button", "btn-primary", "Report for my landlord");
    toLandlord.onclick = sendTo("landlord");
    const toPlumber = el("button", "btn-primary", "Report for a plumber");
    toPlumber.onclick = sendTo("plumber");
    const print = el("button", "btn-secondary", "Save as PDF");
    print.onclick = () => window.print();
    const again = el("button", "btn-ghost", "Start another call");
    again.onclick = () => { window.location.href = window.location.pathname; };
    actions.append(toLandlord, toPlumber, print, again);
    if (status === "solved") {
      const note = el("p", "muted", "Fixed? You can still let your landlord know.");
      note.style.gridColumn = "1 / -1";
      note.style.margin = "0";
      actions.prepend(note);
    }
    root.append(actions);
    root.append(el("p", "fineprint", "Made with Mama, an AI assistant. It does not replace a professional plumber."));

    buildPrintSheet(r, s, status, urgency, safety, frames, tried);
    show("report-screen");
  }

  // ---------- "Save as PDF": one plain page for the plumber (only this is printed) ----------
  function buildPrintSheet(r, s, status, urgency, safety, frames, tried) {
    let sheet = $("print-sheet");
    if (!sheet) {
      sheet = el("article");
      sheet.id = "print-sheet";
      $("report-screen").append(sheet);
    }
    sheet.replaceChildren();
    const STATUS_PRINT = { solved: "Fixed by the tenant", not_solved: "Needs a plumber", unsure: "Not sure", in_progress: "Not finished" };
    const today = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

    const head = el("header", "ps-head");
    head.append(el("h1", null, "Plumbing job summary"));
    head.append(el("p", null, `${today}${r.case_id ? " · Case " + String(r.case_id).slice(0, 8) : ""}`));
    sheet.append(head);

    const facts = el("dl", "ps-facts");
    const fact = (k, v) => { if (!v) return; facts.append(el("dt", null, k)); facts.append(el("dd", null, v)); };
    fact("Status", STATUS_PRINT[status] || status);
    fact("Urgency", urgency === "unknown" ? "" : URGENCY[urgency]);
    fact("Where", s.location);
    sheet.append(facts);

    if (safety.length) {
      const box = el("p", "ps-safety");
      box.textContent = "SAFETY STOP: " + safety.map((e) => e.reason || "danger").join("; ");
      sheet.append(box);
    }

    const block = (title, text) => {
      if (!text) return;
      sheet.append(el("h2", null, title));
      sheet.append(el("p", null, text));
    };
    const list = (title, items) => {
      if (!items || !items.length) return;
      sheet.append(el("h2", null, title));
      const ul = el("ul");
      items.forEach((t) => ul.append(el("li", null, t)));
      sheet.append(ul);
    };
    block("Problem", s.plumber_terms || s.problem_summary || "Not recorded.");
    block("Right now", s.current_state);
    list("Already tried by the tenant", tried);
    list("Likely parts or tools", s.likely_parts_tools);
    list("Not checked", s.uncertainties);

    const pics = frames.slice(0, 4);
    if (pics.length) {
      sheet.append(el("h2", null, "Photos"));
      const grid = el("div", "ps-photos");
      pics.forEach((k) => {
        const fig = el("figure");
        const img = el("img");
        img.src = k.url || "";
        img.alt = k.caption || "Photo";
        img.onerror = () => fig.remove();
        fig.append(img, el("figcaption", null, k.caption || ""));
        grid.append(fig);
      });
      sheet.append(grid);
    }

    const link = r.case_id ? `${window.location.origin}${window.location.pathname}?case=${encodeURIComponent(r.case_id)}` : "";
    sheet.append(el("p", "ps-foot",
      `Made with Mama, an AI helper, from a video call with the tenant. The tenant confirmed the status. Not a professional inspection.${link ? " Online version: " + link : ""}`));
  }

  function section(title) {
    const sec = el("section", "card");
    sec.append(el("h2", null, title));
    return sec;
  }

  function listSection(title, items, cls) {
    const sec = section(title);
    if (cls) sec.classList.add(cls);
    const ul = el("ul");
    items.forEach((i) => ul.append(el("li", null, i)));
    sec.append(ul);
    return sec;
  }

  function label(status) {
    return (STATUS[status] || { title: status }).title.toLowerCase();
  }

  function eventsToTimeline(events) {
    const words = {
      log_finding: (e) => e.what,
      user_action: (e) => e.what,
      capture_keyframe: (e) => `Photo: ${e.caption || ""}`,
      escalate_safety: (e) => `Safety stop: ${e.reason || ""}`,
      set_status: (e) => `Mama's view: ${label(e.status)}`,
      user_decision: (e) => `Your answer: ${label(e.status)}`,
    };
    return events.filter((e) => words[e.type]).map((e) => ({ time: e.time || "", event: words[e.type](e) }));
  }

  // ---------- Share ----------
  async function shareReport(r, info, urgency) {
    const s = r.summary || {};
    const link = r.case_id ? `${window.location.origin}${window.location.pathname}?case=${encodeURIComponent(r.case_id)}` : "";
    const lines = [
      `Repair summary: ${info.title} (${URGENCY[urgency] || urgency})`,
      s.location ? `Where: ${s.location}` : "",
      s.problem_summary ? `Problem: ${s.problem_summary}` : "",
      s.current_state ? `Right now: ${s.current_state}` : "",
      s.tried && s.tried.length ? `Already tried: ${s.tried.join("; ")}` : "",
      s.plumber_terms ? `For the plumber: ${s.plumber_terms}` : "",
      s.likely_parts_tools && s.likely_parts_tools.length ? `Likely parts: ${s.likely_parts_tools.join(", ")}` : "",
      link ? `Photos and details: ${link}` : "",
    ].filter(Boolean);
    const text = lines.join("\n");
    try {
      if (navigator.share) {
        await navigator.share({ title: "Repair summary", text });
        return;
      }
      await navigator.clipboard.writeText(text);
      toast("Copied. Paste it into a message to your plumber or landlord.");
    } catch (err) {
      if (err && err.name === "AbortError") return;
      toast("Could not share. Use Save as PDF instead.");
    }
  }

  function toast(msg) {
    const t = $("toast");
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => { t.hidden = true; }, 3500);
  }

  // ---------- Open a report directly ----------
  const params = new URLSearchParams(window.location.search);
  if (!params.has("demo") && params.get("case")) {
    show("report-loading");
    $("loading-text").textContent = "Loading the report…";
    loadReport(params.get("case"));
  }

  // Example data in the format of GET /case/{id}/report (from backend/samples/fake_call.json)
  const DEMO_REPORT = {
    case_id: "demo",
    final_status: "not_solved",
    ai_status: "not_solved",
    user_status: "not_solved",
    events: [
      { time: "00:05", type: "log_finding", what: "Water dripping from the trap under the kitchen sink", where: "joint between pipe and trap", confidence: "high" },
      { time: "00:20", type: "capture_keyframe", file: "frame_01.jpg", caption: "Drip at the trap joint" },
      { time: "00:45", type: "user_action", what: "Closed the shut-off valve under the sink" },
      { time: "01:30", type: "user_action", what: "Tightened the slip nut by hand" },
      { time: "02:10", type: "log_finding", what: "Joint still slightly damp after tightening", where: "joint between pipe and trap", confidence: "medium" },
      { time: "02:20", type: "capture_keyframe", file: "frame_02.jpg", caption: "Damp joint after tightening" },
      { time: "03:00", type: "set_status", status: "not_solved" },
      { time: "03:10", type: "user_decision", status: "not_solved" },
    ],
    keyframes: [
      { file: "frame_01.jpg", caption: "Drops falling at the upper joint", time: "00:20", url: "samples/frame_01.jpg" },
      { file: "frame_02.jpg", caption: "Paper towel test at the joint", time: "02:20", url: "samples/frame_02.jpg" },
    ],
    summary: {
      status: "not_solved",
      problem_summary: "Water drips from the joint where the drain pipe meets the trap under the kitchen sink.",
      plumber_terms: "Leak at the slip joint between tailpiece and P-trap. Slip nut hand-tightened, joint still damp. Washer likely worn or misaligned.",
      location: "Under the kitchen sink, joint between pipe and trap",
      timeline: [
        { time: "00:05", event: "Drip seen at the trap joint" },
        { time: "00:45", event: "Tenant closed the shut-off valve" },
        { time: "01:30", event: "Tenant tightened the slip nut by hand" },
        { time: "02:10", event: "Joint still slightly damp" },
      ],
      tried: ["Closed the shut-off valve under the sink", "Tightened the slip nut by hand"],
      current_state: "Water is off under the sink. The joint is still slightly damp.",
      likely_parts_tools: ["Slip joint washer", "Slip nut"],
      urgency: "medium",
      uncertainties: ["Could not see the lower connection behind the trap"],
      keyframes: [],
    },
  };
  if (params.has("demo")) {
    if (window.Handover && window.Handover.mode()) window.Handover.render(DEMO_REPORT);
    else render(DEMO_REPORT);
  }
})();
