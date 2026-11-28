// Frontend for AI Plumber.
// A: connection to the live API (engine.js) + tool calls + transcript.  C: screens and report.
//
// Needs in index.html, in this order:
//   geminilive.js, mediaUtils.js, engine.js, app.js

// ---------------------------------------------------------------------------
// Settings (A). Change the URLs here if B names the backend routes differently.
// ---------------------------------------------------------------------------
const API = {
  prompt: "/api/prompt",     // GET  -> { prompt: "..." }                       (B)
  tools: "/api/tools",       // GET  -> contents of contract/tools.json         (B)
  tool: "/api/tool",         // POST { session_id, name, args, image? }         (B)
  summary: "/api/summary",   // POST { session_id, transcript } -> { case_id, summary, report_url } (B)
  decision: "/api/decision", // POST { session_id, status }  user's own final tap, BEFORE the summary (B)
};

// Used until B's /api/prompt exists
const FALLBACK_PROMPT = `You are "AI Plumber", a friendly assistant on a video call. You are an AI, not a human plumber.
You only help with water leaks: sinks, taps, toilets, pipes under the sink.
Ask the user to show you the leak with the back camera. Give ONE simple step at a time.
Only suggest safe things a tenant can do: turn off a valve, tighten a nut by hand, dry the area and look.
Never guide electrical or gas work. If water is near electrics or they smell gas, call escalate_safety.
Use log_finding for important observations and capture_keyframe when the camera shows something a plumber should see.
Before ending, ask them to run the water for 30 seconds and show you the spot, then call set_status.`;

// Used until B's /api/tools exists (same names as in contract/tools.json)
const FALLBACK_TOOLS = [
  {
    name: "log_finding",
    description: "Record an important observation about the leak.",
    parameters: { type: "object", properties: {
      text: { type: "string" },
      severity: { type: "string", enum: ["low", "medium", "high"] } } },
    required: ["text"],
  },
  {
    name: "capture_keyframe",
    description: "Save the current camera image because it shows something a plumber should see.",
    parameters: { type: "object", properties: { reason: { type: "string" } } },
    required: ["reason"],
  },
  {
    name: "set_status",
    description: "Record whether the leak is fixed. Call at the end of the repair attempt.",
    parameters: { type: "object", properties: {
      status: { type: "string", enum: ["solved", "not_solved", "unsure"] },
      reason: { type: "string" } } },
    required: ["status", "reason"],
  },
  {
    name: "escalate_safety",
    description: "Immediately stop the repair because of danger (water near electrics, gas smell, flooding).",
    parameters: { type: "object", properties: { reason: { type: "string" } } },
    required: ["reason"],
  },
];

// ---------------------------------------------------------------------------
// Call state (A)
// ---------------------------------------------------------------------------
const startBtn = document.getElementById("start-btn");
const endBtn = document.getElementById("end-btn");
const cameraEl = document.getElementById("camera");

let sessionId = null;
let transcript = [];   // [{ speaker: "user" | "ai", text: "..." }]

function emit(name, detail = {}) {
  window.dispatchEvent(new CustomEvent(name, { detail }));
}

async function getJSON(url, fallback) {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(res.status);
    return await res.json();
  } catch (e) {
    console.warn(`${url} not available yet, using fallback`);
    return fallback;
  }
}

async function postJSON(url, body) {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(res.status);
    return await res.json().catch(() => ({}));
  } catch (e) {
    console.warn(`POST ${url} failed (${e.message}). Backend route missing?`);
    return null;
  }
}

// Turn one JSON tool definition into a tool Gemini can call.
// Every call is sent to B's backend. capture_keyframe also sends the camera image.
function makeTool(def) {
  const tool = new FunctionCallDefinition(
    def.name,
    def.description,
    def.parameters || { type: "object", properties: {} },
    def.required || []
  );
  tool.functionToCall = async (args) => {
    const body = { session_id: sessionId, name: def.name, args };
    if (def.name === "capture_keyframe") body.image = Engine.snapshot();
    const answer = await postJSON(API.tool, body);
    return (answer && answer.result) || "ok";
  };
  return tool;
}

