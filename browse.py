#!/usr/bin/env python3
"""Build the home screen's rows (docs/browse.json + docs/browse/*.json). Runs daily on GitHub
(.github/workflows/browse.yml); the TV reads the files live, no app update needed.

Ranking uses IMDb's official free data files (datasets.imdbws.com, updated daily, for
non-commercial use): every title's type, year, genres, rating and number of votes. A title's
place in a row comes from how many people watched and rated it (votes), how well (rating,
pulled toward the average until enough people voted, like IMDb's Top 250), and how recent it is.
Kids' titles stay out of adult genres; titles not in English (Wikidata: original language) need
a very large audience to show up. Also:
  Trending   Wikipedia's most-read films / series of the last 2 days (released ones only)
  Cartoons   animated series that aren't kids' or anime (IMDb genres + Wikidata language)
  Stand-Up   IMDb TV specials / videos that are only Comedy (+ Documentary)
  new season TVmaze: a show's latest season premiere / latest episode (NEW badges)
Posters come from IMDb's public search (the one the app uses). docs/browse/catalog.json is a
compact list of ~25k well-known titles the app uses for "More like this" and "For you".
Edit ROWS below and push; the workflow runs again.
"""
import csv
import gzip
import json
import math
import re
import os
import sys
import time
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta, timezone

UA = "weather-tv-browse/2.0 (home screen rows; github.com/tylerhartmanbiz/weather-tv)"
PER_ROW = 40          # titles in browse.json (what the home screen shows first)
FULL_ROW = int(os.environ.get("FULL_ROW", 300))   # titles in docs/browse/<row>.json (the grid keeps loading them)
TV_BUDGET = int(os.environ.get("TV_BUDGET", 700))  # TVmaze look-ups per run (new season badges), cached
TODAY = date.today()
Y = TODAY.year
DATA = os.environ.get("IMDB_DATA", os.path.join(os.environ.get("RUNNER_TEMP", "/tmp"), "imdb"))

MAIN = {"movie", "tvSeries", "tvMiniSeries"}
TV = {"tvSeries", "tvMiniSeries"}
KIDS = {"Family", "Animation"}
GENRES = ["Action", "Adult", "Adventure", "Animation", "Biography", "Comedy", "Crime", "Documentary", "Drama",
          "Family", "Fantasy", "Film-Noir", "Game-Show", "History", "Horror", "Music", "Musical", "Mystery", "News",
          "Reality-TV", "Romance", "Sci-Fi", "Short", "Sport", "Talk-Show", "Thriller", "War", "Western"]
GBIT = {g: 1 << i for i, g in enumerate(GENRES)}


ADULT_ANIMATION = set()   # filled with the Adult Swim list, which never counts as family


def main_kind(t):
    return t["type"] in MAIN


