"""Dated list prices. A model that is not listed has no price, which is different from a price of zero."""
import csv
import json
from datetime import date
from functools import lru_cache
from pathlib import Path

from ..engine.types import Price

STALE_DAYS = 90


@lru_cache
def prices() -> dict[str, Price]:
    """prices.csv holds the older models that the replays need. The current ones come from the Advisor's catalogue, by name and by both ids."""
    data, out = json.loads(Path(__file__).with_name("snapshot.json").read_text(encoding="utf-8")), {}
    for m in data["models"]:
        p = m["price"]
        if p["in"] is not None and p["out"] is not None:
            source = f"Price page of {data['vendors'][m['vendor']]['name']}" if p["check"] == "confirmed" else "models.dev, not checked on the page of the maker"
            if p.get("tiers"):
                source += f". For requests of up to {p['tiers'][0]['over']:,} tokens, longer ones cost more"
            out |= dict.fromkeys((m["name"], m["id"], m["api_id"]), Price(p["in"], p["out"], p["as_of"], source))
    with open(Path(__file__).with_name("prices.csv"), encoding="utf-8", newline="") as f:
        return out | {r["model"]: Price(float(r["input_per_million"]), float(r["output_per_million"]), r["as_of"], r["source"]) for r in csv.DictReader(f)}


def stale(price: Price, today: date | None = None) -> bool:
    return ((today or date.today()) - date.fromisoformat(price.as_of)).days > STALE_DAYS
