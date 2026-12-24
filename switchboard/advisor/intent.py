"""Reads a request on this computer: which kinds of task it holds and which requirements it names. The text is never stored or sent.

Keywords (rules.json) find what is plainly named. If they find nothing, a small trained model (reader.json) makes one guess, see docs/advisor.md.
`web/src/advisor/intent.ts` does the same in the browser. The two are compared on fixed cases, so change both together.
"""
import json
import math
import re
import unicodedata
from functools import lru_cache
from pathlib import Path

MAX_CHARS = 20_000
HEAD, TAIL = 60, 30  # words read at the start and the end of a long text. Pasted text in between would set off keywords that ask for nothing
# "Do not write any code" asks for no code. ASCII rules, because the word limits of Python and JavaScript differ elsewhere.
NOT = re.compile(r"\b(?:do not|don['\u2019]?t|never|without|no need to) (?:write|writing|use|using|include|including|provide|give|giving|add|adding|need|want|explain|explaining|any)\b(?:(?! (?:but|just|and|only|instead)\b)[^.,;:!?\n]){0,40}", re.ASCII)
OTHER = re.compile("[\u0370-\u1dff\u1f00-\u1fff\u3040-\u9fff\uac00-\ud7af]")  # letters of other scripts, from Greek to Hangul


def plain(text: str) -> str:
    """Lower case without accents."""
    return "".join(c for c in unicodedata.normalize("NFD", text[:MAX_CHARS]) if not "\u0300" <= c <= "\u036f").lower()


def tokens(text: str) -> list[str]:
    """The words of the start and the end. Only a-z, 0-9, + and # count, because the letter classes of Python and JavaScript differ."""
    words = re.findall(r"[a-z0-9]+[+#]*", NOT.sub(" ", plain(text)))
    return words if len(words) <= HEAD + TAIL else [*words[:HEAD], "|", *words[-TAIL:]]


def find(line: str, term: str) -> int:
    """Where a term starts in the words, joined by single spaces, or -1. A term is whole words in a row. A star at its end also accepts longer last words."""
    return line.find(f" {term[:-1]}" if term.endswith("*") else f" {term} ")


def hits(line: str, rules: dict[str, list[str]]) -> dict[str, list[str]]:
    found = {t: [x for x in terms if find(line, x) >= 0] for t, terms in rules.items()}
    return {t: x for t, x in found.items() if x}


@lru_cache
def load(name: str) -> dict:
    return json.loads((Path(__file__).parent / name).read_text(encoding="utf-8"))


def pieces(words: list[str]) -> list[str]:
    """Runs of 3 and 4 characters inside each word, with a space marking where a word starts and ends."""
    return [w[i:i + n] for w in (f" {w} " for w in words) for n in (3, 4) for i in range(len(w) - n + 1)]


def scores(words: list[str]) -> dict[str, float]:
    """How strongly the trained model sees each task, 0 to 1. Words and pieces are weighted by rarity (TF-IDF), then one logistic regression per task."""
    m = load("reader.json")
    total = [b / 100 for b in m["bias"]]
    for terms, table in ((words, m["words"]), (pieces(words), m["pieces"])):
        count: dict[str, int] = {}
        for t in terms:
            if t in table:
                count[t] = count.get(t, 0) + 1
        raw = {t: (1 + math.log(n)) * table[t][0] for t, n in count.items()}
        size = math.sqrt(sum(v * v for v in raw.values())) or 1.0
        for t, v in raw.items():
            for j in range(len(total)):
                total[j] += v / size * table[t][j + 1] / 10
    return {t: 1 / (1 + math.exp(-z)) for t, z in zip(m["tasks"], total)}


def read(text: str) -> dict:
    """The tasks named in the text, in that order, each with the words that led to it. If there are none, the most likely one without words. All of it is a first guess for the user to correct."""
    words = tokens(text)
    line = f" {' '.join(words)} "
    named, needs = hits(line, load("rules.json")), hits(line, load("needs.json"))
    if "makes_images" in needs:  # "an image of a dragon" is the wish, not something to look at
        named.pop("vision", None)
    if "vision" in named:
        needs["image"] = named["vision"]
    order = list(load("rules.json"))
    tasks = [{"id": t, "words": named[t]} for t in sorted(named, key=lambda t: (min(find(line, x) for x in named[t]), order.index(t)))]
    if words and not tasks and "makes_images" not in needs:
        p = scores(words)
        top = max(p, key=lambda t: (p[t], -order.index(t)))
        tasks = [{"id": top, "words": []}] if p[top] >= load("reader.json")["cut"] else []
    # Some kinds of task have more than one test. The first in tests.json whose words appear fits this request better than the main one.
    tests = {t: next(({"id": b, "words": w} for b, w in hits(line, of).items()), None) for t, of in load("tests.json").items()}
    other, latin = len(OTHER.findall(plain(text))), sum(len(w) for w in words)
    return {"tasks": tasks, "needs": needs, "tests": {t: x for t, x in tests.items() if x}, "unreadable": other > latin}


def suggest(text: str) -> dict:
    """What `read` found, as the starting values of the form."""
    got = read(text)
    n = got["needs"]
    return got | {"priority": "economy" if "economy" in n else "quality" if "quality" in n else "balanced",
                  "form": {"inputs": [i for i in ("pdf", "image") if i in n], "tools": False, "open_weights": "open_weights" in n, "context": 200_000 if "context" in n else 0, "only_mine": "only_mine" in n}}
