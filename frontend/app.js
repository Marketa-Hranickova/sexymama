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
  summary: "/api/summary",   // POST { session_id, transcript } -> summary JSON (B)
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

  if (window.Persona) window.Persona.stopPreview();   // the mic must not hear the sample clip
  await Engine.start({
    systemPrompt: prompt,
    tools: defs.map(makeTool),
    persona: window.Persona ? window.Persona.current() : "default",
  });
});

endBtn.addEventListener("click", async () => {
  Engine.stop();
  endBtn.hidden = true;
  // C (report.js) asks "Did it work?", saves the user's decision, then makes the summary and shows the report.
  emit("call:finished", { sessionId, transcript });
});

// Show the camera in the existing <video id="camera"> once the call is up.
// The engine starts the mic first and the camera after it, so on a phone "connected"
// often arrives before the camera exists: wait for it (up to 15 s) instead of giving up.
function showCameraPreview(triesLeft = 50) {
  const v = Engine.getVideoElement();
  if (v && v.srcObject) {
    cameraEl.srcObject = v.srcObject;
    cameraEl.play().catch(() => {});   // iOS Safari sometimes needs an explicit play()
    return;
  }
  if (triesLeft > 0 && Engine.running) setTimeout(() => showCameraPreview(triesLeft - 1), 300);
}

window.addEventListener("call:connected", () => {
  showCameraPreview();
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

// End of call and report page: see report.js (C).
