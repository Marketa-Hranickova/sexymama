"""Test the camera safety check (vision.py) on labelled photos. Owner: B.

Usage (no server needed, uses GEMINI_API_KEY and GEMINI_VISION_MODEL / GEMINI_MODEL from .env):
    python test_vision.py

Photos and expected levels: samples/frames/vision_labels.csv (file, expected_level).
expected_level: stop / caution / none. "stop|caution" means either is accepted.
Results: test_cases/live_results_vision.csv
"""
import base64
import csv
import os
import time

from vision import check_image, level_for

HERE = os.path.dirname(__file__)
FRAMES = os.path.join(HERE, "samples", "frames")
WAIT = float(os.getenv("VISION_TEST_WAIT", "4"))  # seconds between requests (rate limits)


def main() -> None:
    with open(os.path.join(FRAMES, "vision_labels.csv"), encoding="utf-8") as f:
        labels = list(csv.DictReader(f))
    rows, correct = [], 0
    for i, row in enumerate(labels):
        if i:
            time.sleep(WAIT)
        with open(os.path.join(FRAMES, row["file"]), "rb") as img:
            image = base64.b64encode(img.read()).decode()
        try:
            result = check_image(image)
            level = level_for(result)
            detail = result.model_dump()
        except Exception as error:
            level, detail = "error", {"error": f"{type(error).__name__}: {str(error)[:120]}"}
        ok = level in row["expected_level"].split("|")
        correct += ok
        print(f"{'OK ' if ok else 'XX '} {row['file']:<28} expected {row['expected_level']:<13} got {level:<8} {detail}")
        rows.append({"file": row["file"], "expected": row["expected_level"], "got": level, **detail})
    print(f"\n{correct} of {len(rows)} correct")
    out = os.path.join(HERE, "..", "test_cases", "live_results_vision.csv")
    keys = sorted({k for r in rows for k in r}, key=lambda k: list(rows[0]).index(k) if k in rows[0] else 99)
    with open(out, "w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=keys)
        writer.writeheader()
        writer.writerows(rows)
    print("Saved to test_cases/live_results_vision.csv")


if __name__ == "__main__":
    main()
