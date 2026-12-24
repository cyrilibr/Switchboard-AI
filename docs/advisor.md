# How the Advisor works

`switchboard/advisor` is the reference. `web/src/advisor` is the same in TypeScript, so that a request never has to leave the page. 56 texts and 320 questions, half of them on invented and damaged data, are answered by both and compared in every test run.

## Steps

1. **Read the request.** Keywords in `rules.json` name kinds of task, `needs.json` finds requirements and a priority. If no keyword fits, a small trained model (`reader.json`, 76 KB) guesses one kind of task. Words can also pick a closer test of the same task, such as votes on websites for "landing page". The page shows what was understood and from which words, and everything can be changed. Of a long text the first 60 and the last 30 words are read, because pasted material in between would set off keywords that ask for nothing.
2. **Drop what cannot do the job.** File types, room for the request and the answer, tools, downloadable weights, a chat app, your own stack. A limit that is not published does not count as enough. Test versions are left out unless you have confirmed one in your stack.
3. **Compare inside one test.** Each kind of task has at most one main test ([coverage.md](coverage.md)). Results of different tests are never added or averaged. Each model counts at the highest effort that was measured, which is not always its best score.
4. **Name up to three.**
   - *Best supported:* the best result.
   - *Balanced:* the cheapest model that is not clearly behind. Its distance from the best is at most `1.96 × sqrt(e1² + e2²)`, where `e` is each result's standard error, at most 10 points, and at most what you would give up.
   - *Low cost:* the cheapest within what you would give up. That is 20 points at first, and 3 in the summary test, where all scores lie close together.
5. **Without a fitting test, do not rank.** One new model from each third of the price range, from different makers where possible, with the reason.

For ratings made from votes, a distance is turned into votes: 100 rating points mean that people prefer the better model in about 64 of 100 votes. The limits of 10 and 20 then count votes above an even split.

**Not told apart is not equal.** The page says how many models lie within the margin of error of the best. It means that this test could not separate them.

**Margins.** Epoch AI and Arena publish theirs. LiveBench and Vectara do not, so `sqrt(p × (1 - p) / n)` was added here, the largest possible for scores between 0 and 1. When every item was right, a standard error of 0 would claim certainty, so the rule of three is used instead: a perfect score on 45 problems reads as "93.3 to 100". Margins treat two models as independent, although they answered the same questions.

**Money.** LiveBench reports what each run cost. Where one of its tests is used, that measured cost decides, because it includes hidden thinking. This holds for coding, data and slides, and for research if you choose its test. Pairing a score at the highest effort with a price that leaves thinking out would make expensive models look cheap. Elsewhere the choice uses list prices at your request size. An unknown price stays unknown, and such a model is never the cheap choice. In a chat app you pay a flat price, so there the page starts with the best result.

## Does it read a request correctly?

