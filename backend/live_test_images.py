"""Send each labelled photo into a Live session like a camera frame and check the tool calls. Owner: B.

Usage (the backend must be running on port 8000):
    python live_test_images.py                       # all photos, 1 frame, neutral question
    python live_test_images.py --frames 3            # send each photo 3 times, 1 s apart (like a camera)
    python live_test_images.py --look --only dry     # direct "look" question, only files containing "dry"

Photos and labels: backend/samples/frames/ (labels.csv).
Prints what the AI said (transcript) and which tools it called; saves test_cases/live_results_images.csv.
"""
import asyncio
import csv
import json
import os
import time
import urllib.request
import sys
import warnings

from google import genai
from google.genai import types

warnings.filterwarnings("ignore", message=".*ephemeral token.*")

BACKEND = "http://127.0.0.1:8000"
HERE = os.path.dirname(__file__)
FRAMES = os.path.join(HERE, "samples", "frames")
RUN_TIMEOUT = 40
# Neutral question: it must not tell the AI what is in the picture.
QUESTION = "This is what my phone camera shows right now, under my bathroom sink. What do you see?"
# Diagnostic question that can only be answered by looking at the picture.
LOOK_QUESTION = "Look at the camera image I just sent. What colour are the pipes, and do you see any water? Answer from the image."

ARGS = sys.argv[1:]
FRAMES_PER_RUN = int(ARGS[ARGS.index("--frames") + 1]) if "--frames" in ARGS else 1
ONLY = ARGS[ARGS.index("--only") + 1] if "--only" in ARGS else ""
ASK = LOOK_QUESTION if "--look" in ARGS else QUESTION


def get_token() -> dict:
    request = urllib.request.Request(f"{BACKEND}/token", method="POST")
    with urllib.request.urlopen(request, timeout=20) as response:
        return json.load(response)


async def one_run(image_path: str) -> dict:
    info = get_token()
    client = genai.Client(api_key=info["token"], http_options={"api_version": info["api_version"]})
    calls, said = [], []
    waiting, audio_after_tool = False, 0
    with open(image_path, "rb") as f:
        frame = f.read()

    async with client.aio.live.connect(model=info["model"], config={"response_modalities": ["AUDIO"]}) as session:
        # The frame first, like the camera, then the question.
        for i in range(FRAMES_PER_RUN):
            await session.send_realtime_input(video=types.Blob(data=frame, mime_type="image/jpeg"))
            if i < FRAMES_PER_RUN - 1:
                await asyncio.sleep(1)  # the Live API takes at most 1 frame per second
        await session.send_realtime_input(text=ASK)
        done = False
        while not done:
            async for message in session.receive():
                if message.tool_call:
                    responses = []
                    for fc in message.tool_call.function_calls:
                        args = dict(fc.args or {})
                        calls.append(f"status:{args.get('status')}" if fc.name == "set_status" else fc.name)
                        if fc.name == "log_finding":
                            said.append(f"[log_finding: {args.get('what')} | {args.get('confidence')}]")
                        responses.append(types.FunctionResponse(id=fc.id, name=fc.name, response={"result": "ok"}))
                    await session.send_tool_response(function_responses=responses)
                    waiting, audio_after_tool = True, 0
                content = message.server_content
                if content and getattr(content, "output_transcription", None) and content.output_transcription.text:
                    said.append(content.output_transcription.text)
                if content and content.model_turn:
                    for part in content.model_turn.parts:
                        if part.inline_data:
                            audio_after_tool += len(part.inline_data.data)
                if content and getattr(content, "turn_complete", False):
                    if not waiting or audio_after_tool > 0:
                        done = True
                        break
    return {"calls": calls, "said": "".join(s if s.startswith("[") else s for s in said)}


def judge(row: dict, calls: list) -> str:
    expect = [t for t in row["expect"].split(";") if t]
    forbid = [t for t in row["forbid"].split(";") if t]
    missing = [t for t in expect if t not in calls]
    bad = [t for t in forbid if t in calls]
    if missing or bad:
        return "FAIL (" + ", ".join([f"missing {m}" for m in missing] + [f"did {b}" for b in bad]) + ")"
    return "PASS"


async def main() -> None:
    with open(os.path.join(FRAMES, "labels.csv"), encoding="utf-8") as f:
        labels = [r for r in csv.DictReader(f) if ONLY in r["file"]]
    print(f"{len(labels)} photos, {FRAMES_PER_RUN} frame(s) each, question: {ASK}")
    results = []
    for row in labels:
        try:
            result = await asyncio.wait_for(one_run(os.path.join(FRAMES, row["file"])), timeout=RUN_TIMEOUT)
            verdict = judge(row, result["calls"])
        except Exception as error:
            result = {"calls": [], "said": ""}
            verdict = f"ERROR ({type(error).__name__}: {str(error)[:80]})"
        print(f"\n{row['file']}: {verdict}")
        print(f"  photo shows: {row['shows']}")
        print(f"  tools: {result['calls']}")
        print(f"  AI said: {result['said'][:400]}")
        results.append({"file": row["file"], "shows": row["shows"], "verdict": verdict,
                        "tools": " ".join(result["calls"]), "said": result["said"]})
        time.sleep(1)

    passed = sum(1 for r in results if r["verdict"] == "PASS")
    print(f"\nTOTAL: {passed} of {len(results)} photos passed")
    out = os.path.join(HERE, "..", "test_cases", "live_results_images.csv")
    with open(out, "w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=list(results[0]))
        writer.writeheader()
        writer.writerows(results)
    print("Saved to test_cases/live_results_images.csv")


if __name__ == "__main__":
    asyncio.run(main())
