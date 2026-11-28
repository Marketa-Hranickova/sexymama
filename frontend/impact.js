// impact.js (owner: B): drip calculator on the report ("How much water does the drip waste?").
// The money box itself is C's (report.js). All numbers here come from public sources (shown under the box):
// - Drip volume: USGS drip calculator: 1 litre = about 4,000 drips (1/4 mL per drip).
// - Water price: Vienna 2026: water €2.27 per m³ + sewage €2.49 per m³ (wien.gv.at, ORF Wien).
(function () {
  const DRIPS_PER_LITRE = 4000;                   // USGS
  const EUR_PER_M3 = 2.27 + 2.49;                 // Vienna water + sewage, 2026

  const SOURCES = [
    ["USGS: Drip calculator", "https://water.usgs.gov/edu/activity-drip.html"],
    ["Wien Kanal: sewage fee per m³", "https://www.wien.gv.at/pdf/wienkanal/sgb-v-entgelte.pdf"],
    ["ORF Wien: water price per m³", "https://wien.orf.at/stories/3367736/"],
  ];

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = text;
    return e;
  }

  const css = document.createElement("style");
  css.textContent = `
    .impact .big { margin: 4px 0 2px; font-size: 26px; font-weight: 800; line-height: 1.1; }
    .impact .drip { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 10px; }
    .impact .drip input { width: 80px; min-height: 40px; font: inherit; font-size: 18px; padding: 4px 8px; border: 2px solid #242B48; border-radius: 10px; }
    .impact .drip-out { margin: 6px 0 0; font-weight: 700; }
    .impact .src { margin: 8px 0 0; font-size: 11px; color: #555; }
    .impact .src a { color: inherit; }
    @media print { .impact .drip input { border: 1px solid #999; } }
  `;
  document.head.append(css);

  function fmt(n) { return n >= 100 ? Math.round(n).toLocaleString("en") : n.toFixed(1); }

  // No water talk next to a safety stop.
  function section(status, hadSafetyStop) {
    if (hadSafetyStop) return null;
    const sec = el("section", "card impact");
    sec.append(el("h2", null, "How much water does the drip waste?"));

    // Drip calculator: the user counts the drops for one minute
    const row = el("div", "drip");
    const id = "drips-" + Math.random().toString(36).slice(2, 7);
    const label = el("label", null, "Drops in one minute:");
    label.htmlFor = id;
    const input = el("input");
    input.id = id; input.type = "number"; input.min = "0"; input.max = "600"; input.inputMode = "numeric"; input.placeholder = "e.g. 30";
    row.append(label, input);
    const out = el("p", "drip-out", status === "solved"
      ? "Count the drops before a fix to see how much water it wasted."
      : "Count the drops for one minute to see how much water the leak wastes.");
    input.oninput = () => {
      const perMin = Math.max(0, Math.min(600, Number(input.value) || 0));
      if (!perMin) { out.textContent = ""; return; }
      const litresDay = (perMin * 60 * 24) / DRIPS_PER_LITRE;
      const litresYear = litresDay * 365;
      const euroYear = (litresYear / 1000) * EUR_PER_M3;
      out.textContent = `≈ ${fmt(litresDay)} litres a day, ${fmt(litresYear)} litres a year (≈ €${euroYear.toFixed(2)} a year at Vienna water + sewage prices).`;
    };
    sec.append(row, out);

    const src = el("p", "src", "Estimate. Sources: ");
    SOURCES.forEach(([title, url], i) => {
      const a = el("a", null, title);
      a.href = url; a.target = "_blank"; a.rel = "noopener";
      src.append(a);
      if (i < SOURCES.length - 1) src.append(document.createTextNode("; "));
    });
    sec.append(src);
    return sec;
  }

  window.Impact = { section };
})();
