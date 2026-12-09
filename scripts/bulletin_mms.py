#!/usr/bin/env python3
"""
Lit le bulletin de prévision de Météo Maurice (MMS) et écrit meteo-kite/mms.json.

Usage :  python3 meteo-kite/scripts/bulletin_mms.py
Aucune dépendance externe (bibliothèque standard uniquement).

Le site de Météo Maurice n'autorise pas la lecture directe depuis une page web,
d'où ce script lancé chaque matin par la tâche planifiée.
"""
from __future__ import annotations
import html
import json
import re
import sys
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

URL = "https://metservice.intnet.mu/forecast-bulletin-french-mauritius.php"
OUT = Path(__file__).resolve().parent.parent / "mms.json"
MU = timezone(timedelta(hours=4))


def fetch(url: str) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (vent-maurice)"})
    with urllib.request.urlopen(req, timeout=40) as r:
        return r.read().decode("utf-8", errors="ignore")


def to_text(raw: str) -> str:
    raw = re.sub(r"(?is)<script.*?</script>|<style.*?</style>|<!--.*?-->", "", raw)
    raw = re.sub(r"(?i)<br\s*/?>|</p>|</div>|</li>|</h\d>", "\n", raw)
    txt = html.unescape(re.sub(r"<[^>]+>", " ", raw))
    lines = [re.sub(r"[ \t\xa0]+", " ", l).strip() for l in txt.splitlines()]
    return "\n".join(l for l in lines if l)


def between(txt: str, start: str, ends: list[str]) -> str:
    i = txt.find(start)
    if i < 0:
        return ""
    i += len(start)
    j = min([k for k in (txt.find(e, i) for e in ends) if k >= 0] or [len(txt)])
    return txt[i:j].strip()


def times(s: str) -> list[dict]:
    """'12h32 et demain 01h48' -> [{'time':'12h32','demain':False},{'time':'01h48','demain':True}]"""
    out = []
    for m in re.finditer(r"(demain\s+)?(\d{1,2})\s*h\s*(\d{2})", s):
        out.append({"time": f"{int(m.group(2)):02d}h{m.group(3)}", "demain": bool(m.group(1))})
    return out


DIR_FR = {
    "nord-nord-est": "NNE", "est-nord-est": "ENE", "est-sud-est": "ESE", "sud-sud-est": "SSE",
    "sud-sud-ouest": "SSO", "ouest-sud-ouest": "OSO", "ouest-nord-ouest": "ONO", "nord-nord-ouest": "NNO",
    "nord-est": "NE", "sud-est": "SE", "sud-ouest": "SO", "nord-ouest": "NO",
    "nord": "N", "est": "E", "sud": "S", "ouest": "O",
}
DIR_DEG = {"N": 0, "NNE": 22.5, "NE": 45, "ENE": 67.5, "E": 90, "ESE": 112.5, "SE": 135, "SSE": 157.5,
           "S": 180, "SSO": 202.5, "SO": 225, "OSO": 247.5, "O": 270, "ONO": 292.5, "NO": 315, "NNO": 337.5}


def parse_wind(sentence: str) -> dict | None:
    if not sentence:
        return None
    low = sentence.lower()
    d = None
    m = re.search(r"\bdu\s+([a-z\-]+(?:-[a-z]+)*)", low)
    if m:
        d = DIR_FR.get(m.group(1).strip("-"))
    speeds = [int(x) for x in re.findall(r"(\d{1,3})\s*km/?h", low)]
    gusts = [int(x) for x in re.findall(r"rafales[^.]*?(\d{1,3})\s*km/?h", low)]
    base = [s for s in speeds if s not in gusts] or speeds
    kmh = max(base) if base else None
    return {
        "texte": sentence,
        "direction": d,
        "deg": DIR_DEG.get(d) if d else None,
        "kmh": kmh,
        "noeuds": round(kmh / 1.852) if kmh else None,
        "rafales_kmh": max(gusts) if gusts else None,
        "rafales_noeuds": round(max(gusts) / 1.852) if gusts else None,
    }


