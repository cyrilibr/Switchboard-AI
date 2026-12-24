"""Fetch first user messages from WildChat-1M (ODC-BY) for the second test, as PROTOCOL-2.md describes. Output stays private.

    python pipeline/intent/fetch.py data/private/v2/intent data/private/v2/intent-2

The first folder holds the texts of the first round, which are left out together with their users. Any page that cannot be read, or that comes from another
revision of the dataset, stops the run: a sample with silent gaps cannot be repeated. Pages that were read stay on disk, so a second run goes on from there.
"""
import hashlib
import json
import random
import re
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

REVISION = "f12f35c1a0a6084770f68fa40a6167d36b1984e1"
URL = "https://datasets-server.huggingface.co/rows?dataset=allenai%2FWildChat-1M&config=default&split=train&offset={}&length=100"
WAIT = 5  # seconds before the second try, doubled each time


def page(offset, tries=7, opener=urllib.request.urlopen):
    for k in range(tries):
        try:
            with opener(urllib.request.Request(URL.format(offset), headers={"User-Agent": "research-script"}), timeout=60) as r:
                if r.headers["X-Revision"] != REVISION:
                    sys.exit(f"page {offset}: the dataset is at revision {r.headers['X-Revision']}, not {REVISION}")
                return r.read()
        except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
            if k == tries - 1:
                sys.exit(f"page {offset} could not be read: {e}")
            after = getattr(e, "headers", None) and e.headers.get("Retry-After")
            time.sleep(float(after) if after and after.isdigit() else WAIT * 2**k * random.uniform(1, 1.5))


def saved(folder, offset):
    file = folder / f"{offset}.json"
    if not file.exists():
        raw = page(offset)
        file.write_bytes(raw)
        time.sleep(2)  # one page at a time: the server refuses faster readers
    return file.read_bytes()


def first_messages(raw):
    for x in json.loads(raw)["rows"]:
        r = x["row"]
        first = r["conversation"][0]
        yield r, first["hashed_ip"], re.sub(r"\s+", " ", first["content"] or "").strip()


def key(text):
    return " ".join(re.findall(r"\w+", text.lower())[:8])


def main(old, out):
    (out / "pages").mkdir(parents=True, exist_ok=True)
    if (out / "english.json").exists():
        sys.exit("The second sample was already drawn.")
    rng = random.Random(20261224)
    before = [rng.randrange(0, 830_000) for _ in range(44)]  # the pages of the first round
    rng = random.Random(2026122402)
    offsets = []
    while len(offsets) < 90:
        o = rng.randrange(0, 830_000)
        if all(abs(o - x) >= 100 for x in before + offsets):
            offsets.append(o)
    first, pages = ([saved(out / "pages", o) for o in part] for part in (before, offsets))
    users = {u for raw in first for _, u, _ in first_messages(raw)}
    seen = {key(t) for f in old.glob("wildchat_*.json") for t in json.loads(f.read_text(encoding="utf-8"))}
    kept = {"English": [], "French": []}
    for r, user, text in (x for raw in pages for x in first_messages(raw)):
        if r["toxic"] or r["redacted"] or r["language"] not in kept or not 15 <= len(text) <= 1500 or user in users or key(text) in seen:
            continue
        users.add(user)
        seen.add(key(text))
        kept[r["language"]].append(text)
    for lang, texts in kept.items():
        rng.shuffle(texts)
        (out / f"{lang.lower()}.json").write_text(json.dumps(texts, ensure_ascii=False, indent=0), encoding="utf-8")
        print(lang, len(texts))
    (out / "pages.json").write_text(json.dumps({"revision": REVISION, "pages": {o: hashlib.sha256(raw).hexdigest() for o, raw in zip(offsets, pages)}}, indent=1), encoding="utf-8")


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]))