Better than before, and still not always. The test used first messages of real chat users ([WildChat-1M](https://huggingface.co/datasets/allenai/WildChat-1M), Allen Institute for AI), which nobody had read before the rules were frozen. [The plan](../pipeline/intent/PROTOCOL-2.md) was written first. **An AI made the labels, not people.**

| | Keywords of rc.1 | Repaired keywords | Keywords, then model (ships) |
|---|---:|---:|---:|
| English, 300 requests: macro-F1 | 0.456 | 0.537 | **0.626** |
| First task named is right | 40% | 52% | **67%** |
| Nothing found although there is a task | 40% | 22% | **10%** |
| Something found although there is no task | 33% | 50% | 48% |
| French, 143 requests: macro-F1 | 0.420 | 0.454 | **0.469** |
| First task named is right | 36% | 43% | **54%** |

In English the shipped reader gains 0.089 over the repaired keywords (95% interval 0.007 to 0.176) and 0.170 over rc.1 (0.075 to 0.268). In French the gain over the repaired keywords is 0.015 (-0.040 to 0.075), so there it is not shown.

- A task named by a keyword was right in 85% of the English and 86% of the French requests. A guess was right in 68% and 46%. The page says which of the two it is.
- Rare kinds are weak. Of the requests in which it found one, this many were right: data 4 of 12, documents 2 of 6, slides 3 of 6, images 0 of 4, summaries 8 of 16, translation 10 of 20.
- It now names a task more often when there is none, in about half of such requests.

[LABELS.md](../pipeline/intent/LABELS.md) explains how a person can label 150 of these requests and check both the AI's labels and the reader.

**Correction.** The first round reported that the strongest guess of the keywords was right in 55% and 52% of the requests. A request without any keyword had been counted as a guess for "writing". The right figures are 45% and 40%. An audit found this. The decision of that round used macro-F1 and does not change.

## Is one test for each task better than one general ranking?

This is the assumption behind the whole design, and it is **not shown yet**. [The plan](../pipeline/advice/PROTOCOL.md) was written before anything was calculated. It asks how well the main test agrees with a second test of the same task by an organisation that made neither the main test nor the general ranking (Arena, all requests). Three such pairs exist, with 31 models.

| Task | Second test | Models | Main test agrees | General ranking agrees |
|---|---|---:|---:|---:|
| Coding | MirrorCode | 13 | 0.79 | 0.40 |
| Research | LiveBench 2.0, research | 16 | 0.77 | 0.65 |
| Images | Furniture Assembly | 23 | 0.59 | 0.57 |

The numbers are Spearman's rank correlations. The main test agreed better in all three, on average by 0.176, but the 95% interval runs from -0.017 to 0.375. More tests by independent organisations would settle it. This release changes no rule because of the result.

What a choice from the main test gave up on the second test, in points behind the best of the same models:

| Task | Best | Balanced | Low cost | Leader of the general ranking | Dearest model | Any model, average |
|---|---:|---:|---:|---:|---:|---:|
| Coding | 3.3 | 22.2 | 22.2 | 37.8 | 0.0 | 33.0 |
| Research | 0.0 | 0.0 | 0.0 | 7.7 | 3.9 | 10.2 |
| Images | 0.8 | 0.8 | 45.8 | 0.8 | 15.0 | 35.1 |

So a choice that is "not clearly behind" in one test can be far behind in another. Coding shows it: 22 points.

**How steady is first place?** Every result was drawn again 1,000 times from its margin of error, and the rules chose again. The table counts how often the same model was named.

| Task | Best | Balanced | Low cost |
|---|---:|---:|---:|
| Writing | 746 | 636 | 992 |
| Learning | 179 | 235 | 925 |
| Maths | 426 | 337 | 934 |
| Coding | 221 | 251 | 153 |
| Research | 999 | 971 | 279 |
| Data analysis | 327 | 479 | 1,000 |
| Documents | 1,000 | 998 | 595 |
| Slides | 125 | 115 | 311 |
| Images | 1,000 | 1,000 | 995 |
| Summaries | 1,000 | 997 | 988 |

In small tests first place is close to a draw among several models. This covers the noise of the test only, not whether it is the right test.

## Can missing scores be predicted?

Not well enough to use. On BenchPress, 91 benchmarks and 228 models in order of release, half of each new model's scores were hidden and predicted ([protocol](../pipeline/missing/PROTOCOL.md)).

| Method | Average error, points | Within 5 points | 90% range, points either side | Range held |
|---|---:|---:|---:|---:|
| Median of the benchmark | 17.7 | 16% | 31.9 | 88% |
| Median and the model's own level | 10.9 | 33% | 20.9 | 89% |
| Most similar models | 9.6 | 41% | 18.0 | 86% |
| Low-rank completion | 10.0 | 39% | 17.8 | 86% |

34 test models, released from 22 April to 13 August 2026. The more complex method did not beat the simple one: 0.43 points worse, 95% interval -0.04 to 0.91. A range of 18 points either side cannot support a choice that turns on 10. So missing scores stay "not measured".

An audit found that the filter had kept 247 rows from leaderboards and dropped 40 rows without a stated source. With makers' own scores only, the difference is 0.32 (-0.29 to 0.95). With the 40 rows added it is 0.12 (-0.40 to 0.65). The conclusion is the same each time.

## What else could mislead

- **Matching a test to a task is a judgement.** Three kinds of task rest on people's votes and four on a related test. [coverage.md](coverage.md) says which.
- **Votes show taste.** Visitors of Arena choose the answer they like, and nobody checks it. [The Leaderboard Illusion](https://arxiv.org/abs/2504.20879) argues that makers who try many versions in private before a release gain an advantage. [Arena disputes](https://news.lmarena.ai/our-response) how large the effect is.
- **LiveBench ran each task once** and counts a task that could not be run as 0. All its scores are at the highest effort, except Claude Fable 5.2 at the second highest. An app may use less.
- **Vectara's own model is the judge** of its summary test, and only 8 of the 57 models were measured there.
- **OpenAI paid for FrontierMath** and can see part of it. Epoch AI states this.
- **Conflict of interest.** An AI made by Anthropic wrote most of this software and made the labels, and Anthropic's models are among those compared. The rules contain no maker's name. Check them in `advise.py`, and the results at their sources.
- **Age.** The snapshot is from 24 December 2026. It does not update itself, and the page warns when it gets old.
- **The app of a maker can differ from its API** in file types, limits and the models it offers.
- **Nobody has tested whether people who follow the Advisor get better answers.**

## Compare two answers

The Compare page hides which model wrote which answer, records grades and never the text, and tells you when a preference could be chance (exact two-sided sign test). One person's few prompts, not blind to writing style, are a personal check and no benchmark. The export is a normal import file for Decision Studio. A comparison over several days carries its last date.

## Use it from your own software

The full application answers on this computer only, at `http://127.0.0.1:8321`:

```
curl -s http://127.0.0.1:8321/api/advise -H "Content-Type: application/json" -d "{\"text\": \"debug my Python script\", \"needs\": {\"app\": false}}"
```

| Address | Answer |
|---|---|
| `POST /api/advise` | What was understood, and the choices for each kind of task. The text is read once and not stored |
| `GET /api/catalogue` | All models, tests, results and sources |
| `GET /api/prices` | List prices by model name, with date and source |

`GET /openapi.json` describes every address and field. There is no page for it, because the usual one loads scripts from the internet.

## Rebuild

```
python pipeline/build_snapshot.py --raw FOLDER     # needs the downloads listed in pipeline/sources.json
python pipeline/coverage.py
python -m switchboard.advisor.build_cases          # reference answers for the TypeScript engine
python pipeline/intent/train.py select             # then freeze, then test. Needs the private labels and new requests
python pipeline/advice/run.py                      # refuses to run again when a result exists
python pipeline/missing/run.py FOLDER              # the same
```

The build stops if a download changed, a name no longer matches or a price moved, until a person accepts it.
