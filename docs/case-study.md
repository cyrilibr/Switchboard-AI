# Technical Case Study: Switchboard AI

**Which AI model should you try, and how do you know when switching is safe?**

Switchboard AI is a local-first model-selection and migration-evaluation system built around one engineering rule: **never hide uncertainty behind a single ranking, and never mistake a public benchmark for proof on your own work.**

The project evolved across two major phases:
- **1.x — Decision Studio:** A statistical migration evaluator that ingests a team's own paired graded answers and outputs `Switch`, `Keep`, or `Undecided` per task.
- **2.0 — Model Advisor & Personal Workbench:** A public-evidence advisor, model explorer, stack filter, blind comparison tool, and API cost calculator running locally in the browser—and distributable as a single offline HTML file.

---

## 1. The Engineering Problem

Public AI leaderboards fail everyday users and engineering teams in four concrete ways:

1. **Blended composite scores** average unrelated capabilities (creative writing, math, coding) into one rank.
2. **Hidden margins of error** present noisy 22-task differences as decisive winners.
3. **List-price distortion** compares a model's maximum-effort benchmark score against per-token list prices that omit hidden reasoning tokens.
4. **Conflation of public benchmarks with production safety** encourages model migrations without testing on the team's actual traffic.

Switchboard separates these cleanly. Public benchmarks are used *only* in the Advisor to narrow candidates; **Decision Studio never reads a public score** and makes verdicts strictly from user-supplied paired evaluations.

---

## 2. Architecture & Data Engineering

### Hash-pinned, open-licence evidence pipeline
`pipeline/build_snapshot.py` builds `switchboard/catalogue/snapshot.json` (`57` models from `15` vendors, `56` scored, `857` results / `797` headline cells across `22` tests, as of `24 December 2026`) from five openly licensed sources:
- **Epoch AI** (`CC BY 4.0`) — FrontierMath tiers 1–3 & 4, OTIS Mock AIME, GPQA Diamond, SimpleQA Verified, MirrorCode, Furniture Assembly (pass-through third-party tables are intentionally excluded so upstream terms are respected).
- **LiveBench 2.0** (`CC BY 4.0`) — Coding, Research, Data Analysis, and Design, including **actual measured per-task run costs** (hidden thinking tokens included).
- **Arena Leaderboard Dataset on Hugging Face** (`CC BY 4.0`) — Style-controlled Bradley-Terry ratings and variances for Writing, Creative Writing, Web Dev, Documents, Vision, OCR, Diagrams, Long Queries, Search, and General Text.
- **Vectara Hallucination Leaderboard** (`Apache-2.0`) — Summary factual consistency (`8` current models, filtering out models with >5% refusal rates).
- **models.dev** (`MIT`) — Release dates, modalities, context/output limits, and baseline list prices (`35/57` additionally verified against maker pricing pages).

Model identity is hand-mapped in `pipeline/models.json` (never fuzzy-matched). Raw source downloads are pinned by SHA-256 in `pipeline/sources.json`, and `validate()` fails closed on duplicate cells, invalid ranges, missing rating standard errors, or mixed cost units within a benchmark.

### Zero-network privacy & dual-engine parity
- **Advisor & personal tools:** All request parsing (`rules.json` + `76 KB` `reader.json`), shortlisting (`advise.ts`), and blind sign-test statistics (`arena.ts`) run in-browser in TypeScript—requests never leave the page. `web/tests/advisor.json` holds `376` reference cases (`56` prompts + `320` shortlist queries, including synthetic/damaged inputs) ensuring exact parity with the Python reference implementation in `switchboard/advisor/`.
- **Local Decision Studio backend:** FastAPI + SQLite (`STRICT` tables with `CHECK` constraints and immutability triggers preventing edits or deletes on saved decisions and registered priors). Files are validated atomically—any malformed row rejects the entire upload with row numbers. Prompt and answer text is never stored. The server binds to `127.0.0.1` with `TrustedHostMiddleware` and same-origin write guards.
- **Standalone offline demo:** `web/vite.config.ts` bundles JS, CSS, WOFF2 fonts, and snapshot data into one `1.25 MB` HTML file with a generated SHA-256 `Content-Security-Policy` (`default-src 'none'; connect-src 'none'`), verified in Chromium with `0` CSP violations, `0` external requests, and `sessionStorage`-only persistence.

