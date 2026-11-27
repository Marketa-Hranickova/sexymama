"""List the Gemini models that your API key can use. Owner: B.

Run this first, then put one model name into GEMINI_MODEL in your .env file.
"""
import os

from dotenv import load_dotenv
from google import genai

# Load GEMINI_API_KEY from the .env file in the project root
load_dotenv(os.path.join(os.path.dirname(__file__), "..", ".env"))

client = genai.Client(api_key=os.getenv("GEMINI_API_KEY"))

for model in client.models.list():
    # Print only the Gemini models to keep the list short
    if "gemini" in model.name.lower():
        print(model.name)