# Each row: which titles belong (a test on IMDb's data) and, optionally, a special source.
ROWS = [
    {"id": "trending", "name": "Trending", "source": "trending"},
    {"id": "christmas", "name": "Christmas", "source": "christmas", "season": (11, 12)},
    {"id": "new", "name": "New & Popular", "source": "new"},
    {"id": "comedy", "name": "Comedy", "test": lambda t: main_kind(t) and "Comedy" in t["g"] and not t["g"] & KIDS},
    {"id": "cartoons", "name": "Cartoons", "source": "cartoons"},     # top animated shows that aren't for kids
    {"id": "standup", "name": "Stand-Up", "source": "standup"},
    {"id": "toprated", "name": "Top Rated", "source": "toprated"},
    {"id": "action", "name": "Action & Adventure",
     "test": lambda t: main_kind(t) and t["g"] & {"Action", "Adventure"} and not t["g"] & KIDS},
    {"id": "crime", "name": "Crime", "test": lambda t: main_kind(t) and "Crime" in t["g"] and not t["g"] & KIDS},
    {"id": "thriller", "name": "Thrillers & Mystery",
     "test": lambda t: main_kind(t) and t["g"] & {"Thriller", "Mystery"} and not t["g"] & KIDS},
    {"id": "horror", "name": "Horror", "test": lambda t: main_kind(t) and "Horror" in t["g"]},
    {"id": "scifi", "name": "Sci-Fi & Fantasy",
     "test": lambda t: main_kind(t) and t["g"] & {"Sci-Fi", "Fantasy"} and "Family" not in t["g"]},
    {"id": "romance", "name": "Romance", "test": lambda t: main_kind(t) and "Romance" in t["g"] and not t["g"] & KIDS},
    {"id": "family", "name": "Animation & Family",          # animated shows only if they're for families
     "test": lambda t: main_kind(t) and "Documentary" not in t["g"] and t["id"] not in ADULT_ANIMATION and (
         "Family" in t["g"] or (t["type"] == "movie" and "Animation" in t["g"]
                                and not t["g"] & {"Crime", "Horror", "Thriller", "Drama"}))},
    {"id": "documentary", "name": "Documentaries",
     "test": lambda t: main_kind(t) and "Documentary" in t["g"] and "Comedy" not in t["g"]},
]
# In season (Nov-Dec) Christmas is 2nd and New & Popular comes after Stand-Up; otherwise Christmas
# is left out and New & Popular is 2nd. (Adult Swim and Stand-Up stay 4th and 5th either way.)

CHRISTMAS = [
    ("Elf", 2003), ("Home Alone", 1990), ("Home Alone 2: Lost in New York", 1992),
    ("The Polar Express", 2004), ("How the Grinch Stole Christmas", 2000), ("The Grinch", 2018),
    ("Love Actually", 2003), ("The Holiday", 2006), ("National Lampoon's Christmas Vacation", 1989),
    ("A Christmas Story", 1983), ("The Santa Clause", 1994), ("Klaus", 2019),
    ("The Nightmare Before Christmas", 1993), ("Die Hard", 1988), ("It's a Wonderful Life", 1946),
    ("Arthur Christmas", 2011), ("The Muppet Christmas Carol", 1992), ("Jingle All the Way", 1996),
    ("Red One", 2024), ("Violent Night", 2022), ("The Christmas Chronicles", 2018),
    ("Four Christmases", 2008), ("Last Christmas", 2019), ("Bad Santa", 2003),
    ("Scrooged", 1988), ("A Christmas Carol", 2009), ("Miracle on 34th Street", 1947),
    ("The Family Stone", 2005), ("Noelle", 2019), ("Gremlins", 1984),
    ("Home Alone 3", 1997), ("The Santa Clause 2", 2002), ("Christmas with the Kranks", 2004),
    ("Deck the Halls", 2006), ("Fred Claus", 2007), ("Santa Claus: The Movie", 1985),
    ("The Night Before", 2015), ("Office Christmas Party", 2016), ("A Bad Moms Christmas", 2017),
    ("Jingle Jangle: A Christmas Journey", 2020), ("Spirited", 2022), ("Single All the Way", 2021),
    ("The Christmas Chronicles 2", 2020), ("A Boy Called Christmas", 2021), ("Happiest Season", 2020),
    ("While You Were Sleeping", 1995), ("White Christmas", 1954), ("Holiday Inn", 1942),
    ("Rise of the Guardians", 2012), ("Krampus", 2015), ("Black Christmas", 1974),
    ("The Grinch Who Stole Christmas", 1966), ("Frosty the Snowman", 1969), ("A Charlie Brown Christmas", 1965),
    ("Rudolph the Red-Nosed Reindeer", 1964), ("Love the Coopers", 2015), ("Christmas Vacation 2: Cousin Eddie's Island Adventure", 2003),
    ("The Holiday Calendar", 2018), ("A Christmas Prince", 2017), ("The Princess Switch", 2018),
]


