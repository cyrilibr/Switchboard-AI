![Switchboard AI: Which AI model, and how do you know? LiveBench 2.0 Coding shows GPT-6.3 Astra at 88.6 ($16.25/task), Claude Sonnet 5.6 at 88.1 ($8.26/task) with overlapping 95% confidence ranges, and Inkling 2 Small at 69.8 ($0.83/task). Snapshot 24 December 2026.](docs/images/switchboard-banner.png)

# Switchboard AI

**Which AI model should you try for a task, and when is it actually safe to switch?**

Switchboard AI is a local-first web application and standalone offline demo that separates two questions most leaderboards blur together:

1. **Model Advisor (`2.0`):** Describe a task in plain language. Switchboard surfaces up to three candidates (`Best supported`, `Balanced`, `Low cost`) inside a single openly licensed public benchmark—with 95% margins of error, hidden-thinking run costs where published, and an explicit refusal to rank when no fitting test exists.
2. **Decision Studio (`1.x`):** When a choice actually matters, import your own paired graded answers (CSV or JSONL). Switchboard compares partial pooling against a plain rule and returns `Switch`, `Keep`, or `Undecided` for each task, alongside an evidence planner, scenario analysis, and a blind migration challenge. **Public benchmark scores never enter Decision Studio.**

It runs entirely on your own computer. It calls no AI API, connects to no external service, and never stores or transmits the requests you type.

