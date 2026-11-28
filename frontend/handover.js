// handover.js (owner: B): the report for the LANDLORD or the PLUMBER.
// Opened with  /app/?case=<id>&for=landlord   or   /app/?case=<id>&for=plumber
// The tenant's own report (report.js) stays short and friendly; this one has everything a professional
// needs: location, problem (plain and technical), current state, what was tried, timeline, likely parts,
// what is unknown and only the relevant photos. No prices, no tips for the tenant.
(function () {
  const $ = (id) => document.getElementById(id);
  const URGENCY = { high: "Urgent", medium: "Soon", low: "Can wait", unknown: "Not known" };
  const STATUS = { solved: "Fixed by the tenant", not_solved: "Not fixed", unsure: "Not sure if fixed", in_progress: "Not finished" };
  const MAX_PHOTOS = 3;

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = text;
    return e;
  }

  let forced = null;   // set when the tenant opens the view from her own report
  function mode() {
    if (forced) return forced;
    const who = new URLSearchParams(window.location.search).get("for");
    return who === "landlord" || who === "plumber" ? who : null;
  }

  // Only the photos that help: photos with a circle first, then the latest ones. At most 3.
  function pickPhotos(frames) {
    const usable = frames.filter((k) => k.url || k.file);
    const marked = usable.filter((k) => k.marks && k.marks.length);
    const rest = usable.filter((k) => !(k.marks && k.marks.length)).reverse();
    return [...marked, ...rest].slice(0, MAX_PHOTOS)
      .sort((a, b) => String(a.time || "").localeCompare(String(b.time || "")));
  }

  function row(label, value) {
    if (!value) return null;
    const r = el("div", "ho-row");
    r.append(el("span", "ho-label", label), el("span", "ho-value", value));
    return r;
  }

  function card(title) {
    const sec = el("section", "card");
    sec.append(el("h2", null, title));
    return sec;
  }

  function list(title, items) {
    if (!items || !items.length) return null;
    const sec = card(title);
    const ul = el("ul");
    items.forEach((i) => ul.append(el("li", null, i)));
    sec.append(ul);
    return sec;
  }

  const css = document.createElement("style");
  css.textContent = `
    .ho-kicker { margin: 0; font-size: 12px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; color: #555; }
    .ho-title { margin: 2px 0 8px; font-size: 24px; line-height: 1.15; }
    .ho-facts { display: flex; flex-direction: column; gap: 4px; padding: 10px 12px; border: 2px solid #1A1A1A; border-radius: 6px; }
    .ho-row { display: grid; grid-template-columns: 110px 1fr; gap: 8px; font-size: 14px; }
    .ho-label { color: #555; }
    .ho-value { font-weight: 600; }
    .ho-urgent { color: #C8232C; }
  `;
  document.head.append(css);

  function render(r) {
    const who = mode();
    const s = r.summary || {};
    const root = $("report-content");
    root.replaceChildren();
    const status = r.final_status || s.status || "unsure";
    const urgency = s.urgency || "unknown";
    const safety = (r.events || []).filter((e) => e.type === "escalate_safety");
    const date = r.started_at ? new Date(r.started_at * 1000).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }) : "";

    // Header
    const head = el("header");
    head.append(el("p", "ho-kicker", who === "plumber" ? "Job details for the plumber" : "Repair request for the landlord"));
    head.append(el("h1", "ho-title", s.problem_summary || "Water problem in the flat"));
    const facts = el("div", "ho-facts");
    [
      row("Where", s.location),
      row("Status", STATUS[status] || status),
      row("Urgency", safety.length ? "Urgent (safety stop)" : URGENCY[urgency]),
      row("Reported", date),
    ].filter(Boolean).forEach((x) => facts.append(x));
    if (safety.length || urgency === "high") facts.querySelectorAll(".ho-value")[2]?.classList.add("ho-urgent");
    head.append(facts);
    root.append(head);

    // Safety stop
    if (safety.length) {
      const box = el("section", "safety-note");
      box.append(el("h2", null, "The repair was stopped for safety"));
      safety.forEach((e) => box.append(el("p", null, e.reason || "Safety stop")));
      root.append(box);
    }

    // The problem: technical words for the plumber, plain words for the landlord (plumber gets both)
    const prob = card("The problem");
    if (who === "plumber" && s.plumber_terms) prob.append(el("p", "lead", s.plumber_terms));
    if (s.problem_summary && !(who === "plumber" && s.plumber_terms)) prob.append(el("p", "lead", s.problem_summary));
    if (s.current_state) prob.append(el("p", "muted", `Right now: ${s.current_state}`));
    if (prob.childElementCount > 1) root.append(prob);

    const tried = list("Already tried by the tenant", s.tried);
    if (tried) root.append(tried);

    const parts = list(who === "plumber" ? "Likely parts or tools" : "Parts that may be needed", s.likely_parts_tools);
    if (parts) root.append(parts);

    // Photos (only the relevant ones)
    const photos = pickPhotos(r.keyframes && r.keyframes.length ? r.keyframes : []);
    if (photos.length) {
      const sec = card("Photos");
      const grid = el("div", "frames");
      photos.forEach((k) => {
        const fig = el("figure");
        const img = el("img");
        img.alt = k.caption || "Photo from the call";
        img.src = k.url || "";
        img.onerror = () => { img.replaceWith(el("div", "frame-missing", "Photo not available")); };
        if (window.FrameMarks && k.marks && k.marks.length) window.FrameMarks.draw(img, k.marks);
        fig.append(img);
        fig.append(el("figcaption", null, [k.time, k.caption].filter(Boolean).join("  ")));
        grid.append(fig);
      });
      sec.append(grid);
      if (photos.some((k) => k.marks && k.marks.length)) {
        sec.append(el("p", "muted", "Red circles: the place the tenant described. Position approximate."));
      }
      root.append(sec);
    }

    // Timeline
    if (s.timeline && s.timeline.length) {
      const sec = card("What happened during the call");
      const ol = el("ol", "timeline");
      s.timeline.forEach((t) => {
        const li = el("li");
        li.append(el("span", "t", t.time || ""), el("span", null, t.event || ""));
        ol.append(li);
      });
      sec.append(ol);
      root.append(sec);
    }

    const unknown = list("Not checked / unknown", s.uncertainties);
    if (unknown) root.append(unknown);

    if (!r.summary) {
      root.append(el("p", "warn", "The written summary is missing for this call. Please ask the tenant for details."));
    }

    // Actions (hidden when printed)
    const actions = el("div", "report-actions");
    if (forced) {
      // The tenant is looking at this before sending it
      actions.style.gridTemplateColumns = "repeat(2, minmax(0, 1fr))";
      const send = el("button", "btn-primary", who === "landlord" ? "Send to my landlord" : "Send to a plumber");
      send.style.gridColumn = "1 / -1";
      send.onclick = async () => {
        const ok = await share(r, who);
        if (ok === "copied") toast("Message copied. Paste it into an email or chat.");
        else if (!ok) toast("Could not share. Use Save as PDF instead.");
      };
      const print = el("button", "btn-secondary", "Save as PDF");
      print.onclick = () => window.print();
      const back = el("button", "btn-ghost", "Back to my report");
      back.onclick = () => { forced = null; if (window.Report) window.Report.renderTenant(r); };
      actions.append(send, print, back);
    } else {
      const print = el("button", "btn-primary", "Save as PDF");
      print.onclick = () => window.print();
      actions.append(print);
    }
    root.append(actions);
    root.append(el("p", "fineprint",
      "Made from a video call between the tenant and Mama, an AI assistant. Not checked by a professional; please check on site."));

    if (window.Report) window.Report.show("report-screen");
  }

  // ---------- Sharing from the tenant's report ----------
  function link(caseId, who) {
    return `${window.location.origin}${window.location.pathname}?case=${encodeURIComponent(caseId)}&for=${who}`;
  }

  function message(r, who) {
    const s = r.summary || {};
    const safety = (r.events || []).some((e) => e.type === "escalate_safety");
    const where = s.location ? ` (${s.location})` : "";
    const intro = who === "landlord"
      ? `Hello, I have a water problem in my flat${where}. ${safety ? "It is urgent: the repair had to be stopped for safety. " : ""}Could you please send a plumber?`
      : `Hello, I need a plumber for a water problem${where}.${safety ? " It is urgent." : ""} Could you tell me the price for the visit (hourly rate and travel) first?`;
    const lines = [intro, s.problem_summary ? `Problem: ${s.problem_summary}` : ""];
    if (r.case_id) lines.push(`All details and photos: ${link(r.case_id, who)}`);
    return lines.filter(Boolean).join("\n\n");
  }

  async function share(r, who) {
    const text = message(r, who);
    const title = who === "landlord" ? "Repair request" : "Plumber request";
    try {
      if (navigator.share) { await navigator.share({ title, text }); return true; }
      await navigator.clipboard.writeText(text);
      return "copied";
    } catch (err) {
      if (err && err.name === "AbortError") return true;
      return false;
    }
  }

  function toast(msg) {
    const t = $("toast");
    if (!t) return;
    t.textContent = msg; t.hidden = false;
    clearTimeout(toast.timer); toast.timer = setTimeout(() => { t.hidden = true; }, 3500);
  }

  // From the tenant's report: show the landlord/plumber version, with a Send button
  function open(r, who) {
    forced = who;
    render(r);
    window.scrollTo(0, 0);
  }

  window.Handover = { mode, render, share, link, open };
})();
