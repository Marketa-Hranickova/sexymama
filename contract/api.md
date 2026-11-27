# Backend API (owner: B)

Base URL while developing: http://127.0.0.1:8000 (run `uvicorn main:app --reload` in `backend/`).
Interactive list of all endpoints: http://127.0.0.1:8000/docs

## Before the call
- `GET  /config`  -> `{live_model, system_prompt, tools}`. Use these to open the Live session.
- `POST /token`   -> `{token, model, api_version}`. Use `token` as the API key in the browser, and connect to exactly `model`.
- `POST /case`    -> `{case_id}`. Call once when the call starts.

## During the call (call these when the AI calls a tool, or the user does something)
- `POST /case/{id}/finding`      body `{what, where, confidence: low|medium|high}`   (tool log_finding)
- `POST /case/{id}/keyframe`     body `{caption, image_base64}` JPEG                  (tool capture_keyframe)
- `POST /case/{id}/status`       body `{status: in_progress|solved|not_solved|unsure}` (tool set_status)
- `POST /case/{id}/safety`       body `{reason}`                                       (tool escalate_safety)
- `POST /case/{id}/user_action`  body `{what}`  (user closed the valve, tightened the nut...)

## End of the call
- `POST /case/{id}/decision`  body `{status: solved|not_solved|unsure}`  <- the user's own tap on "Solved / Not solved / Not sure". This is the final status.
- `POST /case/{id}/summary`   -> summary JSON (see `summary_schema.json`). Takes a few seconds.
- `GET  /case/{id}/report`    -> `{final_status, events, keyframes[{file,caption,time,url}], summary}` for the report page.
- `GET  /case/{id}/frame/{file}` -> the JPEG of a keyframe (use the `url` from the report).

Notes
- Unknown model name or API version for the token: ask B. The docs disagree, so both are settings in `.env` (`GEMINI_LIVE_MODEL`, `GEMINI_TOKEN_API_VERSION`).
- Stored data lives in `backend/data/` and is not in git.
