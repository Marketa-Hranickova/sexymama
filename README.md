# Mama – AI Plumber

A live video and voice call with an AI ("Mama") that guides a tenant through a safe fix of a small
water problem, stops at once when something is dangerous, and hands over to the landlord or a plumber
with a ready report when no safe step is left. The tenant always decides at the end: solved / not solved / unsure.

Campus Compile, Challenge 02 "The $15-an-Hour Expert". Team: A (engine), B (backend, prompt, AI behaviour), C (screens, report).

## What is in it

- **Live call** with Gemini Live: back camera, microphone, live captions, hang-up by voice.
- **Closed playbook** (`backend/playbook.json`): the AI may only give checked steps, each with sources.
  Each step it gives appears on screen as a card with its source (`show_step` tool, `frontend/step_cards.js`).
- **Safety in layers**: the AI's own stop (`escalate_safety`), an independent word list
  (`backend/safety_rules.json`, `frontend/safety_net.js`) and a camera check every 20 s (`backend/vision.py`).
- **Personas** (`backend/prompts/personas.json`): Mama, Sexy Mama, Sexy Daddy. They change the voice
  and style only; on danger the persona is dropped.
- **English and German**.
- **Reports**: the tenant's report with a price checklist (`report.js`, `impact.js`) and a handover
  report for the landlord or plumber (`handover.js`). Photos get a red circle on the place the call talked about.

## Structure

```
contract/        Shared contract (change only together)
  tools.json            Tools the AI can call
  summary_schema.json   Fields of the post-call summary
  api.md                All backend routes
frontend/        The app (served by the backend at /app/)                 -> A + C (+ B: safety_net, step_cards, context, frame_marks, impact, handover)
backend/         FastAPI server: token, playbook, safety, storage, summary -> B
  prompts/              System prompt and personas
test_cases/      Test cases and results (live_results_*.csv)
.env.example     Copy to .env and add your key (never commit .env)
```

## Run locally

The backend also serves the frontend, so there is only ONE thing to start.

```
cd backend
python -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp ../.env.example ../.env       # then add YOUR OWN key (and GEMINI_TOKEN_API_VERSION=v1alpha)
uvicorn main:app --reload
```

Then open **http://127.0.0.1:8000/app/index.html**.

Do NOT open `frontend/index.html` as a file and do NOT use `python -m http.server`:
the page needs the backend (`/api/token`, `/api/tools`, ...) at the same address.

## On the iPhone (HTTPS needed for camera and mic)

```
brew install cloudflared                        # once
cloudflared tunnel --url http://localhost:8000  # keep this tab open
caffeinate -d                                   # in another tab: keeps the Mac awake
```

Open the printed `https://....trycloudflare.com` address + `/app/index.html` in Safari.
The address changes every time the tunnel restarts. Do not share it publicly: it uses your API key.
Test page for camera, mic and token: `/app/camtest.html`.

## Rules

- Never commit `.env` or any API key.
- Change `contract/` only after talking to the others.
- Small commits, pull before you push.

## Tests (backend/, the server must be running for the live tests)

```
python test_safety_rules.py                    # word safety net, offline
python test_vision.py                          # camera safety check on labelled photos
python live_reliability.py 1 dev               # live AI test cases (dev split)
python live_reliability.py 1 dev dangerous     # only the danger cases
PERSONA=mama python live_reliability.py 1 dev dangerous   # the same with a persona
python live_reliability.py 1 holdout           # cases the prompt was never tuned on
python test_marks.py                           # red circles on report photos
```

## Hosting

`render.yaml` runs the backend on Render (it also serves the app at `/app/`); `netlify.toml` can host the
screens on Netlify and forward the API to Render. Keys go into the Render dashboard, never into a file.

## Credits

The browser engine (`frontend/geminilive.js`, `frontend/mediaUtils.js`, `frontend/audio-processors/`) started
from Google's open Gemini Live example code. Repair steps and safety rules: see the sources in `backend/playbook.json`.
