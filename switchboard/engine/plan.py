"""How likely more graded answers are to settle a task, and what they would earn."""
import math
from dataclasses import dataclass

from . import economics
from .types import Assumptions, Estimate, Policy, TaskCost


def normal_cdf(x: float) -> float:
    return 0.5 * math.erfc(-x / math.sqrt(2))


@dataclass(frozen=True)
class PlanStep:
    extra_labels: int
    chance_quality: float  # the estimate would clear the quality limit, whatever the price
    chance_switch: float  # the switch would be approved: quality, both prices known, and a saving
    chance_keep: float
    chance_unsettled: float
    spend: float | None
    break_even_requests: float | None  # on this task, if approved at today's estimate
    never_pays_back: bool
    gain_per_request: float | None  # average over all outcomes, 0 when the switch is not approved


def plan_task(now: Estimate, noise: float, cost: TaskCost, policy: Policy, assumptions: Assumptions, serves: float = 1.0, steps=(16, 32, 64, 128, 256, 512)) -> list[PlanStep]:
    """Normal-approximation forecast from `now`, the estimate the decision itself uses.

    Held fixed: evidence on other tasks, `noise` (how often the models differ, per answer), prices, and the choice of rule. A future
    mismatch with the history or new failed calls are not forecast. `serves` is the share of time the new model is available.
    """
    k = policy.pooled_caution if now.method == "pooled" else policy.plain_caution
    mean, var, floor, saving, error = now.mean, now.sd**2, policy.task_floor, cost.saving, assumptions.error_cost
    money = economics.recurring(cost, mean, error)
    earns = None if money is None else money * serves
    out = []
    for extra in steps:
        after = 1 / (1 / var + extra / noise)
        move, room = math.sqrt(max(var - after, 1e-18)), k * math.sqrt(after)
        below = lambda x: normal_cdf((x - mean) / move)  # chance that the future estimate falls below x
        passes, fails = -floor + room, -floor - room  # future estimates at or above / below these clear or miss the limit
        quality = 1 - below(passes)
        if saving is None:  # quality can still be ruled out, but nothing can be approved
            up, down, gain = 0.0, below(fails), None
        elif error == 0:
            up, down = (quality, below(fails)) if saving > 0 else (0.0, 1.0)
            gain = saving * up
        else:
            pays = -saving / error  # the future estimate above which a switch saves money after extra errors
            least = max(passes, pays)
            up = 1 - below(least)
            down = 1 - up - max(below(passes) - below(max(fails, pays - room)), 0.0)
            density = math.exp(-(((least - mean) / move) ** 2) / 2) / math.sqrt(2 * math.pi)
            gain = saving * up + error * (mean * up + move * density)  # the gain and the approval depend on the same future estimate
        spend = economics.evaluation_cost(extra, assumptions.label_price, assumptions.incumbent_graded, cost.incumbent, cost.challenger)
        out.append(PlanStep(extra, quality, up, down, max(1 - up - down, 0.0), spend, economics.break_even(spend, earns), earns is not None and earns <= 0 and bool(spend), None if gain is None else gain * serves))
    return out
