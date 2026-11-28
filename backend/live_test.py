"""Check that a real Live session works with a token from our backend. Owner: B.

Usage (the backend must be running on port 8000):
    python live_test.py

It sends one text message and counts the audio bytes that come back.
It never prints the token.
"""
import asyncio
import json
import sys
import urllib.request

from google import genai

BACKEND = "http://127.0.0.1:8000"


def get_token() -> dict:
    request = urllib.request.Request(f"{BACKEND}/token", method="POST")
    with urllib.request.urlopen(request, timeout=20) as response:
        return json.load(response)


async def main() -> None:
    info = get_token()
    print(f"Got a token for model {info['model']} (api {info['api_version']})")

    # The ephemeral token is used like an API key, with the v1beta API version.
    client = genai.Client(api_key=info["token"], http_options={"api_version": info["api_version"]})
    config = {"response_modalities": ["AUDIO"]}

    audio_bytes = 0
    async with client.aio.live.connect(model=info["model"], config=config) as session:
        print("Live session opened. Sending a text message...")
        await session.send_realtime_input(text="Say hello in one short sentence.")

        async for message in session.receive():
            content = message.server_content
            if content and content.model_turn:
                for part in content.model_turn.parts:
                    if part.inline_data:
                        audio_bytes += len(part.inline_data.data)
            if content and getattr(content, "turn_complete", False):
                break  # the model finished its answer

    print(f"Audio received: {audio_bytes} bytes")
    print("RESULT: Live works." if audio_bytes > 0 else "RESULT: session opened but no audio came back.")


if __name__ == "__main__":
    try:
        asyncio.run(asyncio.wait_for(main(), timeout=40))
    except Exception as error:
        print(f"RESULT: FAILED - {type(error).__name__}: {error}")
        sys.exit(1)
