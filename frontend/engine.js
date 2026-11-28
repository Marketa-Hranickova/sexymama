/**
 * engine.js — AI Plumber call engine (owner: A)
 *
 * Built on Google's gemini-live-api-examples (ephemeral-tokens-websocket).
 * Needs these files loaded BEFORE this one, in the same folder:
 *   geminilive.js, mediaUtils.js, audio-processors/ (capture + playback worklets)
 *
 * Usage (from app.js or the test page):
 *   await Engine.start({ systemPrompt: "...", tools: [new SetStatusTool(), ...] });
 *   Engine.stop();
 *   Engine.snapshot();               // current camera frame as "data:image/jpeg;base64,..."
 *   Engine.getVideoElement();        // <video> element for the call screen preview
 *
 * Events (listen with window.addEventListener):
 *   call:connecting    – start pressed, getting token
 *   call:connected     – Gemini is ready
 *   call:tool          – detail: { name, args }        (fired before the tool runs)
 *   call:tool-result   – detail: { name, result }
 *   call:user-text     – detail: { text }              (what the user said, transcribed)
 *   call:ai-text       – detail: { text }              (what the AI said, transcribed)
 *   call:reconnecting  – connection is being renewed (keeps memory via resumption)
 *   call:interrupted   – the user talked over the AI (stop any voice that is playing)
 *   call:turn-complete – the AI finished its turn
 *   call:ended         – call stopped
 *   call:error         – detail: { msg }
 */

const ENGINE_CONFIG = {
  model: "gemini-3.8-live",        // if you get a model error: "gemini-3.1-flash-live-preview"
  voice: "Puck",
  fps: 1,                          // camera frames per second sent to Gemini
  width: 640,
  height: 480,
  facingMode: "environment",       // back camera
  tokenUrl: "/token",              // B's backend: POST /token -> { token, model, api_version }
};

function emit(name, detail = {}) {
  window.dispatchEvent(new CustomEvent(name, { detail }));
}

/**
 * Google's client, extended with:
 *  - context window compression (long calls with video)
 *  - session resumption (reconnect without losing memory)
 * Google's own files stay untouched.
 */
class PlumberLiveAPI extends GeminiLiveAPI {
  constructor(token, model) {
    super(token, model);
    this.resumeHandle = null;
    this.onGoAway = null;
  }

  // Add our extra fields to the setup message right before it is sent
  sendMessage(message) {
    if (message && message.setup) {
      message.setup.contextWindowCompression = { slidingWindow: {} };
      message.setup.sessionResumption = this.resumeHandle ? { handle: this.resumeHandle } : {};
    }
    super.sendMessage(message);
  }

  // Watch for resumption handles and "going away" warnings, then parse normally
  async onReceiveMessage(messageEvent) {
    try {
      let raw = messageEvent.data;
      if (raw instanceof Blob) raw = await raw.text();
      else if (raw instanceof ArrayBuffer) raw = new TextDecoder().decode(raw);
      const data = JSON.parse(raw);

      const upd = data.sessionResumptionUpdate;
      if (upd && upd.resumable && upd.newHandle) this.resumeHandle = upd.newHandle;
      if (data.goAway && this.onGoAway) this.onGoAway(data.goAway);

      // hand the already-decoded text to Google's parser
      return super.onReceiveMessage({ data: raw });
    } catch (err) {
      return super.onReceiveMessage(messageEvent);
    }
  }

  // apiVersion must match the version the token was created with (v1beta or v1alpha)
  setToken(token, apiVersion = "v1beta") {
    this.token = token;
    this.serviceUrl =
      `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.${apiVersion}.` +
      `GenerativeService.BidiGenerateContentConstrained?access_token=${token}`;
  }
}