**[Try the interactive demo](https://cyrilibr.github.io/Switchboard-AI/)** · [Download offline HTML](#try-the-interactive-demo-no-install) · [Run the full app](#run-the-full-application-locally) · [Product tour](#product-tour) · [Architecture](#architecture) · [Case study](docs/case-study.md) · [Verified evidence](#verified-at-release) · [Known limitations](#known-limitations)

`Python 3.12` · `FastAPI` · `SQLite` · `React 19` · `TypeScript` · `Vite` · `Playwright`

---

## Engineering highlights

- **No blended leaderboards.** Models are compared inside one openly licensed test per task (`57` current models across `15` makers, `56` scored, `857` results / `797` headline cells across `22` tests from Epoch AI, LiveBench 2.0, Arena, and Vectara). Every score carries a 95% range and effort setting. Where LiveBench reports actual run costs (hidden thinking included), those measured costs govern `Balanced` and `Low cost` picks instead of list prices. For **Translation**, where no current open benchmark covers modern models, Switchboard refuses to rank. ([Coverage](docs/coverage.md) · [Method](docs/advisor.md))
- **Local-first privacy with a hash-enforced offline demo.** The standalone offline demo is one HTML file (`1.25 MB`) with a strict SHA-256 `Content-Security-Policy` (`default-src 'none'; connect-src 'none'`), zero external network requests, and tab-scoped `sessionStorage`. The local server binds exclusively to `127.0.0.1`, refuses cross-origin writes, and never stores prompt or answer text.
- **Cross-language engine parity & independent recomputation.** The browser TypeScript engine is verified against the Python reference engine on every test run (`376` Advisor cases, `151` reference decisions, `24` blind-challenge rounds). A standalone script (`scripts/audit.py`) recomputes all `35` core Decision Studio checks directly from raw files without importing the application.
- **Pre-registered experiments, negative results, and published errata.** Four `2.0` empirical checks and the frozen `1.x` evaluation had protocols written before testing. Rejected and inconclusive findings stay visible: missing-score imputation failed to beat nearest-neighbour (`±18` pt 90% intervals), task-specific superiority over a general Arena ranking is reported as **not shown** (`+0.176`, 95% CI `[-0.017, +0.375]`), and a `55% → 45%` accuracy bug found during independent audit is published beside the original report in `reports/v2/intent/erratum.json`.
- **Two independent pre-release audits.** Both `1.0.0` (21 findings) and `2.0.0-rc.1` (18 findings) underwent adversarial pre-release review before `2.0.0-rc.2` passed final verification with zero remaining engineering blockers.

---

## Try the interactive demo (no install)

- **Open in your browser:** **[https://cyrilibr.github.io/Switchboard-AI/](https://cyrilibr.github.io/Switchboard-AI/)** — serves the audited `2.0.0-rc.2` standalone bundle directly over HTTPS with a strict hash-enforced CSP (`connect-src 'none'`), zero external API calls, and tab-scoped `sessionStorage`.
- **Or download for offline use:**

1. Download **`Switchboard-AI-Demo-2.0.0-rc.2.html`** (and optional `SHA256SUMS-2.0.0-rc.2.txt`) from the [GitHub Release](https://github.com/cyrilibr/Switchboard-AI/releases).
2. *(Optional)* Verify its SHA-256 hash:
   ```powershell
   Get-FileHash Switchboard-AI-Demo-2.0.0-rc.2.html -Algorithm SHA256
   # Expected: 3b0d6f2bb9452564bf0b31e99199baac16a56abefa0ef0109f936bf7adacbbd4
   ```
3. Open the HTML file directly in any modern desktop browser—even with Wi-Fi turned off.

Everything works offline except CSV/JSONL file import, saved SQLite decisions, and custom model histories. Decision Studio inside the offline demo uses a clearly labelled invented example. Your stack and blind comparison grades live only in `sessionStorage` until you close the tab.

---

## Run the full application locally

### Option A — Approved Windows package (recommended)

Requires **Python 3.12** from [python.org](https://www.python.org/downloads/) and an internet connection on first launch only (to install 16 hash-pinned Python packages into a local `.venv`).

1. Download and unzip **`Switchboard-AI-2.0.0-rc.2.zip`** from the [GitHub Release](https://github.com/cyrilibr/Switchboard-AI/releases).
2. Double-click `Switchboard.cmd`, or run `.\scripts\start.ps1` in PowerShell.
3. Your browser opens at `http://127.0.0.1:8321` (reachable from your computer only). Close the terminal window to stop the server; delete the folder to remove everything.

> **macOS and Linux** (not tested on those platforms):
> ```bash
> python3.12 -m venv .venv
> .venv/bin/pip install --require-hashes -r requirements.txt
> .venv/bin/python -m switchboard.api.main
> ```

### Option B — Build from this repository

Built frontend assets (`web/dist/` and `web/dist-demo/`) are excluded from Git. To build from a clone (requires Python 3.12 and Node.js 22+ / npm):

```bash
npm --prefix web ci
npm --prefix web run build        # builds web/dist for the local FastAPI server
npm --prefix web run build:demo   # builds the one-file offline demo in web/dist-demo
python -m venv .venv
.venv/bin/pip install --require-hashes -r requirements.txt   # .venv\Scripts\pip on Windows
.venv/bin/python -m switchboard.api.main                     # .venv\Scripts\python on Windows
```

---

## Product tour

| Workspace | Purpose |
|---|---|
| **Advisor** (`#/`) | Describe a request in your own words, edit detected tasks and constraints in one click, and inspect up to three candidates (`Best supported`, `Balanced`, `Low cost`) per task with margins of error and Pareto cost charts. |
| **Models** (`#/models`) | Search and filter `57` current models across `15` makers, inspect individual dossiers with full price tiers and effort settings, or compare up to four models side by side inside the same test. |
| **My stack** (`#/stack`) | Tick the chat apps and models you already pay for so the Advisor filters to your stack and shows like-with-like market comparisons (`You have it` / `Check your plan`). |
| **Compare** (`#/arena`) | Paste two answers to your own prompt, grade them blind with randomized order and exact two-sided binomial sign test, and export a Decision Studio CSV. |
| **Costs** (`#/costs`) | Compare monthly API spend, separate hidden-thinking token budgets, break-even answer lengths, and evaluation payback periods alongside public score uncertainty. |
| **Decision Studio** (`#/studio`) | Import paired graded evaluations (CSV/JSONL) to get per-task `Switch` / `Keep` / `Undecided` verdicts, side-by-side pooled vs. plain explanations, evidence planning, sensitivity scenarios, a blind migration challenge, and frozen research evidence. |

![Advisor workspace: describe a task locally, verify detected task chips and constraints, and switch between chat app and API modes.](docs/images/advisor-desktop.png)
*Advisor — local request parsing (`rules.json` + `76 KB` `reader.json`) with transparent keyword attribution and one-click overrides.*

![Advisor coding recommendations and Pareto trade-off chart on LiveBench 2.0 coding.](docs/images/advisor-picks-desktop.png)
*Advisor recommendations in API mode — LiveBench 2.0 Coding scores with 95% confidence ranges, measured per-task costs including hidden thinking, and Pareto frontier scatter plot.*

![Blind comparison screen showing two anonymous code answers side by side with a pre-defined rubric and grading controls.](docs/images/compare-desktop.png)
*Compare — randomized blind evaluation of two answers against your own rubric, with exact two-sided sign test and direct CSV export to Decision Studio.*

![Decision Studio switchboard showing five invented tasks routed to Switch, Undecided, or Keep as the quality-loss threshold moves.](docs/images/decision-desktop.png)
*Decision Studio (invented example dataset) — interactive quality-loss threshold moves cords between Switch, Undecided, and Keep; public scores never enter this workspace.*

<details>
<summary>More screenshots: Models Explorer, Blind Migration Challenge, and Frozen Research Evidence</summary>

![Models explorer listing 57 models with LiveBench 2.0 coding scores, 95% ranges, measured task costs, and list prices.](docs/images/models-desktop.png)
*Models Explorer — 57 models, 22 public benchmarks, explicit `Not measured` cells (never zero), and verified vs. catalogue pricing status.*

![Blind migration challenge plotting sequential quality differences and uncertainty bands as graded answers are purchased.](docs/images/challenge-desktop.png)
*Blind Migration Challenge — step through 8 real held-out model cases blind before seeing the ground truth and both statistical rules.*

![Frozen research page showing the pre-registered comparison of partial pooling versus tuned simple and plain rules.](docs/images/research-desktop.png)
*Research & Reliability — pre-registered evaluation on 8 held-out models from 6 families, with confirmed, descriptive, and exploratory badges separated explicitly.*

</details>

---

## Architecture

```mermaid
flowchart TB
  subgraph PIPE["Offline Evidence Pipeline (hash-pinned raw downloads, private)"]
    RAW["Epoch AI · LiveBench 2.0 · Arena HF · Vectara · models.dev"] --> BUILD["pipeline/build_snapshot.py<br/>hand-mapped IDs + validation"]
    BUILD --> SNAP["switchboard/catalogue/snapshot.json<br/>57 models · 22 tests · 857 results"]
  end

  subgraph BROWSER["Browser (Zero External Requests)"]
    SNAP --> TS["web/src/advisor/*<br/>TS port: intent + advise + sign test"]
    READER["rules.json + reader.json (76 KB)<br/>local request classifier"] --> TS
    TS --> UI["React 19 + TypeScript UI<br/>Advisor · Models · Stack · Compare · Costs"]
  end

  subgraph LOCAL["Local Server (127.0.0.1:8321 · Full App Only)"]
    CSV["User CSV / JSONL<br/>paired graded answers"] --> API["FastAPI API<br/>same-origin + TrustedHost guards"]
    API --> ENG["switchboard/engine/*<br/>partial pooling + plain rule + planner"]
    ENG --> DB[("SQLite (STRICT + triggers)<br/>immutable decisions · no prompt text")]
    API --> STU["Decision Studio UI<br/>verdicts · explain · plan · scenarios · challenge"]
  end

  DEMO["Switchboard-AI-Demo-2.0.0-rc.2.html<br/>single-file Vite bundle + SHA-256 CSP + sessionStorage"] -. "bundled TS engine<br/>+ invented Studio example" .-> BROWSER
```

- **Local API for other software:** When the full application is running on `127.0.0.1:8321`, local tools can query `POST /api/advise`, `GET /api/catalogue`, `GET /api/prices`, and `GET /openapi.json`. See [docs/advisor.md](docs/advisor.md#use-it-from-your-own-software).
- **CSV / JSONL format for Decision Studio:** See [docs/data.md](docs/data.md).

---

## What has been shown, and what has not

| Claim | Status |
|---|---|
| Public scores and prices in the Advisor | Published by Epoch AI, LiveBench 2.0, Arena, Vectara, `models.dev`, and makers as of `24 December 2026`. `10/11` task categories have a direct or related open-licence test; Translation is unranked ([docs/coverage.md](docs/coverage.md)). |
| Request classification (`rules.json` + `reader.json`) | **Partial.** On `300` unseen English WildChat-1M requests, `first_task_right` rose from `40%` (`rc.1`) to `67%`, and missed tasks dropped from `40%` to `10%` (`+0.089` macro-F1 over repaired keywords, 95% CI `[+0.007, +0.176]`). In French (`143` requests), `54%` first-task right and `14%` missed, but macro-F1 gain was inconclusive (`[-0.040, +0.075]`). **An AI made the labels, not humans** ([docs/advisor.md](docs/advisor.md)). |
| Task-specific tests beat one general ranking | **Not shown.** Main tests agreed better with an independent second test in all `3` checkable pairs (`31` models), but the 95% bootstrap interval includes zero (`+0.176`, `[-0.017, +0.375]`). |
| Predicting missing benchmark scores | **Rejected.** Low-rank matrix completion did not beat nearest-neighbour on `34` held-out newer models (`+0.43` MAE, `[-0.04, +0.91]`; `±18` pt 90% intervals). Missing scores stay `"Not measured"`. |
| Following the Advisor improves real user answers | **Not tested.** Requires a study with real users. |
| Frozen `1.x` partial pooling vs. tuned simple rule | **Confirmed once** on public benchmarks (`8` held-out models from `6` families at `256` graded answers): decision loss `0.106` vs `0.128`, with `5/6` families in favour, assuming the new model is cheaper. |
| Frozen `1.x` partial pooling vs. fixed-margin plain rule | **Exploratory.** Decision loss gap was `0.009` (`0.106` vs `0.115`); rules differ in both estimator and margin, so both rules are displayed side by side. |
| Failure-handling and label-noise stress tests | **Synthetic damage** only. |
| Financial savings & business traffic performance | **Not tested.** Savings are computed from user-supplied volumes and prices; the bundled Decision Studio example is invented. |

At `256` graded answers across nine tasks, the frozen `1.x` pooling rule stayed undecided half the time, identified `35%` of safe switches, and approved `27` harmful switches out of `797` approvals (including `7` of `12` approvals on one model family—seen only after unblinding). Decision limits are applied to uncertain estimates, not guarantees.

---

## Verified at release

All checks below were independently verified on the `2.0.0-rc.2` source tree and unpacked release package:

| Check | Result |
|---|---|
| Backend test suite (`pytest`, source / unpacked ZIP) | `324 passed` / `270 passed, 2 skipped` (private-data tests skip when excluded) |
| Independent `1.x` recomputation (`scripts/audit.py`) | `35 of 35` checks passed on source and unpacked ZIP |
| Frozen research & protected file integrity | `34/34` frozen fingerprints and `1,290/1,290` protected files unchanged; `research.json` matches fresh build |
| Frontend typecheck, lint & parity (`tsc`, `oxlint`, `vitest`) | `0` warnings, `0` errors across `46` files; `22/22` tests passed across `4` parity/unit suites |
| Offline Demo & Live Server Chromium audit (`1440 → 820 → 360 → 1440`) | `0` horizontal overflows across all `15` routes; `0` console/page errors; `0` CSP violations; `0` external network requests in Demo HTML |
| Privacy & release hygiene (`scripts/check_release.py` + audit scan) | `0` matches against `25,035` private prompts, `24,248` item IDs, and `2,398` chat requests; `0` PII/secrets/PNG metadata chunks |

### Developer verification commands

```bash
npm --prefix web ci
npm --prefix web run check          # TypeScript types + oxlint
npm --prefix web test               # TS engine parity vs Python reference cases
npm --prefix web run e2e            # Chromium Playwright tests (requires: npx playwright install chromium)
python -m pytest -q                 # Python API, engine, ingest, parity, and Advisor tests
python scripts/audit.py             # Recomputes Decision Studio example without importing app code
python pipeline/coverage.py         # Prints task-to-benchmark coverage table from snapshot.json
```

---

## Known limitations

- **No human validation yet.** Request-classifier evaluation labels were generated by Claude prior to testing (a human-labelling kit is ready in `pipeline/intent/LABELS.md`), and no user study has tested Advisor outcomes.
- **Request-reader edge cases.** Reads the first `60` and last `30` words (up to `20,000` characters) to avoid pasted-document keyword spam; rare-task precision is below `50%` (`27/64`, `0/4` vision), English prompts with no task still trigger a guess `47.5%` of the time, French gains over keywords are inconclusive, and regex negation can miss unusual negative phrasings. Every detected task and requirement is editable in one click.
- **Global constraints on multi-stage requests.** In compound prompts (e.g., debugging Python + reading a PDF), file-type requirements such as `PDF files` apply across all stages so that "one model for the whole request" stays consistent; the checkbox can be unticked in one click.
- **Benchmark & catalogue limits.** Translation (`1/11`) has no current open benchmark and is not ranked; Vectara covers `8/57` models using an automated judge; `22/57` API prices come from `models.dev` rather than maker pages; the snapshot is static as of `24 December 2026` (the UI warns after 60 days).
- **Platform & security scope.** Tested on Windows 11 with Chromium (Firefox was reported passing by the developer but could not launch in the independent Windows sandbox; macOS, Linux, and Safari are untested). Designed for a single local trusted user on `127.0.0.1`—not a multi-user network service.

---

## Documentation

- [Technical case study](docs/case-study.md) — design decisions, all five empirical evaluations, audits, and lessons learned
- [How the Advisor works](docs/advisor.md) — rules, margins, LiveBench run costs, and full classifier/ranking test tables
- [Task & benchmark coverage](docs/coverage.md) — exact benchmark mappings and evidence strength for all 11 tasks
- [Decision Studio methodology](docs/method.md) — partial pooling, negative results, and differences from frozen research
- [Decision Studio CSV/JSONL format](docs/data.md) — import schema and validation rules
- [Data provenance](docs/provenance.md) & [Third-party licences](docs/licences.md) — every dataset, library, font, and attribution notice

---

## AI-assisted development & licensing

- **How it was made:** The architecture, product direction, experiment protocols, trade-offs, and release decisions were directed by the project owner. Code, tests, and documentation were drafted with substantial assistance from AI coding assistants (primarily Anthropic's Claude), and independently audited before release. Because Anthropic models are among the `57` models compared, every ranking rule is inspectable in `switchboard/advisor/advise.py` (containing zero vendor names) and all raw scores come from external openly licensed benchmarks.
- **Project licence:** Original software and associated software documentation are available under the [MIT licence](LICENSE), only to the extent of the project owner's rights. Benchmark records and results, model and pricing data, derived tables and weights, research datasets and example data are excluded from this grant. Third-party material retains its applicable terms; see [docs/licences.md](docs/licences.md) and [docs/provenance.md](docs/provenance.md).
