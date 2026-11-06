"""Build Ash's bundled offline city list from GeoNames data.

Source: the `geonamescache` package (MIT code; data from GeoNames, CC BY 4.0,
https://www.geonames.org) which ships GeoNames' cities15000 extract
(every city with population >= 15,000) including time zones.

    pip download geonamescache --no-deps
    unzip geonamescache-*.whl -d gnc
    python3 scripts/build-cities.py gnc/geonamescache/data

Writes crates/ash-core/data/cities.tsv:
    name  fold  cc  lat  lon  timezone  population
`fold` is the lowercase ASCII form for searching, empty when it equals
name.lower(). Rows are sorted by population (largest first) so a linear scan
finds the most likely match first.
"""
import json
import sys
import unicodedata
from pathlib import Path

src = Path(sys.argv[1])
out = Path(__file__).resolve().parent.parent / "crates" / "ash-core" / "data"
cities = json.loads((src / "cities15000.json").read_text(encoding="utf-8"))
countries = json.loads((src / "countries.json").read_text(encoding="utf-8"))


def fold(s: str) -> str:
    s = unicodedata.normalize("NFKD", s)
    s = "".join(c for c in s if not unicodedata.combining(c))
    return s.lower()


def clean(s: str) -> str:
    return s.replace("\t", " ").replace("\n", " ").strip()


rows = []
for c in cities.values():
    name = clean(c["name"])
    f = fold(name)
    rows.append((
        name,
        "" if f == name.lower() else f,
        c["countrycode"],
        f'{c["latitude"]:.4f}',
        f'{c["longitude"]:.4f}',
        c["timezone"],
        int(c["population"]),
    ))
rows.sort(key=lambda r: -r[6])
with open(out / "cities.tsv", "w", encoding="utf-8", newline="\n") as fh:
    for r in rows:
        fh.write("\t".join(str(x) for x in r) + "\n")
with open(out / "countries.tsv", "w", encoding="utf-8", newline="\n") as fh:
    for c in sorted(countries.values(), key=lambda c: c["iso"]):
        fh.write(f'{c["iso"]}\t{clean(c["name"])}\n')
print(f"{len(rows)} cities, {len(countries)} countries")