const Engine = {
  client: null,
  muteAudio: false,   // set by eleven.js when the ElevenLabs voice is used
  mic: null,
  camera: null,
  player: null,
  running: false,
  reconnecting: false,

  async fetchToken() {
    // The persona (default / daddy / mama) decides the voice and style, locked into the token by the backend
    const url = `${ENGINE_CONFIG.tokenUrl}?persona=${encodeURIComponent(this.persona || "default")}`;
    const res = await fetch(url, { method: "POST" });
    if (!res.ok) throw new Error(`Token request failed (${res.status})`);
    return await res.json();       // { token, model, api_version }
  },

  /**
   * Must be called from a button click (browsers only allow audio after a user gesture).
   * @param {object} opts { systemPrompt: string, tools: FunctionCallDefinition[] }
   */
  async start({ systemPrompt = "", tools = [], voice = null, persona = "default" } = {}) {
    if (this.running) return;
    this.running = true;
    this.persona = persona;
    emit("call:connecting");

    try {
      // Audio player first, while we are still inside the click
      this.player = new AudioPlayer();
      await this.player.init();

      // The token is locked to one model, so always use the model the backend tells us
      const { token, model, api_version } = await this.fetchToken();
      const client = new PlumberLiveAPI(token, model || ENGINE_CONFIG.model);
      client.setToken(token, api_version || "v1beta");
      client.systemInstructions = systemPrompt;
      client.voiceName = voice || ENGINE_CONFIG.voice;
      client.responseModalities = ["AUDIO"];
      client.inputAudioTranscription = true;   // transcript for B's summary
      client.outputAudioTranscription = true;
      client.onError = (msg) => emit("call:error", { msg: String(msg) });
      tools.forEach((t) => client.addFunction(t));

      client.onReceiveResponse = (m) => this.handleMessage(m);
      client.onClose = () => this.handleClose();
      client.onGoAway = () => this.reconnect();
      this.client = client;

      client.connect();

      // Mic and back camera. Streamers keep the same client object across reconnects.
      this.mic = new AudioStreamer(client);
      await this.mic.start();
      this.camera = new VideoStreamer(client);
      await this.camera.start({
        fps: ENGINE_CONFIG.fps,
        width: ENGINE_CONFIG.width,
        height: ENGINE_CONFIG.height,
        facingMode: ENGINE_CONFIG.facingMode,
      });

      // Keep the phone screen on during the call (ignored if not supported)
      try { this.wakeLock = await navigator.wakeLock.request("screen"); } catch (e) {}
    } catch (err) {
      console.error(err);
      emit("call:error", { msg: err.message });
      this.stop();
    }
  },

  handleMessage(message) {
    const T = MultimodalLiveResponseType;
    switch (message.type) {
      case T.SETUP_COMPLETE:
        this.reconnecting = false;
        emit("call:connected");
        break;
      case T.AUDIO:
        // muteAudio = true when another voice (ElevenLabs, eleven.js) speaks the AI's words instead
        if (this.player && !this.muteAudio) this.player.play(message.data);
        break;
      case T.INTERRUPTED:
        if (this.player) this.player.interrupt();   // user talked over the AI
        emit("call:interrupted");
        break;
      case T.TURN_COMPLETE:
        emit("call:turn-complete");                 // the AI finished what it was saying
        break;
      case T.INPUT_TRANSCRIPTION:
        if (message.data.text) emit("call:user-text", { text: message.data.text });
        break;
      case T.OUTPUT_TRANSCRIPTION:
        if (message.data.text) emit("call:ai-text", { text: message.data.text });
        break;
      case T.TOOL_CALL:
        this.runTools(message.data.functionCalls || []);
        break;
    }
  },

  async runTools(calls) {
    const client = this.client;
    const responses = await Promise.all(
      calls.map(async ({ id, name, args }) => {
        emit("call:tool", { name, args });
        const def = client.functionsMap[name];
        let response;
        try {
          if (!def) throw new Error(`Unknown tool ${name}`);
          const result = await client.callFunction(name, args || {});
          response = { result: result ?? "ok" };
          emit("call:tool-result", { name, result });
        } catch (err) {
          console.error(`Tool ${name} failed:`, err);
          response = { error: err.message };
        }
        if (def && def.behavior === "NON_BLOCKING") {
          response.scheduling = def.scheduling || "INTERRUPT";
        }
        return { id, name, response };
      })
    );
    if (this.client === client) client.sendToolResponse(responses);
  },

  async reconnect() {
    if (!this.running || this.reconnecting) return;
    this.reconnecting = true;
    emit("call:reconnecting");
    try {
      const { token, api_version } = await this.fetchToken();   // each token works only once
      const client = this.client;
      if (client.webSocket) {
        client.webSocket.onclose = null;        // don't treat this close as "call ended"
        client.webSocket.close();
      }
      client.setToken(token, api_version || "v1beta");
      client.connect();                         // setup is sent again, now with the handle
    } catch (err) {
      this.reconnecting = false;
      emit("call:error", { msg: "Reconnect failed: " + err.message });
    }
  },

  handleClose() {
    if (!this.running) return;
    // Unexpected drop (Wi-Fi etc.): try to resume once instead of ending the call
    if (this.client && this.client.resumeHandle && !this.reconnecting) {
      this.reconnect();
    } else if (!this.reconnecting) {
      this.stop();
    }
  },

  stop() {
    const wasRunning = this.running;
    this.running = false;
    this.reconnecting = false;
    if (this.client && this.client.webSocket) {
      this.client.webSocket.onclose = null;
      this.client.webSocket.close();
    }
    if (this.mic) this.mic.destroy();
    if (this.camera) this.camera.stop();
    if (this.player) this.player.destroy();
    if (this.wakeLock) this.wakeLock.release().catch(() => {});
    this.client = this.mic = this.camera = this.player = this.wakeLock = null;
    this.muteAudio = false;
    if (wasRunning) emit("call:ended");
  },

  snapshot() {
    return this.camera ? this.camera.takeSnapshot() : null;
  },

  getVideoElement() {
    return this.camera ? this.camera.getVideoElement() : null;
  },
};

window.Engine = Engine;
