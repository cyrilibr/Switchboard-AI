# Protocol: can a missing public score be predicted?

Written 24 December 2026, before any model was fitted.

**Why.** New models often have few public scores. If the missing ones could be predicted closely, the Advisor could say more about new models. If not, "not measured" is the right answer.

**Data.** Microsoft BenchPress, revision `a8db5a84d115`, CDLA-Permissive-2.0, up to 18 August 2026. Rows marked verified, not from third parties, scored from 0 to 100 by a benchmark that has a record. Most rows are reported by the maker of the model. Benchmarks need at least 10 training models.

**Split by time.** Models with a release date, in date order. The oldest 60% train, the next 15% are for development, the newest 25% are the test. Development and test models need at least 8 usable scores. For each of them a random half of the scores is hidden and the other half is given. This is repeated 5 times with fixed seeds. A test model never sees another test model. The test runs once.

**Baselines.** (B0) Median of the benchmark. (B1) Additive: benchmark median plus the model's average distance from the medians, shrunk. (B2) Nearest models: weighted mean of the most similar training models after B1.
**Candidate.** (M) Low-rank matrix completion with ridge penalties on top of B1. Settings are chosen on development data only.

**Measures.** Mean absolute error in points, averaged per model. Share of predictions within 5 points. Width and coverage of a 90% range, taken from the development errors (split conformal). 95% interval for the difference between M and the best baseline on development, from 2,000 bootstrap draws over test models.

**Decision.** Predictions would be considered for a later release only if all three hold: M beats the best baseline with an interval below zero, the range covers 85% or more, and its half-width is at most 10 points, because the Advisor never calls a larger difference close. Otherwise the result is kept as a negative finding. In no case do predictions enter this release.

**Stop.** One data set, four methods, one test. No further tuning afterwards.

**Known limits.** Which scores are missing is not random: makers publish what looks good. Related benchmarks (two versions of one test) can be on both sides, which makes the task easier than predicting a truly new test. Hidden scores are real, but mostly self-reported.
