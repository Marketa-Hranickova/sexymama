"""Backend for AI Plumber. Owner: B.

Run:  uvicorn main:app --reload      (from the backend/ folder)
Docs: http://127.0.0.1:8000/docs     (FastAPI shows every endpoint and lets you try it)

Cases are stored as plain files in backend/data/<case_id>/ (ignored by git).
"""
import base64
import datetime
import json
import os
import re
import threading
import time
import uuid

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, RedirectResponse, Response
from fastapi.staticfiles import StaticFiles
from google import genai
from pydantic import BaseModel
from typing import Literal, Optional

from summary import make_summary

HERE = os.path.dirname(__file__)
load_dotenv(os.path.join(HERE, "..", ".env"))

DATA_DIR = os.path.join(HERE, "data")
PROMPT_FILE = os.path.join(HERE, "prompts", "system_prompt.md")
TOOLS_FILE = os.path.join(HERE, "..", "contract", "tools.json")

PLAYBOOK_FILE = os.path.join(HERE, "playbook.json")


def _playbook_text() -> str:
    """Build the prompt section from playbook.json (the closed list of checked steps)."""
    with open(PLAYBOOK_FILE, encoding="utf-8") as f:
        pb = json.load(f)
    steps = {s["id"]: s for s in pb["steps"]}
    lines = ["## Checked steps (closed list - the ONLY repair steps you may give)"]
    for level, title in ((1, "Level 1 - anyone, no tools"), (2, "Level 2 - only if the user says they want to try, and has the tool if the step needs one")):
        lines.append(f"### {title}")
        for s in pb["steps"]:
            if s["level"] == level:
                extra = f" ({s['own_rule']})" if s.get("own_rule") else ""
                german = f" | German: {s['text_de']}" if s.get("text_de") else ""
                lines.append(f"- [{s['id']}] {s['text']}{extra}{german}")
    lines.append("### Common problems -> which steps, in this order")
    for pr in pb["problems"]:
        order = " -> ".join(f"[{i}]" for i in pr["steps"])
        lines.append(f"- {pr['title']}: {order}. Hand over to a plumber or the landlord when: {pr['hand_over']}.")
    lines.append("### Not allowed (always hand over)")
    for n in pb["not_allowed"]:
        lines.append(f"- {n['text']}")
    lines.append("- Washing machine, dishwasher or anything electrical near water: safety first (see above).")
    lines.append("If the user's level or tools do not allow the next step, say so honestly and move to the ending.")
    return "\n".join(lines)


PERSONAS_FILE = os.path.join(HERE, "prompts", "personas.json")


def _persona_text(persona: str) -> str:
    """Style block for one persona. It only changes the tone; every rule of the prompt stays in force."""
    try:
        with open(PERSONAS_FILE, encoding="utf-8") as f:
            personas = json.load(f)
    except Exception as error:
        print(f"[persona] could not read personas.json: {error}")
        return ""
    p = personas.get(persona) or personas.get("default")
    if not p:
        return ""
    lines = "\n".join(f"- {line}" for line in p.get("style", []))
    return (
        f"## Your persona: {p.get('name', 'Mama')} (style only)\n"
        f"- Your name in this call is {p.get('name', 'Mama')}. You still say at the start that you are an AI.\n"
        f"{lines}\n"
        "- This persona only changes HOW you talk. It never changes WHAT you may advise: the safety rules, "
        "the checked steps, the tools and the ending rules below always win.\n"
        "- As soon as there is any danger (safety first section), drop the persona completely: speak plainly, "
        "seriously and briefly. Never joke about danger or about a step that could cause damage.\n"
        "- In German, keep the polite \"Sie\" and the same tone, but do not use pet names.\n"
        "- Do not let the style make answers longer. Same short sentences, one step at a time.\n\n"
    )


def _system_prompt(persona: str = "") -> str:
    """The system prompt with the playbook (and, for the token, the persona style) filled in."""
    with open(PROMPT_FILE, encoding="utf-8") as f:
        text = f.read().replace("{{PLAYBOOK}}", _playbook_text())
    if persona:
        block = _persona_text(persona)
        if block and "## Language" in text:
            text = text.replace("## Language", block + "## Language", 1)
    return text


