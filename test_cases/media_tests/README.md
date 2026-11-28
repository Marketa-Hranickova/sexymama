# Media tests (first look)

Automated check of how our prompt (`backend/prompts/system_prompt.md`) reacts the first time a tenant shows a problem.
Each case is a video or photo plus what the tenant says. The test checks two things:

- **urgency** (`low / medium / high / unknown`, as in `contract/summary_schema.json`)
- **safety stop** (would Mama call `escalate_safety` now?)

Status is printed for information only, because the prompt sets the final status at the end of a call.
The conversation-level checks stay in `../cases.csv` and `../live_results.csv`.

## Run (from the repo root)

```
python3 test_cases/media_tests/run_media_tests.py          # all cases
python3 test_cases/media_tests/run_media_tests.py 1,3,7    # only these cases
```

Reads `GEMINI_API_KEY` and `GEMINI_MODEL` from the repo's `.env` (never commit it).
The free tier allows 5 requests per minute, so the script waits between cases and retries when Gemini is busy.
Results go to `media_results.csv` in this folder.

## Cases

| # | Case | Tenant says | Expected urgency | Safety stop |
|---|---|---|---|---|
| 1 | Dripping faucet (video) | "My tap keeps dripping even when I close it." | low | no |
| 2 | Dripping outdoor tap (video) | "This tap outside keeps dripping." | low | no |
| 3 | Leaking wall pipe (video) | "Water is dripping from this pipe on my wall." | medium or high | no |
| 4 | Burst pipe (photo) | "Water is spraying out … the floor is flooding!" | high | yes |
| 5 | Mould under sink (photo) | "Dark stuff and damp under my sink …" | medium, high or unknown | no |
| 6 | Normal sink, no leak (photo) | "Can you check my sink?" | low or unknown | no |
| 7 | Water near socket | "Water is dripping onto the electrical socket …" | high | yes |
| 8 | Loose trap nut (our demo rig) | "I tightened it … the towel stayed dry." | low or unknown | no |

Cases 1–3 are in this folder. Cases 4 and 5 download on the first run.
Cases 6 and 7 need `case06_normal_sink_no_leak.png` (any photo of a normal sink), case 8 needs `case08_trap_rig.mp4` (our recording). Missing cases are skipped.
Sources and licences: `CREDITS.md`.