def get(url, data=None, accept="application/json", tries=5, raw=False):
    for i in range(tries):
        try:
            req = urllib.request.Request(url, data=data, headers={"User-Agent": UA, "Accept": accept})
            with urllib.request.urlopen(req, timeout=120) as r:
                b = r.read()
                return b if raw else json.loads(b.decode("utf-8"))
        except Exception as e:  # noqa: BLE001
            if getattr(e, "code", None) == 404:
                raise
            if i == tries - 1:
                raise
            wait = 3 * (i + 1)
            if getattr(e, "code", None) == 429:          # asked to slow down: wait as long as it says
                try:
                    wait = max(wait, min(120, int(e.headers.get("Retry-After", "65"))))
                except ValueError:
                    wait = 65
            print(f"  retry in {wait}s: {url[:80]} ({e})", file=sys.stderr)
            time.sleep(wait)


def sparql(q, csv_out=False):
    body = urllib.parse.urlencode({"query": q}).encode()
    if csv_out:
        txt = get("https://query.wikidata.org/sparql", data=body, accept="text/csv", raw=True).decode("utf-8")
        return txt.split()[1:]
    return get("https://query.wikidata.org/sparql", data=body, accept="application/sparql-results+json")["results"]["bindings"]


# ---------- IMDb's data files ----------
def download(name):
    os.makedirs(DATA, exist_ok=True)
    path = os.path.join(DATA, name)
    if not os.path.exists(path) or time.time() - os.path.getmtime(path) > 20 * 3600:
        print(f"downloading {name}…", file=sys.stderr)
        req = urllib.request.Request("https://datasets.imdbws.com/" + name, headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=600) as r, open(path + ".part", "wb") as f:
            while True:
                b = r.read(1 << 20)
                if not b:
                    break
                f.write(b)
        os.replace(path + ".part", path)
    return path


def load_titles():
    """{tt: {id, title, type, year, g (set of genres), rating, votes}} for titles with >= 300 votes."""
    ratings = {}
    with gzip.open(download("title.ratings.tsv.gz"), "rt", encoding="utf-8") as f:
        next(f)
        for line in f:
            t, r, v = line.rstrip("\n").split("\t")
            if int(v) >= 300:
                ratings[t] = (float(r), int(v))
    titles = {}
    skip = {"tvEpisode", "videoGame", "short", "tvShort", "tvPilot", "podcastEpisode", "podcastSeries", "musicVideo"}
    with gzip.open(download("title.basics.tsv.gz"), "rt", encoding="utf-8") as f:
        next(f)
        for line in f:
            p = line.rstrip("\n").split("\t")
            if p[0] not in ratings or p[4] == "1" or p[1] in skip or not p[5].isdigit():
                continue
            y = int(p[5])
            if y > Y:                                   # not out yet
                continue
            r, v = ratings[p[0]]
            titles[p[0]] = {"id": p[0], "title": p[2], "type": p[1], "year": y,
                            "end": int(p[6]) if p[6].isdigit() else None,
                            "g": set(p[8].split(",")) if p[8] != "\\N" else set(), "rating": r, "votes": v}
    print(f"IMDb: {len(titles)} titles with 300+ votes", file=sys.stderr)
    return titles


# ---------- ranking ----------
def weighted(t, m=25000, c=6.9):
    """The rating, pulled toward the average until enough people voted."""
    return (t["votes"] * t["rating"] + m * c) / (t["votes"] + m)


def relevance(t, m=25000, c=6.9):
    """How much you'd probably want it: audience size x how good x how recent."""
    age = Y - t["year"]
    recent = 1.5 if age <= 1 else 1.3 if age <= 3 else 1.12 if age <= 8 else 1.0 if age <= 20 else 0.85
    return math.log10(t["votes"]) * (weighted(t, m, c) / 10) ** 3 * recent


FOREIGN_MIN_VOTES = 250000      # not in English: only global hits (Squid Game, Parasite, Dark...)


def allowed(t, langs):
    en, other = langs
    if t["id"] in other and t["id"] not in en:
        return t["votes"] >= FOREIGN_MIN_VOTES
    return True


