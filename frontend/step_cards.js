// step_cards.js (owner: B): show each checked step as a card during the call, with its source.
// The AI calls the silent tool show_step(step_id) before it says a step. The ID can only be one of
// the steps in backend/playbook.json, so every card the user sees comes from a checked source.
(function () {
  let playbook = null;   // { steps: [...], sources: {id: {title, url, license}} }
  let count = 0;
  let lang = "en";       // language the AI is speaking right now (from its transcript)
  let recentAi = "";

  // Simple check: German letters or several common German words in the AI's recent words
  function detectLang(text) {
    if (/[äöüß]/i.test(text)) return "de";
    const hits = (text.toLowerCase().match(/\b(sie|und|bitte|ich|ist|nicht|der|die|das|ein|eine|unter|wasser|jetzt)\b/g) || []).length;
    const enHits = (text.toLowerCase().match(/\b(you|and|please|the|is|not|under|water|now|your)\b/g) || []).length;
    return hits > enHits ? "de" : "en";
  }
  const T = {
    en: { step: "Step", level: "Level", noTools: "no tools", checked: "✓ Checked step", source: "Source", tip: "Tip" },
    de: { step: "Schritt", level: "Stufe", noTools: "ohne Werkzeug", checked: "✓ Geprüfter Schritt", source: "Quelle", tip: "Tipp" },
  };

  fetch("/api/playbook").then((r) => r.json()).then((pb) => { playbook = pb; }).catch(() => {});

  // Styles live here so C's style.css stays untouched
  const css = document.createElement("style");
  css.textContent = `
    #step-card { display: flex; flex-direction: column; gap: 6px; padding: 10px 12px; border: 2.5px solid var(--ink, #242B48);
      border-radius: 16px; background: #FFFFFF; color: var(--ink, #242B48); box-shadow: 3px 3px 0 var(--ink, #242B48);
      animation: stepIn .35s ease-out; }
    #step-card .sc-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 12px; font-weight: 800;
      letter-spacing: .06em; text-transform: uppercase; }
    #step-card .sc-level { padding: 2px 8px; border-radius: 999px; border: 2px solid var(--ink, #242B48); background: var(--yellow, #FFD84D); }
    #step-card .sc-check { color: #1D7A46; }
    #step-card .sc-text { margin: 0; font-weight: 700; font-size: 16px; line-height: 1.3; }
    #step-card .sc-src { margin: 0; font-size: 12px; color: #4A5070; }
    #step-card .sc-tip { color: var(--ink, #242B48); font-weight: 600; }
    @keyframes stepIn { from { transform: translateY(8px); opacity: 0; } to { transform: none; opacity: 1; } }
  `;
  document.head.append(css);

  function shortSource(title) {
    // "iFixit: How to Clean a PVC P-Trap" -> "iFixit"
    return (title || "").split(":")[0].trim();
  }

  function showStep(stepId) {
    if (!playbook) return;
    const step = (playbook.steps || []).find((s) => s.id === stepId);
    if (!step) return;
    count += 1;

    let card = document.getElementById("step-card");
    if (!card) {
      card = document.createElement("div");
      card.id = "step-card";
      card.setAttribute("role", "status");
      const top = document.querySelector("#call-screen .now-top");
      if (top) top.after(card); else (document.getElementById("call-screen") || document.body).append(card);
    }
    const names = (step.sources || [])
      .map((id) => playbook.sources && playbook.sources[id] && shortSource(playbook.sources[id].title))
      .filter(Boolean);
    const t = T[lang];
    const de = lang === "de";
    card.innerHTML = `
      <div class="sc-top"><span class="sc-level"></span><span class="sc-check"></span></div>
      <p class="sc-text"></p>
      <p class="sc-src sc-tip" hidden></p>
      <p class="sc-src sc-from"></p>`;
    card.querySelector(".sc-level").textContent = `${t.step} ${count} · ${t.level} ${step.level}${step.level === 1 ? " · " + t.noTools : ""}`;
    card.querySelector(".sc-check").textContent = t.checked;
    card.querySelector(".sc-text").textContent = (de && step.text_de) || step.text;
    const tip = (de && step.own_rule_de) || step.own_rule;
    if (tip) { const el = card.querySelector(".sc-tip"); el.textContent = `${t.tip}: ${tip}`; el.hidden = false; }
    card.querySelector(".sc-from").textContent = names.length ? `${t.source}: ${[...new Set(names)].join(", ")}` : "";
    // restart the pop-in animation
    card.style.animation = "none"; void card.offsetWidth; card.style.animation = "";

    const chip = document.getElementById("step-chip");
    if (chip) chip.textContent = `Step ${count}`;
  }

  function hideCard() {
    const card = document.getElementById("step-card");
    if (card) card.remove();
  }

  window.addEventListener("call:ai-text", (e) => {
    recentAi = (recentAi + " " + ((e.detail && e.detail.text) || "")).slice(-200);
    lang = detectLang(recentAi);
  });

  // The AI answers in the user's language, so the user's words also decide (helps for the first card,
  // which often comes before the AI has said anything)
  window.addEventListener("call:user-text", (e) => {
    const text = (e.detail && e.detail.text) || "";
    if (text.trim().split(/\s+/).length >= 3) lang = detectLang(text);
  });

  window.addEventListener("call:connecting", () => {
    count = 0;
    lang = "en"; recentAi = "";
    hideCard();
    const chip = document.getElementById("step-chip");
    if (chip) chip.textContent = "Live";
  });
  window.addEventListener("call:tool", (e) => {
    const { name, args } = e.detail || {};
    if (name === "show_step") showStep(args && args.step_id);
    if (name === "escalate_safety") hideCard();   // no repair steps after a danger
  });
  window.addEventListener("call:safety-net", hideCard);

  // For testing in the console: StepCards.show("hand_tighten") or StepCards.show("hand_tighten", "de")
  window.StepCards = { show: (id, l) => { if (l) lang = l; showStep(id); } };
})();
