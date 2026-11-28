// frame_marks.js (owner: B): draw the AI's marks (where the problem is) onto a report photo.
// The boxes come from backend/vision.py locate_problem(): [ymin, xmin, ymax, xmax], normalized 0-1000.
// They are drawn into the image itself (canvas), so they stay in the right place in any layout,
// in the PDF and when the report is shared.
(function () {
  function draw(img, marks) {
    if (!img || !marks || !marks.length) return;
    const paint = () => {
      const w = img.naturalWidth, h = img.naturalHeight;
      if (!w || !h) return;
      const canvas = document.createElement("canvas");
      canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, w, h);
      const line = Math.max(3, Math.round(w / 160));
      const font = Math.max(14, Math.round(w / 26));
      ctx.font = `700 ${font}px Rubik, system-ui, sans-serif`;
      ctx.textBaseline = "top";
      marks.forEach((m) => {
        const [y0, x0, y1, x1] = m.box_2d || [];
        if ([y0, x0, y1, x1].some((v) => typeof v !== "number")) return;
        const X = (x0 / 1000) * w, Y = (y0 / 1000) * h, W = ((x1 - x0) / 1000) * w, H = ((y1 - y0) / 1000) * h;
        // ellipse around the spot, like a plumber circling it with a marker
        ctx.strokeStyle = "#C8232C";
        ctx.lineWidth = line;
        ctx.beginPath();
        ctx.ellipse(X + W / 2, Y + H / 2, W / 2 + line * 2, H / 2 + line * 2, 0, 0, 2 * Math.PI);
        ctx.stroke();
        // label above the circle (below it if there is no room)
        const label = m.label || "";
        if (!label) return;
        const pad = Math.round(font / 4);
        const tw = ctx.measureText(label).width;
        let ly = Y - line * 2 - font - pad * 2 - 2;
        if (ly < 0) ly = Math.min(h - font - pad * 2, Y + H + line * 3);
        const lx = Math.max(0, Math.min(w - tw - pad * 2, X + W / 2 - tw / 2 - pad));
        ctx.fillStyle = "#C8232C";
        ctx.fillRect(lx, ly, tw + pad * 2, font + pad * 2);
        ctx.fillStyle = "#FFF8E6";
        ctx.fillText(label, lx + pad, ly + pad);
      });
      try {
        img.onload = null;
        img.src = canvas.toDataURL("image/jpeg", 0.9);
        img.dataset.marked = "true";
      } catch (e) {
        console.warn("Could not draw marks:", e);
      }
    };
    if (img.complete && img.naturalWidth) paint(); else img.onload = paint;
  }

  window.FrameMarks = { draw };
})();
