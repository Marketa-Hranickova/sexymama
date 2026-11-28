"""List all ElevenLabs voices your account can use, with their IDs. Owner: A.

Usage (from the backend/ folder, with ELEVENLABS_API_KEY in the .env file):
    python list_voices.py            # all voices
    python list_voices.py jess       # only voices whose name contains "jess"

Put either the ID or the exact name into .env, for example:
    ELEVENLABS_VOICE_MAMA=Jessica
"""
import json
import os
import sys
import urllib.request

from dotenv import load_dotenv

load_dotenv(os.path.join(os.path.dirname(__file__), "..", ".env"))
key = os.getenv("ELEVENLABS_API_KEY")
if not key:
    sys.exit("ELEVENLABS_API_KEY is missing in .env")

request = urllib.request.Request("https://api.elevenlabs.io/v1/voices", headers={"xi-api-key": key})
with urllib.request.urlopen(request, timeout=15) as response:
    voices = json.load(response).get("voices", [])

search = sys.argv[1].lower() if len(sys.argv) > 1 else ""
print(f"{'NAME':<28} {'VOICE ID':<22} TYPE      DESCRIPTION")
for v in sorted(voices, key=lambda v: v.get("name", "")):
    if search and search not in v.get("name", "").lower():
        continue
    labels = v.get("labels") or {}
    desc = ", ".join(str(x) for x in (labels.get("gender"), labels.get("accent"), labels.get("description")) if x)
    print(f"{v.get('name', '')[:27]:<28} {v.get('voice_id', ''):<22} {v.get('category', ''):<9} {desc}")
print(f"\n{len(voices)} voices in your account. Voices from the Voice Library only appear "
      "here after you add them to 'My Voices'.")
