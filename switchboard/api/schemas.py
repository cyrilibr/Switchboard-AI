"""Request shapes. Every number is bounded, and unknown values are None rather than zero."""
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

Name = Annotated[str, Field(min_length=1, max_length=200)]
Money = Annotated[float, Field(ge=0, le=1e6)]
Id = Annotated[int, Field(ge=1, le=2**63 - 1)]  # the largest number SQLite can hold
Share = Annotated[float, Field(ge=0, le=1e9)]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class PriceIn(Strict):
    """Either side may be left open. A price with one side missing is unknown, never free."""

    input_per_million: Money | None = None
    output_per_million: Money | None = None


class DecisionRequest(Strict):
    evidence_id: Id
    incumbent_run: Name
    challenger_run: Name
    incumbent_by_task: dict[Name, Name] = Field(default_factory=dict, max_length=200)
    task_floor: float = Field(0.05, ge=0, le=0.5)
    overall_floor: float = Field(0.02, ge=0, le=0.5)
    monthly_requests: float = Field(ge=0, le=1e12)
    shares: dict[Name, Share] | None = Field(None, max_length=200)
    prices: dict[Name, PriceIn | None] = Field(default_factory=dict, max_length=60)  # by run, because one model name can have two contracts
    cost_basis: dict[Name, Literal["logged", "price"]] = Field(default_factory=dict, max_length=60)  # by run. Not listed: an entered price, else logged cost, else a list price
    challenger_price_multiple: float = Field(1.0, ge=0, le=100)
    label_price: Money | None = None
    error_cost: Money = 0.0
    incumbent_graded: bool = True
    planned_labels: int | None = Field(None, ge=0, le=1_000_000)
    months: float = Field(12, gt=0, le=120)
    challenger_outage: float = Field(0.0, ge=0, le=1)
    challenger_retry_rate: float = Field(0.0, ge=0, le=0.95)
    use_history: bool = True
    history_id: Id | None = None  # None: the newest history that applies

    @model_validator(mode="after")
    def shares_add_up(self):
        if self.shares is not None and sum(self.shares.values()) <= 0:
            raise ValueError("At least one task needs a share above zero.")
        return self


class SaveRequest(DecisionRequest):
    expected_sha256: str | None = Field(None, pattern="^[0-9a-f]{64}$")  # fingerprint of the answer on screen


class PriorRequest(Strict):
    evidence_id: Id


class RoundRequest(Strict):
    case: Annotated[str, Field(pattern=r"^[a-z0-9-]{1,40}$")]
    tolerance: float = Field(0.05, ge=0.01, le=0.15)
    monthly_requests: float = Field(100_000, ge=100, le=1e9)
    budget: Literal[64, 128, 256, 512] = 256


class ProbeRequest(Strict):
    labels: Literal[16, 32, 64, 128, 256]


class CommitRequest(Strict):
    choice: Literal["switch", "keep", "insufficient"]


class Needs(Strict):
    inputs: list[Literal["image", "pdf", "audio", "video"]] = Field([], max_length=4)
    tools: bool = False
    open_weights: bool = False
    context: int = Field(0, ge=0, le=100_000_000)
    only_mine: bool = False
    app: bool = Field(False, description="Only makers that offer a chat app. Which models a plan includes is not known.")


class Stack(Strict):
    """What the user says they can use. Apps are makers whose chat app they have; models are those they confirmed."""

    apps: list[Name] = Field([], max_length=100)
    models: list[Name] = Field([], max_length=500)


class AdviceRequest(Strict):
    text: str = Field("", max_length=20_000, description="Read once for words, on this computer. Not stored.")
    tasks: list[Name] | None = Field(None, max_length=20, description="Leave out to use the tasks found in the text.")
    priority: Literal["quality", "balanced", "economy"] | None = None
    needs: Needs | None = None
    stack: Stack = Stack()
    give_up: float | None = Field(None, ge=0, le=1, description="Points out of 100, as a share, that a cheaper model may lose. Leave out for each test's own limit.")
    tokens_in: int = Field(1500, ge=0, le=10_000_000)
    tokens_out: int = Field(800, ge=0, le=1_000_000)
    benchmarks: dict[Name, Name] = {}
