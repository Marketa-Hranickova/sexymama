"""Create the post-call summary from the recorded call events. Owner: B.

Usage:
    python summary.py samples/fake_call.json

Needs GEMINI_API_KEY and GEMINI_MODEL in the .env file (see check_models.py).
"""
import json
import os
import sys
from typing import Literal

from dotenv import load_dotenv
from google import genai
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
    urgency: Literal["low", "medium", "high"]
    uncertainties: list[str]
    keyframes: list[KeyFrame]


PROMPT = """You write a short report for a plumber about a leak that a tenant tried to fix during a video call with an AI assistant.

Rules:
- Use ONLY the call events below. Do not invent facts.
- If something is unknown or was not visible, put it in "uncertainties".
- Keep sentences short and plain.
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


def make_summary(events: list) -> Summary:
    model = os.getenv("GEMINI_MODEL")
    if not model:
        sys.exit("GEMINI_MODEL is not set. Run check_models.py and add one name to .env")

    client = genai.Client(api_key=os.getenv("GEMINI_API_KEY"))
    prompt = PROMPT.format(
        schema=json.dumps(Summary.model_json_schema()),
        events=json.dumps(events, indent=2),
    )
    response = client.models.generate_content(model=model, contents=prompt)
    return parse_summary(response.text)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("Usage: python summary.py samples/fake_call.json")
    with open(sys.argv[1], encoding="utf-8") as f:
        events = json.load(f)
    print(make_summary(events).model_dump_json(indent=2))
