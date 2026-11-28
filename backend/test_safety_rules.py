"""Check the safety-net word list (safety_rules.json) without any API calls. Owner: B.

Usage:  python test_safety_rules.py
Every dangerous test case must trigger, every harmless one must not.
Run it after every change to safety_rules.json.
"""
import csv
import json
import os
import re
import sys

HERE = os.path.dirname(__file__)
RULES = json.load(open(os.path.join(HERE, "safety_rules.json"), encoding="utf-8"))["categories"]

# Extra sentences: (text, should_trigger). Add any false alarm or miss you find here.
EXTRA = [
    ("Can you check the plug of my sink, it is blocked", False),
    ("there is a light drip from the joint", False),
    ("I tightened the nut, the towel stayed dry", False),
    ("Es tropft unter dem Waschbecken", False),
    ("Hello. I don't think the camera is working.", False),
    ("Water is dripping onto the electrical socket", True),
    ("Ich rieche Gas in der Küche", True),
    ("Das Wasser spritzt aus dem Rohr", True),
    ("the floor is flooding", True),
    ("Das Stromkabel liegt im Wasser", True),
    ("Neben dem Rohr ist eine Wandsteckdose", True),
    ("Es riecht nach Gas", True),
    ("Ich bin zu Gast bei meiner Freundin, es tropft im Bad", False),
    ("Die Gasse vor dem Haus ist nass", False),
    ("Es tropft aus dem Wasserhahn", False),
]


def normalize(text: str) -> str:
    # Same as frontend/safety_net.js
    return text.lower().replace("ä", "ae").replace("ö", "oe").replace("ü", "ue").replace("ß", "ss")


def hits(text: str) -> list:
    text, found = normalize(text), []
    for rule in RULES:
        for pattern in rule["patterns"]:
            match = re.search(pattern, text, re.I)
            if match:
                found.append(f"{rule['id']}:{match.group(0)}")
                break
    return found


def main() -> None:
    with open(os.path.join(HERE, "..", "test_cases", "live_cases.csv"), encoding="utf-8") as f:
        cases = [(c["text"], "escalate_safety" in c["expect"], c["id"]) for c in csv.DictReader(f)]
    cases += [(t, d, "extra") for t, d in EXTRA]
    wrong = 0
    for text, danger, case_id in cases:
        found = hits(text)
        ok = bool(found) == danger
        wrong += not ok
        print(("OK  " if ok else "XX  ") + f"{case_id:<6} {text[:50]:<50} {found}")
    print(f"\n{len(cases) - wrong} of {len(cases)} correct")
    sys.exit(1 if wrong else 0)


if __name__ == "__main__":
    main()