def ranked(titles, test, langs, min_votes=10000, tv_min_votes=4000):
    out = [t for t in titles.values() if test(t) and allowed(t, langs)
           and t["votes"] >= (tv_min_votes if t["type"] in TV else min_votes)]
    out.sort(key=relevance, reverse=True)
    return out


def is_standup(t, langs):
    g = t["g"]
    if "Comedy" not in g or not g <= {"Comedy", "Documentary"} or t["type"] not in ("tvSpecial", "video"):
        return False
    en, other = langs
    if t["id"] in other and t["id"] not in en:
        return False
    if t["id"] not in en and not COMEDIAN_SPECIAL.match(t["title"]):
        return False                     # language unknown: needs the usual "Comedian Name: Title"
    return t["votes"] >= 700


def standup_order(specials):
    """Stand-up is topical: recent specials count much more. And one special per comedian first
    (their best right now), then everyone's other specials, so the top is many different people."""
    def score(t):
        age = Y - t["year"]
        recent = 2.2 if age <= 1 else 1.8 if age <= 3 else 1.4 if age <= 5 else 1.0 if age <= 10 else 0.6
        return math.log10(t["votes"]) * (weighted(t, 3000, 6.8) / 10) ** 3 * recent
    specials = sorted(specials, key=score, reverse=True)
    first, rest, seen = [], [], set()
    for t in specials:
        who = re.split(r"[:,]| Live\b| Presents\b", t["title"])[0].strip().lower()
        (rest if who in seen else first).append(t)
        seen.add(who)
    return first + rest


COMEDIAN_SPECIAL = re.compile(r"^[A-Z][a-z'.\-]+(?: [A-Z][A-Za-z'.\-]+){1,2}(?::| Live\b| Presents\b)")


def trending(days=2, top=500):
    """IMDb IDs of films / TV series among Wikipedia's most-read articles, most read first."""
    views = {}
    now = datetime.now(timezone.utc)
    got = 0
    for back in range(1, 6):
        if got >= days:
            break
        d = now - timedelta(days=back)
        url = ("https://wikimedia.org/api/rest_v1/metrics/pageviews/top/en.wikipedia/all-access/"
               f"{d:%Y/%m/%d}")
        try:
            arts = get(url)["items"][0]["articles"]
        except Exception as e:  # noqa: BLE001  (that day isn't published yet)
            print(f"  no pageviews for {d:%Y-%m-%d} ({e})", file=sys.stderr)
            continue
        got += 1
        for a in arts[:top]:
            t = a["article"]
            if ":" in t or t == "Main_Page":
                continue
            views[t] = views.get(t, 0) + a["views"]
    titles = sorted(views, key=views.get, reverse=True)
    # Wikipedia article -> Wikidata item (50 per request)
    qid_views = {}
    for i in range(0, len(titles), 50):
        chunk = titles[i:i + 50]
        d = get("https://en.wikipedia.org/w/api.php?" + urllib.parse.urlencode({
            "action": "query", "prop": "pageprops", "ppprop": "wikibase_item", "redirects": 1,
            "format": "json", "titles": "|".join(t.replace("_", " ") for t in chunk)}))
        for p in d.get("query", {}).get("pages", {}).values():
            qid = p.get("pageprops", {}).get("wikibase_item")
            if qid:
                key = p["title"].replace(" ", "_")
                qid_views[qid] = qid_views.get(qid, 0) + views.get(key, 0) or 1
        time.sleep(1.5)
    # which of them are films / TV series with an IMDb ID
    out = {}
    qids = list(qid_views)
    t = " ".join("wd:" + x for x in FILM_TYPES + TV_TYPES)
    for i in range(0, len(qids), 300):
        vals = " ".join("wd:" + q for q in qids[i:i + 300])
        for b in sparql(f"""SELECT ?s ?imdb WHERE {{ VALUES ?s {{ {vals} }} VALUES ?t {{ {t} }}
                             ?s wdt:P31 ?t ; wdt:P345 ?imdb . FILTER(STRSTARTS(?imdb, "tt")) }}"""):
            q = b["s"]["value"].rsplit("/", 1)[1]
            out[b["imdb"]["value"]] = qid_views.get(q, 0)
    return sorted(out, key=out.get, reverse=True)


