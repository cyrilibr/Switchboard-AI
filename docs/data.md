# Data

## Import format

CSV with a header, or JSONL with one object per line. One row per model answer, up to 50 MB and 500,000 rows.

**Size that was measured.** With CSV files of five tasks, two runs in the evidence and four in the history, on one Windows laptop:

| Items per run | Import evidence | Register history | One decision | Memory |
|---|---|---|---|---|
| 1,000 | 0.04 s | 0.04 s | 0.02 s | 125 MB |
| 10,000 | 0.3 s | 0.1 s | 0.08 s | 154 MB |
| 50,000 | 1.6 s | 0.4 s | 0.4 s | 280 MB |
| 100,000 | 3.6 s | 1.0 s | 0.9 s | 438 MB |

Up to 50,000 items per run the page stays quick. Larger files work but each change of a setting takes longer. JSONL repeats every field name, so it reaches the 50 MB limit sooner and needs more memory: with four models in the history that is at about 38,000 items per run, which took 3 s to import and 620 MB. `scripts/measure_scale.py` repeats the measurement.

| Column | Required | Meaning |
|---|---|---|
| `item_id` | yes | The same id in every run. This pairs the answers |
| `task` | yes | The kind of work |
| `task_version` | no | Names the exact work and its grading rules, such as `triage rubric 3`. One value per task in a file. A history is used on a task only if both files state the same value, so change it when the work or the grading changes |
| `model` | yes | Model name |
| `status` | yes, may be blank | `correct`, `partial`, `incorrect`, `unparsed`, `failed_call`, `empty` or `missing`. Blank is derived from the score |
| `score` | yes, may be blank | 0 to 1. Must be blank when the call failed |
| `run_id` | no | Needed if one model was run more than once |
| `input_tokens`, `output_tokens` | no | Needed to work out cost from a price |
| `cost` | no | Logged cost of the call in dollars. Used unless you enter a price for that run |
| `provider`, `checkpoint`, `run_date`, `lineage` | no | Identify the run. A history is used only if provider and checkpoint match your current model. Lineage names the model family, which the check of a history leaves out in turn |
| `prompt_hash` | no | Finds the same prompt under two ids |

The file is checked in full before anything is stored. If one row is wrong, nothing is stored and the row numbers are listed. A column or JSON field that appears twice is refused, because one value would hide the other. Prompt and answer text is never stored, even if the file has it.

A **history** is the same format with at least four models that answered the same 40 or more items on a task. Import it, then choose "Use as history of known models", or register it later on the Method page. To be usable it must state `task_version`, `provider` and `checkpoint`, and the new file must state the same ones. Without them the file can still be imported and judged, and the plain rule decides.

## Where data goes

The Advisor never sends or stores your request. In the full application, My stack and the grades from Compare are kept by your browser, and a button on each page clears them. The offline page keeps them for one tab only, because all HTML files opened from disk may share the lasting storage. Save them as a file to keep them. The offline page also carries a rule for the browser that forbids it every connection.

Decision Studio keeps everything in one SQLite file, `data/app/switchboard-2.db`. Versions 1.x used `data/app/switchboard.db`, and 2.0 neither reads nor changes it. To keep old records, go on using the old version for them, or export them there. Saved decisions cannot be changed or deleted through the application. To start again, stop the application and move that file away.

## Bundled data

| File | What it is |
|---|---|
| `switchboard/catalogue/snapshot.json` | Models, prices, tests and scores of the Advisor, 24 December 2026. See [coverage.md](coverage.md) |
| `samples/evaluation.csv`, `samples/history.csv` | Invented. Atlas-2 and Comet-mini do not exist |
| `switchboard/replay/cases.json` | Eight invented challenge cases. The true gaps were set by hand and the answers drawn at random |
| `switchboard/replay/research.json` | Summary tables from the research. Each names the project file it came from and that file's SHA-256 |
| `switchboard/catalogue/prices.csv` | List prices of earlier models, with source and date read. For the 57 current models Decision Studio takes the prices of the snapshot, by exact name, short name or API name. Check that they are what you pay. Prices older than 90 days are flagged |
| `switchboard/advisor/reader.json` | Weights of about 1,800 words and pieces of words for the request reader. See [advisor.md](advisor.md) |

The research tables are computed from LLMRouterBench (arXiv 2601.07206) and the benchmarks inside it. Some of those restrict redistribution, so the package has no question, answer or per-item result. The source records stay on the author's machine. [provenance.md](provenance.md) lists each source.
