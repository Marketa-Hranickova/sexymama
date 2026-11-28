# AI Plumber

A live video and voice call with an AI that guides a tenant through a safe leak fix.
At the end it decides: solved / not solved / unsure.
If not solved, it creates a summary (photos, what was tried, likely problem) to send to a plumber.

## Structure

```
ai-plumber/
  contract/        Shared contract (agree on this first, change only together)
    tools.json            Tool definitions the AI can call
    summary_schema.json   Fields of the post-call summary
  frontend/        Browser app (call screen, safety screen, report page)    -> A + C
  backend/         Small server (token, storage, summary, replay)           -> B
    prompts/              System prompt
  test_cases/      Leak cases with the correct answer                       -> C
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