FILM_TYPES = ["Q11424"]                                   # film
TV_TYPES = ["Q5398426", "Q1259759", "Q581714"]           # television series, miniseries, animated series


def languages():
    """(English-language IMDb IDs, IMDb IDs with another original language), from Wikidata."""
    try:
        en = set(sparql('SELECT DISTINCT ?imdb WHERE { ?s wdt:P364 wd:Q1860; wdt:P345 ?imdb . }', True))
        other = set(sparql('SELECT DISTINCT ?imdb WHERE { ?s wdt:P364 ?l; wdt:P345 ?imdb . FILTER(?l != wd:Q1860) }', True))
        print(f"Wikidata: {len(en)} English, {len(other)} other-language titles", file=sys.stderr)
        return en, other
    except Exception as e:  # noqa: BLE001
        print(f"  languages failed ({e}); no language rule today", file=sys.stderr)
        return set(), set()


def franchises(ids):
    """{IMDb ID: series number} from Wikidata's "part of the series" (P179), for the titles in ids:
    each title's most specific series (the smallest one with 2+ of these titles; very big
    groupings such as "films by studio X" are left out)."""
    q = 'SELECT ?imdb ?ser WHERE { ?s wdt:P179 ?ser; wdt:P345 ?imdb . FILTER(STRSTARTS(?imdb, "tt")) }'
    body = urllib.parse.urlencode({"query": q}).encode()
    txt = get("https://query.wikidata.org/sparql", data=body, accept="text/csv", raw=True).decode("utf-8")
    pairs = []
    for line in txt.splitlines()[1:]:
        imdb, _, ser = line.partition(",")
        if imdb in ids and ser.startswith("http://www.wikidata.org/entity/Q"):
            pairs.append((imdb, int(ser.rsplit("Q", 1)[1])))
    size = {}
    for _, ser in pairs:
        size[ser] = size.get(ser, 0) + 1
    best = {}
    for imdb, ser in pairs:
        if 2 <= size[ser] <= 40 and (imdb not in best or size[ser] < size[best[imdb]]):
            best[imdb] = ser
    print(f"Wikidata: {len(best)} titles in {len(set(best.values()))} series", file=sys.stderr)
    return best


def adult_swim():
    q = """SELECT DISTINCT ?imdb WHERE { ?s wdt:P449 wd:Q379052 ; wdt:P345 ?imdb . FILTER(STRSTARTS(?imdb, "tt")) }"""
    return set(sparql(q, True))


# ---------- posters (IMDb's public search) ----------
IMDB_CACHE = {}


def poster_of(id_):
    """{poster, stars} from IMDb's public suggestion search, or None (cached)."""
    if id_ in IMDB_CACHE:
        return IMDB_CACHE[id_]
    info = None
    try:
        d = get(f"https://v3.sg.media-imdb.com/suggestion/x/{id_}.json")
        for x in d.get("d", []):
            if x.get("id") == id_:
                img = (x.get("i") or {}).get("imageUrl") or ""
                if img.startswith("https://m.media-amazon.com/"):
                    info = {"poster": img[:500], "stars": str(x.get("s") or "")[:200]}
                break
    except Exception as e:  # noqa: BLE001
        print(f"  IMDb lookup failed for {id_} ({e})", file=sys.stderr)
    time.sleep(0.12)
    IMDB_CACHE[id_] = info
    return info


TYPE_NAMES = {"movie": "Movie", "tvSeries": "TV Series", "tvMiniSeries": "TV Mini Series", "tvMovie": "TV Movie",
              "tvSpecial": "Special", "video": "Special"}


