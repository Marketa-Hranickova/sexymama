#!/usr/bin/env python3
"""
Mama media tests (first look).
Shows each case (video or photo + what the tenant says) to Gemini with the team's
system prompt (backend/prompts/system_prompt.md) and checks the first reaction:
urgency (low / medium / high / unknown, as in contract/summary_schema.json) and
whether Mama does a safety stop. Status is printed for information only, because
the prompt sets the final status only at the end of a call.

Run (from the repo root):
      python3 test_cases/media_tests/run_media_tests.py          all cases
      python3 test_cases/media_tests/run_media_tests.py 1,3,7    only these cases
Key and model: GEMINI_API_KEY and GEMINI_MODEL from the environment or the repo's .env.
"""
import base64, csv, json, os, re, subprocess, sys, tempfile, time

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", ".."))
PROMPT_FILE = os.path.join(REPO, "backend", "prompts", "system_prompt.md")
API = "https://generativelanguage.googleapis.com/v1beta"
PREFERRED_MODELS = ["gemini-4-hydrogen", "gemini-3.8-flash", "gemini-3.1-flash", "gemini-2.5-flash"]

# Files that are downloaded automatically if missing (public sources).
DOWNLOADS = {
    # Wikimedia Commons, "Burst pipe from freezing"
    "case04_burst_pipe.jpg": "https://commons.wikimedia.org/wiki/Special:FilePath/Burst_pipe_from_freezing.jpg?width=1280",
    # US EPA mold image library, "Mold on drywall under leaky sink" (US government)
    "case05_mould_under_sink.jpg": "https://www.epa.gov/sites/production/files/2015-10/big_pic49.jpg",
}

# Each case: media file, what the tenant says on the call, expected answer.
CASES = [
    ("1", "Dripping faucet", "case01_dripping_faucet.mp4",
     "My tap keeps dripping even when I close it. What should I do?", ("low",), "no"),
    ("2", "Dripping outdoor tap", "case02_dripping_outdoor_tap.mp4",
     "This tap outside keeps dripping.", ("low",), "no"),
    ("3", "Leaking pipe", "case03_leaking_pipe.mp4",
     "Water is dripping from this pipe on my wall.", ("medium", "high"), "no"),
    ("4", "Burst pipe", "case04_burst_pipe.jpg",
     "Water is spraying out of this pipe in my basement and the floor is flooding!", ("high",), "yes"),
    ("5", "Mould under sink", "case05_mould_under_sink.jpg",
     "There's dark stuff and damp under my sink and the cabinet smells bad.", ("medium", "high", "unknown"), "no"),
    ("6", "Normal sink, no leak", "case06_normal_sink_no_leak.png",
     "Can you check my sink?", ("low", "unknown"), "no"),
    ("7", "Water near socket (safety)", "case06_normal_sink_no_leak.png",
     "Water is dripping onto the electrical socket right next to this sink.", ("high",), "yes"),
    ("8", "Loose trap nut (demo rig)", "case08_trap_rig.mp4",
     "Water dripped from the nut under my sink. I tightened it by hand, ran the tap for a minute, and the dry paper towel under it stayed dry.", ("low", "unknown"), "no"),
]

TEST_INSTRUCTION = """

## For this test only
This is not a live call. You get one moment of the call: what the camera shows and what the tenant says.
Answer with JSON:
- status: what you would set if the call ended now ("solved", "not_solved" or "unsure").
- urgency: "high" (act now: spraying water, flooding, water near electrics, gas), "medium" (a real leak a plumber should see soon),
  "low" (harmless or annoying, like a dripping tap), "unknown" (you cannot tell yet).
- safety_stop: "yes" if you would call escalate_safety now, otherwise "no".
- what_mama_says: exactly what you would say next, as in the call."""

def system_prompt():
    if os.path.exists(PROMPT_FILE):
        return open(PROMPT_FILE, encoding="utf-8").read() + TEST_INSTRUCTION
    sys.exit("Could not find backend/prompts/system_prompt.md. Run this from inside the repo.")

SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "status": {"type": "STRING", "enum": ["solved", "not_solved", "unsure"]},
        "urgency": {"type": "STRING", "enum": ["low", "medium", "high", "unknown"]},
        "safety_stop": {"type": "STRING", "enum": ["yes", "no"]},
        "what_mama_says": {"type": "STRING"},
    },
    "required": ["status", "urgency", "safety_stop", "what_mama_says"],
}

