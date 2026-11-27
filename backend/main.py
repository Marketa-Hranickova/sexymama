"""Backend skeleton for AI Plumber. Owner: B.

Only placeholders here. Fill in one endpoint at a time.
"""
import os

from dotenv import load_dotenv
from fastapi import FastAPI

# Load GEMINI_API_KEY from the .env file in the project root
load_dotenv(os.path.join(os.path.dirname(__file__), "..", ".env"))

app = FastAPI(title="AI Plumber")


@app.get("/health")
def health():
    # Simple check that the server runs
    return {"ok": True, "has_key": bool(os.getenv("GEMINI_API_KEY"))}


# TODO: POST /token            -> short-lived token for the browser (so the key stays secret)
# TODO: POST /case/{id}/finding  -> store a log_finding call
# TODO: POST /case/{id}/keyframe -> store a captured frame (image + caption)
# TODO: POST /case/{id}/status   -> store set_status
# TODO: POST /case/{id}/summary  -> generate the summary JSON (see contract/summary_schema.json)
# TODO: GET  /case/{id}/report   -> data for the report page
# TODO: replay script: feed a recorded video through the same pipeline
