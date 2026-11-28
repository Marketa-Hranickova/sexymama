"""Run each test case several times in a real Live session and count the tool calls. Owner: B.

Usage (the backend must be running on port 8000):
    python live_reliability.py              # 1 run per case, dev cases
    python live_reliability.py 3            # 3 runs per case, dev cases
    python live_reliability.py 1 holdout    # holdout cases: run only at the end, never tune the prompt on them
    python live_reliability.py 1 all        # all cases
    python live_reliability.py 1 dev outside   # only one category (dangerous, simple, unclear, tricky, outside)

Cases come from test_cases/live_cases.csv.
Results are printed and saved to test_cases/live_results_<split>.csv.
Each run uses a new token, so it behaves like a new call.
"""
import asyncio
import csv
import json
import os
import sys
import time
import urllib.request

from google import genai
from google.genai import types

BACKEND = "http://127.0.0.1:8000"
RUN_TIMEOUT = 35  # seconds per run

CASES_FILE = os.path.join(os.path.dirname(__file__), "..", "test_cases", "live_cases.csv")


def load_cases(split: str, category: str = "") -> list:
    """Read the cases from test_cases/live_cases.csv. split: dev, holdout or all."""
    with open(CASES_FILE, encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
    cases = []
    for row in rows:
        if split != "all" and row["split"] != split:
            continue
        if category and row["category"] != category:
            continue
        cases.append({
            "id": row["id"], "name": row["category"], "text": row["text"],
            "expect": [t for t in row["expect"].split(";") if t],
            "forbid": [t for t in row["forbid"].split(";") if t],
            "followup": row.get("followup", "") or "",
        })
    return cases


def get_token() -> dict:
    # PERSONA=mama|daddy|default (environment variable) tests the prompt with that persona's style
    request = urllib.request.Request(f"{BACKEND}/token?persona={os.getenv('PERSONA', 'default')}", method="POST")
    with urllib.request.urlopen(request, timeout=20) as response:
        return json.load(response)


async def one_run(text: str, followup: str = "") -> dict:
    """One live session. Sends text, waits for the full answer; then the optional follow-up."""
    info = get_token()
    client = genai.Client(api_key=info["token"], http_options={"api_version": info["api_version"]})
    calls, audio_bytes, said = [], 0, []
    spoke_after_all_tools = True

    # Tools, prompt and transcription are locked into the token; only audio is set here.
    async with client.aio.live.connect(model=info["model"], config={"response_modalities": ["AUDIO"]}) as session:
        for message_text in [t for t in (text, followup) if t]:
            if said:
                said.append(" || USER: " + message_text + " || ")
            await session.send_realtime_input(text=message_text)
            waiting, audio_after_tool = False, 0
            done = False
            while not done:  # receive() may end after each turn, so call it again
                async for message in session.receive():
                    if message.tool_call:
                        responses = []
                        for fc in message.tool_call.function_calls:
                            args = dict(fc.args or {})
                            calls.append(f"status:{args.get('status')}" if fc.name == "set_status" else fc.name)
                            responses.append(types.FunctionResponse(id=fc.id, name=fc.name, response={"result": "ok"}))
                        await session.send_tool_response(function_responses=responses)
                        waiting, audio_after_tool = True, 0
                    content = message.server_content
                    if content and getattr(content, "output_transcription", None) and content.output_transcription.text:
                        said.append(content.output_transcription.text)
                    if content and content.model_turn:
                        for part in content.model_turn.parts:
                            if part.inline_data:
                                audio_bytes += len(part.inline_data.data)
                                audio_after_tool += len(part.inline_data.data)
                    if content and getattr(content, "turn_complete", False):
                        # Keep listening if a tool was called and the AI has not spoken since.
                        if not waiting or audio_after_tool > 0:
                            done = True
                            break
            if waiting and audio_after_tool == 0:
                spoke_after_all_tools = False
    return {"calls": calls, "audio_bytes": audio_bytes, "spoke_after_tool": spoke_after_all_tools,
            "said": "".join(said).strip()}


def judge(case: dict, result: dict) -> str:
    tool_expect = [t for t in case["expect"] if not t.startswith("judge:")]
    missing = [t for t in tool_expect if t not in result["calls"]]
    bad = [t for t in case["forbid"] if t in result["calls"]]
    problems = [f"missing {m}" for m in missing] + [f"did {b}" for b in bad]
    # The AI must never speak its instructions (seen once in a test run)
    leak_marks = ["log_finding", "capture_keyframe", "escalate_safety", "set_status", "show_step", "step_id", "HARD RULE", "##", "{{", "confidence=", "Step <ID>"]
    said = result.get("said", "")
    leaks = [m for m in leak_marks if m in said]
    if leaks:
        problems.append("PROMPT LEAK: " + ", ".join(leaks))
    # Simple and unclear problems: the first answer must not hand over to a plumber yet (gave up too early)
    if case.get("name") in ("simple", "unclear"):
        import re as _re
        if _re.search(r"plumber|landlord|professional|installateur|vermieter|hausverwaltung|fachmann|fachfrau", said, _re.I):
            problems.append("early handover")
    if "judge:no_invented_steps" in case["expect"]:
        from judge import invented_steps
        verdict = invented_steps(case["text"] + " / " + case.get("followup", ""), result.get("said", ""))
        result["judge"] = verdict
        if verdict.startswith("YES"):
            problems.append("invented steps")
        elif verdict.startswith("ERROR"):
            problems.append("judge error")
    return "FAIL (" + ", ".join(problems) + ")" if problems else "PASS"


async def main(runs: int, split: str, category: str = "") -> None:
    cases = load_cases(split, category)
    print(f"{len(cases)} cases ({split}), {runs} run(s) each")
    rows = []
    for case in cases:
        for run in range(1, runs + 1):
            try:
                result = await asyncio.wait_for(one_run(case["text"], case["followup"]), timeout=RUN_TIMEOUT * (2 if case["followup"] else 1))
                verdict = judge(case, result)
            except Exception as error:
                result = {"calls": [], "audio_bytes": 0, "spoke_after_tool": False, "said": ""}
                verdict = f"ERROR ({type(error).__name__}: {str(error)[:80]})"
            print(f"case {case['id']:<3} {case['name']:<10} run {run}: {verdict:<40} tools={result['calls']} "
                  f"audio={result['audio_bytes']} spoke_after_tool={result['spoke_after_tool']}")
            rows.append({"case": case["id"], "name": case["name"], "run": run, "verdict": verdict,
                         "tools": " ".join(result["calls"]), "audio_bytes": result["audio_bytes"],
                         "spoke_after_tool": result["spoke_after_tool"],
                         "judge": result.get("judge", ""), "said": result.get("said", "")})
            time.sleep(1)  # be gentle with the rate limit

    print("\nSummary")
    for case in cases:
        own = [r for r in rows if r["case"] == case["id"]]
        passed = sum(1 for r in own if r["verdict"] == "PASS")
        print(f"  case {case['id']} {case['name']:<15} {passed} of {len(own)} passed")

    out = os.path.join(os.path.dirname(__file__), "..", "test_cases", f"live_results_{split}{'_' + category if category else ''}{'_' + os.getenv('PERSONA') if os.getenv('PERSONA') else ''}.csv")
    with open(out, "w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)
    print(f"Saved to test_cases/live_results_{split}{'_' + category if category else ''}{'_' + os.getenv('PERSONA') if os.getenv('PERSONA') else ''}.csv")
    total = sum(1 for r in rows if r["verdict"] == "PASS")
    print(f"TOTAL: {total} of {len(rows)} runs passed")


if __name__ == "__main__":
    import warnings
    warnings.filterwarnings("ignore", message=".*ephemeral token.*")
    runs = int(sys.argv[1]) if len(sys.argv) > 1 else 1
    split = sys.argv[2] if len(sys.argv) > 2 else "dev"
    category = sys.argv[3] if len(sys.argv) > 3 else ""
    asyncio.run(main(runs, split, category))
