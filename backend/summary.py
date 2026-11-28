"""Create the post-call summary from the recorded call events. Owner: B.

Usage:
    python summary.py samples/fake_call.json

Needs GEMINI_API_KEY and GEMINI_MODEL in the .env file (see check_models.py).
Optional: GEMINI_FALLBACK_MODEL, used when the main model keeps failing.
"""
import json
import os
import sys
import time
from typing import Literal

from dotenv import load_dotenv
from google import genai
from google.genai import errors as genai_errors
from pydantic import BaseModel

load_dotenv(os.path.join(os.path.dirname(__file__), "..", ".env"))


# These classes must match contract/summary_schema.json
class TimelineItem(BaseModel):
    time: str
    event: str


class KeyFrame(BaseModel):
    file: str
    caption: str


class Summary(BaseModel):
    status: Literal["solved", "not_solved", "unsure"]
    problem_summary: str
    plumber_terms: str
    location: str
    timeline: list[TimelineItem]
    tried: list[str]
    current_state: str
    likely_parts_tools: list[str]
    urgency: Literal["low", "medium", "high", "unknown"]
    uncertainties: list[str]
    keyframes: list[KeyFrame]


PROMPT = """You write a short report for a plumber about a leak that a tenant tried to fix during a video call with an AI assistant.

Rules:
- Use ONLY the call events below. Do not invent facts.
- Events of type "user_said" are the tenant's own words; "ai_said" are the AI assistant's words. The AI's words are NOT facts: never report something as seen or confirmed only because the AI said it.
- timeline "time": copy the event's time if it has one; if it has no time, use an empty string "". Never invent times.
- "tried" is only for repair steps the tenant actually did (closing a valve, tightening by hand, a towel test). Showing the camera is not a repair step.
- Do not draw conclusions that the events do not state. Example: if the events only say the status is not_solved, do NOT write "the leak persists".
- urgency: "high" only if there was a safety stop (escalate_safety) or spraying water; "unknown" if the events do not show how urgent it is. Never guess.
- likely_parts_tools: only parts that were named or seen in the events; otherwise an empty list.
- If something is unknown or was not visible, put it in "uncertainties".
- Keep sentences short and plain.
- Write the text values in the language the tenant spoke in the call (German or English). Keep the JSON field names and the fixed values (status, urgency) in English exactly as in the schema.
- Reply with JSON only (no text before or after, no code fences) that matches this JSON schema:

{schema}

Call events:
{events}
"""


def parse_summary(text: str) -> Summary:
    """Parse the model answer. Removes code fences if the model added them."""
    text = text.strip()
    if text.startswith("```"):
        text = text.strip("`")
        if text.lower().startswith("json"):
            text = text[4:]
    return Summary.model_validate_json(text.strip())


def _is_retryable(error: Exception) -> bool:
    """503 / 429 / network errors and bad JSON are worth another try. Other 4xx are not."""
    if isinstance(error, genai_errors.ClientError):
        return getattr(error, "code", None) == 429
    return True


def make_summary(events: list, tries_per_model: int = 3) -> Summary:
    models = [os.getenv("GEMINI_MODEL"), os.getenv("GEMINI_FALLBACK_MODEL")]
    models = [m for m in models if m]
    if not models:
        sys.exit("GEMINI_MODEL is not set. Run check_models.py and add one name to .env")

    client = genai.Client(api_key=os.getenv("GEMINI_API_KEY"))
    prompt = PROMPT.format(
        schema=json.dumps(Summary.model_json_schema()),
        events=json.dumps(events, indent=2),
    )

    last_error = None
    for model in models:
        for attempt in range(tries_per_model):
            try:
                response = client.models.generate_content(model=model, contents=prompt)
                return parse_summary(response.text)
            except Exception as error:  # network, API and JSON errors
                last_error = error
                print(f"[summary] {model} try {attempt + 1} failed: {type(error).__name__}", file=sys.stderr)
                if not _is_retryable(error):
                    break  # e.g. wrong model name: go to the next model
                time.sleep(2 ** attempt)  # wait 1 s, 2 s, 4 s
    raise RuntimeError(f"Summary failed with all models: {last_error}")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("Usage: python summary.py samples/fake_call.json")
    with open(sys.argv[1], encoding="utf-8") as f:
        events = json.load(f)
    print(make_summary(events).model_dump_json(indent=2))