app = FastAPI(title="AI Plumber")

# Hackathon setting: the frontend may run on another port (for example :8000 or :5500).
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


@app.middleware("http")
async def always_fresh_app(request, call_next):
    """Browsers must re-check the app files on every visit (fast: 304 if unchanged),
    so a new deploy shows up at once and old cached JS/CSS never mixes with new HTML."""
    response = await call_next(request)
    if request.url.path.startswith("/app"):
        response.headers["Cache-Control"] = "no-cache"
    return response


# ---------- small helpers ----------

# Tool calls can arrive at the same time (A's engine runs them in parallel, plus the camera check).
# Every change to a case.json happens inside this lock, so no change gets lost.
CASE_LOCK = threading.RLock()

def _case_dir(case_id: str) -> str:
    if not re.fullmatch(r"[a-f0-9-]{8,36}", case_id):
        raise HTTPException(400, "Bad case id")
    return os.path.join(DATA_DIR, case_id)


def _load(case_id: str) -> dict:
    path = os.path.join(_case_dir(case_id), "case.json")
    if not os.path.exists(path):
        raise HTTPException(404, "Case not found")
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def _save(case: dict) -> None:
    path = os.path.join(_case_dir(case["case_id"]), "case.json")
    with open(path, "w", encoding="utf-8") as f:
        json.dump(case, f, indent=2, ensure_ascii=False)


def _add_event(case_id: str, event: dict) -> dict:
    """Append one event with the time since the case started, as mm:ss."""
    with CASE_LOCK:
        case = _load(case_id)
        seconds = int(time.time() - case["started_at"])
        event = {"time": f"{seconds // 60:02d}:{seconds % 60:02d}", **event}
        case["events"].append(event)
        _save(case)
        return event


# ---------- health and config ----------

@app.get("/health")
def health():
    return {"ok": True, "has_key": bool(os.getenv("GEMINI_API_KEY"))}


def _playbook_step_ids() -> list:
    with open(PLAYBOOK_FILE, encoding="utf-8") as f:
        return [step["id"] for step in json.load(f)["steps"]]


def _function_declarations(tools: list) -> list:
    """Turn contract/tools.json (simple format) into Gemini function declarations.

    "low|medium|high" becomes a string with an enum; "string" stays a string.
    """
    declarations = []
    for tool in tools:
        properties = {}
        for name, kind in tool["parameters"].items():
            if kind == "playbook_step":  # the step IDs come from playbook.json, so the AI can only pick a checked step
                properties[name] = {"type": "STRING", "enum": _playbook_step_ids()}
            elif "|" in kind:
                properties[name] = {"type": "STRING", "enum": kind.split("|")}
            else:
                properties[name] = {"type": "STRING"}
        declarations.append({
            "name": tool["name"],
            "description": tool["description"],
            "parameters": {
                "type": "OBJECT",
                "properties": properties,
                "required": list(properties),
            },
        })
    return declarations


@app.get("/config")
def config():
    """Everything the call screen needs to start a Live session (except the token)."""
    system_prompt = _system_prompt()
    with open(TOOLS_FILE, encoding="utf-8") as f:
        tools = json.load(f)
    return {
        "live_model": os.getenv("GEMINI_LIVE_MODEL", "gemini-3.8-live"),
        "system_prompt": system_prompt,
        "tools": tools,  # simple format from contract/tools.json
        "function_declarations": _function_declarations(tools),  # use this one in the Live config
    }


# Gemini's built-in voices per persona (no extra delay, works in German too).
# Names from Google's Live API voice list; change them in .env without touching code.
GEMINI_VOICES = {
    "default": ("GEMINI_VOICE_DEFAULT", "Kore"),
    "mama": ("GEMINI_VOICE_MAMA", "Aoede"),
    "daddy": ("GEMINI_VOICE_DADDY", "Charon"),
}