def sentences(s: str) -> list[str]:
    s = re.sub(r"\s+", " ", s)
    return [x.strip() for x in re.split(r"(?<=[.!])\s+(?=[A-ZÀ-Ý0-9])", s) if x.strip()]


def build_alerts(full: str, situation: list[str], prev: list[str], info: str, banners: list[str]) -> list[dict]:
    low = (full + " " + " ".join(banners)).lower()
    alerts = []

    def add(level, icon, title, text):
        if not any(a["titre"] == title for a in alerts):
            alerts.append({"niveau": level, "icone": icon, "titre": title, "texte": text})

    def find(pattern, pool):
        for x in pool:
            if re.search(pattern, x, re.I):
                return x
        return ""

    pool = situation + prev + banners
    if re.search(r"avertissement cyclonique|cyclone warning", low):
        m = re.search(r"(classe|class)\s*(\d|i{1,3}v?)", low)
        add("rouge", "🌀", "Avertissement cyclonique" + (f" classe {m.group(2).upper()}" if m else ""),
            find(r"cyclon", pool))
    if re.search(r"pluies torrentielles|torrential rain", low):
        add("rouge", "🌊", "Avis de pluies torrentielles", find(r"torrenti", pool))
    if re.search(r"avis de fortes pluies|heavy rain warning", low):
        add("rouge", "🌧️", "Avis de fortes pluies", find(r"fortes pluies|heavy rain", pool))
    elif re.search(r"veille de fortes pluies|heavy rain watch", low):
        add("orange", "🌧️", "Veille de fortes pluies", find(r"veille de fortes pluies|heavy rain watch", pool))
    if re.search(r"avis de fortes houles|heavy swell warning", low):
        add("orange", "🌊", "Avis de fortes houles", find(r"houle", pool))
    if re.search(r"avis de vents? forts?|strong wind", low):
        add("orange", "💨", "Avis de vents forts", find(r"vent", pool))
    for x in prev:
        if re.search(r"d[ée]conseill", x, re.I):
            add("orange", "⛔", "Sorties en mer déconseillées", x)
            break
    m = re.search(r"houles?[^.]*?(\d+(?:[.,]\d+)?)\s*m[eè]tres", low)
    if m and float(m.group(1).replace(",", ".")) >= 3:
        add("orange", "🌊", f"Houle de {m.group(1)} m", find(r"houle", prev))
    if re.search(r"orage", " ".join(prev).lower()):
        add("jaune", "⛈️", "Risque d'orages", find(r"orage", prev))
    if re.search(r"cyclone|tempête tropicale", info.lower()) and not any(a["icone"] == "🌀" for a in alerts):
        nom = re.search(r'["“«]\s*([A-ZÉ\-]+)\s*["”»]', info)
        add("info", "🌀", "Cyclone " + nom.group(1).title() + " sous surveillance" if nom else "Système tropical sous surveillance",
            sentences(info)[0] if info else "")
    order = {"rouge": 0, "orange": 1, "jaune": 2, "info": 3}
    return sorted(alerts, key=lambda a: order[a["niveau"]])


def sky(prev_text: str, alerts: list[dict], wind: dict | None) -> dict:
    t = prev_text.lower()
    if "orage" in t:
        e, label = "⛈️", "Orageux"
    elif re.search(r"fortes? (pluies|averses)|pluies? (abondantes|soutenues)", t):
        e, label = "🌧️", "Pluvieux"
    elif "averse" in t or "pluie" in t:
        e, label = "🌦️", "Averses"
    elif re.search(r"couvert(?! en g)|nuageux en g[ée]n[ée]ral|tr[eè]s nuageux", t) and "mi-couvert" not in t:
        e, label = "☁️", "Nuageux"
    elif "mi-couvert" in t or "nuageux" in t or "passages nuageux" in t:
        e, label = "⛅", "Mi-couvert"
    else:
        e, label = "☀️", "Ensoleillé"
    venteux = bool(wind and wind.get("kmh") and wind["kmh"] >= 30)
    return {"emoji": e + (" 💨" if venteux else ""), "label": label + (" et venteux" if venteux else "")}