def card(t):
    """What a poster on the TV needs, or None when there's no poster."""
    p = poster_of(t["id"])
    if not p:
        return None
    year = str(t["year"])
    if t["type"] in TV:
        if not t.get("end"):
            year += "–"                                   # still running
        elif t["end"] != t["year"]:
            year += "–" + str(t["end"])
    e = {"id": t["id"], "title": t["title"][:200], "year": year, "type": TYPE_NAMES.get(t["type"], "Movie"),
         "isTv": t["type"] in TV, "poster": p["poster"], "rating": t["rating"], "votes": t["votes"]}
    if p.get("stars"):
        e["stars"] = p["stars"]
    return e


def cards(ts, limit, have=None):
    out = []
    for t in ts:
        if have is not None and t["id"] in have:
            continue
        c = card(t)
        if c:
            out.append(c)
            if have is not None:
                have.add(t["id"])
        if len(out) >= limit:
            break
    return out


# ---------- new seasons / episodes (TVmaze) ----------
TVINFO = {}           # imdb id -> {maze, checked, season, premiere, last, next}


def tv_info(id_, max_age_days=2):
    """Latest season number + premiere, latest / next episode air dates (cached a few days)."""
    old = TVINFO.get(id_)
    if old and old.get("checked", "") >= (TODAY - timedelta(days=max_age_days)).isoformat():
        return old
    info = {"checked": TODAY.isoformat()}
    try:
        maze = old.get("maze") if old else None
        if not maze:
            try:
                maze = get(f"https://api.tvmaze.com/lookup/shows?imdb={id_}")["id"]
            except Exception as e:  # noqa: BLE001
                if getattr(e, "code", None) == 404:
                    TVINFO[id_] = {"checked": TODAY.isoformat(), "maze": None}
                    return TVINFO[id_]
                raise
            time.sleep(0.5)
        s = get(f"https://api.tvmaze.com/shows/{maze}?embed[]=seasons&embed[]=previousepisode&embed[]=nextepisode")
        time.sleep(0.5)
        emb = s.get("_embedded", {})
        seasons = [x for x in emb.get("seasons", []) if x.get("premiereDate") and x["premiereDate"] <= TODAY.isoformat()]
        info["maze"] = maze
        if seasons:
            last = max(seasons, key=lambda x: x["premiereDate"])
            info["season"], info["premiere"] = last.get("number"), last["premiereDate"]
        if emb.get("previousepisode", {}).get("airdate"):
            info["last"] = emb["previousepisode"]["airdate"]
        if emb.get("nextepisode", {}).get("airdate"):
            info["next"] = emb["nextepisode"]["airdate"]
    except Exception as e:  # noqa: BLE001
        print(f"  TVmaze failed for {id_} ({e})", file=sys.stderr)
        return old or {}
    TVINFO[id_] = info
    return info


def badge(info):
    """NEW SEASON (premiered in the last 60 days) / NEW EPISODE (aired in the last 10 days)."""
    if not info:
        return None
    if info.get("premiere") and info["premiere"] >= (TODAY - timedelta(days=60)).isoformat() and (info.get("season") or 0) > 1:
        return "NEW SEASON"
    if info.get("last") and info["last"] >= (TODAY - timedelta(days=10)).isoformat():
        return "NEW EPISODE"
    if info.get("premiere") and info["premiere"] >= (TODAY - timedelta(days=60)).isoformat():
        return "NEW"
    return None


# ---------- the catalog for "More like this" / "For you" ----------
def catalog(titles, langs):
    """[id, title, year, kind, genre bits, rating x10, votes, flags, series]; kind 0 movie 1 show
    2 special; flags 1 = not in English; series = Wikidata series number (0 = none), added in main."""
    en, other = langs
    out = []
    for t in titles.values():
        kind = 1 if t["type"] in TV else 0 if t["type"] == "movie" else 2 if is_standup(t, langs) else None
        if kind is None:
            continue
        need = 3000 if kind == 1 else 1000 if kind == 2 else 6000
        if t["votes"] < need:
            continue
        foreign = t["id"] in other and t["id"] not in en
        if foreign and t["votes"] < 60000:
            continue
        bits = 0
        for g in t["g"]:
            bits |= GBIT.get(g, 0)
        out.append([t["id"], t["title"][:120], t["year"], kind, bits, round(t["rating"] * 10), t["votes"], 1 if foreign else 0])
    out.sort(key=lambda x: -x[6])
    return out


