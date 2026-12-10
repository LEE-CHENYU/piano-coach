"""Find bundled study editions and the learner's optional local material."""
import json
from pathlib import Path
import re

from practice_history import ROOT

BUNDLED = Path(__file__).resolve().parent / "assets" / "repertoire"
LOCAL = ROOT / "editions"
PROFILE = ROOT / "profile"
PROFILE_PIECES = {"sarabande": 16, "fur-elise": 9}


def load_editions():
    catalog, directories = {}, {}
    for folder in (BUNDLED, LOCAL):
        manifest = folder / "catalog.json"
        if not manifest.is_file():
            continue
        for item in json.loads(manifest.read_text()):
            slug = item["id"]
            if re.fullmatch(r"[a-z0-9-]+", slug) and (folder / slug / "score.json").is_file():
                catalog[slug] = item
                directories[slug] = folder / slug
    return catalog, directories


def read_profile():
    file = PROFILE / "baseline.json"
    if file.is_file():
        baseline = json.loads(file.read_text())
    else:
        baseline = {"cutoff": 0, "pieces": {
            slug: {"rounds": [], "bars": [{"left": [], "right": []} for _ in range(size)]}
            for slug, size in PROFILE_PIECES.items()
        }}
    baseline["hasReport"] = (PROFILE / "forecast.pdf").is_file()
    return baseline
