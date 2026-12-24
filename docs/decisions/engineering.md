# Engineering decisions

| Decision | Why | What it costs |
|---|---|---|
| Pooling decides where a valid history exists, else the plain rule | Approved at the Phase 1 gate. Both are always shown | Two rules to explain |
| Pooling only when the current model is the best known one | The history describes that comparison | Pooling is used less often |
| A history is matched by model, provider and checkpoint, and a date may differ | The same name can stand for another model | A history without provider and checkpoint is not used |
| Money comes from an entered price, then the log, then a list price, per run | One name can have two prices | One more choice to explain |
| At least one disagreement is assumed in the noise | Without it a history on which all models agree breaks the arithmetic | Slightly wider ranges there |
| Saving sends back the fingerprint of the answer on screen | What is saved is what was seen | A changed history asks for a second look |
| The overall limit warns and never blocks | It missed the target we set before testing it | A workload can slip past 2 points |
| Unknown is `null` everywhere, never 0 | A missing price shown as $0 reads as a saving | More cases to handle |
| SQLite, one file, one user | No server to install, easy to move | Not for a shared team server |
| The server listens on 127.0.0.1, checks the Host header and refuses other websites | A page in the same browser must not drive it | None for a local tool |
| Challenge truth stays on the server until the player commits | The interface alone cannot be trusted to hide it | The offline demo cannot do this, and says so |
| The demo's engine is ported to TypeScript | A Python runtime in the browser would weigh many megabytes | Two engines, so a parity test guards them |
| Requests are read by keywords, and by a small trained model where no keyword fits | It beat the keywords on new requests, and nothing typed has to leave the page | About one English request in three needs a click to correct the task |
| The cost that a test reports for its own runs comes before list prices | List prices leave hidden thinking out, which made costly models look cheap | The cost is that of a test job, not of the user's request |
| New sources only if the owner of the results states an open licence | The files are meant to be passed on | Some well-known rankings are missing |
| The offline page forbids itself every connection, by a policy with fingerprints of its own code | "Nothing is sent" is then enforced by the browser | A changed copy of the file does not run |
| Rules, needs and scores are JSON files that both engines read | One place to change a rule | Two engines still need the parity test |
| One main test for each kind of task, never an average | Scores of different tests do not share a scale | Some tasks get no ranking |
| Decision Studio keeps its own pages and database file | Nothing from 1.x can be changed by 2.0 | Old records are not moved |
| No chart library | Few chart types, exact control, smaller file | We maintain about 150 lines |
| Light theme only | One theme, checked properly | No dark mode |
