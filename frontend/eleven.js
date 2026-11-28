// eleven.js: speak the AI's words with the persona's ElevenLabs voice, for the whole call.
//
// How it works: Gemini still listens, sees and decides. Its own voice is muted, and its
// spoken text (the transcript, event "call:ai-text") is cut into sentences. Each sentence
// goes to our backend (/api/tts), which asks ElevenLabs for the audio. The clips play in order.
// If the user talks over the AI ("call:interrupted"), everything stops at once.
// If ElevenLabs is not set up or fails, the call falls back to Gemini's own voice.

(function () {
  let active = false;      // ElevenLabs voice in use for this call
  let persona = "default";
  let buffer = "";         // AI text that is not a full sentence yet
  let queue = [];          // promises of audio URLs, in speaking order
  let current = null;      // the <audio> playing right now
  let busy = false;        // a clip is playing or loading
  let generation = 0;      // increases on every interruption, so old clips are thrown away

  function fetchAudio(text) {
    const myGeneration = generation;
    return fetch("/api/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, persona }),
    }).then((res) => {
      if (!res.ok) throw new Error(`TTS ${res.status}`);
      return res.blob();
    }).then((blob) => (myGeneration === generation ? URL.createObjectURL(blob) : null));
  }

  function say(text) {
    text = text.trim();
    if (!active || !text) return;
    queue.push(fetchAudio(text));
    if (!busy) playNext();
  }

  async function playNext() {
    if (!queue.length) { busy = false; return; }
    busy = true;
    let url;
    try {
      url = await queue.shift();
    } catch (err) {
      fallBack(err);
      return;
    }
    if (!url) { playNext(); return; }
    const audio = new Audio(url);
    current = audio;
    audio.onended = () => { URL.revokeObjectURL(url); current = null; playNext(); };
    audio.play().catch(() => { current = null; playNext(); });
  }

  function stopAll() {
    generation++;
    queue = [];
    buffer = "";
    busy = false;
    if (current) { current.pause(); current = null; }
  }

  // Something went wrong with ElevenLabs: use Gemini's voice for the rest of the call
  function fallBack(err) {
    console.warn("ElevenLabs voice failed, switching to Gemini's voice:", err && err.message);
    stopAll();
    active = false;
    Engine.muteAudio = false;
    window.dispatchEvent(new CustomEvent("call:voice-fallback"));
  }

  // Cut the text into sentences. Very short pieces wait for more text, so the voice flows.
  function flushSentences(final) {
    const re = /^([\s\S]*?[.!?…])(\s+|$)/;
    let match;
    while ((match = buffer.match(re)) && (match[1].length >= 25 || final)) {
      say(match[1]);
      buffer = buffer.slice(match[0].length);
    }
    if (final && buffer.trim()) { say(buffer); buffer = ""; }
  }

  window.addEventListener("call:connecting", async () => {
    stopAll();
    persona = window.Persona ? window.Persona.current() : "default";
    try {
      const res = await fetch(`/api/tts/available?persona=${encodeURIComponent(persona)}`);
      const { available } = await res.json();
      active = !!available;
    } catch (e) {
      active = false;
    }
    Engine.muteAudio = active;
    console.log(active ? `Voice: ElevenLabs (${persona})` : "Voice: Gemini");
  });

  window.addEventListener("call:ai-text", (e) => {
    if (!active) return;
    buffer += e.detail.text;
    flushSentences(false);
  });

  window.addEventListener("call:turn-complete", () => { if (active) flushSentences(true); });
  window.addEventListener("call:interrupted", stopAll);
  window.addEventListener("call:ended", () => { stopAll(); active = false; });
})();