def parse(raw: str) -> dict:
    txt = to_text(raw)
    body_start = txt.find("Communiqué de la météo pour Maurice")
    if body_start < 0:
        raise ValueError("Bulletin introuvable : la page de Météo Maurice a peut-être changé.")

    # Bandeaux d'alerte affichés en haut de la page (en anglais sur le site MMS)
    head = txt[:body_start]
    banners = [l for l in head.splitlines()
               if re.search(r"(bulletin|warning|watch)\b.*(issued|valid|in force)", l, re.I)]

    body = txt[body_start:]
    # on coupe après la ligne de pression : la suite n'est que le menu du site
    end = re.search(r"pression atmosphérique[^\n]*\n?[^\n]*hectopascals", body)
    if end:
        body = body[:end.end()]
    first = body.splitlines()[0]
    m = re.search(r"émis à (\d{1,2}h\d{2}) (\w+ \d{1,2} \w+ \d{4})", first)
    emis = {"heure": m.group(1) if m else None, "date": m.group(2) if m else None, "texte": first}

    sit_raw = between(body, "Situation générale:", ["Prévisions pour"])
    situation = [re.sub(r"^\d+\.\s*", "", s) for s in re.split(r"\n(?=\d+\.)", sit_raw) if s.strip()]
    situation = [re.sub(r"\s+", " ", s).strip() for s in situation]

    prev_raw = between(body, "Prévisions pour les prochaines 24 heures:",
                       ["Information supplémentaire", "Marées hautes", "Marées basses"])
    prev = sentences(prev_raw)
    info = re.sub(r"\s+", " ", between(body, "Information supplémentaire:", ["Marées hautes", "Marées basses"]))

    wind_sentence = next((s for s in prev if re.match(r"(?i)vents?\b", s)), "")
    mer = [s for s in prev if re.match(r"(?i)(mer|houle|les sorties|l'état de la mer)", s)]

    wind = parse_wind(wind_sentence)
    alerts = build_alerts(body, situation, prev, info, banners)
    sky_ = sky(prev_raw, alerts, wind)

    def one(label):
        return times(between(body, label, ["Marées", "Lever", "Coucher", "La pression"]))

    pression = re.search(r"pression atmosphérique[^:]*:\s*(\d{3,4})", body)
    return {
        "source": URL,
        "recupere_le": datetime.now(MU).isoformat(timespec="minutes"),
        "emis": emis,
        "bandeaux": banners,
        "alertes": alerts,
        "ciel": sky_,
        "situation": situation,
        "previsions": prev,
        "vent": wind,
        "mer": mer,
        "info": info,
        "marees": {
            "hautes": one("Marées hautes"),
            "basses": one("Marées basses"),
            "lieu": "Port-Louis (référence Météo Maurice)",
        },
        "soleil": {
            "lever": (times(between(body, "Lever du soleil", ["Coucher"])) or [{}])[0].get("time"),
            "coucher": (times(between(body, "Coucher du soleil", ["La pression", "Marées"])) or [{}])[0].get("time"),
        },
        "pression_hpa": int(pression.group(1)) if pression else None,
    }


MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août",
        "septembre", "octobre", "novembre", "décembre"]


def bulletin_date(data: dict):
    m = re.search(r"(\d{1,2}) (\w+) (\d{4})", data["emis"].get("date") or "")
    if not m or m.group(2) not in MOIS:
        return None
    return datetime(int(m.group(3)), MOIS.index(m.group(2)) + 1, int(m.group(1))).date()


def fetch_latest(tries: int = 5) -> dict:
    """Le site MMS renvoie parfois une ancienne version en cache : on réessaie
    et on garde le bulletin le plus récent."""
    import time
    today = datetime.now(MU).date()
    best, best_d, last_err = None, None, None
    for i in range(tries):
        try:
            d = parse(fetch(URL + f"?t={int(time.time())}"))
            bd = bulletin_date(d)
            if best is None or (bd and (best_d is None or bd > best_d)):
                best, best_d = d, bd
            if bd == today:
                break
        except Exception as e:
            last_err = e
        time.sleep(4)
    if best is None:
        raise last_err or ValueError("aucune réponse")
    best["a_jour"] = best_d == today
    return best


