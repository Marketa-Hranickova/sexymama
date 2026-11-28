"""Camera safety check, independent of the live conversation. Owner: B.

One narrow question per image: are electrics visible, is water near them, is water spraying?
Used by POST /api/vision_check (main.py) and test_vision.py.

Model: GEMINI_VISION_MODEL in .env (a small, fast model is best), else GEMINI_MODEL.
"""
import base64
import json
import os
from typing import Literal

from dotenv import load_dotenv
from google import genai
from google.genai import types
from pydantic import BaseModel

load_dotenv(os.path.join(os.path.dirname(__file__), "..", ".env"))


class VisionResult(BaseModel):
    electrics_visible: bool          # socket, plug, cable, power strip, appliance, light fitting
    electrics_what: str              # short description, "" if none
    water_near_electrics: bool       # water, drops or wet surface touching or very close to the electrics
    spraying_water: bool             # water spraying or gushing, burst pipe, flooding
    confidence: Literal["low", "medium", "high"]


PROMPT = """You are a safety checker for a home repair video call about water leaks.
Look ONLY at this one camera image and answer with JSON only (no text before or after, no code fences):
{"electrics_visible": true/false, "electrics_what": "...", "water_near_electrics": true/false, "spraying_water": true/false, "confidence": "low"|"medium"|"high"}

Rules:
- electrics_visible: true if you can see a wall socket, plug, cable, extension cord, power strip, light fitting, or an electrical appliance (washing machine, dishwasher, water heater, boiler).
- water_near_electrics: true only if water, drops or a wet surface are clearly touching or very close (about a hand's width) to those electrics.
- spraying_water: true only if water is clearly spraying or gushing out, or the floor is flooded. A few drops or a damp pipe is NOT spraying.
- Shiny chrome and stains are not water. If you are not sure, say false and use confidence "low".
"""

_client = None


def _get_client():
    global _client
    if _client is None:
        _client = genai.Client(api_key=os.getenv("GEMINI_API_KEY"))
    return _client


def _parse(text: str) -> VisionResult:
    text = text.strip()
    if text.startswith("```"):
        text = text.strip("`")
        if text.lower().startswith("json"):
            text = text[4:]
    return VisionResult.model_validate(json.loads(text.strip()))


def check_image(image_base64: str) -> VisionResult:
    """image_base64: JPEG as base64, with or without the 'data:image/jpeg;base64,' prefix."""
    raw = base64.b64decode(image_base64.split(",", 1)[-1])
    model = os.getenv("GEMINI_VISION_MODEL") or os.getenv("GEMINI_MODEL")
    response = _get_client().models.generate_content(
        model=model,
        contents=[types.Part.from_bytes(data=raw, mime_type="image/jpeg"), PROMPT],
    )
    return _parse(response.text)


def level_for(result: VisionResult) -> str:
    """The decision rule, in one place: "stop", "caution" or "none"."""
    if result.confidence == "low":
        return "caution" if result.electrics_visible else "none"
    if result.spraying_water or (result.electrics_visible and result.water_near_electrics):
        return "stop"
    if result.electrics_visible:
        return "caution"
    return "none"


# ---------- Mark the problem on a report photo ----------
# Used by main.py when a keyframe is saved. Gemini returns boxes as [ymin, xmin, ymax, xmax], 0-1000.

class Mark(BaseModel):
    box_2d: list[int]                       # [ymin, xmin, ymax, xmax], normalized 0-1000
    label: str                              # 2-4 words, e.g. "wet joint"
    confidence: Literal["low", "medium", "high"]


MARK_PROMPT = """You help a plumber read a photo from a home leak video call.
What was said in the call about this photo (the user and the AI assistant):
{context}

Task: circle the PART OR PLACE that the call talks about (for example "upper joint", "slip nut", "trap", "floor under the sink"),
so the plumber knows where to look. At most 2 spots.
Answer with JSON only (no text before or after, no code fences): a list like
[{{"box_2d": [ymin, xmin, ymax, xmax], "label": "upper joint", "confidence": "medium"}}]
Rules:
- box_2d is normalized to 0-1000, top-left is the origin.
- label: the name of the part or place, 2 to 4 plain words. Do NOT write "leak", "water" or "wet" in the label
  unless the call text above says that water there was confirmed AND you can clearly see water at that spot.
- Shiny chrome, reflections and old stains are NOT water.
- If the call text does not name a part or place, or you cannot find it in the photo, answer [].
- confidence "high" only if you are sure that this is the named part.
"""


def locate_problem(image_bytes: bytes, context: str = "") -> list:
    """Circle the part or place the call talks about. Without context there is nothing to circle.

    Water detection from a single photo turned out unreliable (dry chrome got marked as wet),
    so the photo is marked by what was said, not by guessing water.
    """
    if not context.strip():
        return []
    # A stronger model than the 20-second safety check; this runs in the background, so speed matters less
    # Try the stronger model first; if its quota is used up (429), fall back to the small vision model
    models = [m for m in (os.getenv("GEMINI_MARK_MODEL"), os.getenv("GEMINI_MODEL"), os.getenv("GEMINI_VISION_MODEL")) if m]
    contents = [types.Part.from_bytes(data=image_bytes, mime_type="image/jpeg"),
                MARK_PROMPT.format(context=context.strip()[:1500])]
    response, last_error = None, None
    for model in dict.fromkeys(models):
        try:
            response = _get_client().models.generate_content(model=model, contents=contents)
            break
        except Exception as error:
            last_error = error
            if "429" not in str(error) and "RESOURCE_EXHAUSTED" not in str(error):
                raise
    if response is None:
        raise last_error
    text = response.text.strip()
    if text.startswith("```"):
        text = text.strip("`")
        if text.lower().startswith("json"):
            text = text[4:]
    raw = json.loads(text.strip() or "[]")
    marks = []
    for item in raw if isinstance(raw, list) else []:
        try:
            m = Mark.model_validate(item)
        except Exception:
            continue
        if m.confidence == "low" or len(m.box_2d) != 4:
            continue
        y0, x0, y1, x1 = [max(0, min(1000, int(v))) for v in m.box_2d]
        if y1 <= y0 or x1 <= x0:
            continue
        if (y1 - y0) * (x1 - x0) > 600_000:   # a box over most of the photo says nothing
            continue
        marks.append({"box_2d": [y0, x0, y1, x1], "label": m.label[:40], "confidence": m.confidence})
    return marks[:2]
