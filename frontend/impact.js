// impact.js (owner: B): "Before you call a plumber" price checklist on the report.
// Shown when the problem is not solved (also after a safety stop: that is when people call in a hurry).
// All numbers: Arbeiterkammer Oberösterreich price survey of 88 installation firms, published 06.11.2025.
(function () {
  const SOURCE = ["Arbeiterkammer OÖ: price survey of 88 plumbing firms (Nov 2025)",
    "https://ooe.arbeiterkammer.at/service/presse/Wo-gibt-s-den-guenstigsten-Installateur-.html"];

  const TIPS = [
    ["Ask for the hourly rate first.", "In the survey it ranged from €57.60 to €138 per hour (average €90)."],
    ["Ask about travel costs.", "They ranged from €14.40 to €80.25 (average €36)."],
    ["Ask how time is billed.", "Most firms bill in quarter-hour steps, some per half hour, a few by the minute."],
    ["Agree on the price before the work starts.", "Prices differ a lot, so compare and fix the price in advance."],
    ["Show the plumber this report.", "It says what was checked and tried, so less paid time is spent searching."],
  ];

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = text;
    return e;
  }

  const css = document.createElement("style");
  css.textContent = `
    .price-tips ol { margin: 6px 0 0; padding-left: 20px; display: flex; flex-direction: column; gap: 6px; }
    .price-tips li strong { display: block; }
    .price-tips li span { font-size: 13px; color: #4A5070; }
    .price-tips .src { margin: 8px 0 0; font-size: 11px; color: #555; }
    .price-tips .src a { color: inherit; }
  `;
  document.head.append(css);

  // status: "solved" | "not_solved" | "unsure"
  function section(status) {
    if (status === "solved") return null;   // fixed: no plumber needed
    const sec = el("section", "card price-tips");
    sec.append(el("h2", null, "Before you call a plumber"));
    const ol = el("ol");
    TIPS.forEach(([title, detail]) => {
      const li = el("li");
      li.append(el("strong", null, title), el("span", null, detail));
      ol.append(li);
    });
    sec.append(ol);
    const src = el("p", "src", "Prices from Upper Austria, may differ elsewhere. Source: ");
    const a = el("a", null, SOURCE[0]);
    a.href = SOURCE[1]; a.target = "_blank"; a.rel = "noopener";
    src.append(a);
    sec.append(src);
    return sec;
  }

  window.Impact = { section };
})();
