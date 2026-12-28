# Sources, terms and attribution

Read on 24 December 2026 from each source's own page. This is an engineering reading, not legal advice.

## The Advisor's data

| Source | Terms | Verdict | Used for |
|---|---|---|---|
| [Epoch AI, benchmarking hub](https://epoch.ai/benchmarks), its own runs only | CC BY 4.0 | Shipped, with credit | 339 scores and standard errors in 7 tests |
| [LiveBench 2.0](https://livebench.ai/), release of 16 December 2026 | CC BY 4.0 | Shipped, with credit | 132 scores in 4 tests, with the cost and tokens of each run |
| [Arena, Leaderboard Dataset](https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset), revision `3d1ce1904b84` | CC BY 4.0 | Shipped, with credit | 378 ratings from votes in 10 tests, with variance and number of votes |
| [Vectara, hallucination leaderboard](https://github.com/vectara/hallucination-leaderboard), 30 November 2026 | Apache-2.0 | Shipped, with credit and licence text | 8 rates in 1 test |
| [models.dev](https://models.dev) | MIT | Shipped | Release dates, inputs, limits, list prices |
| Makers' own pricing and model pages | Facts read by hand | Shipped as facts | Check of 35 prices. 22 more come from models.dev only and are marked |
| [WildChat-1M](https://huggingface.co/datasets/allenai/WildChat-1M), Allen Institute for AI | ODC-BY | Word weights shipped with credit, texts private | Training and test of the request reader. No message is published, only totals and the weights of about 1,800 words and pieces of words |
| [BenchPress](https://huggingface.co/datasets/microsoft/benchpress-score-matrix), Microsoft, revision `a8db5a84d115` | CDLA-Permissive-2.0 | Private use | Experiment on missing scores. Only totals are published |
| Tables that Epoch AI shows from other organisations | Stay with their owners | Not used, unless the owner publishes them under an open licence | |
| Artificial Analysis, HELM, METR | Unclear, restricted or not a fit | Not used | |
| [DABstep](https://huggingface.co/datasets/adyen/DABstep), Adyen | CC BY 4.0 | Not used | Participants hand in their own runs, so the conditions differ |
| WMT26, translation | Not needed | Not used | People judged earlier models, only one of which is still in this list |

**What was changed.** Scores were rounded, or divided by 100. LiveBench and Vectara publish no margin of error, so one was worked out here from the number of tasks. Model names were matched by hand, and one effort setting was marked as the main one. None of these organisations has reviewed this application. SHA-256 of every downloaded file: `pipeline/sources.json`. What was measured for which model: [coverage.md](coverage.md).

## What is published from the earlier research

`switchboard/replay/research.json` holds summary tables only: rates, losses and counts per rule, answer budget, model family and distance from the limit. The smallest group shown is 21 combinations of model, task and split, each averaged over ten repeated draws. There is no question, answer, item id, item score, prompt or model output, and none can be rebuilt from the tables.

**Archive.** [LLMRouterBench](https://huggingface.co/datasets/NPULH/LLMRouterBench), paper [arXiv 2601.07206](https://arxiv.org/abs/2601.07206), revision `b95870f9e60c589e82f7972c91ffa8de9ca89f85`. Its licence at that revision is MIT, "to the extent of the contributors' rights", and says that third-party material keeps its own licence. Copyright (c) 2025-2026 LLMRouterBench contributors.

**Changes made.** Items were matched across models, duplicates removed, and model answers compared in pairs. The tables are new calculations from those comparisons.

| Benchmark | Creator | Terms stated at the source | Used for |
|---|---|---|---|
| [ARC-Challenge](https://huggingface.co/datasets/allenai/ai2_arc) | Allen Institute for AI | CC BY-SA 4.0 | Summary figures |
| [WinoGrande](https://github.com/allenai/winogrande) | Allen Institute for AI | Data CC BY, code Apache-2.0 | Summary figures |
| [MedQA](https://github.com/jind11/MedQA) | Jin and others | MIT (repository) | Summary figures |
| [FinQA](https://github.com/czyssrs/FinQA) | Chen and others | MIT (repository) | Summary figures |
| [BIG-Bench Hard](https://github.com/suzgunmirac/BIG-Bench-Hard) | Suzgun and others | MIT (repository) | Summary figures |
| [EmoryNLP](https://github.com/emorynlp/emotion-detection) | Emory NLP | Apache-2.0 text in its licence file. Items quote television dialogue | Summary figures |
| [MATH](https://github.com/hendrycks/math), as [MATH-500](https://huggingface.co/datasets/HuggingFaceH4/MATH-500) | Hendrycks and others | MIT (repository). The MATH-500 card states none | Summary figures |
| [MathBench](https://github.com/open-compass/MathBench) | OpenCompass | Apache-2.0 (repository) | Summary figures |
| [LiveMathBench](https://huggingface.co/datasets/opencompass/LiveMathBench) | OpenCompass | CC BY 4.0, access on request | Summary figures. Items must not be reshared |
| [MBPP](https://huggingface.co/datasets/google-research-datasets/mbpp) | Google Research | CC BY 4.0 | Summary figures |
| [HumanEval](https://github.com/openai/human-eval) | OpenAI | MIT | Summary figures |
| [MMLU-Pro](https://huggingface.co/datasets/TIGER-Lab/MMLU-Pro) | TIGER-Lab | MIT on the card, Apache-2.0 in the repository | Summary figures |
| [GPQA](https://huggingface.co/datasets/Idavidrein/gpqa) | Rein and others | CC BY 4.0, access on request. Asks that examples stay off the open internet | Summary figures. Items must not be reshared |

A repository licence does not prove permission for every text quoted inside it, which is one reason why no item is included.

## What is left out, and why

- **The cost study.** It included LiveCodeBench, whose card says only "cc" without naming a variant. Every table and sentence that came from that study was removed. The reliability study excluded LiveCodeBench from the start, in its frozen protocol.
- **Model answers and token records.** The archive does not say under which provider terms they were produced.

## Everything else

| Part | Source |
|---|---|
| `switchboard/advisor/rules.json`, `needs.json`, `pipeline/intent/written.py` | Written for this project by an AI assistant |
| `switchboard/advisor/reader.json` | Trained for this project, on the written requests and on labelled first messages from WildChat-1M. A word had to occur in at least 10 requests, a piece of a word in 40 |
| `samples/*.csv`, `switchboard/replay/cases.json` | Invented for this project |
| `switchboard/catalogue/prices.csv` | Published list prices, each with its source and the date it was read |
| Fonts and libraries in the built pages | [licences.md](licences.md) |
| Python packages | Downloaded at first start, under their own licences |

The project's original software and associated software documentation are licensed under [MIT](../LICENSE) to the extent of the owner's rights. Benchmark records and results, model and pricing data, derived tables and weights, research datasets and example data are excluded from this grant and retain their applicable terms.
