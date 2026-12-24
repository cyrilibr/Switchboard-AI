# Protocol: does the choice hold on another test?

Written 24 December 2026, before any agreement between tests was calculated. The scores themselves had been seen while the data was put together, and the number of models that two tests share had been counted.

**Why.** The Advisor takes one main test for each kind of task instead of one ranking for everything. That helps only if the main test says more about other tests of the same kind than a general ranking does. Nobody had checked this.

**Data.** The shipped snapshot of 24 December 2026, each model at the setting that is used in comparisons, generally available models only. The general ranking is the Arena rating for all requests, because that is the kind of ranking people look up.

**Pairs.** The main test of a task with each further test of the same task, if at least 10 models have a result in both and in the general ranking. The pair in which the further test is the general ranking itself is left out.

**Fair pairs.** Two tests by one organisation share methods, graders or voters, so they agree more for that reason alone. A pair is fair if the further test comes from an organisation that made neither the main test nor the general ranking. Only fair pairs decide. The others are listed.

**Main measure.** Spearman's rank correlation of the main test with the further test, minus that of the general ranking with the further test, averaged over the fair pairs. 95% interval from 2,000 bootstrap draws over models, the same drawn models for all pairs.

**Also reported, without a decision.**
- What a choice gives up on the further test, compared with the best of the same models there: the Advisor's three choices, the leader of the general ranking, the dearest model, the newest model, and any model on average. Points for scores and votes for ratings are never averaged together.
- How stable the Advisor's choices are. Every score of a main test is drawn again 1,000 times from its margin of error, and the engine chooses again. This covers the noise of the test only, not whether the test is the right one.

**What follows.**
- Interval above zero: the documents may say that, on these pairs, the main tests told more than the general ranking.
- Interval includes zero: the documents and the page say that this has not been shown.
- Interval below zero: they say that the general ranking told more.
- No rule and no main test is changed because of the result in this release. Choosing the tests by the result would make the result worthless.

**Not claimed.** Agreement between two public tests does not show that a user gets better answers.