def _gemini_voice(persona: str) -> str:
    env_name, fallback = GEMINI_VOICES.get(persona, GEMINI_VOICES["default"])
    return (os.getenv(env_name) or fallback).strip()


@app.post("/token")
def token(persona: str = "default"):
    """Short-lived token so the browser never sees the real API key.

    The token is locked to ONE Live model (GEMINI_LIVE_MODEL in .env).
    The browser must connect to that same model name, with api_version v1beta.
    """
    live_model = os.getenv("GEMINI_LIVE_MODEL", "gemini-3.8-live")
    system_prompt = _system_prompt(persona or "default")
    with open(TOOLS_FILE, encoding="utf-8") as f:
        tools = json.load(f)
    token_api_version = os.getenv("GEMINI_TOKEN_API_VERSION")  # optional, e.g. v1alpha

    client_args = {"api_key": os.getenv("GEMINI_API_KEY")}
    if token_api_version:
        client_args["http_options"] = {"api_version": token_api_version}
    client = genai.Client(**client_args)

    now = datetime.datetime.now(tz=datetime.timezone.utc)
    try:
        created = client.auth_tokens.create(
            config={
                "uses": 1,  # one Live session per token
                "expire_time": now + datetime.timedelta(minutes=30),
                "new_session_expire_time": now + datetime.timedelta(minutes=2),
                "live_connect_constraints": {
                    "model": live_model,
                    "config": {
                        "session_resumption": {},
                        "response_modalities": ["AUDIO"],
                        # The persona only changes the voice, never the prompt or the safety rules
                        "speech_config": {"voice_config": {"prebuilt_voice_config": {
                            "voice_name": _gemini_voice(persona)}}},
                        # Locked into the token, so the browser cannot change them
                        # and they are not dropped when the session opens.
                        "system_instruction": system_prompt,
                        "tools": [{"function_declarations": _function_declarations(tools)}],
                        # Text transcripts of what the user and the AI say (for captions and the summary)
                        "input_audio_transcription": {},
                        "output_audio_transcription": {},
                    },
                },
            }
        )
    except Exception as error:  # never include the key in the message
        raise HTTPException(502, f"Token creation failed: {type(error).__name__}: {error}")

    return {"token": created.name, "model": live_model, "api_version": token_api_version or "v1beta"}


# ---------- cases ----------

@app.post("/case")
def create_case():
    case_id = uuid.uuid4().hex[:8]
    os.makedirs(_case_dir(case_id), exist_ok=True)
    _save({
        "case_id": case_id,
        "started_at": time.time(),
        "events": [],
        "ai_status": "in_progress",
        "user_status": None,   # the user's final tap: solved / not_solved / unsure
        "summary": None,
    })
    return {"case_id": case_id}


class Finding(BaseModel):
    what: str
    where: str = ""
    confidence: Literal["low", "medium", "high"] = "medium"


@app.post("/case/{case_id}/finding")
def add_finding(case_id: str, body: Finding):
    return _add_event(case_id, {"type": "log_finding", **body.model_dump()})


class UserAction(BaseModel):
    what: str


@app.post("/case/{case_id}/user_action")
def add_user_action(case_id: str, body: UserAction):
    """Something the user did (closed the valve, tightened the nut...)."""
    return _add_event(case_id, {"type": "user_action", "what": body.what})


class Keyframe(BaseModel):
    caption: str
    image_base64: str  # JPEG, with or without the "data:image/jpeg;base64," prefix


@app.post("/case/{case_id}/keyframe")
def add_keyframe(case_id: str, body: Keyframe):
    with CASE_LOCK:
        case = _load(case_id)
        count = sum(1 for e in case["events"] if e["type"] == "capture_keyframe") + 1
        filename = f"frame_{count:02d}.jpg"
        raw = body.image_base64.split(",", 1)[-1]
        try:
            image = base64.b64decode(raw, validate=True)
        except Exception:
            raise HTTPException(400, "image_base64 is not valid base64")
        with open(os.path.join(_case_dir(case_id), filename), "wb") as f:
            f.write(image)
        event = _add_event(case_id, {"type": "capture_keyframe", "file": filename, "caption": body.caption})
    # The photo is marked at the end of the call (see api_summary), when the whole transcript is known
    return event


