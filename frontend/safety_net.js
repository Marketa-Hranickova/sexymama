/**
 * safety_net.js - safety stop that does NOT depend on the AI (owner: B).
 *
 * Listens to what the USER says (call:user-text from engine.js). If a danger word
 * from backend/safety_rules.json appears (socket, gas, spraying, ceiling...), it:
 *   1. shows the red safety screen right away,
 *   2. tells the AI in the live call to stop guiding the repair,
 *   3. records a safety stop in the case (so it is in the report).
 * Each danger category fires only once per call.
 *
 * Camera check: every VISION_EVERY_MS (20 s) a snapshot goes to POST /api/vision_check (backend/vision.py).
 *   "caution" (electrics visible)            -> yellow banner + the AI asks if water is near it
 *   "stop" (water near electrics / spraying) -> the same red stop as above
 * Load after app.js in index.html.
 */
(function () {
  let rules = [];          // [{ id, reason, regexes: [RegExp] }]
  let buffer = "";         // last part of what the user said (pieces arrive in small chunks)
  let fired = new Set();   // categories already triggered in this call

  // Lowercase and write umlauts as ae/oe/ue/ss, like the patterns in safety_rules.json
  function normalize(text) {
    return text.toLowerCase()
      .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss");
  }

  async function loadRules() {
    try {
      const res = await fetch("/api/safety_rules");
      const data = await res.json();
      rules = data.categories.map((c) => ({
        id: c.id,
        reason: c.reason,
        regexes: c.patterns.map((p) => new RegExp(p, "i")),
      }));
    } catch (err) {
      console.error("Safety net: could not load rules", err);
    }
  }

  function trigger(rule, word) {
    fired.add(rule.id);
    const reason = `Safety net: you mentioned "${word}" (${rule.reason}).`;

    // 1. Show the red stop screen (same screen as the AI's escalate_safety)
    const reasonEl = document.getElementById("safety-reason");
    const screen = document.getElementById("safety-screen");
    if (reasonEl) reasonEl.textContent = reason;
    if (screen) screen.hidden = false;

    // 2. Tell the AI, so its voice says the same thing
    try {
      if (window.Engine && Engine.client) {
        Engine.client.sendTextMessage(
          `[SAFETY NET - automatic message, not from the user] The user mentioned "${word}" (${rule.reason}). ` +
          "Treat this as a safety stop now: call escalate_safety, say the warning briefly and give no repair steps."
        );
      }
    } catch (err) {
      console.error("Safety net: could not message the AI", err);
    }

    // 3. Record it in the case (sessionId comes from app.js). Camera stops are recorded by the backend.
    const id = typeof sessionId !== "undefined" ? sessionId : null;
    if (id && rule.id !== "camera") {
      fetch("/api/tool", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ session_id: id, name: "escalate_safety", args: { reason } }),
      }).catch((err) => console.error("Safety net: could not record", err));
    }

    window.dispatchEvent(new CustomEvent("call:safety-net", { detail: { category: rule.id, word, reason } }));
  }

  function check() {
    const text = normalize(buffer);
    for (const rule of rules) {
      if (fired.has(rule.id)) continue;
      for (const re of rule.regexes) {
        const m = text.match(re);
        if (m) { trigger(rule, m[0]); break; }
      }
    }
  }

  window.addEventListener("call:user-text", (e) => {
    buffer = (buffer + " " + (e.detail.text || "")).slice(-400);
    check();
  });

  // ---------- camera check ----------
  const VISION_EVERY_MS = 20000;   // one snapshot every 20 s (API rate limits)
  let visionTimer = null;
  let cautionShown = false;

  function showCaution(what) {
    if (cautionShown) return;
    cautionShown = true;
    let banner = document.getElementById("safety-caution");
    if (!banner) {
      banner = document.createElement("div");
      banner.id = "safety-caution";
      banner.setAttribute("role", "status");
      banner.style.cssText = "background:#FAC775;color:#412402;border-radius:12px;padding:12px 14px;margin:10px 0;font-weight:600;";
      const call = document.getElementById("call-screen");
      if (call) call.prepend(banner);
    }
    banner.textContent = `Careful: I can see ${what || "electrics"} on camera. Keep water away from it.`;
    try {
      if (window.Engine && Engine.client) {
        Engine.client.sendTextMessage(
          `[SAFETY NET - automatic camera check, not from the user] The camera shows ${what || "electrics"}. ` +
          "Ask the user right away whether any water is near it. If yes, call escalate_safety."
        );
      }
    } catch (err) {
      console.error("Safety net: could not message the AI", err);
    }
  }

  async function visionCheck() {
    const id = typeof sessionId !== "undefined" ? sessionId : null;
    let image = null;
    try {
      image = window.Engine ? Engine.snapshot() : null;   // throws if the camera is not ready yet
    } catch (err) {
      return;
    }
    if (!id || !image) return;
    try {
      const res = await fetch("/api/vision_check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ session_id: id, image }),
      });
      const r = await res.json();
      if (r.level === "stop" && !fired.has("camera")) {
        const word = r.spraying_water ? "spraying water" : `water near ${r.electrics_what || "electrics"}`;
        trigger({ id: "camera", reason: "seen on camera" }, word);
      } else if (r.level === "caution") {
        showCaution(r.electrics_what);
      } else if (r.level === "error") {
        console.warn("Safety net camera check failed:", r.error);
        setPaused(true);
        return;
      }
      if (r.level !== "skipped") setPaused(false);
    } catch (err) {
      console.warn("Safety net camera check failed:", err);
      setPaused(true);
    }
  }

  // Small grey note so the user knows when the camera check is not working (e.g. quota used up)
  function setPaused(paused) {
    let note = document.getElementById("vision-paused");
    if (!paused) { if (note) note.remove(); return; }
    if (note) return;
    note = document.createElement("p");
    note.id = "vision-paused";
    note.setAttribute("role", "status");
    note.style.cssText = "color:#5F5E5A;font-size:14px;margin:6px 0;";
    note.textContent = "Camera safety check paused. The spoken safety checks still work.";
    const call = document.getElementById("call-screen");
    if (call) call.append(note);
  }

  window.addEventListener("call:connected", () => {
    if (!visionTimer) visionTimer = setInterval(visionCheck, VISION_EVERY_MS);
  });
  window.addEventListener("call:ended", () => {
    clearInterval(visionTimer);
    visionTimer = null;
    setPaused(false);
  });

  // New call: reset
  window.addEventListener("call:connecting", () => {
    buffer = ""; fired = new Set(); cautionShown = false;
    const banner = document.getElementById("safety-caution");
    if (banner) banner.remove();
  });

  loadRules();
})();