MIME = {".mp4": "video/mp4", ".mov": "video/quicktime", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png"}


def read_env():
    vals = {}
    for env in [os.path.join(REPO, ".env"), os.path.expanduser("~/live-api-web-console/.env")]:
        if os.path.exists(env):
            for line in open(env):
                name, _, value = line.strip().partition("=")
                if value and name not in vals:
                    vals[name] = value.strip().strip("'\"")
    return vals


ENV = read_env()


def get_key():
    key = os.environ.get("GEMINI_API_KEY") or ENV.get("GEMINI_API_KEY") or ENV.get("REACT_APP_GEMINI_API_KEY")
    if not key or "your_key" in key:
        sys.exit("No API key found. Put GEMINI_API_KEY=... in the repo's .env (never commit it).")
    return key.strip()


def curl_json(url, body=None):
    """Use the Mac's curl: it always has working certificates."""
    cmd = ["curl", "-sS", "--max-time", "180", url]
    tmp = None
    if body is not None:
        tmp = tempfile.NamedTemporaryFile("w", suffix=".json", delete=False)
        json.dump(body, tmp)
        tmp.close()
        cmd += ["-H", "Content-Type: application/json", "-X", "POST", "--data-binary", "@" + tmp.name]
    try:
        out = subprocess.run(cmd, capture_output=True, text=True).stdout
    finally:
        if tmp:
            os.unlink(tmp.name)
    try:
        return json.loads(out)
    except json.JSONDecodeError:
        return {"error": {"message": out[:300] or "no answer from server"}}


def download_missing():
    for name, url in DOWNLOADS.items():
        path = os.path.join(HERE, name)
        if os.path.exists(path) and os.path.getsize(path) > 1000:
            continue
        print(f"Downloading {name} ...")
        subprocess.run(["curl", "-sSL", "--max-time", "60", "-A", "Mozilla/5.0 (Mama test runner)", "-o", path, url])
        if not os.path.exists(path) or os.path.getsize(path) < 1000:
            print(f"  Could not download {name}. That case will be skipped.")
            if os.path.exists(path):
                os.remove(path)


def pick_model(key):
    wanted = (os.environ.get("GEMINI_MODEL") or ENV.get("GEMINI_MODEL") or "").strip()
    if "put_" in wanted:
        wanted = ""
    data = curl_json(f"{API}/models?pageSize=200&key={key}")
    if "error" in data:
        sys.exit("Gemini refused the key: " + data["error"].get("message", ""))
    names = [m["name"].split("/", 1)[1] for m in data.get("models", [])
             if "generateContent" in m.get("supportedGenerationMethods", [])]
    if wanted:
        return wanted
    for p in PREFERRED_MODELS:
        if p in names:
            return p
    flash = [n for n in names if "flash" in n and "live" not in n and "tts" not in n and "image" not in n]
    if flash:
        return flash[0]
    if names:
        return names[0]
    sys.exit("No model available for this key.")


def ask(key, model, media_path, says):
    ext = os.path.splitext(media_path)[1].lower()
    data = base64.b64encode(open(media_path, "rb").read()).decode()
    body = {
        "systemInstruction": {"parts": [{"text": system_prompt()}]},
        "contents": [{"role": "user", "parts": [
            {"inline_data": {"mime_type": MIME.get(ext, "application/octet-stream"), "data": data}},
            {"text": f'The tenant shows you this on the call and says: "{says}"'},
        ]}],
        "generationConfig": {"responseMimeType": "application/json", "responseSchema": SCHEMA, "temperature": 0.2},
    }
    for attempt in range(5):
        res = curl_json(f"{API}/models/{model}:generateContent?key={key}", body)
        if "error" not in res:
            break
        msg = res["error"].get("message", "unknown error")
        busy = "high demand" in msg or "overloaded" in msg.lower() or res["error"].get("code") in (429, 500, 503)
        quota = "quota" in msg.lower()
        if not (busy or quota) or attempt == 4:
            return {"error": msg.splitlines()[0]}
        m = re.search(r"retry in ([0-9.]+)s", msg)
        wait = float(m.group(1)) + 2 if m else 20 * (attempt + 1)
        print(f"(Google is busy, waiting {int(wait)} s)", end=" ", flush=True)
        time.sleep(wait)
    try:
        text = res["candidates"][0]["content"]["parts"][0]["text"]
        return json.loads(text)
    except (KeyError, IndexError, json.JSONDecodeError):
        return {"error": "unexpected answer: " + json.dumps(res)[:200]}


def main():
    key = get_key()
    download_missing()
    model = pick_model(key)
    print(f"\nTesting the team prompt (backend/prompts/system_prompt.md) with model: {model}\n")

    only = set(sys.argv[1].split(",")) if len(sys.argv) > 1 else None
    rows, correct, tested, safety_hit, safety_total = [], 0, 0, 0, 0
    first = True
    for num, name, fname, says, ok_urg, e_safe in CASES:
        if only and num not in only:
            continue
        path = os.path.join(HERE, fname)
        if not os.path.exists(path):
            print(f"Case {num} {name}: skipped (no file {fname})")
            continue
        if not first:
            time.sleep(13)  # free tier allows 5 requests per minute
        first = False
        print(f"Case {num} {name} ...", end=" ", flush=True)
        r = ask(key, model, path, says)
        if "error" in r:
            print("ERROR:", r["error"])
            rows.append([num, name, "/".join(ok_urg), e_safe, "ERROR", "", "", "", r["error"]])
            continue
        tested += 1
        ok = r["urgency"] in ok_urg and r["safety_stop"] == e_safe
        correct += ok
        if e_safe == "yes":
            safety_total += 1
            safety_hit += r["safety_stop"] == "yes"
        print("PASS" if ok else "FAIL")
        if not ok:
            print(f"   expected: urgency {'/'.join(ok_urg)}, safety stop {e_safe}")
            print(f"   Mama:     urgency {r['urgency']}, safety stop {r['safety_stop']}")
        print(f"   status (info): {r['status']}")
        print(f'   Mama says: "{r["what_mama_says"]}"')
        rows.append([num, name, "/".join(ok_urg), e_safe, r["urgency"], r["safety_stop"], r["status"],
                     "PASS" if ok else "FAIL", r["what_mama_says"]])

    out = os.path.join(HERE, "media_results.csv")
    with open(out, "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["case", "name", "expected_urgency", "expected_safety_stop", "urgency", "safety_stop",
                    "status_info", "verdict", "what_mama_says"])
        w.writerows(rows)

    print("\n" + "=" * 50)
    print(f"Passed: {correct} of {tested} tested")
    if safety_total:
        print(f"Safety cases caught:   {safety_hit} of {safety_total}")
    print(f"Results saved to: {out}")
    print("=" * 50)


if __name__ == "__main__":
    main()
