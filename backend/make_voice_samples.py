"""Make the persona sample clips with the SAME Gemini voices the call uses. Owner: B.

Usage (from backend/, with GEMINI_API_KEY in .env):
    python make_voice_samples.py            # all personas
    python make_voice_samples.py mama       # only one

Writes frontend/voices/<persona>.wav. The voice names come from main.py (GEMINI_VOICE_* in .env).
Run it again whenever you change a voice.
"""
import asyncio
import json
import os
import urllib.request
import sys
import wave

from dotenv import load_dotenv
from google import genai

HERE = os.path.dirname(os.path.abspath(__file__))
load_dotenv(os.path.join(HERE, "..", ".env"))
sys.path.insert(0, HERE)
from main import _gemini_voice  # same voice choice as the real call

OUT_DIR = os.path.join(HERE, "..", "frontend", "voices")
SAMPLES = {
    "default": "Hi, I'm Mama, an AI helper. Let's look at your leak together, one step at a time.",
    "mama": "Hi darling, I'm Mama, an AI helper. Show me that leak and we'll sort it out together.",
    "daddy": "Hey, I'm Daddy, an AI helper. Nice and easy. Show me the leak and we'll take it step by step.",
}


async def make(persona: str, client: genai.Client, model: str, via_token: bool = False) -> None:
    voice = _gemini_voice(persona)
    config = {
        "response_modalities": ["AUDIO"],
        "system_instruction": "You read text aloud. Say exactly the text the user sends, word for word, "
                              "in a warm, calm way. Do not add anything.",
        "speech_config": {"voice_config": {"prebuilt_voice_config": {"voice_name": voice}}},
    }
    pcm = bytearray()
    async with client.aio.live.connect(model=model, config=config) as session:
        text = SAMPLES[persona]
        if via_token:  # the plumbing prompt is locked in the token, so ask clearly for a read-aloud
            text = f"[APP TEST - not a user] Read this greeting aloud exactly, nothing else: {text}"
        await session.send_realtime_input(text=text)
        while True:  # receive() ends after each turn, so loop until the turn is complete
            done = False
            async for message in session.receive():
                content = message.server_content
                if content and content.model_turn:
                    for part in content.model_turn.parts:
                        if part.inline_data:
                            pcm.extend(part.inline_data.data)
                if content and getattr(content, "turn_complete", False):
                    done = True
                    break
            if done:
                break
    if not pcm:
        print(f"{persona}: no audio came back")
        return
    path = os.path.join(OUT_DIR, f"{persona}.wav")
    with wave.open(path, "wb") as w:  # Live audio output is 16-bit PCM, mono, 24 kHz
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(24000)
        w.writeframes(bytes(pcm))
    print(f"{persona}: voice {voice}{' (via backend token)' if via_token else ''}, {len(pcm) / 48000:.1f} s -> {path}")


async def main() -> None:
    model = os.getenv("GEMINI_LIVE_MODEL", "gemini-3.8-live")
    personas = sys.argv[1:] or list(SAMPLES)
    # The Live model answered 404 on the default API version, so try the versions in order
    versions = [v for v in (os.getenv("GEMINI_TOKEN_API_VERSION"), "v1alpha", "v1beta") if v]
    for persona in personas:
        for version in dict.fromkeys(versions):
            client = genai.Client(api_key=os.getenv("GEMINI_API_KEY"), http_options={"api_version": version})
            try:
                await asyncio.wait_for(make(persona, client, model), timeout=40)
                break
            except Exception as error:
                print(f"{persona} ({version}): FAILED - {type(error).__name__}: {error}")
        else:
            # Plan B: the same route the app uses (backend must be running on port 8000)
            try:
                req = urllib.request.Request(f"http://127.0.0.1:8000/token?persona={persona}", method="POST")
                with urllib.request.urlopen(req, timeout=20) as r:
                    info = json.load(r)
                client = genai.Client(api_key=info["token"], http_options={"api_version": info["api_version"]})
                await asyncio.wait_for(make(persona, client, info["model"], via_token=True), timeout=40)
            except Exception as error:
                print(f"{persona} (backend token): FAILED - {type(error).__name__}: {error}")


if __name__ == "__main__":
    asyncio.run(main())