---

## 3. Five Pre-Registered Empirical Evaluations

Every modelling claim in Switchboard was tested against a written protocol before touching the held-out set, and negative or inconclusive results were preserved rather than pruned.

### A. Frozen `1.x` Partial Pooling vs. Simple Rules (Confirmed, with Caveats)
- **Setup:** Protocols and hyperparameters were tuned on `11` development models and frozen by SHA-256 checksums, then unblinded once on `8` held-out models across `6` families.
- **Confirmed primary result:** At `256` graded answers across nine tasks, partial pooling cut decision loss from **`0.128`** (tuned simple rule) to **`0.106`**, winning on `5` of `6` families (`90%` family interval `[-0.032, -0.006]`), assuming the candidate model is cheaper.
- **Exploratory nuance & failure mode:** Against a fixed-margin plain rule (`1.28 SD`), the loss gap was only **`0.009`** (`0.106` vs `0.115`), and the two rules differ in both estimator and margin. Pooling stayed undecided half the time, caught `35%` of safe switches, and made `27` harmful approvals out of `797`—including `7` of `12` approvals on a single model family discovered only after unblinding.
- **Product consequence:** Decision Studio always displays **both** partial pooling and the plain rule side by side and surfaces uncertainty rather than forcing binary recommendations.

### B. Request Classification: Round 1 (Rejected) & Round 2 Hybrid (Shipped in English)
- **Round 1 (`rc.1`):** A standalone linear classifier failed its pre-registered gate (macro-F1 `+0.059` with CI crossing zero on the first test), so keyword rules shipped.
- **Round 2 (`rc.2`, `pipeline/intent/PROTOCOL-2.md`):** Keywords run first; a compact logistic model (`reader.json`, `449` words + `1,352` character 3–4-grams, trained on written examples plus WildChat-1M first messages with ODC-BY attribution and zero PII) fires *only* when no keyword matches.
- **Held-out results (unseen WildChat-1M, AI-labelled by Claude before prediction):**
  - **English (`300` requests):** `first_task_right` rose **`39.6% → 66.9%`**, missed tasks dropped **`40.4% → 10.0%`**, and macro-F1 gained **`+0.089`** (`95%` CI `[+0.007, +0.176]`) over repaired keywords (`+0.170` over `rc.1`). Keyword hits were `84.6%` accurate; model guesses were `67.8%` accurate.
  - **French (`143` requests):** `first_task_right` rose **`35.8% → 54.2%`** and missed tasks dropped **`45.0% → 14.2%`**, but macro-F1 gain over repaired keywords was inconclusive (`+0.015`, `95%` CI `[-0.040, +0.075]`).
  - **Documented weaknesses:** Precision on rare tasks was low (`27/64`, `0/4` on vision), and English no-task prompts triggered a guess `47.5%` of the time. The UI exposes every classification as a 1-click editable chip and distinguishes keyword matches from model guesses.

### C. Predicting Missing Benchmark Scores (Rejected)
- **Setup:** On BenchPress (`228` models, `91` benchmarks, chronological split: `136` train / `21` dev / `34` test models from Apr–Aug 2026), half of each new model's scores were masked and predicted.
- **Result:** Low-rank matrix completion (`MAE 10.01`) failed to beat a simple nearest-neighbour baseline (`MAE 9.58`; difference `+0.43`, 95% CI `[-0.04, +0.91]`), and 90% conformal half-widths were **`±17.8` to `±18.0` points**—far too wide for decisions that turn on 10 points. Post-audit sensitivity analysis across maker-only (`2,847` cells) and unknown-source (`3,168` cells) filters reproduced the exact same rejection.
- **Product consequence:** Missing scores remain `"Not measured"` and are never imputed.

