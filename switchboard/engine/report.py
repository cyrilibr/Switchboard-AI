"""Decision records for download: Markdown for people, CSV for spreadsheets."""
import csv
import io
import re


def safe_cell(value) -> str:
    """Spreadsheets run cells that start with these characters as formulas, some also after a space. Numbers are left alone."""
    if value is None:
        return ""
    if isinstance(value, (int, float)):
        return f"{value:.6g}" if isinstance(value, float) else str(value)
    text = str(value)
    return "'" + text if text[:1] in ("\t", "\r") or text.lstrip()[:1] in ("=", "+", "-", "@") else text


def money(x, digits=2):
    return "unknown" if x is None else f"{'-' if x < 0 else ''}${abs(x):,.{digits}f}"


def cell(text) -> str:
    """Text from a file or a person, with every character that Markdown or HTML could act on made harmless."""
    return re.sub(r"([\\`*_\[\]#|~!<>&@]|:(?=//))", r"\\\1", " ".join(str(text).split()))


def markdown(d: dict) -> str:
    r, e = d["result"], d["result"]["economics"]
    out = [f"# Migration decision {d['id']}", "", f"**{cell(r['headline'])}**", "", f"Made {d['created']} by Switchboard AI engine {d['engine_version']}. This record cannot be edited.", ""]
    if r["evidence"]["synthetic"]:
        out += ["> This decision uses synthetic example data. It describes no real model.", ""]
    out += ["| Task | Verdict | Estimated difference | Decision range | Shared answers | Reason |", "|---|---|---|---|---|---|"]
    for t in r["tasks"]:
        u = t["used"]
        out.append(f"| {cell(t['task'])} | {t['verdict']} | {'-' if not u else f'{u['mean'] * 100:+.1f} points'} | {'-' if not u else f'{u['low'] * 100:+.1f} to {u['high'] * 100:+.1f}'} | {t['counts']['n']} | {cell(t['reason_title'])} |")
    out += ["", "## Money", "", f"- Net saving per month: {money(e['monthly_net'])}", f"- Testing cost: {money(e['upfront'])} for {e['labels']} graded items", f"- Net over {e['months']:g} months: {money(e['net_over_period'])}",
            f"- Break-even: {'never at these settings' if e['never_pays_back'] else 'unknown' if e['break_even_requests'] is None else f'{e['break_even_requests']:,} requests'}", f"- Undecided savings: {money(e['missed_undecided'])} per month", "", "## Why", ""]
    out += [f"- **{cell(t['task'])}.** {cell(t['why'])}" for t in r["tasks"]]
    out += ["", "## Notes", "", *[f"- **{cell(n['title'])}.** {cell(n['text'])}" for n in r["notes"]], "", "## Inputs", "", "| Input | Value | Kind |", "|---|---|---|"]
    out += [f"| {cell(i['name'])} | {cell(i['value'])} | {i['kind']} |" for i in r["inputs"]]
    out += ["", "## Source", "", f"- Evidence file: {cell(r['evidence']['filename'])}, SHA-256 `{r['evidence']['sha256']}`", f"- History: {cell(r['prior']['message'])}", f"- Fingerprint of all inputs: `{d['input_sha256']}`", "",
            "Estimates are uncertain. The limits are business tolerances applied to estimates and do not promise future quality.", ""]
    return "\n".join(out)


def table(d: dict) -> str:
    buf = io.StringIO()
    w = csv.writer(buf, lineterminator="\r\n")
    w.writerow(["task", "verdict", "reason", "difference", "range_low", "range_high", "method", "shared_answers", "share", "saving_per_request_usd"])
    for t in d["result"]["tasks"]:
        u = t["used"] or {}
        w.writerow([safe_cell(x) for x in (t["task"], t["verdict"], t["reason"], u.get("mean"), u.get("low"), u.get("high"), u.get("method"), t["counts"]["n"], t["share"], t["cost"]["saving"])])
    return buf.getvalue()
