# Backend API (owner: B)

Base URL while developing: http://127.0.0.1:8000 (run `uvicorn main:app --reload` in `backend/`).
Interactive list of all endpoints: http://127.0.0.1:8000/docs

The app (frontend/) uses the `/api/...` routes. The `/case/...` routes are the storage underneath
(and the report page reads them). The case id is the call's `session_id`.

## Before the call
- `POST /api/token?persona=default|mama|daddy` -> `{token, model, api_version}`.
  The token is locked to one Live model and already contains the system prompt (with the persona's
  style and the playbook), the tools and the persona's voice. The browser only connects with it.
- `GET /api/tools` -> the tool list (from `contract/tools.json`).
- `GET /api/playbook` -> the closed list of checked steps, problems, "not allowed" rules and sources
  (used for the step cards).
- `GET /api/safety_rules` -> word list for the safety net (`backend/safety_rules.json`).

## During the call
- `POST /api/tool` body `{session_id, name, args, image?}` -> `{result}` (sent back to the AI).

| Tool call from the AI | What the backend does |
|---|---|
| `log_finding(what, where, confidence)` | saves a finding (the report is built from these) |
| `capture_keyframe(caption)` | saves the camera frame (`image` = JPEG data URL from the browser) |
| `show_step(step_id)` | logs which checked step was shown; `step_id` can only be an ID from `playbook.json` |
| `set_status(status)` | the AI's suggestion only, never the final status |
| `escalate_safety(reason)` | logs the safety stop (the browser shows the STOP screen) |
| `end_call(outcome)` | logs the end; the app hangs up after the AI's goodbye |

- `POST /api/vision_check` body `{session_id, image}` -> `{level: none|caution|stop|skipped|error, ...}`.
  Independent camera safety check (every 20 s, at most one per case every 15 s).

## End of the call
- `POST /api/decision` body `{session_id, status: solved|not_solved|unsure}` <- the user's tap. This is the final status.
- `POST /api/summary` body `{session_id, transcript}` -> summary JSON (see `summary_schema.json`).
  Also starts marking the photos (red circles). If the AI summary fails, a basic summary without AI is returned.
- `GET /case/{id}/report` -> `{case_id, final_status, ai_status, user_status, events, keyframes[{file, caption, time, url, marks}], summary, started_at}`.
  `marks` = boxes `[ymin, xmin, ymax, xmax]` (0-1000) with a label, drawn by `frontend/frame_marks.js`.
- `GET /case/{id}/frame/{file}` -> the JPEG of a keyframe.

## Report pages (frontend)
- `/app/?case=<id>` the tenant's report (`report.js`)
- `/app/?case=<id>&for=landlord` or `&for=plumber` the handover report (`handover.js`, no prices)
- `/app/?demo` (and `?demo&for=plumber|landlord`) example data, no backend call needed

## Optional: ElevenLabs voices (switched off)
- `GET /api/tts/available?persona=` and `POST /api/tts {text, persona}` -> MP3.
  Only active with `ELEVENLABS_IN_CALL=1` in `.env` (adds a few seconds of delay); otherwise Gemini's own voices are used.

## Notes
- The prompt and tools are locked into the token (tested 27 Nov): config sent from the browser is ignored.
  To change the prompt, edit `backend/prompts/system_prompt.md` (personas: `prompts/personas.json`); new tokens use it at once.
- The AI speaks again after each tool response, so the browser must always answer tool calls.
- Stored data lives in `backend/data/` and is not in git.
- Older routes still exist for the test scripts: `GET /config`, `POST /token`, `POST /case`, `POST /case/{id}/finding|keyframe|status|safety|user_action|decision|summary`.
