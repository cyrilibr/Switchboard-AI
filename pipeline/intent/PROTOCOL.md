# Protocol: reading a request (intent classifier)

Written 24 December 2026, before any request was labelled and before any model was trained.

**Question.** Does a small learned classifier find the kinds of task in a real request better than a keyword list?

**Labels.** Ten tasks, several allowed per request: writing, learning, math, coding, research, data, documents, vision, summarize, translate. A request that fits none (chit-chat, image generation, role play) has no label.

**Real text.** First user messages from WildChat-1M (Allen Institute for AI, ODC-BY). At most one per user, English, 15 to 1,500 characters, not flagged toxic or redacted, near-duplicates removed. Labels are made by an AI (Claude), one pass, before any model sees the text. They are not human labels. The text stays private.
**Split by user.** Train, development and test. The test part is used once.
**Written text.** Short requests written by the same AI in the style of this application ("I need to ..."). Used for training only, grouped by scenario.

**Candidates.** (A) keyword rules, written before looking at the labelled text. (B) TF-IDF words and pairs with one logistic regression per label. (C) B plus the rule hits as features. (D) B plus character n-grams. Settings and thresholds are chosen on training and development data only.

**Measures on the test part.** Macro-F1 over labels with at least 8 positives (main measure), micro-F1, share of requests whose strongest label is right, F1 per label, calibration error, and how much is left unlabelled at the chosen threshold. 95% interval for the difference to A from 2,000 paired bootstrap draws over requests.

**Decision.** The best learned candidate on development data goes to the test once. It ships only if the interval for its gain over A lies above zero. Otherwise A ships and the result is reported.
**French.** Measured separately on French WildChat requests. If macro-F1 is below 0.6 of the English value, the page asks French users to pick the task.
**Not claimed.** A good classifier does not mean that better models are recommended.

## Amendment, 24 December 2026, before the test part was used

1. The written training requests were authored after the same AI had read all 640 labelled requests, the test part included. Some knowledge of the test part may have reached them. The keyword rules were written before any request was read, so the comparison may favour the learned model.
2. Therefore a second test was added: the 162 requests of the sample that nobody had read (positions 640 to 801). They are read and labelled only after the model file is frozen by hash, and without looking at any prediction. The learned model ships only if its gain over the rules has an interval above zero on **both** tests.
3. A word, word pair or character piece enters the vocabulary only if the written requests contain it or at least three different real training requests do, and never with three or more digits in a row. This keeps private strings out of the shipped file, and it applies during selection and test alike.
