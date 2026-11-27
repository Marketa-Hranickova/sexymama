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

## Run locally (backend)

```
cd backend
python -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp ../.env.example ../.env       # then add your key
uvicorn main:app --reload
```

Open frontend/index.html in a browser (or serve it with `python -m http.server` inside `frontend/`).
Note: camera and microphone need HTTPS or localhost.

## Rules

- Never commit `.env` or any API key.
- Change `contract/` only after talking to the others.
- Small commits, pull before you push.
