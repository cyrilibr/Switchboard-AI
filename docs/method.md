# Method of Decision Studio

How a verdict on your own graded results is made. How the Advisor chooses models is in [advisor.md](advisor.md).

## The question

A team runs model A. Model B is cheaper. On which tasks can B take over without losing more quality than the team accepts?

## The evidence

Both models answer the same items, and each answer is graded from 0 to 1. For each item we take B's score minus A's. A loss is negative.

- If either call failed or is missing, the pair is dropped. A failed call says nothing about quality. Scoring it as wrong makes the current model look worse than it is, and in our stress test that raised the share of runs with a harmed task from 4% to 50% when a fifth of its calls failed.
- An answer that came back but could not be read counts as wrong, and is reported.
- If more than 2% of a model's own calls failed on a task, that task gets no quality verdict and no switch. Rows of other models in the file do not count.
- Fewer than 4 pairs give no verdict.
- Part scores count in proportion. Two answers that score 0.5 and 0.6 differ by 0.1, and "better" and "worse" count items, not points.

## The two rules

**Plain rule.** With `n` pairs, sum of differences `s` and sum of absolute differences `a`:

```
mean = s / n
sd   = sqrt((a + 1) / (n + 2) / n)
range = mean ± 1.2816 × sd
```

Each end is an approximate one-sided 90% threshold under a normal curve, so the two ends together span about 80%. The added 1 and 2 stop a small sample with no disagreements from looking certain.

It is an approximation, not a guarantee. Suppose a new model loses on 5.1% of items and never wins. Then 25 graded items are all equal 27% of the time, and the rule approves at a 5-point limit. With 24 it would not. When fewer than 10 answers differ, the page says that the range is rough.

**Partial pooling.** Take at least four models you already know. Treat each in turn as new, and compare it with the best of the others on every task. That gives an expected gap per task, a spread shared by all tasks, and a spread specific to each task. Your answers then update that starting point by the usual normal calculation. The range is `mean ± 1.0 × sd`. The value 1.0 was tuned on development models before the test. It is a margin that worked well there, not a 90% range.

Pooling is used on a task only if all of these hold. Otherwise the plain rule decides, and the page says why.

1. The history covers the task, shares no items with your evidence and does not contain the new model.
2. Your current model is the best known model on that task, with the same provider and checkpoint. The history describes that comparison and no other. A different run date is accepted.
3. Both files state the same `task_version` for the task. A shared name is not enough. In a test case, a task called "qa" that lost 7.5 points on 40 answers was approved because the history had an easier task with the same name. If the version is missing or different on either side, the plain rule decides and the task lends nothing to the others. A matching version is your own statement that the work and its grading are the same, and the application cannot check it. Name the rubric, not just a number.
4. With whole model families left out in turn, pooling's decision loss was no worse than the plain rule's. Three models must remain each time, and a task counts only if its history has at least 5 differing answers. Models without a stated family are treated as unrelated, and the page says so.
5. Your results fall inside the region where the history expects 95% of new models to be. That region uses fitted values, so 95% is nominal.
6. An invented history is used only with invented evidence.

## From range to verdict

Your limit is a loss you accept, 5 points unless you change it.

- The whole decision range is inside the limit: **switch**, if it also saves money.
- The whole range is past the limit: **keep**.
- The limit falls inside the range: **not enough evidence**.

If a price is unknown, a switch becomes "not enough evidence". If the new model cannot save money even at the good end of its range, the verdict is "keep", since more answers could not change that. Failed calls come first: they stay the reason even when there is nothing to save.

A second limit covers the whole workload, 2 points unless you change it. It only warns. See below.

## Money

Each run has its own price, because one model name can stand for two providers or versions. Cost per request comes from, in this order, a price you entered, the cost logged in the file, or a list price for that name. You can choose the log or the price yourself. The page says which one was used, and warns when the two differ by more than 10%. A half-entered price counts as unknown, and so does every figure that depends on it. Zero is a price only if you type it.

Both costs are averaged over the items that both models answered, so neither is priced on easier work. Task weights start from the items given to both models, and you can replace them with your own request counts.

Break-even is the cost of the evaluation divided by the net saving per request, rounded up to whole requests. An evaluation costs its graded answers plus the new model's calls, and both models' if the current one has not been graded.

## The forecast

The planner asks what the same rule would say after more answers. It starts from the estimate the decision uses now, including what other tasks added. It assumes that the models go on disagreeing as often as today and that the history keeps passing its checks. It keeps two chances apart: that quality passes your limit, and that the switch is approved, which also needs both prices and a saving. The expected return averages over the outcomes in which the switch is approved, applies your outage assumption, and subtracts the cost of the answers. It has been checked against simulation, not against later real outcomes.

## How it was tested

The protocol, code and tuning were frozen and hashed before the test. Eight models from six families had been kept hidden and were opened once. The data is LLMRouterBench: public benchmark questions in nine tasks, answered by small open models.

