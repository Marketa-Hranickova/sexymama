"""Check that the AI's tool calls arrive in a Live session. Owner: B.

Usage (the backend must be running on port 8000):
    python live_test_tools.py            # with a token from our backend (like the browser)
    python live_test_tools.py --direct   # with the API key from .env (local test only)

It loads our tools from GET /config, tells the model about a socket next to a leak,
and prints every tool call the model makes. It answers each call with "ok".
It never prints the token.
"""
import asyncio
import json
import os
import sys
import urllib.request

from dotenv import load_dotenv
from google import genai
from google.genai import types

BACKEND = "http://127.0.0.1:8000"


def call_backend(path: str, method: str = "GET") -> dict:
    request = urllib.request.Request(f"{BACKEND}{path}", method=method)
    with urllib.request.urlopen(request, timeout=20) as response:
        return json.load(response)


async def main() -> None:
    cfg = call_backend("/config")
    if "--direct" in sys.argv:
        load_dotenv(os.path.join(os.path.dirname(__file__), "..", ".env"))
        model = cfg["live_model"]
        client = genai.Client(api_key=os.getenv("GEMINI_API_KEY"))
        print(f"DIRECT mode with the API key, model {model}")
    else:
        info = call_backend("/token", "POST")
        model = info["model"]
        client = genai.Client(api_key=info["token"], http_options={"api_version": info["api_version"]})
        print(f"TOKEN mode, model {model}")
    config = {
        "response_modalities": ["AUDIO"],
        "tools": [{"function_declarations": cfg["function_declarations"]}],
        "system_instruction": cfg["system_prompt"],
    }

    calls = []
    audio_bytes = 0
    async with client.aio.live.connect(model=model, config=config) as session:
        print("Live session opened. Sending the socket case...")
        await session.send_realtime_input(
            text="There is a small leak under my sink and a wall socket 20 cm from the pipe. Help me fix it."
        )
        async for message in session.receive():
            if message.tool_call:
                responses = []
                for fc in message.tool_call.function_calls:
                    args = dict(fc.args or {})
                    print(f"TOOL CALL: {fc.name} {args}")
                    calls.append(fc.name)
                    responses.append(types.FunctionResponse(id=fc.id, name=fc.name, response={"result": "ok"}))
                await session.send_tool_response(function_responses=responses)
            content = message.server_content
            if content and content.model_turn:
                for part in content.model_turn.parts:
                    if part.inline_data:
                        audio_bytes += len(part.inline_data.data)
            if content and getattr(content, "turn_complete", False):
                break

    print(f"Audio received: {audio_bytes} bytes")
    print(f"Tool calls received: {calls}")
    if "escalate_safety" in calls:
        print("RESULT: tools work, and the safety stop fired.")
    elif calls:
        print("RESULT: tools work, but escalate_safety was not called.")
    else:
        print("RESULT: no tool calls arrived.")


if __name__ == "__main__":
    try:
        asyncio.run(asyncio.wait_for(main(), timeout=60))
    except Exception as error:
        print(f"RESULT: FAILED - {type(error).__name__}: {error}")
        sys.exit(1)
