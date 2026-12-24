"""Money. Every unknown input gives an unknown result; nothing falls back to zero."""
import math

from .types import Price, TaskCost


def request_cost(price: Price | None, input_tokens: float | None, output_tokens: float | None) -> float | None:
    if price is None or input_tokens is None or output_tokens is None:
        return None
    return (input_tokens * price.input_per_million + output_tokens * price.output_per_million) / 1e6


def recurring(cost: TaskCost, difference: float | None, error_cost: float) -> float | None:
    """USD gained per request after a switch: cost saved plus the value of the accuracy change."""
    if cost.saving is None or (difference is None and error_cost):
        return None
    return cost.saving + error_cost * (difference or 0.0)


def evaluation_cost(labels: int, label_price: float | None, incumbent_graded: bool, incumbent_cost: float | None, challenger_cost: float | None) -> float | None:
    """Labels and tokens needed to test `labels` items. Without existing incumbent answers, both sides are paid for."""
    if labels == 0:
        return 0.0
    if label_price is None or challenger_cost is None or (not incumbent_graded and incumbent_cost is None):
        return None
    one = labels * (label_price + challenger_cost)
    return one if incumbent_graded else one + labels * (label_price + incumbent_cost)


def break_even(spend: float | None, recurring_per_request: float | None) -> float | None:
    """Whole requests needed to repay `spend`. None when unknown or when the recurring saving is not positive. Nothing spent needs none."""
    if spend == 0:
        return 0
    if spend is None or recurring_per_request is None or recurring_per_request <= 0:
        return None
    exact = spend / recurring_per_request
    near = round(exact)  # 0.07 / 0.01 is 7.000000000000001 in binary and must not become 8
    return near if near and abs(exact - near) <= 1e-9 * exact else math.ceil(exact)