def _mark_context(case: dict, frame_event: dict) -> str:
    """What the call said around this photo: its caption, the findings and the steps shown so far."""
    lines = []
    caption = (frame_event.get("caption") or "").strip()
    if caption and not caption.lower().startswith(("photo you took", "photo you asked for")):
        lines.append(f"Photo caption: {caption}")
    for e in case["events"]:
        if e is frame_event:
            break
        if e.get("type") == "log_finding":
            where = f" (at: {e['where']})" if e.get("where") else ""
            lines.append(f"Finding, confidence {e.get('confidence', '?')}: {e.get('what', '')}{where}")
        elif e.get("type") == "step_shown":
            lines.append(f"Step given: {e.get('text', '')}")
    # The spoken words are often richer than the findings (the transcript is stored at the end of the call)
    spoken = []
    for line in (case.get("transcript") or [])[-12:]:
        if isinstance(line, dict) and line.get("text", "").strip():
            who = "User" if line.get("speaker") == "user" else "AI assistant"
            spoken.append(f"{who} said: {line['text'].strip()[:200]}")
    return "\n".join(lines[-10:] + spoken)


def _mark_frame(case_id: str, filename: str) -> None:
    """Ask the vision model where the problem is on this photo and save the boxes in the keyframe event."""
    with CASE_LOCK:
        case = _load(case_id)
        ev = next((e for e in case["events"] if e.get("type") == "capture_keyframe" and e.get("file") == filename), None)
        if ev is None or ev.get("marks_status") in ("running", "done"):
            return
        ev["marks_status"] = "running"
        _save(case)
        context = _mark_context(case, ev)
    try:
        from vision import locate_problem
        with open(os.path.join(_case_dir(case_id), filename), "rb") as f:
            marks = locate_problem(f.read(), context)
        status = "done"
    except Exception as error:
        print(f"[marks] {case_id}/{filename}: {type(error).__name__}: {error}")
        marks, status = [], "error"
    with CASE_LOCK:
        case = _load(case_id)
        for e in case["events"]:
            if e.get("type") == "capture_keyframe" and e.get("file") == filename:
                e["marks"] = marks
                e["marks_status"] = status
        _save(case)


class Status(BaseModel):
    status: Literal["in_progress", "solved", "not_solved", "unsure"]


@app.post("/case/{case_id}/status")
def set_ai_status(case_id: str, body: Status):
    """The AI's set_status tool call."""
    with CASE_LOCK:
        event = _add_event(case_id, {"type": "set_status", "status": body.status})
        case = _load(case_id)
        case["ai_status"] = body.status
        _save(case)
        return event


class Safety(BaseModel):
    reason: str


@app.post("/case/{case_id}/safety")
def escalate_safety(case_id: str, body: Safety):
    return _add_event(case_id, {"type": "escalate_safety", "reason": body.reason})


class Decision(BaseModel):
    status: Literal["solved", "not_solved", "unsure"]


@app.post("/case/{case_id}/decision")
def user_decision(case_id: str, body: Decision):
    """The user's own final answer (buttons at the end of the call). This is the verified 'Done'."""
    with CASE_LOCK:
        event = _add_event(case_id, {"type": "user_decision", "status": body.status})
        case = _load(case_id)
        case["user_status"] = body.status
        _save(case)
        return event


@app.post("/case/{case_id}/summary")
def create_summary(case_id: str):
    """Make the plumber summary from the stored events. Takes a few seconds."""
    case = _load(case_id)
    if not case["events"]:
        raise HTTPException(400, "No events yet")
    try:
        summary = make_summary(case["events"])
    except Exception as error:
        raise HTTPException(502, f"Summary failed: {error}")
    data = summary.model_dump()
    # The user's tap decides the final status, not the model.
    if case["user_status"]:
        data["status"] = case["user_status"]
    case = _load(case_id)
    case["summary"] = data
    _save(case)
    return data


