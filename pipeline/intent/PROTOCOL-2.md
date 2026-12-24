# Protocol, second round: reading a request

Written 24 December 2026, before any new request was fetched. The [first round](PROTOCOL.md) stays as it was.

**Why again.** The first test showed a trained model that was probably better than the keywords, but not clearly. An audit then found requests that the keywords misread. Both the keywords and the way of combining them with a model have changed, so the first test parts cannot judge them.

**Kinds of task.** The ten of the first round, and "slides" for making slide decks and formatted documents.

**Development data.** All 890 labelled requests of the first round, its test parts included, and the requests written for training. Everything is chosen on these by cross-validation: words, settings and the cut.

**Candidates.**
- R1: the keywords of 2.0.0-rc.1.
- R2: the repaired keywords.
- H: the sure keywords of R2. If they find nothing, a trained model names the one most likely task, if it reaches the cut. The model is a logistic regression per task on word and character pieces. Of the candidates within 0.01 of the best in cross-validation, the smallest is taken.

**New test.** First messages from WildChat-1M (Allen Institute for AI, ODC-BY) at a fixed revision, from pages that the first round did not draw, without its users and texts, filtered as before. 300 in English and 150 in French. They are fetched only after R2 and H are frozen by hash. Claude labels them in one pass without seeing any output of R1, R2 or H. These are not human labels.

**Main measure.** Macro-F1 over the tasks with at least 8 positives in English and 5 in French. 95% intervals from 2,000 paired bootstrap draws over requests. Also reported: how often nothing is found although there is a task, how many of the found tasks are right, and how often the first task named is right. A request in which nothing is found counts as wrong there.

**Decision.** H ships if the interval for its gain over R2 lies above zero in English and the estimate in French is not below zero. Otherwise R2 ships. If R2 is below R1 in English, that is reported at the top.

**Rare kinds.** Data, documents, slides, images, summaries and translation are too rare in a random sample. For each, up to 20 further requests are drawn at random from those in which the shipped reader finds that kind. They give the share of right finds only, not what is missed.

**Changed before any new request was fetched.** H was first planned as the union of keywords and model. On the development data the tasks that the model added to a named one were right in only 11 to 40 of 100 cases, and only 28 of 890 requests hold more than one kind. So the model speaks only when the keywords find nothing. The cut is the loosest within 0.01 of the best macro-F1 in cross-validation, because a doubtful first guess that can be changed serves better than none.

**Not claimed.** A better reading of the request does not prove a better recommendation.

## Added after the draw and the test, 24 December 2026

- The 90 pages held 143 suitable French requests, not 150. No further pages were drawn.
- One English request described sexual content about a child. Its text was deleted before labelling, and it counts as a request without a task. It cannot change any score of the kinds of task.
- The downloaded pages, which hold whole conversations of strangers, were deleted after the draw. `pages.json` keeps their checksums and the revision, so the draw can be repeated.
- The labels were finished before the first prediction was made. H ships by the rule above. All figures are in `reports/v2/intent-2/`.
- `split.json` was not planned: it shows how often the first task is right when a keyword named it and when the model guessed.
- The test is used up. A changed reader needs new requests.