*Decision loss* charges 1 for approving a harmful switch and 0.25 for missing a safe one.

| At 256 graded answers over nine tasks | Pooling | Tuned simple rule | Plain rule |
|---|---|---|---|
| Margin, in standard deviations | 1.00, tuned | 1.64, tuned | 1.28, fixed |
| Approved, of 3,600 decisions | 797 | 426 | 716 |
| Harmful approvals | 27 | 15 | 36 |
| Safe switches found | 35% | 19% | 31% |
| Decision loss | 0.106 | 0.128 | 0.115 |

**The registered comparison** was pooling minus the tuned simple rule at 256 answers: -0.022, 90% interval -0.032 to -0.006, 5 of 6 families in favour. Everything else on this page was measured in the same test but not registered as its question, or looked at afterwards. Pooling minus the plain rule was -0.009.

The rules differ in both estimate and margin. With equal multiples of their own standard deviations the simple rule does slightly better than pooling, but equal multiples do not mean equal risk. So the test does not show which part made the difference.

The 3,600 decisions come from 8 models, 9 tasks, 5 splits and 10 draws. They are not independent.

The interval describes these six families. It does not cover every model you might meet.

## What did not work

- **Small samples.** With 32 answers or fewer over nine tasks, almost nothing is approved, whichever rule is used.
- **History added little over a plain margin.** Against the plain rule pooling gained 0.009. This was looked at afterwards.
- **Granite.** Looked at afterwards: on this family 7 of the 12 approvals were harmful, and never switching would have done better (decision loss 0.033 against 0.046).
- **Close calls.** When the true gap was within 5 points of the limit, 256 answers on that one task still left 34% to 41% of cases open.
- **Pooling is too sure of itself with few answers.** A range built to hold 80%, widened for the noise in the reference answers, held the reference 72% of the time at 16 answers and 78% at 256. The band used for decisions is narrower. At small sizes its estimates were also too low, probably because the history was pessimistic about these models.
- **An overall limit that blocks switches.** Tested on development models with a target set beforehand: halve the breaches. They fell from 1.87% to 1.75%. It stayed a warning.
- **Ignoring a history that looks wrong.** In development data the fallback fired in 4.5% of runs at 256 answers, and was slightly worse there (0.0511 against 0.0501). We kept it because it protects against a history that is too hopeful, which that data did not contain.
- **Stopping early.** A sequential test with a proven error limit found 9% of safe switches where pooling found 35%.
- **Better estimates do not mean better decisions.** Pooling nearly halves the estimation error at small samples. The decisions hardly change, because neither rule is sure enough to act.

## Where the application differs from the frozen research

The research files are unchanged. The application adds the following, and none of it is a new research finding.

| Application | Frozen research rule | Why |
|---|---|---|
| At least 4 shared answers per task | Could decide on the history alone | A verdict should rest on your own evidence |
| At least one disagreement is assumed in the noise | Noise could be 0 | A history on which all models agree made the arithmetic fail |
| Histories are registered, checked, matched by model version and dropped if they do not fit | One fixed history | Your history may not suit your models |
| A history is used on a task only if both files state the same task version | The tasks were the same nine in every file | Two teams can use one name for different work |
| More than 2% failed calls blocks the task | Failures were not part of the main test | Failed calls bias a comparison |
| A switch must save money | The new model was assumed cheaper | It is a business decision |

`src/production_replay.py`, which is not in the package because it needs the private records, passes the frozen draws through all of this with a cheaper new model:

| Graded answers | Frozen pooling: loss, approvals, harmful | Application: loss, approvals, harmful | Verdicts that differ, of 3,600 |
|---|---|---|---|
| 16 | 0.1521, 0, 0 | 0.1521, 0, 0 | 1,151 |
| 64 | 0.1427, 165, 6 | 0.1431, 184, 11 | 182 |
| 256 | 0.1061, 797, 27 | 0.1072, 782, 27 | 153 |
| 1,024 | 0.0613, 1,452, 29 | 0.0638, 1,407, 27 | 84 |

One of the five histories failed its own check, so the plain rule decided there. At 16 answers the frozen rule said "keep" 1,151 times from history alone, and the application says "not enough evidence". This replay is exploratory: the models had been seen before.

## Limits

- One archive of public benchmarks. No business traffic.
- The hidden models have now been seen. Another confirmation needs new ones.
- Looking at the range again after every batch, and stopping when it looks good, makes it less reliable than it appears.
- In the archive 12 FinQA answers are marked as unreadable but carry a score above zero. The frozen study kept the archive's scores. The application counts unreadable answers as wrong.
- The range covers chance in the graded items. It does not cover grading errors, or a provider changing a model under the same name.
- The planner assumes today's estimate is honest about its own uncertainty.
- AI tools reviewed the project independently: an audit of release 1.0.0, a review of 1.1.0-rc.1 and an audit of 2.0.0-rc.1. Their findings were checked and corrected, and the corrections were tested by the project's own tests. No outside person has reviewed the method, and it has not been used for a real decision.