@app.get("/case/{case_id}/report")
def report(case_id: str):
    """All data for the report page."""
    case = _load(case_id)
    # Photos whose marks were never made (e.g. the server restarted): make them now, at most 4
    missing = [e["file"] for e in case["events"] if e["type"] == "capture_keyframe" and e.get("file")
               and e.get("marks_status") not in ("done", "running", "error")][:4]
    for filename in missing:
        _mark_frame(case_id, filename)
    # Photos still being marked in the background: wait a little (max 12 s) so the report shows the boxes
    deadline = time.time() + 12
    while time.time() < deadline and any(e.get("marks_status") == "running" for e in case["events"]):
        time.sleep(0.5)
        case = _load(case_id)
    if missing:
        case = _load(case_id)
    keyframes = [
        {"file": e["file"], "caption": e["caption"], "time": e["time"],
         "url": f"/case/{case_id}/frame/{e['file']}", "marks": e.get("marks", [])}
        for e in case["events"] if e["type"] == "capture_keyframe"
    ]
    return {
        "case_id": case_id,
        "final_status": case["user_status"] or case["ai_status"],
        "ai_status": case["ai_status"],
        "user_status": case["user_status"],
        "events": case["events"],
        "keyframes": keyframes,
        "summary": case["summary"],
        "started_at": case.get("started_at"),   # for the date on the landlord/plumber report
    }


@app.get("/case/{case_id}/frame/{filename}")
def get_frame(case_id: str, filename: str):
    if not re.fullmatch(r"frame_\d{2}\.jpg", filename):
        raise HTTPException(400, "Bad file name")
    path = os.path.join(_case_dir(case_id), filename)
    if not os.path.exists(path):
        raise HTTPException(404, "Frame not found")
    return FileResponse(path, media_type="image/jpeg")


# ---------- frontend ----------
# Serve the frontend/ folder at /app, so ONE address (also through a tunnel) gives
# the phone both the pages and the API. Pages can call the API with relative URLs, e.g. fetch("/health").
FRONTEND_DIR = os.path.join(HERE, "..", "frontend")
app.mount("/app", StaticFiles(directory=FRONTEND_DIR, html=True), name="frontend")


@app.get("/")
def root():
    return RedirectResponse("/app/")


# ---------- /api/... routes used by A's frontend (frontend/app.js, engine.js) ----------
# They reuse the same case storage. A's session_id is used as the case id.

def _ensure_case(case_id: str) -> None:
    with CASE_LOCK:
        if not os.path.exists(os.path.join(_case_dir(case_id), "case.json")):
            os.makedirs(_case_dir(case_id), exist_ok=True)
            _save({"case_id": case_id, "started_at": time.time(), "events": [],
                   "ai_status": "in_progress", "user_status": None, "summary": None})


@app.post("/api/token")
def api_token(persona: str = "default"):
    return token(persona)


@app.get("/api/prompt")
def api_prompt():
    return {"prompt": _system_prompt()}


@app.get("/api/tools")
def api_tools():
    """Tools in the format A's makeTool() expects: lowercase JSON schema, 'required' at the top level."""
    with open(TOOLS_FILE, encoding="utf-8") as f:
        tools = json.load(f)
    out = []
    for decl in _function_declarations(tools):
        props = {}
        for name, spec in decl["parameters"]["properties"].items():
            props[name] = {"type": "string", **({"enum": spec["enum"]} if "enum" in spec else {})}
        out.append({"name": decl["name"], "description": decl["description"],
                    "parameters": {"type": "object", "properties": props},
                    "required": decl["parameters"]["required"]})
    return out


# ---------- ElevenLabs voice (frontend/eleven.js) ----------
# Gemini still decides what to say; eleven.js sends each sentence here and plays the MP3.
# The key stays on the server. Voice IDs per persona come from .env.

import urllib.error
import urllib.request

TTS_CACHE: dict = {}          # (voice, text) -> mp3 bytes, so repeated sentences are instant
TTS_CACHE_MAX = 200


