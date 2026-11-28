// Screens around the live call (owner: C). Design: "Pink Pony Plumbing".
//
// Start screens -> app.js starts the call (A's engine) -> live call screen -> "Did it work?" -> report (report.js).
// Uses A's events (call:connecting, call:connected, call:ai-text, call:user-text, call:tool, call:ended, call:error)
// and A's globals from app.js (sessionId, transcript). app.js reads Persona.current() when the call starts
// (ids: default | mama | daddy, same as A's persona.js and frontend/voices/).
(() => {
  const $ = (id) => document.getElementById(id);

  // ---------- Data ----------
  const PERSONAS = {
    default:   { name: "Mama",       short: "Mama",       tag: "Calm & clear",      quote: "“Okay, one step at a time.”",   theme: "#FFD84D" },
    mama:      { name: "Sexy Mama",  short: "S. Mama",   tag: "Flirty & fabulous", quote: "“Ooh, confident grip, darling.”", theme: "#C8232C" },
    daddy:     { name: "Sexy Daddy", short: "S. Daddy", tag: "Smooth & steady",   quote: "“Nice and easy, champ.”",        theme: "#242B48" },
  };
  const PROBLEMS = [
    { key: "drip",    label: "Dripping tap",   sub: "drip, drip, drip",     d: "M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5s-3.5-4-4-6.5c-.5 2.5-2 4.9-4 6.5C6 11.1 5 13 5 15a7 7 0 0 0 7 7z" },
    { key: "drain",   label: "Drain blocked",  sub: "water won’t go down",  d: "M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0 M12 8a4 4 0 1 1 -4 4 M12 12h.01" },
    { key: "toilet",  label: "Toilet running", sub: "keeps refilling",      d: "M5 3h7v7H5z M3 10h18c0 4-3.5 7-8 7h-1.5l1 4h-5l1-4C5.5 17 3 14 3 10z" },
    { key: "weak",    label: "Weak tap",       sub: "barely a trickle",     d: "M3 8h9a3 3 0 0 1 3 3v2 M7 8V5 M4 5h6 M15 16v1 M15 19.5v1" },
    { key: "notsure", label: "Not sure",       sub: "just show Mama",       d: "M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0 M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3 M12 17h.01" },
  ];
  const LEVELS = [
    { key: "beginner",     label: "Beginner",     sub: "new to this" },
    { key: "intermediate", label: "Intermediate", sub: "some DIY" },
    { key: "advanced",     label: "Advanced",     sub: "handy" },
  ];
  const HAZARDS = {
    electrics: { label: "Water near electrics", sub: "sockets, switches, appliances", words: /electr|socket|plug|switch|appliance|cable|fuse|light|steckdose|strom/i,
      steps: ["Don’t touch switches, sockets or appliances near the water.", "Move away from the wet area and keep others away.", "Call your landlord or an emergency electrician now."] },
    burst: { label: "Burst pipe", sub: "spraying or gushing water", words: /burst|spray|gush|crack|flood|rohrbruch/i,
      steps: ["Keep away from the spray.", "Only if you can reach it safely and dry: turn off the main water valve.", "Call your landlord’s emergency line or an emergency plumber."] },
    ceiling: { label: "Bulging ceiling", sub: "sagging or dripping from above", words: /ceiling|decke|bulg|sag/i,
      steps: ["Move people and valuables out from under it.", "Don’t poke or drain it yourself.", "Call your landlord now and keep the room clear."] },
    gas: { label: "Gas smell", sub: "smells like rotten eggs", words: /gas/i,
      steps: ["Leave the building now. No switches, no flames.", "Call the gas emergency number from outside.", "Tell your landlord once you are safe."] },
  };
  const GENERIC_STOP = ["Stop the repair and keep away from the area.", "If it is safe, close the water valve.", "Call your landlord or a professional now."];

  // ---------- Mascot (from the design) ----------
  const FACE = {
    default: '<path d="M21 52 Q50 30 79 52 L77 59 Q50 41 23 59 Z" fill="#C8232C" stroke="#242B48" stroke-width="2.5" stroke-linejoin="round"/><circle cx="38" cy="47" r="1.8" fill="#FFF8E6"/><circle cx="50" cy="42" r="1.8" fill="#FFF8E6"/><circle cx="62" cy="47" r="1.8" fill="#FFF8E6"/><path d="M78 50 L89 44 L87 54 Z" fill="#C8232C" stroke="#242B48" stroke-width="2" stroke-linejoin="round"/><path d="M78 54 L88 59 L80 63 Z" fill="#C8232C" stroke="#242B48" stroke-width="2" stroke-linejoin="round"/><path d="M35 66 q5 -6 10 0" stroke="#242B48" stroke-width="3" fill="none" stroke-linecap="round"/><path d="M55 66 q5 -6 10 0" stroke="#242B48" stroke-width="3" fill="none" stroke-linecap="round"/><circle cx="33" cy="74" r="4.5" fill="#F2762E" opacity="0.6"/><circle cx="67" cy="74" r="4.5" fill="#F2762E" opacity="0.6"/><path d="M43 77 q7 7 14 0" stroke="#242B48" stroke-width="3" fill="none" stroke-linecap="round"/>',
    mama: '<path d="M29 59 q9 -7 18 -1 l-1 6 q-8 6 -16 0 z" fill="#242B48"/><path d="M71 59 q-9 -7 -18 -1 l1 6 q8 6 16 0 z" fill="#242B48"/><path d="M46 60 h8" stroke="#242B48" stroke-width="2.5"/><path d="M33 60 l5 -2" stroke="#FFD84D" stroke-width="1.6" stroke-linecap="round"/><path d="M57 60 l5 -2" stroke="#FFD84D" stroke-width="1.6" stroke-linecap="round"/><path d="M41 76 q4.5 -3.5 9 0 q4.5 -3.5 9 0 q-9 8 -18 0 z" fill="#C8232C" stroke="#242B48" stroke-width="2" stroke-linejoin="round"/><circle cx="63" cy="72" r="1.4" fill="#242B48"/><path d="M80 24 L82.5 30 L89 32 L82.5 34 L80 40 L77.5 34 L71 32 L77.5 30 Z" fill="#FFD84D" stroke="#242B48" stroke-width="1.8" stroke-linejoin="round"/>',
    daddy: '<path d="M28 57 h18 v4 q0 8 -9 8 q-9 0 -9 -8 z" fill="#242B48"/><path d="M54 57 h18 v4 q0 8 -9 8 q-9 0 -9 -8 z" fill="#242B48"/><path d="M46 58.5 h8" stroke="#242B48" stroke-width="2.5"/><path d="M56 50 q7 -4.5 14 0" stroke="#242B48" stroke-width="2.6" fill="none" stroke-linecap="round"/><path d="M36 76 q7 -6 14 -1 q7 -5 14 1 q-7 5 -14 1 q-7 4 -14 -1 z" fill="#242B48"/><path d="M44 82 q6 3 12 0" stroke="#242B48" stroke-width="2.5" fill="none" stroke-linecap="round"/><path d="M32 60 l5 -2" stroke="#F2762E" stroke-width="1.6" stroke-linecap="round"/>',
  };
  function mascot(persona, size) {
    return `<svg width="${size}" height="${size}" viewBox="0 0 100 100" aria-hidden="true">` +
      '<path d="M50 6 C50 6 18 44 18 64 A32 32 0 0 0 82 64 C82 44 50 6 50 6 Z" fill="#FFF8E6" stroke="#242B48" stroke-width="3.5" stroke-linejoin="round"/>' +
      (FACE[persona] || FACE.default) + "</svg>";
  }
  function paintMascots(root = document) {
    root.querySelectorAll(".mascot").forEach((m) => {
      m.innerHTML = mascot(m.dataset.persona || state.persona, m.dataset.size || 80);
    });
  }

  // ---------- State ----------
  const KEY = "mama.choice";
  const state = { persona: "default", need: "", level: "beginner" };
  try { Object.assign(state, JSON.parse(localStorage.getItem(KEY)) || {}); } catch (e) {}
  if (!PERSONAS[state.persona]) state.persona = "default";
  state.need = "";   // ask again every time
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ persona: state.persona, level: state.level })); } catch (e) {} };

  const show = (id) => window.Report.show(id);
  function toast(msg) {
    const t = $("toast");
    t.textContent = msg; t.hidden = false;
    clearTimeout(toast.timer); toast.timer = setTimeout(() => { t.hidden = true; }, 3500);
  }

  function applyPersona() {
    const p = PERSONAS[state.persona];
    document.body.dataset.persona = state.persona;
    document.querySelector('meta[name="theme-color"]').content = p.theme;
    document.querySelectorAll(".p-name").forEach((e) => { e.textContent = p.name; });
    document.querySelectorAll(".p-short").forEach((e) => { e.textContent = p.short; });
    paintMascots();
    fillTicker($("call-ticker"), ["Live call", "Hand only, no tools", `${p.name} is an AI`, "Stops if it’s risky"]);
  }

  function fillTicker(track, items) {
    track.replaceChildren();
    for (let i = 0; i < 4; i++) items.forEach((text) => {
      const s = document.createElement("span");
      s.textContent = text;
      s.insertAdjacentHTML("beforeend", '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z" fill="currentColor"/></svg>');
      track.append(s);
    });
  }
  document.querySelectorAll("[data-ticker]").forEach((t) => fillTicker(t, t.dataset.ticker.split("|")));

  // ---------- Start screens ----------
  $("go-setup").onclick = () => show("setup-screen");
  document.querySelectorAll("[data-back]").forEach((b) => { b.onclick = () => show(b.dataset.back); });

  function renderProblems() {
    const box = $("problems");
    box.replaceChildren();
    PROBLEMS.forEach((o, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "pick problem press" + (i === PROBLEMS.length - 1 ? " wide" : "");
      b.setAttribute("aria-pressed", String(state.need === o.key));
      b.innerHTML = `<svg class="i lg" viewBox="0 0 24 24"><path d="${o.d}"/></svg><span><strong></strong><span></span></span>`;
      b.querySelector("strong").textContent = o.label;
      b.querySelector("span span").textContent = o.sub;
      b.onclick = () => { state.need = o.key; renderProblems(); };
      box.append(b);
    });
    $("go-persona").disabled = !state.need;
    $("go-persona").textContent = state.need ? "Next: pick your helper" : "Pick a problem first";
  }
  function renderLevels() {
    const box = $("levels");
    box.replaceChildren();
    LEVELS.forEach((l) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "pick level press";
      b.setAttribute("aria-pressed", String(state.level === l.key));
      b.innerHTML = "<strong></strong><span></span>";
      b.querySelector("strong").textContent = l.label;
      b.querySelector("span").textContent = l.sub;
      b.onclick = () => { state.level = l.key; save(); renderLevels(); };
      box.append(b);
    });
  }
  $("go-persona").onclick = () => { if (state.need) show("persona-screen"); };

  function renderPersonas() {
    const box = $("personas");
    box.replaceChildren();
    Object.entries(PERSONAS).forEach(([key, p]) => {
      const on = state.persona === key;
      const b = document.createElement("button");
      b.type = "button";
      b.className = "pick persona press";
      b.setAttribute("aria-pressed", String(on));
      b.innerHTML = `<span class="tile tile-${key}"><span class="mascot" data-persona="${key}" data-size="72"></span></span>
        <span class="p-text"><strong></strong><span class="tag"></span><span class="quote"></span></span>
        <span class="radio">${on ? '<svg class="i" viewBox="0 0 24 24"><path d="m5 12 5 5L20 7"/></svg>' : ""}</span>`;
      b.querySelector("strong").textContent = p.name;
      b.querySelector(".tag").textContent = p.tag;
      b.querySelector(".quote").textContent = p.quote;
      b.onclick = () => { state.persona = key; save(); applyPersona(); renderPersonas(); playSample(key); };
      box.append(b);
    });
    paintMascots(box);
  }

  // Voice sample (A's clips in frontend/voices/), stopped before the call so the mic does not hear it
  const sample = new Audio();
  function playSample(key) {
    stopSample();
    // .wav = made by backend/make_voice_samples.py with the real call voice; .mp3 = A's old clip as a fallback
    sample.onerror = () => { sample.onerror = null; sample.src = `voices/${key}.mp3`; sample.play().catch(() => {}); };
    sample.src = `voices/${key}.wav?v=${Date.now()}`;   // no caching, so a new clip is heard at once
    sample.play().catch(() => {});
  }
  function stopSample() { sample.pause(); try { sample.currentTime = 0; } catch (e) {} }

  // ---------- Live call ----------
  let phase = "idle";          // idle | connecting | live | stopped | finished
  let seconds = 0, tick = null, snaps = 0;
  let aiTurn = "", freshTurn = true;

  function resetCall() {
    seconds = 0; snaps = 0; aiTurn = ""; freshTurn = true;
    $("call-timer").textContent = "0:00";
    $("snap-count").hidden = true;
    $("caption").textContent = "Say hi and point the camera at the problem.";
    $("you-said").hidden = true;
    $("status-badge").textContent = "in progress";
    $("level-label").textContent = (LEVELS.find((l) => l.key === state.level) || LEVELS[0]).label;
    $("reconnect").hidden = true;
  }

  // Runs after app.js's own click handler, which starts A's engine
  $("start-btn").addEventListener("click", () => {
    phase = "connecting";
    resetCall();
    $("connecting").hidden = false;
    $("connecting-text").textContent = `Calling ${PERSONAS[state.persona].name}…`;
    $("cancel-call").hidden = false;
    show("call-screen");
  });

  $("cancel-call").onclick = () => {
    phase = "idle";
    if (window.Engine) Engine.stop();
    show("persona-screen");
  };

  window.addEventListener("call:connected", () => {
    phase = "live";
    $("connecting").hidden = true;
    $("reconnect").hidden = true;
    clearInterval(tick);
    tick = setInterval(() => {
      seconds += 1;
      $("call-timer").textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
    }, 1000);
  });
  window.addEventListener("call:reconnecting", () => { $("reconnect").hidden = false; });

  window.addEventListener("call:error", (e) => {
    if (phase !== "connecting" && phase !== "live") return;
    $("connecting").hidden = false;
    $("connecting-text").textContent = "Could not connect. Check the backend and your internet, then try again.";
    console.warn("Call error:", e.detail && e.detail.msg);
  });

  // What the AI says (captions) and what the user says
  window.addEventListener("call:ai-text", (e) => {
    aiTurn = (freshTurn ? "" : aiTurn) + e.detail.text;
    freshTurn = false;
    const t = aiTurn.trim();
    $("caption").textContent = t.length > 220 ? "…" + t.slice(-220).replace(/^\S*\s/, "") : t;
    document.body.classList.add("speaking");
    clearTimeout(window.__spk); window.__spk = setTimeout(() => document.body.classList.remove("speaking"), 1200);
  });
  window.addEventListener("call:user-text", (e) => {
    freshTurn = true;
    const yt = $("you-text");
    yt.textContent = (($("you-said").hidden ? "" : yt.textContent) + e.detail.text).slice(-140);
    $("you-said").hidden = false;
  });
  // Clear the "you said" line when Mama starts a new answer
  window.addEventListener("call:ai-text", () => { if (aiTurn.length < 40) $("you-said").hidden = true; });

  // Photo for the report (same tool the AI uses, with the camera image)
  $("snap-btn").onclick = async () => {
    if (phase !== "live" || !window.Engine) return;
    const image = Engine.snapshot();
    if (!image) return;
    snaps += 1;
    $("snap-count").textContent = snaps; $("snap-count").hidden = false;
    $("flash").hidden = false; setTimeout(() => { $("flash").hidden = true; }, 260);
    try {
      await fetch("/api/tool", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ session_id: sessionId, name: "capture_keyframe", args: { caption: "Photo you took" }, image }) });
      toast("Photo saved for the report.");
    } catch (err) { toast("Photo not saved. Is the backend running?"); }
  };

  // "Done, next": tell the AI the step is done
  $("done-btn").onclick = () => {
    if (phase !== "live" || !Engine.client) return;
    try { Engine.client.sendTextMessage("I did that step. What should I do next?"); } catch (err) {}
    $("caption").textContent = "…";
  };

  // ---------- Safety ----------
  function hazardFrom(text) {
    return Object.keys(HAZARDS).find((k) => HAZARDS[k].words.test(text || ""));
  }
  function showStop(key, by, reason) {
    const hz = HAZARDS[key];
    $("hazard-by").textContent = by;
    $("hazard-label").textContent = hz ? hz.label : "Danger";
    $("safety-reason").textContent = reason || "";
    const ol = $("stop-steps");
    ol.replaceChildren();
    (hz ? hz.steps : GENERIC_STOP).forEach((text, i) => {
      const li = document.createElement("li");
      li.innerHTML = `<span class="n">${i + 1}</span><span></span>`;
      li.lastChild.textContent = text;
      ol.append(li);
    });
    show("safety-screen");
  }

  // The AI called escalate_safety: show the stop screen, keep the call open so Mama can say the warning
  window.addEventListener("call:tool", (e) => {
    const { name, args } = e.detail || {};
    if (name === "escalate_safety") {
      phase = "stopped";
      showStop(hazardFrom(args && args.reason), "Mama spotted", args && args.reason);
    }
  });

  // B's safety net (safety_net.js): words like "socket" or "gas", or the camera check, stop the call too
  window.addEventListener("call:safety-net", (e) => {
    const d = e.detail || {};
    phase = "stopped";
    showStop(hazardFrom(`${d.word || ""} ${d.reason || ""}`), d.category === "camera" ? "Camera check" : "Safety net", d.reason);
  });

  // The user reports a danger
  $("danger-btn").onclick = () => { $("danger-sheet").hidden = false; };
  $("close-danger").onclick = () => { $("danger-sheet").hidden = true; };
  Object.entries(HAZARDS).forEach(([key, h]) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "hazard press";
    b.innerHTML = "<strong></strong><span></span>";
    b.querySelector("strong").textContent = h.label;
    b.querySelector("span").textContent = h.sub;
    b.onclick = async () => {
      $("danger-sheet").hidden = true;
      phase = "stopped";
      if (window.Engine) Engine.stop();           // no more repair steps
      showStop(key, "You reported", "");
      try {
        await fetch("/api/tool", { method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ session_id: sessionId, name: "escalate_safety", args: { reason: `User reported: ${h.label}` } }) });
      } catch (err) {}
    };
    $("hazards").append(b);
  });

  $("stop-report").onclick = () => {
    phase = "finished";
    if (window.Engine) Engine.stop();
    window.Report.finishWith(sessionId, transcript, "not_solved");
  };
  $("stop-restart").onclick = () => { if (window.Engine) Engine.stop(); window.location.href = window.location.pathname; };

  // ---------- End of call ----------
  window.addEventListener("call:finished", () => {
    phase = "finished";
    clearInterval(tick);
    $("ended-line").textContent = `Call ended · ${$("call-timer").textContent}`;
    $("towel").checked = false; $("yes-btn").disabled = true; $("towel-hint").hidden = false;
    $("towel-label").classList.remove("on");
  });
  window.addEventListener("call:ended", () => {
    clearInterval(tick);
    // Dropped by the network (not by the user): go to "Did it work?" with what we have
    setTimeout(() => {
      if (phase === "live") {
        toast("The call dropped.");
        window.dispatchEvent(new CustomEvent("call:finished", { detail: { sessionId, transcript } }));
      }
    }, 0);
  });

  $("towel").onchange = () => {
    const on = $("towel").checked;
    $("yes-btn").disabled = !on;
    $("towel-hint").hidden = on;
    $("towel-label").classList.toggle("on", on);
  };

  // ---------- Go ----------
  window.Mama = {
    choice: () => ({ persona: state.persona, need: state.need, level: state.level }),
    personas: PERSONAS,
  };
  // Same interface as A's persona.js, which app.js uses when the call starts
  window.Persona = { current: () => state.persona, stopPreview: stopSample };

  renderProblems();
  renderLevels();
  renderPersonas();
  applyPersona();
  const params = new URLSearchParams(window.location.search);
  if (!params.has("demo") && !params.get("case")) show("welcome-screen");
})();