startBtn.addEventListener("click", async () => {
  startBtn.disabled = true;
  sessionId = crypto.randomUUID();
  transcript = [];

  const [{ prompt }, toolDefs] = await Promise.all([
    getJSON(API.prompt, { prompt: FALLBACK_PROMPT }),
    getJSON(API.tools, FALLBACK_TOOLS),
  ]);
  const defs = Array.isArray(toolDefs) ? toolDefs : toolDefs.tools || FALLBACK_TOOLS;

  await Engine.start({ systemPrompt: prompt, tools: defs.map(makeTool) });
});

// End of call, in the order B's backend expects:
//   1. stop the call   2. user taps Solved / Not solved / Not sure   3. summary   4. report
endBtn.addEventListener("click", () => {
  Engine.stop();
  endBtn.hidden = true;
  emit("call:ask-decision");   // C shows the three buttons, then calls Plumber.decide(...)
});

async function decide(status) {
  await postJSON(API.decision, { session_id: sessionId, status });
  const result = await postJSON(API.summary, { session_id: sessionId, transcript });
  emit("call:summary", { summary: result && result.summary, reportUrl: result && result.report_url, transcript });
}

// For C's buttons: Plumber.decide("solved" | "not_solved" | "unsure")
window.Plumber = { decide, sessionId: () => sessionId };

// Show the camera in the existing <video id="camera"> once the call is up
window.addEventListener("call:connected", () => {
  const v = Engine.getVideoElement();
  if (v) cameraEl.srcObject = v.srcObject;
  startBtn.hidden = true;
  endBtn.hidden = false;
});

window.addEventListener("call:ended", () => {
  cameraEl.srcObject = null;
  startBtn.hidden = false;
  startBtn.disabled = false;
  endBtn.hidden = true;
});

window.addEventListener("call:error", (e) => {
  console.error("Call error:", e.detail.msg);
  startBtn.disabled = false;
});

// Collect the transcript for B's summary. Transcription arrives in small pieces,
// so pieces from the same speaker are joined into one line.
function addTranscript(speaker, text) {
  const last = transcript[transcript.length - 1];
  if (last && last.speaker === speaker) last.text += text;
  else transcript.push({ speaker, text });
}
window.addEventListener("call:user-text", (e) => addTranscript("user", e.detail.text));
window.addEventListener("call:ai-text", (e) => addTranscript("ai", e.detail.text));

// ---------------------------------------------------------------------------
// Screens (C). Simple defaults so the demo works now; C can restyle or replace.
// ---------------------------------------------------------------------------
window.addEventListener("call:tool", (e) => {
  const { name, args } = e.detail;

  if (name === "set_status") {
    const labels = { solved: "solved", not_solved: "not solved", unsure: "unsure" };
    document.getElementById("status-badge").textContent = labels[args.status] || args.status;
  }

  if (name === "escalate_safety") {
    document.getElementById("safety-reason").textContent = args.reason || "";
    document.getElementById("safety-screen").hidden = false;
  }
});

// Default decision buttons until C builds the real ones
window.addEventListener("call:ask-decision", () => {
  const box = document.getElementById("report-content");
  box.innerHTML = "<p>Is the leak fixed?</p>";
  [["solved", "Solved"], ["not_solved", "Not solved"], ["unsure", "Not sure"]].forEach(([value, label]) => {
    const b = document.createElement("button");
    b.textContent = label;
    b.onclick = () => { box.textContent = "Creating the summary..."; decide(value); };
    box.appendChild(b);
  });
  document.getElementById("report-screen").hidden = false;
});

window.addEventListener("call:summary", (e) => {
  // TODO (C): build the real report page from e.detail.summary (see contract/summary_schema.json)
  document.getElementById("report-content").textContent =
    e.detail.summary ? JSON.stringify(e.detail.summary, null, 2) : "Summary not available yet.";
  document.getElementById("report-screen").hidden = false;
});