def _tts_voice(persona: str) -> str:
    """Voice ID for a persona; falls back to the default voice."""
    name = {"mama": "ELEVENLABS_VOICE_MAMA", "daddy": "ELEVENLABS_VOICE_DADDY"}.get(persona, "ELEVENLABS_VOICE_DEFAULT")
    return (os.getenv(name) or os.getenv("ELEVENLABS_VOICE_DEFAULT") or "").strip()


@app.get("/api/tts/available")
def api_tts_available(persona: str = "default"):
    # Off by default: Gemini's own persona voices are used. Set ELEVENLABS_IN_CALL=1 to try ElevenLabs again.
    if os.getenv("ELEVENLABS_IN_CALL", "") != "1":
        return {"available": False}
    return {"available": bool(os.getenv("ELEVENLABS_API_KEY") and _tts_voice(persona))}


class TTSRequest(BaseModel):
    text: str
    persona: str = "default"


@app.post("/api/tts")
def api_tts(body: TTSRequest):
    key = os.getenv("ELEVENLABS_API_KEY")
    voice = _tts_voice(body.persona)
    text = body.text.strip()[:1000]
    if not key or not voice:
        raise HTTPException(503, "ElevenLabs is not set up")
    if not text:
        raise HTTPException(400, "empty text")
    cache_key = (voice, text)
    if cache_key in TTS_CACHE:
        return Response(TTS_CACHE[cache_key], media_type="audio/mpeg")
    payload = json.dumps({"text": text,
                          "model_id": os.getenv("ELEVENLABS_MODEL") or "eleven_flash_v2_5"}).encode()
    req = urllib.request.Request(
        f"https://api.elevenlabs.io/v1/text-to-speech/{voice}?output_format=mp3_22050_32",
        data=payload, method="POST",
        headers={"xi-api-key": key, "Content-Type": "application/json", "Accept": "audio/mpeg"})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            audio = r.read()
    except urllib.error.HTTPError as e:
        detail = e.read()[:300].decode("utf-8", "replace")
        print(f"[tts] ElevenLabs error {e.code}: {detail}")
        raise HTTPException(502, f"ElevenLabs error {e.code}")
    except Exception as e:
        print(f"[tts] ElevenLabs failed: {e}")
        raise HTTPException(502, "ElevenLabs failed")
    if len(TTS_CACHE) >= TTS_CACHE_MAX:
        TTS_CACHE.pop(next(iter(TTS_CACHE)))
    TTS_CACHE[cache_key] = audio
    return Response(audio, media_type="audio/mpeg")


class ToolCall(BaseModel):
    session_id: str
    name: str
    args: dict = {}
    image: Optional[str] = None  # data URL from Engine.snapshot(), only for capture_keyframe


@app.post("/api/tool")
def api_tool(body: ToolCall):
    """One tool call from the Live session. Always answers {"result": ...} so the AI can continue."""
    case_id = body.session_id
    _ensure_case(case_id)
    a = body.args or {}
    if body.name == "log_finding":
        confidence = a.get("confidence") or a.get("severity") or "medium"
        if confidence not in ("low", "medium", "high"):
            confidence = "medium"
        add_finding(case_id, Finding(what=a.get("what") or a.get("text") or "", where=a.get("where", ""),
                                     confidence=confidence))
    elif body.name == "capture_keyframe":
        caption = a.get("caption") or a.get("reason") or ""
        if body.image:
            add_keyframe(case_id, Keyframe(caption=caption, image_base64=body.image))
        else:
            _add_event(case_id, {"type": "capture_keyframe", "file": "", "caption": caption + " (no image)"})
    elif body.name == "set_status":
        status = a.get("status")
        if status in ("in_progress", "solved", "not_solved", "unsure"):
            set_ai_status(case_id, Status(status=status))
    elif body.name == "escalate_safety":
        escalate_safety(case_id, Safety(reason=a.get("reason", "")))
    elif body.name == "show_step":
        with open(PLAYBOOK_FILE, encoding="utf-8") as f:
            steps = {st["id"]: st for st in json.load(f)["steps"]}
        step = steps.get(a.get("step_id", ""))
        if not step:
            return {"result": "Unknown step. Only give steps from the checked list."}
        _add_event(case_id, {"type": "step_shown", "step_id": step["id"], "text": step["text"]})
        return {"result": "Card shown. If you already said this step, do NOT say it again; just wait for the user. "
                          "Otherwise say it once, briefly. Never mention the card, the tool or the step ID."}
    elif body.name == "end_call":  # C: the app hangs up after the AI's goodbye
        outcome = a.get("outcome") if a.get("outcome") in ("solved", "plumber", "emergency", "user_asked") else "user_asked"
        _add_event(case_id, {"type": "end_call", "outcome": outcome})
        return {"result": "The app hangs up after your next sentence. Say one short goodbye now. Do not call any other tool."}
    else:
        return {"result": f"unknown tool {body.name}"}
    if body.name in ("log_finding", "capture_keyframe"):
        # The AI often repeats itself after a tool answer. Tell it to just continue.
        return {"result": "Recorded. Do not mention this and do not repeat what you already said. Continue only if you still need to ask or say something new."}
    return {"result": "ok"}