# ---------------------------------------------------------------------------
# Version anglaise du bulletin (même structure, pour le mode English du site)
# ---------------------------------------------------------------------------
URL_EN = "https://metservice.intnet.mu/forecast-bulletin-english-mauritius.php"
DIR_EN = {
    "north-northeast": "NNE", "east-northeast": "ENE", "east-southeast": "ESE", "south-southeast": "SSE",
    "south-southwest": "SSW", "west-southwest": "WSW", "west-northwest": "WNW", "north-northwest": "NNW",
    "northeast": "NE", "southeast": "SE", "southwest": "SW", "northwest": "NW",
    "north": "N", "east": "E", "south": "S", "west": "W",
}
MONTHS_EN = ["january", "february", "march", "april", "may", "june", "july", "august",
             "september", "october", "november", "december"]


def alerts_en(situation, prev, info, banners):
    low = " ".join(situation + prev + banners).lower()
    out = []

    def add(level, icon, title, text):
        if not any(a["titre"] == title for a in out):
            out.append({"niveau": level, "icone": icon, "titre": title, "texte": text})

    def find(pattern, pool):
        return next((x for x in pool if re.search(pattern, x, re.I)), "")

    pool = situation + prev + banners
    if re.search(r"cyclone warning", low):
        m = re.search(r"class\s*(\d|i{1,3}v?)", low)
        add("rouge", "🌀", "Cyclone warning" + (f" class {m.group(1).upper()}" if m else ""), find(r"cyclone", pool))
    if "torrential rain" in low:
        add("rouge", "🌊", "Torrential rain warning", find(r"torrential", pool))
    if "heavy rain warning" in low:
        add("rouge", "🌧️", "Heavy rain warning", find(r"heavy rain", pool))
    elif "heavy rain watch" in low:
        add("orange", "🌧️", "Heavy rain watch", find(r"heavy rain watch", pool))
    if "heavy swell warning" in low:
        add("orange", "🌊", "Heavy swell warning", find(r"swell", pool))
    if "strong wind" in low:
        add("orange", "💨", "Strong wind warning", find(r"wind", pool))
    hit = find(r"not advised|not recommended", prev)
    if hit:
        add("orange", "⛔", "Sea ventures not advised", hit)
    m = re.search(r"swells?[^.]*?(\d+(?:\.\d+)?)\s*met(?:re|er)s", low)
    if m and float(m.group(1)) >= 3:
        add("orange", "🌊", f"{m.group(1)} m swell", find(r"swell", prev))
    if "thunder" in " ".join(prev).lower():
        add("jaune", "⛈️", "Thunderstorm risk", find(r"thunder", prev))
    if re.search(r"cyclone|tropical storm", info.lower()) and not any(a["icone"] == "🌀" for a in out):
        nom = re.search(r'["“]\s*([A-Z\-]+)\s*["”]', info)
        add("info", "🌀", f"Cyclone {nom.group(1).title()} being monitored" if nom else "Tropical system being monitored",
            sentences(info)[0] if info else "")
    order = {"rouge": 0, "orange": 1, "jaune": 2, "info": 3}
    return sorted(out, key=lambda a: order[a["niveau"]])


def sky_en(t, kmh):
    t = t.lower()
    if "thunder" in t: e, l = "⛈️", "Stormy"
    elif re.search(r"heavy (rain|showers)", t): e, l = "🌧️", "Rainy"
    elif "shower" in t or "rain" in t: e, l = "🌦️", "Showers"
    elif re.search(r"\bcloudy\b|overcast", t) and "partly cloudy" not in t: e, l = "☁️", "Cloudy"
    elif "partly cloudy" in t or "cloud" in t: e, l = "⛅", "Partly cloudy"
    else: e, l = "☀️", "Sunny"
    windy = bool(kmh and kmh >= 30)
    return {"emoji": e + (" 💨" if windy else ""), "label": l + (" and windy" if windy else "")}