### D. Does One Task-Specific Benchmark Beat One General Ranking? (Not Shown)
- **Setup (`pipeline/advice/PROTOCOL.md`):** Tested the Advisor's core assumption by checking Spearman rank correlation against an independent second test (different organization from both the main test and general Arena text) across all `3` eligible pairs (`Coding → MirrorCode`, `Research → LiveBench Research`, `Vision → Furniture Assembly`; `31` models total).
- **Result:** Task-specific tests beat the general Arena ranking in all `3` pairs (mean gain **`+0.176`**), but with only `31` models the 95% bootstrap CI crosses zero (**`[-0.017, +0.375]`**). Bootstrap score resampling (`1,000` draws) also showed that first place in small tests like `LiveBench Coding` (`22` tasks) repeats only `22.1%` of the time.
- **Product consequence:** The UI and docs explicitly report task-specific superiority as **"Not shown"** and state how many models lie within the margin of error of first place (`6` others on LiveBench Coding).

---

## 4. Independent Adversarial Audits & Key Corrections

Passing author-written tests proved insufficient—independent audits caught material defects at both milestones:

1. **`1.0.0` Audit (`21` findings, initial verdict `FAIL`):** Caught partial-price zeroing (`SB-01`), third-model rows diluting failure rates (`SB-02`), zero-variance history crashes (`SB-03`), evidence-planner baseline drift (`SB-04`), and unverified redistribution rights. Every defect was reproduced with failing regression tests, fixed, and verified via standalone `scripts/audit.py` (`35/35`).
2. **`2.0.0-rc.1` Audit (`18` findings):**
   - **Erratum (`SB2-01`):** Discovered that `strongest_right` in `rc.1` had counted zero-keyword abstentions as guesses for index `0` (`writing`), inflating reported accuracy from **`45.1% → 54.9%`** (first test) and **`40.4% → 52.2%`** (unread test). The original `test.json` was preserved untouched beside `reports/v2/intent/erratum.json`.
   - **Hidden-thinking pricing defect:** While remediating `rc.1`, checking LiveBench costs revealed that pairing maximum-effort scores with list prices (excluding hidden reasoning tokens) distorted `Balanced` and `Low cost` picks. `rc.2` switched all LiveBench benchmarks to measured per-task run costs.
   - **Numerical, UX & security fixes:** Replaced overflowing `2^n` binomial calculation in `signTest` with exact log-space summation (verified to `5.90e-12` relative error up to `n = 100,000`), guarded null prices/context limits, excluded unowned beta models, fixed SVG mobile resize lock (`contain: inline-size`), aligned `Stack` to like-with-like quality priority, connected Personal Arena CSV exports to all `57` snapshot prices in Decision Studio, and added a SHA-256 CSP and `sessionStorage` to the offline demo.
3. **`2.0.0-rc.2` Final Audit (`PASS`):** Zero remaining engineering blockers across `324` dev `pytest` tests (`270` in unpacked ZIP), `35/35` `audit.py` checks, `22/22` Vitest parity tests, `34/34` frozen fingerprints, `1,290/1,290` protected files, and live Chromium verification across all `15` routes and desktop-to-mobile resizes.

---

## 5. Open Limitations & Next Real-World Step

Switchboard AI is complete as a local portfolio system, with explicit boundaries:
- **No human validation:** Classifier labels were AI-generated (an owner-ready 150-request human-labelling kit lives in `pipeline/intent/LABELS.md`), and no user study has measured whether following the Advisor yields better real answers.
- **No production business traffic:** Decision Studio has not been validated on a company's live workload; all bundled cost figures and Studio examples are invented.
- **Single-user local architecture:** Tested on Windows 11 / Chromium only; not intended as a multi-tenant hosted service.

The next meaningful validation step is empirical, not architectural: human relabelling of 150 WildChat prompts to verify AI-label agreement, followed by a controlled user study comparing Advisor-guided model selection against a single general leaderboard.