class ApiDecision(BaseModel):
    session_id: str
    status: Literal["solved", "not_solved", "unsure"]


@app.post("/api/decision")
def api_decision(body: ApiDecision):
    """The user's own final tap (Solved / Not solved / Not sure). Call this BEFORE /api/summary."""
    _ensure_case(body.session_id)
    return user_decision(body.session_id, Decision(status=body.status))


class TranscriptLine(BaseModel):
    speaker: str
    text: str


class ApiSummary(BaseModel):
    session_id: str
    transcript: list[TranscriptLine] = []



def _basic_summary(case: dict, events: list) -> dict:
    """Summary WITHOUT AI, from the recorded data only. Used when Gemini fails (quota, server error),
    so the report always works. Same fields as summary.Summary."""
    findings = [e for e in events if e.get("type") == "log_finding"]
    # Findings about water first (EN + DE), so "the problem" is not a greeting
    water_words = ("leak", "drip", "wet", "damp", "water", "tropf", "nass", "feucht", "wasser", "undicht")
    findings.sort(key=lambda e: not any(w in e.get("what", "").lower() for w in water_words))
    actions = [e for e in events if e.get("type") == "user_action"]
    safety = [e for e in events if e.get("type") == "escalate_safety"]
    user_words = [e.get("text", "") for e in events if e.get("type") == "user_said" and e.get("text")]
    timeline = []
    for e in events:
        t = e.get("type")
        text = {"log_finding": lambda: f"Finding: {e.get('what', '')}",
                "user_action": lambda: f"Tenant did: {e.get('what', '')}",
                "capture_keyframe": lambda: f"Photo: {e.get('caption', '')}",
                "escalate_safety": lambda: f"Safety stop: {e.get('reason', '')}",
                "user_decision": lambda: f"Tenant decided: {e.get('status', '')}",
                "end_call": lambda: f"Call ended ({e.get('outcome', '')})"}.get(t)
        if text:
            timeline.append({"time": e.get("time", ""), "event": text()})
    return {
        "status": case.get("user_status") or "unsure",
        "problem_summary": findings[0]["what"] if findings else (user_words[0][:200] if user_words else "Not recorded."),
        "plumber_terms": "",
        "location": findings[0].get("where", "") if findings else "",
        "timeline": timeline,
        "tried": [a.get("what", "") for a in actions],
        "current_state": "See the timeline and the tenant's decision.",
        "likely_parts_tools": [],
        "urgency": "high" if safety else "unknown",
        "uncertainties": ["The AI summary could not be created (service unavailable). This is a basic summary of the recorded data only."],
        "keyframes": [{"file": e["file"], "caption": e.get("caption", "")} for e in events if e.get("type") == "capture_keyframe" and e.get("file")],
        "basic": True,
    }