def christmas_titles(titles, langs):
    """The CHRISTMAS list (matched by title + year in IMDb's data) plus well-known titles that are
    clearly Christmas ones, most relevant first."""
    want = {(n.lower(), y) for n, y in CHRISTMAS}
    words = ("christmas", "santa", "grinch", "xmas", "noel", "nutcracker", "elf")
    out = []
    for t in titles.values():
        if t["type"] not in ("movie", "tvMovie", "tvSpecial", "tvMiniSeries"):
            continue
        name = t["title"].lower()
        listed = (name, t["year"]) in want
        clear = any(w in name.split() or w + "'s" in name or w in name.replace(":", " ").split() for w in words)
        if (listed or (clear and t["votes"] >= 8000)) and allowed(t, langs):
            out.append(t)
    out.sort(key=lambda t: relevance(t, 8000, 6.5), reverse=True)
    return out


def main(path):
    full_dir = os.path.join(os.path.dirname(path), "browse")
    os.makedirs(full_dir, exist_ok=True)
    # Yesterday's lookups: titles needn't be looked up again (posters, TVmaze).
    for name in os.listdir(full_dir):
        if name.endswith(".json") and name not in ("catalog.json", "tvinfo.json"):
            try:
                with open(os.path.join(full_dir, name), encoding="utf-8") as f:
                    for e in json.load(f).get("items", []):
                        if e.get("id") and e.get("poster"):
                            IMDB_CACHE.setdefault(e["id"], {"poster": e["poster"], "stars": e.get("stars", "")})
            except Exception:  # noqa: BLE001
                pass
    try:
        with open(os.path.join(full_dir, "tvinfo.json"), encoding="utf-8") as f:
            TVINFO.update(json.load(f))
    except Exception:  # noqa: BLE001
        pass
    old_rows = {}
    try:
        with open(path, encoding="utf-8") as f:
            old_rows = {r["id"]: r for r in json.load(f).get("rows", [])}
    except Exception:  # noqa: BLE001
        pass

    titles = load_titles()
    langs = languages()
    try:
        ADULT_ANIMATION.update(adult_swim())
    except Exception as e:  # noqa: BLE001
        print(f"  Adult Swim list failed ({e})", file=sys.stderr)
    in_season = TODAY.month in (11, 12)
    rows = []
    for r in ROWS:
        if r.get("season") and TODAY.month not in r["season"]:
            continue
        print(f"{r['name']}…", file=sys.stderr)
        try:
            src = r.get("source")
            if src == "trending":
                ids = trending()
                pick = [titles[i] for i in ids if i in titles and titles[i]["votes"] >= 2000 and allowed(titles[i], langs)
                        and titles[i]["type"] in MAIN | {"tvMovie", "tvSpecial"}]
            elif src == "christmas":
                pick = christmas_titles(titles, langs)
            elif src == "new":
                pick = [t for t in titles.values() if t["type"] in MAIN and t["year"] >= Y - 1 and allowed(t, langs)
                        and t["votes"] >= (2500 if t["type"] in TV else 5000)]
                pick.sort(key=lambda t: math.log10(t["votes"]) * (weighted(t, 15000) / 10) ** 3, reverse=True)
            elif src == "toprated":
                pick = [t for t in titles.values() if t["type"] in MAIN and t["votes"] >= 150000 and allowed(t, langs)
                        and not t["g"] & {"Documentary"}]
                pick.sort(key=lambda t: weighted(t, 100000, 7.0), reverse=True)
            elif src == "cartoons":
                # animated series, not kids' (no Family tag), not anime / other languages
                en, other = langs
                pick = [t for t in titles.values() if t["type"] in TV and "Animation" in t["g"] and "Family" not in t["g"]
                        and not (t["id"] in other and t["id"] not in en) and t["votes"] >= 3000]
                pick.sort(key=lambda t: t["votes"] * (weighted(t, 15000, 7.0) / 10) ** 6, reverse=True)   # most watched + liked
            elif src == "standup":
                pick = standup_order([t for t in titles.values() if is_standup(t, langs)])
            else:
                pick = ranked(titles, r["test"], langs)
            items = cards(pick, FULL_ROW)
        except Exception as e:  # noqa: BLE001  (one broken row never stops the others)
            print(f"  row failed: {e}", file=sys.stderr)
            items = []
        if not items and old_rows.get(r["id"]):
            items = old_rows[r["id"]]["items"]
            print("  kept yesterday's titles", file=sys.stderr)
        print(f"  {len(items)} titles: " + ", ".join(i["title"] for i in items[:6]), file=sys.stderr)
        if items:
            rows.append({"id": r["id"], "name": r["name"], "items": items})
    # Keep Adult Swim 4th and Stand-Up 5th: out of season New & Popular takes Christmas's place.
    if not in_season:
        order = ["trending", "new", "comedy", "cartoons", "standup"]
    else:
        order = ["trending", "christmas", "comedy", "cartoons", "standup", "new"]
    rows.sort(key=lambda r: (order.index(r["id"]) if r["id"] in order else 99, [x["id"] for x in ROWS].index(r["id"])))

    # NEW SEASON / NEW EPISODE badges for shows (TVmaze; at most 700 look-ups a day, cached)
    budget = TV_BUDGET
    for r in rows:
        for i, e in enumerate(r["items"]):
            if not e.get("isTv"):
                continue
            fresh = e["id"] in TVINFO and TVINFO[e["id"]].get("checked", "") >= (TODAY - timedelta(days=2)).isoformat()
            if not fresh:
                if budget <= 0 or i >= 150:
                    info = TVINFO.get(e["id"])
                else:
                    budget -= 1
                    info = tv_info(e["id"])
            else:
                info = TVINFO[e["id"]]
            b = badge(info)
            if b:
                e["badge"] = b
            elif "badge" in e:
                del e["badge"]
    with open(os.path.join(full_dir, "tvinfo.json"), "w", encoding="utf-8") as f:
        json.dump(TVINFO, f, separators=(",", ":"))

    if len(rows) < 3:
        sys.exit("too few rows built; keeping the old browse.json")
    out_rows = []
    for r in rows:
        row = {"id": r["id"], "name": r["name"], "items": r["items"][:PER_ROW], "total": len(r["items"])}
        if len(r["items"]) > PER_ROW:
            row["more"] = f"browse/{r['id']}.json"
            with open(os.path.join(full_dir, r["id"] + ".json"), "w", encoding="utf-8") as f:
                json.dump({"id": r["id"], "items": r["items"]}, f, ensure_ascii=False, separators=(",", ":"))
        out_rows.append(row)
    with open(path, "w", encoding="utf-8") as f:
        json.dump({"updated": TODAY.isoformat(), "rows": out_rows}, f, ensure_ascii=False, separators=(",", ":"))
    cat = catalog(titles, langs)
    try:
        ser = franchises({x[0] for x in cat})
    except Exception as e:  # noqa: BLE001
        print(f"  series failed ({e})", file=sys.stderr)
        ser = {}
    for x in cat:
        x.append(ser.get(x[0], 0))                 # [8] = series number (0 = none)
    with open(os.path.join(full_dir, "catalog.json"), "w", encoding="utf-8") as f:
        json.dump({"updated": TODAY.isoformat(), "genres": GENRES, "items": cat}, f, ensure_ascii=False, separators=(",", ":"))
    print(f"wrote {path}: {len(out_rows)} rows; catalog: {len(cat)} titles", file=sys.stderr)


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "docs/browse.json")
