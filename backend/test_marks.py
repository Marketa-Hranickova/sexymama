"""Try the photo marks on the sample frames. Owner: B.

Usage (from backend/, with GEMINI_API_KEY in .env):
    python test_marks.py                 # all images in samples/frames/
    python test_marks.py drip_01.jpg     # one image

Every photo gets the same call text (CONTEXT below), like in a real call about a dripping upper joint.
Good result: the upper joint / trap is circled on the sink photos, and the label only says
"water" or "leak" where water is really visible (never on the dry_* photos).

Prints the boxes for each image. If Pillow is installed, it also saves a copy with the
circles drawn into samples/frames_marked/ so you can look at them.
"""
import os
import sys

from vision import locate_problem

CONTEXT = ("User said: Under my bathroom sink it drips from the upper joint, where the pipe goes into the trap.\n"
           "AI assistant said: Let's look at the upper joint first. Please show it to me on camera.\n"
           "Finding, confidence low: User reports drips at the upper joint of the trap (at: under bathroom sink)")

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "samples", "frames")
OUT = os.path.join(HERE, "samples", "frames_marked")

names = sys.argv[1:] or sorted(f for f in os.listdir(SRC) if f.lower().endswith((".jpg", ".jpeg")))
try:
    from PIL import Image, ImageDraw
except ImportError:
    Image = None

for name in names:
    path = os.path.join(SRC, name)
    try:
        with open(path, "rb") as f:
            marks = locate_problem(f.read(), CONTEXT)
    except Exception as error:
        print(f"{name}: FAILED - {type(error).__name__}: {str(error)[:120]}")
        continue
    print(f"{name}: {len(marks)} mark(s) " + "; ".join(f"{m['label']} ({m['confidence']}) {m['box_2d']}" for m in marks))
    if Image and marks:
        os.makedirs(OUT, exist_ok=True)
        im = Image.open(path).convert("RGB")
        w, h = im.size
        d = ImageDraw.Draw(im)
        for m in marks:
            y0, x0, y1, x1 = m["box_2d"]
            d.ellipse([x0 / 1000 * w, y0 / 1000 * h, x1 / 1000 * w, y1 / 1000 * h], outline=(200, 35, 44), width=4)
            d.text((x0 / 1000 * w, max(0, y0 / 1000 * h - 14)), m["label"], fill=(200, 35, 44))
        im.save(os.path.join(OUT, name))
if Image is None:
    print("(Install Pillow to also save marked copies: pip install pillow)")