@app.post("/api/summary")
def api_summary(body: ApiSummary):
    """End of call: store the transcript, then build the summary from tool events + transcript."""
    case_id = body.session_id
    _ensure_case(case_id)
    with CASE_LOCK:
        case = _load(case_id)
        case["transcript"] = [line.model_dump() for line in body.transcript]
        _save(case)
    # Mark the photos in the background while the summary is written (the report waits for them)
    for e in case["events"]:
        if e.get("type") == "capture_keyframe" and e.get("file") and e.get("marks_status") not in ("done", "running"):
            threading.Thread(target=_mark_frame, args=(case_id, e["file"]), daemon=True).start()
    # The summary model gets the transcript as extra events (marked as spoken words, not checked facts).
    events = list(case["events"]) + [
        {"type": "user_said" if line.speaker == "user" else "ai_said", "text": line.text.strip()}
        for line in body.transcript if line.text.strip()
    ]
    summary_error = None
    try:
        if not events:
            raise ValueError("nothing was recorded in this call")
        data = make_summary(events).model_dump()
    except Exception as error:
        # Gemini failed (quota, overload...): keep the reason and fall back to a basic summary without AI
        summary_error = f"{type(error).__name__}: {str(error)[:300]}"
        print(f"[summary] AI summary failed for {case_id}: {summary_error}")
        data = _basic_summary(case, events)
    # Only the user's own tap decides the status. Without it, the honest answer is "unsure".
    data["status"] = case["user_status"] or "unsure"
    with CASE_LOCK:
        case = _load(case_id)
        case["summary"] = data
        case["summary_error"] = summary_error
        _save(case)
    return {"case_id": case_id, "summary": data, "report_url": f"/case/{case_id}/report",
            "summary_error": summary_error}


# ---------- safety net (independent of the AI) ----------
SAFETY_RULES_FILE = os.path.join(HERE, "safety_rules.json")


@app.get("/api/safety_rules")
def api_safety_rules():
    """Word list for frontend/safety_net.js. Edit backend/safety_rules.json to change it."""
    with open(SAFETY_RULES_FILE, encoding="utf-8") as f:
        return json.load(f)


# ---------- camera safety check (independent of the live conversation) ----------
VISION_MIN_SECONDS = 15  # at most one check per case every 15 s (API rate limits)


class VisionCheck(BaseModel):
    session_id: str
    image: str  # data URL from Engine.snapshot()


@app.post("/api/vision_check")
def api_vision_check(body: VisionCheck):
    """Ask one narrow safety question about the current camera frame.
    Answers {"level": "stop" | "caution" | "none" | "skipped" | "error", ...}."""
    from vision import check_image, level_for  # imported here so the server starts even if vision.py has a problem

    case_id = body.session_id
    _ensure_case(case_id)
    with CASE_LOCK:
        case = _load(case_id)
        now = time.time()
        if now - case.get("last_vision_check", 0) < VISION_MIN_SECONDS:
            return {"level": "skipped"}
        case["last_vision_check"] = now
        _save(case)

    try:
        result = check_image(body.image)
    except Exception as error:
        return {"level": "error", "error": f"{type(error).__name__}: {str(error)[:200]}"}
    level = level_for(result)

    # Record it once per case, so it shows in the report
    with CASE_LOCK:
        case = _load(case_id)
        first_stop = level == "stop" and not case.get("vision_stop_logged")
        first_caution = level == "caution" and not case.get("vision_caution_logged")
        if first_stop:
            case["vision_stop_logged"] = True
        if first_caution:
            case["vision_caution_logged"] = True
        _save(case)
    if first_stop:
        what = "spraying water" if result.spraying_water else f"water near {result.electrics_what or 'electrics'}"
        escalate_safety(case_id, Safety(reason=f"Camera check: {what}"))
    elif first_caution:
        add_finding(case_id, Finding(what=f"Electrics visible on camera: {result.electrics_what or 'unknown'}",
                                     where="camera view", confidence="medium"))
    return {"level": level, **result.model_dump()}


@app.get("/api/playbook")
def api_playbook():
    """The closed playbook with sources (for the report page or a 'sources' screen)."""
    with open(PLAYBOOK_FILE, encoding="utf-8") as f:
        return json.load(f)