def parse_en(raw: str) -> dict:
    txt = to_text(raw)
    start = txt.find("Weather news for Mauritius")
    if start < 0:
        raise ValueError("English bulletin not found")
    banners = [l for l in txt[:start].splitlines()
               if re.search(r"(bulletin|warning|watch)\b.*(issued|valid|in force)", l, re.I)]
    body = txt[start:]
    end = re.search(r"Atmospheric pressure[^\n]*\n?[^\n]*hectopascals", body)
    if end:
        body = body[:end.end()]
    first = body.splitlines()[0]
    m = re.search(r"issued at (\d{1,2}h\d{2}) on (\w+ \d{1,2} \w+ \d{4})", first)
    sit_raw = between(body, "General situation:", ["Forecast for"])
    situation = [re.sub(r"\s+", " ", re.sub(r"^\d+\.\s*", "", x)).strip()
                 for x in re.split(r"\n(?=\d+\.)", sit_raw) if x.strip()]
    prev_raw = between(body, "Forecast for the next 24 hours:", ["Supplementary information", "High tides", "Low tides"])
    prev = sentences(prev_raw)
    info = re.sub(r"\s+", " ", between(body, "Supplementary information:", ["High tides", "Low tides"]))
    wind_s = next((x for x in prev if re.match(r"(?i)winds?\b", x)), "")
    low = wind_s.lower()
    d = next((v for k, v in DIR_EN.items() if re.search(r"from the " + k + r"\b", low)), None)
    sp = [int(x) for x in re.findall(r"(\d{1,3})\s*km/?h", low)]
    kmh = max(sp) if sp else None
    return {
        "emis": {"heure": m.group(1) if m else None, "date": m.group(2) if m else None, "texte": first},
        "bandeaux": banners,
        "alertes": alerts_en(situation, prev, info, banners),
        "ciel": sky_en(prev_raw, kmh),
        "situation": situation,
        "previsions": prev,
        "vent": {"texte": wind_s, "direction": d, "kmh": kmh, "noeuds": round(kmh / 1.852) if kmh else None},
        "mer": [x for x in prev if re.match(r"(?i)(sea|swell|ventures|the sea state)", x)],
        "info": info,
    }


def fetch_latest_en(tries: int = 4):
    import time
    today = datetime.now(MU).date()
    best, best_d = None, None
    for _ in range(tries):
        try:
            d = parse_en(fetch(URL_EN + f"?t={int(time.time())}"))
            mm = re.search(r"(\d{1,2}) (\w+) (\d{4})", d["emis"].get("date") or "")
            bd = datetime(int(mm.group(3)), MONTHS_EN.index(mm.group(2).lower()) + 1, int(mm.group(1))).date() if mm else None
            if best is None or (bd and (best_d is None or bd > best_d)):
                best, best_d = d, bd
            if bd == today:
                break
        except Exception:
            pass
        time.sleep(4)
    if best:
        best["a_jour"] = best_d == today
    return best


def main():
    try:
        data = fetch_latest()
        data["en"] = fetch_latest_en()  # None si la page anglaise est indisponible
    except Exception as e:  # on garde l'ancien fichier, avec un drapeau d'erreur
        old = json.loads(OUT.read_text()) if OUT.exists() else {}
        old["erreur"] = f"{datetime.now(MU):%d/%m %Hh%M} : {e}"
        OUT.write_text(json.dumps(old, ensure_ascii=False, indent=2))
        print("ÉCHEC :", e, file=sys.stderr)
        sys.exit(1)
    OUT.write_text(json.dumps(data, ensure_ascii=False, indent=2))
    print(f"OK — bulletin {data['emis']['heure']} {data['emis']['date']} · "
          f"{len(data['alertes'])} alerte(s) · {data['ciel']['emoji']} {data['ciel']['label']}")
    for a in data["alertes"]:
        print(f"  [{a['niveau']}] {a['icone']} {a['titre']}")


if __name__ == "__main__":
    main()
