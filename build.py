#!/usr/bin/env python3
"""Builds the hot tub pages from src/tubs.json.

Outputs (never hand-edit these, edit src/tubs.json or this file and rebuild):
  hot-tubs/index.html                      the three series
  hot-tubs/<series>/index.html             immersive series overview
  hot-tubs/<series>/<model>/index.html     model details
"""
import html
import json, re
import os

ROOT = os.path.dirname(os.path.abspath(__file__))
DATA = json.load(open(os.path.join(ROOT, "src", "tubs.json")))
SERIES = DATA["series"]
MODELS = DATA["models"]
SWIM = DATA["swimspa_models"]
# Swim spa pages and their dropdown only go live once every photo is in assets/img/models/.
SWIM_READY = all(os.path.exists(os.path.join(ROOT, "assets/img/models", p + ".webp")) for k in DATA["swimspas"]["models"] for p in DATA["swimspa_models"][k]["photos"])
IMG = "/assets/img/models/"

e = html.escape
CUR = ' aria-current="page"'


def head(title, desc, extra=""):
    return f"""<!doctype html>
<html lang="en-CA">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{e(title)}</title>
<meta name="description" content="{e(desc)}">
<meta name="theme-color" content="#000000">
<link rel="icon" href="/assets/img/icon-512.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/assets/css/site.css">
{extra}</head>
<body class="tubs">
{header()}"""


def header():
    """Site header with Apple-style dropdowns for hot tubs and swim spas, plus a phone menu."""
    tub_cols = ""
    for se in SERIES:
        items = "".join(
            f'<li><a href="/hot-tubs/{se["slug"]}/{k}/">{e(MODELS[k]["name"])}<span>{MODELS[k]["people"]} seats &middot; {MODELS[k]["jets"]} jets</span></a></li>'
            for k in se["models"]
        )
        tub_cols += f"""<div class="mega-col">
          <a class="mega-head" href="/hot-tubs/{se['slug']}/">{e(se['name'])}</a>
          <p class="mega-sub">{e(se['range'])} &middot; {e(se['stats'][1][0])} seats</p>
          <ul>{items}</ul>
        </div>"""
    sw = DATA["swimspas"]
    river = [k for k in sw["models"] if SWIM[k]["system"] == "River jets"]
    turb = [k for k in sw["models"] if SWIM[k]["system"] != "River jets"]

    def swim_items(keys):
        return "".join(
            f'<li><a href="/swim-spas/{k}/">{e(SWIM[k]["name"])}<span>{SWIM[k]["length"]} &middot; {SWIM[k]["people"]} people</span></a></li>'
            for k in keys
        )

    swim_cols = f"""<div class="mega-col">
          <a class="mega-head" href="/swim-spas/">River jets</a>
          <p class="mega-sub">A smooth, adjustable current</p>
          <ul>{swim_items(river)}</ul>
        </div>
        <div class="mega-col">
          <a class="mega-head" href="/swim-spas/">9-speed turbine</a>
          <p class="mega-sub">A wider, deeper current for training</p>
          <ul>{swim_items(turb)}</ul>
        </div>"""

    def promo(img, title, text, href):
        return f"""<a class="mega-promo" href="{href}"><img src="{IMG}{img}.webp" alt="" loading="lazy"><span class="mega-promo-t">{e(title)}</span><span class="mega-promo-d">{e(text)}</span></a>"""

    m_tubs = "".join(
        f'<li><a href="/hot-tubs/{se["slug"]}/">{e(se["name"])} <span>{e(se["range"])}</span></a></li>' for se in SERIES
    )
    m_swim = "".join(f'<li><a href="/swim-spas/{k}/">{e(SWIM[k]["name"])}</a></li>' for k in sw["models"])

    swim_mega = f"""  <div class="mega" id="mega-swim" hidden>
    <div class="mega-in">
      {swim_cols}
      <div class="mega-col mega-side">
        {promo("solara-quarter", "All swim spas", "Six swim spas, 14 to 19 ft. Swim, train and soak.", "/swim-spas/")}
        <a class="mega-zen" href="/find-your-zen/">Not sure? Find my hot tub</a>
      </div>
    </div>
  </div>
""" if SWIM_READY else ""
    return f"""<header class="nav" id="top">
  <div class="nav-in">
    <a class="nav-logo" href="/" aria-label="AquaZen home"><img src="/assets/img/logo-word.png" alt="AquaZen" width="112" height="32"></a>
    <nav class="nav-links" aria-label="Main">
      <button class="nav-drop" type="button" aria-expanded="false" aria-controls="mega-tubs">Hot tubs</button>
      {'<button class="nav-drop" type="button" aria-expanded="false" aria-controls="mega-swim">Swim spas</button>' if SWIM_READY else '<a href="/#water">Swim spas</a>'}
      <a href="/how-we-deliver-zen/">How we deliver Zen</a>
      <a href="/about-us/">About us</a>
      <a class="nav-signin" href="/login/">Sign in</a>
    </nav>
    <a class="pill pill-sm" href="/find-your-zen/">Find my hot tub</a>
    <button class="nav-burger" type="button" aria-expanded="false" aria-controls="mmenu" aria-label="Open menu"><span></span><span></span></button>
  </div>
  <div class="mega" id="mega-tubs" hidden>
    <div class="mega-in">
      {tub_cols}
      <div class="mega-col mega-side">
        {promo("cove-quarter", "All hot tubs", "Thirteen tubs, three series. Compare them all.", "/hot-tubs/")}
        <a class="mega-zen" href="/find-your-zen/">Not sure? Find my hot tub</a>
      </div>
    </div>
  </div>
{swim_mega}  <div class="mmenu" id="mmenu" hidden>
    <details><summary>Hot tubs</summary><ul>{m_tubs}<li><a href="/hot-tubs/">All hot tubs</a></li></ul></details>
    {f'<details><summary>Swim spas</summary><ul>{m_swim}<li><a href="/swim-spas/">All swim spas</a></li></ul></details>' if SWIM_READY else '<a href="/#water">Swim spas</a>'}
    <a href="/how-we-deliver-zen/">How we deliver Zen</a>
    <a href="/about-us/">About us</a>
    <a href="/login/">Sign in <span class="mmenu-sub">Customers and staff</span></a>
    <a class="pill" href="/find-your-zen/">Find my hot tub</a>
    <a class="mmenu-call" href="tel:+12363044424">Call or text 236-304-4424</a>
  </div>
</header>
"""


def inject_home_header():
    """Put the same header on the hand-written home page, between markers."""
    for path in ["index.html"]:
        full = os.path.join(ROOT, path)
        txt = open(full).read()
        start, end = "<!-- HEADER -->", "<!-- /HEADER -->"
        if start not in txt:
            a = txt.index('<header class="nav"')
            b = txt.index("</header>", a) + len("</header>")
            txt = txt[:a] + start + "\n" + end + txt[b:]
        a = txt.index(start) + len(start)
        b = txt.index(end)
        txt = txt[:a] + "\n" + header() + txt[b:]
        if "/assets/js/menu.js" not in txt:
            txt = txt.replace("</body>", '<script src="/assets/js/menu.js"></script>\n</body>')
        open(full, "w").write(txt)


def built(kind):
    """The three things that set AquaSolus apart, written for the Lower Mainland."""
    if kind == "tub":
        water = ("Water this clean takes more than ozone.", "A typical hot tub takes about 45 minutes to move all its water through the filter and ozone. With four to five times more water flowing through the jets, an AquaSolus does it in under 10. Then the double ozonator: ozone held under water in a mixing chamber for at least 45 seconds, then a UV stage. Cleaner water, fewer chemicals.")
        build = ("Build quality, second to none.", "A 304 stainless steel frame that won't rot or rust, on a structured ABS base pan that seals and protects the bottom of the tub. Built for the longest life you can get.")
    else:
        water = ("Clean water, simply.", "Ozone water care comes standard, and soft Lower Mainland water keeps the routine short. We show you exactly how before delivery.")
        build = ("Built to carry the weight.", "A 304 stainless steel frame that won't rot or rust, made to hold thousands of litres for years.")
    massage = ("A massage that pulls the tension out.", "It's not the number of jets, it's how the water reaches you. Most hot tubs use skinny plumbing, like a thumb over a garden hose, and the sharp spray can feel itchy. AquaSolus uses wide plumbing that delivers four to five times more water to every jet, so a big, warm volume of water works over more of your back and draws the tension out.")
    eff = ("Easy on the planet. And your hydro bill.", "Full AQ10 insulation keeps the heat the pumps make inside and puts it back into the water, instead of losing it to the air. Less wasted heat, less electricity.")
    items = (massage, water, eff, build) if kind == "tub" else (water, eff, build)
    tiles = "".join(f'<div class="tile"><h3>{e(t)}</h3><p>{e(d)}</p></div>' for t, d in items)
    return f"""
<section class="equip equip-sm">
  <div class="wrap center"><h2 class="h2">Why it's different.</h2></div>
  <div class="wrap tiles {'tiles-3 tiles-4' if kind == 'tub' else 'tiles-3'}">{tiles}</div>
  {'<div class="wrap center equip-more"><a class="pill" href="/how-we-deliver-zen/">See how we deliver Zen</a></div>' if kind == 'tub' else ''}
</section>
"""


def comes_with(kind):
    """What every AquaSolus includes, from the AquaSolus 2026 brochure (NA)."""
    if kind == "tub":
        items = [
            ("Six-colour LED lighting", "Lights above and below the waterline, with six shades from Halo to Ember: cool and clear for a morning soak, warm for the evening.", "bro-night"),
            ("Four kinds of massage", "Targeting jets you dial for your back, a tri-impeller that kneads, a multi-arm star that spreads water across your shoulders and a twin vortex for calves and feet.", "bro-jets-hand"),
            ("Two filters, easy to rinse", "Two 50 sq ft cartridges work side by side. Rinse them with a garden hose. No special tools.", "bro-filter"),
            ("An insulated cover", "A thick, insulated cover comes with every tub to hold the heat in and keep leaves out. It works with our cover lifter.", "bro-garden-top"),
            ("AQ10 full insulation", "Insulation wraps the cabinet walls and the base, so the pumps, heater and every line sit inside the insulated envelope. Heat the pumps make stays in and goes back into the water.", "bro-aq10"),
            ("Heat pump ready", "Ports are already in place to add an air-source heat pump later, for an even lower hydro bill. AquaSolus recommends Aquark, and we can quote one with your tub.", "bro-heatpump"),
            ("A cabinet that stays beautiful", "Luna Grey composite that won't rot, with matching steps. Inside, a composite outer frame and a 304 stainless steel inner frame carry the weight.", "bro-steps"),
            ("Two shell finishes", "Aristech acrylic in Sterling Silver (light and architectural) or Odyssey (deep graphite). Both are tough and easy to wipe clean.", "bro-relax"),
            ("Designed in England", "AquaSolus is a Superior Wellness brand, designed and engineered in England and sold through specialist dealers like us."),
        ]
        title = "Every AquaSolus hot tub comes with"
    else:
        items = [
            ("Award winning", "The AquaSolus Swim Spa Series is a WhatSpa? Best Buy award winner.", "bro-swim-3"),
            ("Three ways to set it up", "Professional: a 9-speed turbine for a smooth, deep current, from an easy recovery swim up to a 0:56 per 100 m pace. Standard: three river jets for a broad current. Dual Zone: a swim lane and a separate hot tub, each at its own temperature.", "swim-setups"),
            ("Six-colour LED lighting", "Lights above and below the waterline, with six shades from Halo to Ember.", "swim-led"),
            ("Bluetooth sound with a subwoofer", "Stereo speakers and a subwoofer come standard. Drift and Solara add two transducer speakers you feel through the water.", "feat-speaker"),
            ("Two shell finishes", "Aristech acrylic in Sterling Silver or Odyssey, in a Luna Grey composite cabinet with a 304 stainless steel frame inside."),
            ("Designed in England", "AquaSolus is a Superior Wellness brand, designed and engineered in England."),
        ]
        title = "Every AquaSolus swim spa comes with"
    cells = "".join(
        f'<div class="incl-item">' + (f'<img src="{IMG}{x[2]}.webp" alt="" loading="lazy">' if len(x) > 2 else '') + f'<h3>{e(x[0])}</h3><p>{e(x[1])}</p></div>'
        for x in items
    )
    return f"""
<section class="incl">
  <div class="wrap"><h2 class="h2">{title}</h2><div class="incl-grid">{cells}</div></div>
</section>
"""


SOLUS = [
    ("10 years", "Shell and frame structure", "Against water loss from a defect in materials or workmanship."),
    ("7 years", "Shell surface", "Against blistering, cracking and delamination of the acrylic."),
    ("2 years", "Pumps", "Both the jet pumps and the circulation pump."),
    ("2 years", "Plumbing", "Fittings, pipes, drains, joints, bonded parts and jet housings."),
    ("2 years", "Control box and display", "Fuses, bulbs and gaskets are not included."),
    ("2 years", "Ozone, audio and lights", "The ozone generator, factory audio (Bluetooth included) and factory LED lights."),
    ("2 years", "Cover, plastics and jets", "The cover, filter housings, pillows, diverters, waterfalls, cup holders, steps and jets."),
    ("2 years", "Cabinet", "Against cracking and peeling. Natural fading and weathering are not covered."),
]


def solus():
    rows = "".join(f'<div class="solus-row"><span class="solus-y">{e(y)}</span><span class="solus-w"><strong>{e(w)}</strong> {e(d)}</span></div>' for y, w, d in SOLUS)
    return f"""
<section class="solus">
  <div class="wrap narrow">
    <h2 class="h2">The Solus Guarantee</h2>
    <p class="lede">Every AquaSolus comes with the same protection, whichever model you choose. And because we're local, you call us, not a call centre.</p>
    <div class="solus-list">{rows}</div>
    <p class="solus-note">If anything arrives damaged, tell us within 30 days with photos so we can claim it for you right away. Damage from misuse or water that hasn't been looked after isn't covered, which is why we show you how before delivery. Full terms apply.</p>
  </div>
</section>
"""


def subnav(crumbs, links=None):
    """Apple-style secondary bar: where you are, plus sibling links."""
    c = ' <span aria-hidden="true">/</span> '.join(
        f'<a href="{u}">{e(t)}</a>' if u else f"<strong>{e(t)}</strong>" for t, u in crumbs
    )
    l = ""
    if links:
        l = '<nav class="subnav-links" aria-label="In this series">' + "".join(
            f'<a href="{u}"{CUR if cur else ""}>{e(t)}</a>' for t, u, cur in links
        ) + "</nav>"
    return f'<div class="subnav"><div class="subnav-in"><p class="crumbs">{c}</p>{l}</div></div>\n'


FOOT = """
<section class="find find-sm" aria-labelledby="fz-title">
  <div class="wrap center">
    <img class="find-mark" src="/assets/img/logo-mark.png" alt="" width="217" height="91">
    <h2 id="fz-title" class="display sunset">Find your Zen.</h2>
    <p class="lede">Not sure which one is right? Five quick questions and you&rsquo;ll see the two hot tubs that fit you best, with why. Then build yours, with your colour and your price. No pressure, no rush.</p>
    <div class="hero-ctas"><a class="pill" href="{fz}">Find my hot tub</a><a class="link" href="tel:+12363044424">Or call 236-304-4424</a></div>
  </div>
</section>
</main>
<footer class="foot">
  <div class="wrap foot-in">
    <img src="/assets/img/logo-full.png" alt="AquaZen" width="167" height="101" loading="lazy">
    <p class="foot-tag">Your Zen is calling.</p>
    <p>Aqua Zen Wellness Consulting, operating as AquaZen. Burnaby, BC.</p>
    <p><a class="plain" href="tel:+12363044424">236-304-4424</a> &nbsp; <a class="plain" href="mailto:shaun@aquazen.ca">shaun@aquazen.ca</a></p>
    <p>Hot tub photos and specifications courtesy of AquaSolus. Confirm details with us before ordering. &copy; 2026 AquaZen.</p>
    <p><a class="plain" href="/about-us/">About us</a> &nbsp; <a class="plain" href="/questions/">Hot tub questions</a> &nbsp; <a class="plain" href="/privacy/">Privacy</a> &nbsp; <a class="plain" href="/terms/">Terms</a> &nbsp; <a class="plain" href="/login/">Customer &amp; staff sign-in</a></p>
  </div>
</footer>
<script src="/assets/js/menu.js"></script>
<script src="/assets/js/prices.js"></script>
<script src="/assets/js/tubs.js"></script>
</body>
</html>
"""


def ov(k, m):
    return m.get("overhead", k + "-overhead")


def qt(k, m):
    return m.get("quarter", k + "-quarter")


def seats_line(m):
    """Seats aren't head count (Shaun): every seat is its own massage. The total counts the loungers."""
    if m.get("loungers"):
        return f'{m["seats"]} upright + {m["loungers"]} lounger{"s" if m["loungers"] != 1 else ""}'
    return "all upright"


def pkey(kind, name):
    """Key the website price script matches against public_prices(): product type and slugified model name."""
    t = "hot_tub" if kind == "tub" else "swim_spa"
    return t + ":" + re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")


def write(path, text):
    full = os.path.join(ROOT, path)
    os.makedirs(os.path.dirname(full), exist_ok=True)
    with open(full, "w") as f:
        f.write(text)


def series_by_slug(slug):
    return next(s for s in SERIES if s["slug"] == slug)


# ---------- Hub: /hot-tubs/ ----------
def build_hub():
    cards = ""
    for s in SERIES:
        cards += f"""
    <a class="hub-card" href="/hot-tubs/{s['slug']}/">
      <img src="{IMG}{s['hero']}.webp" alt="" loading="lazy">
      <span class="hub-copy">
        <span class="hub-range">{e(s['range'])}</span>
        <span class="hub-name">{e(s['name'])}</span>
        <span class="hub-head">{e(s['headline'])}</span>
        <span class="hub-meta">{e(s['stats'][1][0])} seats &middot; {e(s['stats'][2][0])} jets</span>
        <span class="hub-go">Explore {e(s['name'])}</span>
      </span>
    </a>"""
    page = head("Hot tubs | AquaZen", "AquaSolus hot tubs in Burnaby: Series One, Two and Three, with 3 to 7 seats.")
    page += subnav([("Hot tubs", None)])
    page += f"""<main>
<section class="tub-intro">
  <div class="wrap center">
    <h1 class="display">Which hot tub is your Zen?</h1>
    <p class="lede">Thirteen AquaSolus hot tubs in three series. Start with how you want to live, then pick the one that fits.</p>
    <div class="hero-ctas"><a class="link" href="/your-hot-tub/?m=eden,serenity">Compare two hot tubs side by side</a></div>
  </div>
</section>
<section class="hub">
  <div class="wrap hub-grid">{cards}
  </div>
  <p class="wrap hub-note">Looking for the Vacation Series for a cabin or rental? <a class="link" href="/find-your-zen/">Ask us about it</a>.</p>
</section>
"""
    page += FOOT.format(fz="/find-your-zen/")
    write("hot-tubs/index.html", page)


# ---------- Series: /hot-tubs/<series>/ ----------
def build_series(s, models=MODELS, base=None, crumbs=None, kind="tub"):
    base = base or "/hot-tubs/" + s["slug"] + "/"
    crumbs = [("Hot tubs", "/hot-tubs/")] if crumbs is None else crumbs
    noun = "hot tub" if kind == "tub" else "swim spa"
    ms = [(k, models[k]) for k in s["models"]]
    links = [(m["name"], f"{base}{k}/", False) for k, m in ms]
    page = head(f"{s['name']}{' hot tubs' if kind == 'tub' else ''} | AquaZen", f"{s['name']} ({s['range']}): {s['lede']}")
    page += subnav(crumbs + [(s["name"], None)], links)

    stats = "".join(f'<div class="stat"><span class="stat-n">{e(n)}</span><span class="stat-l">{e(l)}</span></div>' for n, l in s["stats"])

    feats = "".join(
        f"""<article class="card"><img src="{IMG}{img}.webp" alt="" loading="lazy"><div class="card-copy"><h3>{e(t)}</h3><p>{e(d)}</p></div></article>"""
        for img, t, d in s["features"]
    )

    picks = "".join(
        f"""<a class="pick" href="{base}{k}/">
      <img src="{IMG}{ov(k, m) if kind == 'tub' else qt(k, m)}.webp" alt="The {e(m['name'])} {noun} from above, showing its seats" loading="lazy">
      <span class="pick-name">{e(m['name'])}</span>
      <span class="pick-tag">{e(m['tag'])}</span>
      <span class="pick-facts">{m['people']} {'seats' if kind == 'tub' else 'people'} &middot; {m['jets']} jets &middot; {e(seats_line(m))}</span>
      <span class="zen-price zp-card" data-price="{pkey(kind, m['name'])}" hidden></span>
      <span class="pick-go">See the {e(m['name'])}</span>
    </a>"""
        for k, m in ms
    )

    rows = "".join(
        f"""<tr><th scope="row"><a href="{base}{k}/">{e(m['name'])}</a></th><td>{m['people']}</td><td>{m['seats']} / {m['loungers']}</td><td>{e(m['in'])}</td><td>{m['gal']} US gal</td><td>{m['jets']}</td><td>{e(m['power'])}</td></tr>"""
        for k, m in ms
    )

    page += f"""<main>
<section class="s-hero" data-zoom>
  <div class="s-hero-copy">
    <p class="s-range">{e(s['range'])}</p>
    <h1 class="s-name">{e(s['name'])}</h1>
    <p class="s-head sunset">{e(s['headline'])}</p>
  </div>
  <figure class="s-hero-img"><img src="{IMG}{s['hero']}.webp" alt="" fetchpriority="high"></figure>
</section>

<section class="s-lede">
  <div class="wrap center">
    <p class="lede lede-big">{e(s['lede'])}</p>
    {f'<p class="stock-note">{e(STOCK_NOTE[s["slug"]])}</p>' if s.get("slug") in STOCK_NOTE else ""}
    <div class="stats">{stats}</div>
  </div>
</section>

<section class="picks-sec" id="models">
  <div class="wrap center"><h2 class="h2">Choose your {e(s['name'])}.</h2><p class="picks-lede">Tap any {noun} for the full details, photos and specs.</p></div>
  <div class="wrap picks picks-{len(ms)}">{picks}</div>
  <div class="wrap center picks-help"><p>Not sure which one fits? Answer a few quick questions and we&rsquo;ll help you find the perfect model.</p><a class="pill pill-dark" href="/find-your-zen/{'' if s['models'][0] in MODELS else '?want=swim_spa'}">Find my {noun}</a>{f'<a class="link" href="/your-hot-tub/?m={",".join(s["models"][:2])}">Or compare two side by side</a>' if s['models'][0] in MODELS else ''}</div>
</section>

<section class="highlights">
  <div class="wrap"><h2 class="h2">Every {e(s['name'])} comes with</h2></div>
  <div class="rail" data-rail tabindex="0" aria-label="Features, scroll sideways">{feats}</div>
  <div class="rail-nav wrap">
    <button class="rail-btn" data-rail-prev aria-label="Previous feature"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
    <button class="rail-btn" data-rail-next aria-label="Next feature"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
  </div>
</section>

{built(kind)}
{comes_with(kind)}

<section class="compare">
  <div class="wrap">
    <h2 class="h2">Compare {e(s['name'])}</h2>
    <div class="table-wrap"><table>
      <thead><tr><th scope="col">Model</th><th scope="col">Seats</th><th scope="col">Upright / loungers</th><th scope="col">Size</th><th scope="col">Water</th><th scope="col">Jets</th><th scope="col">Power</th></tr></thead>
      <tbody>{rows}</tbody>
    </table></div>
  </div>
</section>

<section class="honest">
  <div class="wrap narrow">
    <h2 class="h2">Shaun's honest take</h2>
    <p>{e(s['honest'])}</p>
  </div>
</section>
{solus()}
"""
    page += FOOT.format(fz="/find-your-zen/")
    write(base.strip("/") + "/index.html", page)


# ---------- Model: /hot-tubs/<series>/<model>/ ----------
def choose_sec(m, noun):
    """Why people choose this one: seats are different massages, not head count (Shaun, Dec 2026)."""
    c = m.get("choose")
    if not c:
        return ""
    pts = "".join(f"<li>{e(x)}</li>" for x in c["points"])
    return f"""<section class="choose" aria-labelledby="ch-title">
  <div class="wrap narrow">
    <p class="hz-cover-eye">Why people choose the {e(m['name'])}</p>
    <h2 id="ch-title" class="h2 choose-lead">{e(c['lead'])}</h2>
    <ul class="choose-pts">{pts}</ul>
  </div>
</section>
"""


def build_model(k, m, s=None, models=MODELS, base=None, crumbs=None, kind="tub"):
    s = s or series_by_slug(m["series"])
    base = base or "/hot-tubs/" + s["slug"] + "/"
    crumbs = [("Hot tubs", "/hot-tubs/")] if crumbs is None else crumbs
    noun = "hot tub" if kind == "tub" else "swim spa"
    swimrow = f'<div><dt>Swim system</dt><dd>{e(m["system"])}</dd><dd class="spec-sub">{e(m["length"])} long</dd></div>' if m.get("system") else ""
    sibs = [(models[x]["name"], f"{base}{x}/", x == k) for x in s["models"]]
    page = head(f"{m['name']} {noun} | AquaZen", f"The AquaSolus {m['name']} {noun}: {m['tag']} {m['people']} {'seats' if kind == 'tub' else 'people'}, {m['jets']} jets. See it at AquaZen in Burnaby.")
    page += subnav(crumbs + [(s["name"], base), (m["name"], None)], sibs)

    photos = m["photos"][:10]
    def gal_items(ph, shell):
        return "".join(
            f'<button class="gal-item" type="button" data-full="{IMG}{p}.webp" aria-label="Enlarge photo {i + 1} of the {e(m["name"])}{shell}"><img src="{IMG}{p}.webp" alt="" loading="lazy"></button>'
            for i, p in enumerate(ph)
        )
    # Each model's own studio photos, max 10 (Shaun, Dec 7, 2026); a shell switch when we have Odyssey photos too.
    od = m.get("photos_od", [])[:10]
    if od:
        gallery = (f'<div class="gal-shells wrap" role="group" aria-label="Shell colour"><button type="button" class="gal-shell on" data-shell="ss" aria-pressed="true">Sterling Silver</button><button type="button" class="gal-shell" data-shell="od" aria-pressed="false">Odyssey</button></div>'
                   f'<div class="rail gal-rail" data-shell="ss" tabindex="0" aria-label="Photos in Sterling Silver, scroll sideways">{gal_items(photos, " in Sterling Silver")}</div>'
                   f'<div class="rail gal-rail" data-shell="od" tabindex="0" aria-label="Photos in Odyssey, scroll sideways" hidden>{gal_items(od, " in Odyssey")}</div>')
    else:
        gallery = f'<div class="rail gal-rail" tabindex="0" aria-label="Photos, scroll sideways">{gal_items(photos, "")}</div>'
    feats = "".join(
        f"""<article class="card"><img src="{IMG}{img}.webp" alt="" loading="lazy"><div class="card-copy"><h3>{e(t)}</h3><p>{e(d)}</p></div></article>"""
        for img, t, d in s["features"]
    )
    jetmix = f'<dd class="spec-sub">{e(m["jetmix"])}</dd>' if m["jetmix"] else ""
    others = "".join(
        f"""<a class="pick pick-sm" href="{base}{x}/"><img src="{IMG}{ov(x, models[x]) if kind == 'tub' else qt(x, models[x])}.webp" alt="" loading="lazy"><span class="pick-name">{e(models[x]['name'])}</span><span class="pick-facts">{models[x]['people']} {'seats' if kind == 'tub' else 'people'} &middot; {models[x]['jets']} jets</span></a>"""
        for x in s["models"] if x != k
    )

    page += f"""<main>
<section class="m-hero">
  <div class="wrap center m-hero-copy">
    <p class="s-range">{e(s['name'])} &middot; {e(s['range'])}</p>
    <h1 class="m-name">{e(m['name'])}</h1>
    <p class="m-tag">{e(m['tag'])}</p>
    {f'<p class="stock-note">{e(STOCK_NOTE[m.get("series")])}</p>' if m.get("series") in STOCK_NOTE else ""}
    <p class="zen-price zp-hero" data-price="{pkey(kind, m['name'])}" hidden></p>
    <div class="hero-ctas">{f'<a class="pill" href="/your-hot-tub/?m={k}&amp;build=1">Customize the {e(m["name"])}</a><a class="link" href="/your-hot-tub/?m={k}&amp;compare=1">Compare it</a>' if kind == "tub" else f'<a class="pill" href="/find-your-zen/?want=swim_spa&amp;model={k}">Find my swim spa</a>'}<a class="link" href="#specs">Tech specs</a></div>
  </div>
  <div class="tilt" data-tilt><img src="{IMG}{photos[0]}.webp" alt="The {e(m['name'])} {noun}" fetchpriority="high"></div>
</section>

<section class="m-stats">
  <div class="wrap stats stats-4">
    <div class="stat"><span class="stat-n">{m['people']}</span><span class="stat-l">{'seats' if kind == 'tub' else 'people'}</span></div>
    <div class="stat"><span class="stat-n">{m['jets']}</span><span class="stat-l">jets</span></div>
    <div class="stat"><span class="stat-n">{m['loungers'] or 'All'}</span><span class="stat-l">{'lounger' + ('s' if m['loungers'] > 1 else '') if m['loungers'] else 'upright seats'}</span></div>
    <div class="stat"><span class="stat-n">{m['gal']}</span><span class="stat-l">US gallons</span></div>
  </div>
</section>

{choose_sec(m, noun)}
<section class="orbit orbit-one" data-orbit style="--count:1" aria-label="The {e(m['name'])} from above">
  <div class="orbit-sticky">
    <div class="orbit-stage" aria-hidden="true"><img class="orbit-img" data-i="0" src="{IMG}{ov(k, m)}.webp" alt="" loading="lazy"></div>
    <div class="orbit-caps"><div class="orbit-cap" data-i="0">
      <h3>Made for</h3>
      <p class="orbit-tag">{e(m['fit'])}</p>
      <ul class="orbit-facts"><li>{e(seats_line(m))}</li><li>{e(m['in'])}</li></ul>
    </div></div>
  </div>
</section>

<section class="gallery">
  <div class="wrap"><h2 class="h2">A closer look.</h2></div>
  {gallery}
</section>

<section class="highlights">
  <div class="wrap"><h2 class="h2">Built in</h2></div>
  <div class="rail" data-rail tabindex="0" aria-label="Features, scroll sideways">{feats}</div>
  <div class="rail-nav wrap">
    <button class="rail-btn" data-rail-prev aria-label="Previous feature"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
    <button class="rail-btn" data-rail-next aria-label="Next feature"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
  </div>
</section>

{built(kind)}
{comes_with(kind)}
<section class="specs" id="specs">
  <div class="wrap">
    <h2 class="h2">Tech specs</h2>
    <dl class="spec-grid">
      {swimrow}<div><dt>{'Seats' if kind == 'tub' else 'Capacity'}</dt><dd>{m['people']} {'seats' if kind == 'tub' else 'people'}</dd><dd class="spec-sub">{e(seats_line(m))}</dd></div>
      <div><dt>Jets</dt><dd>{m['jets']} jets</dd>{jetmix}</div>
      <div><dt>Size</dt><dd>{e(m['in'])}</dd><dd class="spec-sub">{e(m['mm'])}, length x width x height</dd></div>
      <div><dt>Water</dt><dd>{m['gal']} US gallons</dd><dd class="spec-sub">{m['l']} litres</dd></div>
      <div><dt>Weight</dt><dd>{e(m['dry'])} empty</dd><dd class="spec-sub">{e(m['full'])} full</dd></div>
      <div><dt>Power</dt><dd>{e(m['power'])}</dd></div>
      <div><dt>Pumps</dt><dd>{e(m['pumps'])}</dd><dd class="spec-sub">Plus a circulation pump</dd></div>
      <div><dt>Filtration</dt><dd>{'4' if m['name'].startswith('Fusion') else '2'} x 50 sq ft cartridges</dd><dd class="spec-sub">Rinse with a garden hose</dd></div>
      <div><dt>Heater and controls</dt><dd>{e(m['heater'])}</dd><dd class="spec-sub">{e(m['panel'])} control panel</dd></div>
      <div><dt>Water care</dt><dd>{'Double ozonator: ozone with a 45-second mixing chamber, then UV' if kind == 'tub' else 'Ozone, standard'}</dd><dd class="spec-sub">{'Plus Gecko WaterLab real-time monitoring' if s['slug'] == 'series-three' else 'Simple with soft Lower Mainland water'}</dd></div>
      <div><dt>Efficiency</dt><dd>AQ10 full insulation</dd><dd class="spec-sub">Heat from the pumps is kept in and put back into the water</dd></div>
      <div><dt>Shell colours</dt><dd class="swatches"><span><img src="{IMG}swatch-sterling.webp" alt="" width="28" height="28">Sterling Silver</span><span><img src="{IMG}swatch-odyssey.webp" alt="" width="28" height="28">Odyssey</span></dd><dd class="spec-sub">Aristech acrylic, Luna Grey cabinet</dd></div>
      <div><dt>Built to last</dt><dd>{'304 stainless steel frame on a structured ABS base pan' if kind == 'tub' else '304 stainless steel frame'}</dd><dd class="spec-sub">{e(DATA['warranty'])}</dd></div>
    </dl>
  </div>
</section>

{solus()}
<section class="picks-sec">
  <div class="wrap center"><h2 class="h2">More in {e(s['name'])}</h2></div>
  <div class="wrap picks picks-sm-row">{others}</div>
  <p class="wrap center"><a class="link" href="{base}">See all of {e(s['name'])}</a></p>
</section>

<div class="lightbox" id="lightbox" hidden role="dialog" aria-modal="true" aria-label="Photo">
  <button class="lb-close" type="button" aria-label="Close photo">Close</button>
  <img alt="">
</div>
"""
    page += FOOT.format(fz=f"/find-your-zen/?model={k}" if kind == "tub" else f"/find-your-zen/?want=swim_spa&amp;model={k}")
    write(base.strip("/") + f"/{k}/index.html", page)


def build_how():
    """How we deliver Zen: the scroll presentation that sells the tub and leads to Find your Zen."""
    body = open(os.path.join(ROOT, "src", "how.html")).read()
    page = head("How we deliver Zen | AquaZen", "Why AquaZen exists, how an AquaSolus hot tub delivers a luxury spa without the stress, and the two hot tubs that fit you best. A few minutes, at your own pace.")
    page = page.replace('<body class="tubs">', '<body class="tubs how">')
    foot = FOOT.split("</main>", 1)[1].replace('<script src="/assets/js/tubs.js"></script>', '<script src="/assets/js/how.js"></script>\n<script src="/assets/js/finder.js"></script>')
    write("how-we-deliver-zen/index.html", page + body + "\n</main>" + foot)
    # The voice: one MP3 per screen in assets/audio/pres/NN.mp3 (cut from Shaun's narration). The manifest tells how.js which exist.
    import hashlib, glob
    clips = sorted(glob.glob(os.path.join(ROOT, "assets/audio/pres/[0-9][0-9].mp3")))
    h = hashlib.md5(b"".join(open(c, "rb").read() for c in clips)).hexdigest()[:8]
    with open(os.path.join(ROOT, "assets/audio/pres/manifest.json"), "w") as f:
        json.dump({"v": h, "clips": [int(os.path.basename(c)[:2]) for c in clips]}, f)


def build_legal():
    """Privacy policy and terms of use, from src/legal/*.md."""
    import markdown
    for slug, title, lead in [("privacy", "Privacy policy", "What we collect, why, and how we look after it."),
                              ("terms", "Terms of use", "The terms for our website, customer portal and staff portal.")]:
        body = markdown.markdown(open(os.path.join(ROOT, "src", "legal", slug + ".md")).read())
        page = head(f"{title} | AquaZen", lead)
        page += f"""<main>
<section class="tub-intro"><div class="wrap center"><h1 class="display">{title}</h1><p class="lede">{lead} Last updated November 17, 2026.</p></div></section>
<section class="legal"><div class="wrap prose">{body}</div></section>
"""
        page += FOOT.format(fz="/find-your-zen/")
        write(f"{slug}/index.html", page)



# Stock note on series and model pages (Dec 2026). Keep in step with STOCK in noahNow() and finder.js.
STOCK_NOTE = {"series-one": "Series One is out of stock right now. The next ones arrive for delivery in about three months. Every Series Two and Series Three model is in stock."}

# Marketplace only lists what's in stock at the AquaSolus warehouse (Dec 2026: every Series Two and Series Three model, both shells).
MP_SERIES = ["series-two", "series-three"]


def build_mpkit():
    """Marketplace kit: JPG copies of each model's photos (Marketplace and phone photo libraries want JPG) and the data the staff page uses."""
    from PIL import Image
    out = os.path.join(ROOT, "assets/img/mp")
    os.makedirs(out, exist_ok=True)
    kit = []
    for k, m in MODELS.items():
        if m["series"] not in MP_SERIES:
            continue
        se = series_by_slug(m["series"])
        names = [ph for ph in m["photos"] if "-site-" not in ph][:8]
        files = []
        for i, ph in enumerate(names, 1):
            src = os.path.join(ROOT, "assets/img/models", ph + ".webp")
            if not os.path.exists(src):
                continue
            rel = f"assets/img/mp/{k}-{i}.jpg"
            dst = os.path.join(ROOT, rel)
            if not os.path.exists(dst) or os.path.getmtime(dst) < os.path.getmtime(src):
                im = Image.open(src).convert("RGB")
                im.thumbnail((1600, 1600))
                im.save(dst, "JPEG", quality=84, optimize=True)
            files.append("/" + rel)
        kit.append({"k": k, "n": m["name"], "s": m["series"], "sn": se["name"], "tag": m["tag"], "fit": m["fit"],
                    "people": m["people"], "seats": m["seats"], "loungers": m.get("loungers", 0), "jets": m["jets"],
                    "size": m["in"], "power": m["power"], "photos": files})
    return kit


def build_imglib():
    """Image library for the sales team (Documents > Images, Dec 10, 2026, Shaun): every hot tub's AquaSolus studio photos
    in each shell colour, swim spas and lifestyle shots, as JPGs a phone can save or share (assets/img/lib/, thumbs in t/).
    Served by GitHub Pages like the rest of the site, so it uses no Supabase storage."""
    from PIL import Image
    out = os.path.join(ROOT, "assets/img/lib")
    os.makedirs(os.path.join(out, "t"), exist_ok=True)
    def jpg(src, name):
        dst, th = os.path.join(out, name + ".jpg"), os.path.join(out, "t", name + ".jpg")
        if not os.path.exists(src):
            return None
        if not os.path.exists(dst) or os.path.getmtime(dst) < os.path.getmtime(src):
            im = Image.open(src).convert("RGB")
            im.thumbnail((2000, 2000))
            im.save(dst, "JPEG", quality=85, optimize=True)
            im.thumbnail((420, 420))
            im.save(th, "JPEG", quality=78, optimize=True)
        return {"f": "/assets/img/lib/" + name + ".jpg", "t": "/assets/img/lib/t/" + name + ".jpg"}
    def shots(slug, names, colour):
        res = []
        for i, ph in enumerate([p for p in names if "-site-" not in p], 1):
            r = jpg(os.path.join(ROOT, "assets/img/models", ph + ".webp"), f"{slug}-{colour}-{i}")
            if r:
                r["top"] = ph.endswith("-overhead")
                res.append(r)
        return res
    groups = []
    for se in SERIES:
        items = []
        for k in se["models"]:
            m = MODELS[k]
            cols = [{"c": "Sterling Silver", "p": shots(k, m["photos"], "sterling-silver")}]
            if m.get("photos_od"):
                cols.append({"c": "Odyssey", "p": shots(k, m["photos_od"], "odyssey")})
            items.append({"k": k, "n": m["name"], "cols": [c for c in cols if c["p"]]})
        groups.append({"k": se["slug"], "n": se["name"], "items": items})
    swim = []
    for k in DATA["swimspas"]["models"]:
        p = shots(k, SWIM[k]["photos"], "photo")
        if p:
            swim.append({"k": k, "n": SWIM[k]["name"], "cols": [{"c": "", "p": p}]})
    if swim:
        groups.append({"k": "swim", "n": "Swim spas", "items": swim})
    life = []
    lsdir = os.path.join(ROOT, "assets/img/lifestyle")
    for f in sorted(os.listdir(lsdir)):
        if f.endswith(".jpg"):
            r = jpg(os.path.join(lsdir, f), "lifestyle-" + f[:-4])
            if r:
                life.append(r)
    groups.append({"k": "lifestyle", "n": "Lifestyle", "note": "AquaSolus brand photos. The people and backyards aren't our customers or local installs, so never say they are.",
                   "items": [{"k": "lifestyle", "n": "Lifestyle", "cols": [{"c": "", "p": life}]}]})
    return groups


def build_app():
    """Back office pages: sign-in, staff portal, online signing and customer portal. Not indexed by search engines."""
    def img_for(photos, fallback):
        for ph in photos:
            if os.path.exists(os.path.join(ROOT, "assets/img/models", ph + ".webp")):
                return "models/" + ph
        return fallback
    def top_for(name):
        """The top-down photo, used on quotes and the signing page so the customer sees the tub itself."""
        if os.path.exists(os.path.join(ROOT, "assets/img/models", name + ".webp")):
            return "models/" + name
        return name if os.path.exists(os.path.join(ROOT, "assets/img", name + ".webp")) else None
    tubs = [{"k": k, "n": m["name"], "line": series_by_slug(m["series"])["name"], "seats": m["people"],
             "jets": m["jets"], "power": m["power"]} for k, m in MODELS.items()]
    products = {
        "hot_tub": {"label": "Hot tub", "make": "AquaSolus", "groups": [
            {"name": se["name"], "items": [{"n": MODELS[k]["name"], "img": img_for(MODELS[k]["photos"], "aquazen-interior"), "top": top_for(ov(k, MODELS[k]))} for k in se["models"]]} for se in SERIES]},
        "swim_spa": {"label": "Swim spa", "make": "AquaSolus", "groups": [
            {"name": "", "items": [{"n": SWIM[k]["name"], "img": img_for(SWIM[k]["photos"], "aquazen-swimspa-overhead"), "top": top_for(ov(k, SWIM[k])) or "aquazen-swimspa-overhead"} for k in DATA["swimspas"]["models"]]}]},
        "mini_pool": {"label": "Mini pool", "make": "AquaSolus", "groups": []},
    }
    data = f"<script>window.AZ_TUBS={json.dumps(tubs)};window.AZ_PRODUCTS={json.dumps(products)};</script>\n"
    mpdata = f"<script>window.AZ_MP={json.dumps(build_mpkit())};window.AZ_IMGS={json.dumps(build_imglib())};</script>\n"
    for slug, title, js in [("login", "Sign in", "login"), ("staff", "Staff portal", "staff"), ("sign", "Sign your agreement", "sign"), ("portal", "Your portal", "portal"), ("pay", "Secure payment", "pay"), ("review", "Rate your delivery", "review"), ("unsubscribe", "Stop these emails", "unsub")]:
        body = open(os.path.join(ROOT, "src", "app", slug + ".html")).read()
        write(f"{slug}/index.html", f"""<!doctype html>
<html lang="en-CA">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>{e(title)} | AquaZen</title>
<meta name="robots" content="noindex">
<meta name="theme-color" content="#000000">
<link rel="icon" href="/assets/img/icon-512.png">
<link rel="stylesheet" href="/assets/css/app.css">
</head>
<body class="app app-{slug}">
<header class="apptop"><div class="wrap"><a href="/" aria-label="AquaZen home"><img src="/assets/img/logo-word.png" alt="AquaZen" width="104" height="30"></a><a href="tel:+12363044424">236-304-4424</a></div></header>
{data}{mpdata if slug == "staff" else ""}{body}
<div class="toast" id="toast" role="status" aria-live="polite" hidden></div>
<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.1/dist/umd/supabase.js"></script>
<script src="/assets/js/app.js"></script>
<script src="/assets/js/{js}.js"></script>
{'<script src="/assets/js/ads.js"></script>' + chr(10) + '<script src="/assets/js/adresults.js"></script>' + chr(10) + '<script src="/assets/js/noah.js"></script>' + chr(10) + '<script src="/assets/js/mpkit.js"></script>' + chr(10) if slug == "staff" else ""}</body>
</html>
""")


def stamp_assets():
    """Add ?v=<content hash> to CSS and JS links in every page, so phones never use a stale copy."""
    import hashlib
    import re
    ver = {}
    for rel in ["assets/css/site.css", "assets/css/app.css", "assets/js/site.js", "assets/js/menu.js", "assets/js/tubs.js", "assets/js/finder.js", "assets/js/how.js", "assets/js/prices.js", "assets/js/app.js", "assets/js/login.js", "assets/js/staff.js", "assets/js/sign.js", "assets/js/portal.js", "assets/js/pay.js", "assets/js/review.js", "assets/js/ads.js", "assets/js/adresults.js", "assets/js/noah.js", "assets/js/mpkit.js", "assets/js/yours.js", "assets/js/assess.js"]:
        ver[os.path.basename(rel)] = hashlib.md5(open(os.path.join(ROOT, rel), "rb").read()).hexdigest()[:8]
    pat = re.compile(r'((?:\.\./|/)?assets/(?:css|js)/)(' + "|".join(re.escape(k) for k in ver) + r')(\?v=[0-9a-f]+)?')
    for dirpath, _, files in os.walk(ROOT):
        if "/.git" in dirpath or "/supabase" in dirpath:
            continue
        for f in files:
            if f.endswith(".html"):
                full = os.path.join(dirpath, f)
                txt = open(full).read()
                new = pat.sub(lambda m: m.group(1) + m.group(2) + "?v=" + ver[m.group(2)], txt)
                if new != txt:
                    open(full, "w").write(new)


SITE = "https://aquazen.ca"
ADDRESS = "7180 Union Street, Burnaby, BC V5A 1H9"
MAPS_URL = "https://www.google.com/maps/search/?api=1&query=AquaZen+Burnaby+BC"
# Paste the content value of Google Search Console's HTML tag here (google-site-verification) and rebuild.
GOOGLE_SITE_VERIFICATION = ""
# Meta (Facebook) pixel ID from Events Manager. Empty = no pixel. Loads on public pages only, never the back office.
META_PIXEL_ID = "1808425697108610"
# Our delivery crew goes anywhere from Whistler to Hope.
DELIVERY_AREA = ["Whistler", "Squamish", "West Vancouver", "North Vancouver", "Vancouver", "Burnaby", "New Westminster", "Richmond", "Delta", "Surrey", "White Rock", "Langley", "Coquitlam", "Port Coquitlam", "Port Moody", "Pitt Meadows", "Maple Ridge", "Mission", "Abbotsford", "Chilliwack", "Agassiz", "Harrison Hot Springs", "Hope"]
# Our social accounts. Shown in every footer and listed in the Store schema (sameAs) so Google ties them to AquaZen.
SOCIAL = [
    ("Facebook", "https://www.facebook.com/1507596002430176",
     '<path d="M13.5 21v-7.5h2.5l.4-3h-2.9V8.6c0-.9.3-1.5 1.5-1.5h1.6V4.4c-.3 0-1.2-.1-2.3-.1-2.3 0-3.9 1.4-3.9 4v2.2H7.9v3h2.5V21h3.1z"/>'),
    ("Instagram", "https://www.instagram.com/aquazenhottubs/",
     '<path d="M12 7.3A4.7 4.7 0 1 0 12 16.7 4.7 4.7 0 0 0 12 7.3zm0 7.7a3 3 0 1 1 0-6 3 3 0 0 1 0 6zm4.9-7.9a1.1 1.1 0 1 1-2.2 0 1.1 1.1 0 0 1 2.2 0zM21 8.1c-.1-1.4-.4-2.7-1.4-3.7S17.3 3 15.9 3C14.4 2.9 9.6 2.9 8.1 3 6.7 3.1 5.4 3.4 4.4 4.4S3 6.7 3 8.1C2.9 9.6 2.9 14.4 3 15.9c.1 1.4.4 2.7 1.4 3.7S6.7 21 8.1 21c1.5.1 6.3.1 7.8 0 1.4-.1 2.7-.4 3.7-1.4s1.3-2.3 1.4-3.7c.1-1.5.1-6.3 0-7.8zm-2 9.6c-.3.8-.9 1.4-1.7 1.7-1.2.5-3.9.4-5.3.4s-4.1.1-5.3-.4c-.8-.3-1.4-.9-1.7-1.7-.5-1.2-.4-3.9-.4-5.3s-.1-4.1.4-5.3c.3-.8.9-1.4 1.7-1.7 1.2-.5 3.9-.4 5.3-.4s4.1-.1 5.3.4c.8.3 1.4.9 1.7 1.7.5 1.2.4 3.9.4 5.3s.1 4.1-.4 5.3z"/>'),
]


def social_row():
    links = "".join(f'<a class="foot-soc" href="{u}" target="_blank" rel="noopener" aria-label="AquaZen on {n}"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="currentColor">{svg}</svg><span>{n}</span></a>' for n, u, svg in SOCIAL)
    return f'<!-- social --><p class="foot-social">{links}</p><!-- /social -->'


FOLLOW_TEXT = {"Facebook": "Like us on Facebook", "Instagram": "Follow @aquazenhottubs"}


def follow_band():
    """A clear ask to like and follow us, just above every public footer."""
    btns = "".join(f'<a class="follow-btn follow-{n.lower()}" href="{u}" target="_blank" rel="noopener"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="currentColor">{svg}</svg><span>{FOLLOW_TEXT.get(n, n)}</span></a>' for n, u, svg in SOCIAL)
    return ('<!-- follow --><section class="follow" aria-labelledby="follow-title"><div class="wrap center">'
            '<p class="follow-k">Follow along</p>'
            '<h2 id="follow-title" class="h2">Like us. Follow us. <span class="zen-y">Find your Zen with us.</span></h2>'
            '<p class="lede lede-sm">Zen Time ideas, new hot tubs as they arrive, and what&rsquo;s happening at AquaZen, right in your feed.</p>'
            f'<div class="follow-btns">{btns}</div></div></section><!-- /follow -->\n')


def socials():
    """Put the social links in every public footer, right after the phone and email line, and the follow band above the footer."""
    for dirpath, _, files in os.walk(ROOT):
        rel = os.path.relpath(dirpath, ROOT)
        if rel.startswith((".git", "supabase", "src", "assets", "__pycache__")) or rel.split(os.sep)[0] in APP_DIRS:
            continue
        if "index.html" not in files:
            continue
        full = os.path.join(dirpath, "index.html")
        txt = open(full).read()
        txt = re.sub(r"<!-- social -->.*?<!-- /social -->", "", txt, flags=re.S)
        new = re.sub(r'(<a class="plain" href="mailto:shaun@aquazen\.ca">shaun@aquazen\.ca</a></p>)', lambda m: m.group(1) + "\n    " + social_row(), txt, count=1)
        new = re.sub(r"<!-- follow -->.*?<!-- /follow -->\n?", "", new, flags=re.S)
        new = new.replace('<footer class="foot">', follow_band() + '<footer class="foot">', 1)
        if new != txt or "<!-- social -->" in new:
            open(full, "w").write(new)


STORE = {
    "@type": ["Store", "LocalBusiness"], "@id": SITE + "/#store",
    "name": "AquaZen", "legalName": "Aqua Zen Wellness Consulting",
    "description": "AquaSolus hot tubs and swim spas in Burnaby, BC, delivered anywhere from Whistler to Hope. The right equipment from day one, honest advice, and care for the life of your tub.",
    "url": SITE + "/", "telephone": "+1-236-304-4424", "email": "shaun@aquazen.ca",
    "image": SITE + "/assets/img/og-aquazen.jpg", "logo": SITE + "/assets/img/icon-512.png",
    "address": {"@type": "PostalAddress", "addressLocality": "Burnaby", "addressRegion": "BC", "addressCountry": "CA"},
    "contactPoint": {"@type": "ContactPoint", "telephone": "+1-236-304-4424", "email": "shaun@aquazen.ca",
                     "contactType": "sales", "areaServed": "CA-BC", "availableLanguage": "English"},
    "potentialAction": {"@type": "ReserveAction", "name": "Book a visit", "target": SITE + "/find-your-zen/"},
    "founder": {"@type": "Person", "name": "Shaun McAvoy"},
    "brand": {"@type": "Brand", "name": "AquaSolus"},
    "slogan": "Your Zen is calling.",
    "sameAs": [u for _, u, _ in SOCIAL],
    "areaServed": [{"@type": "City", "name": c} for c in DELIVERY_AREA],
    "knowsAbout": ["hot tubs", "swim spas", "hot tub water care", "hot tub installation in BC"],
}
APP_DIRS = ("login", "staff", "sign", "portal", "review", "unsubscribe", "assess")


def build_faq():
    """Hot tub questions: a plain-answer page with FAQPage schema, for Google and AI assistants."""
    d = json.load(open(os.path.join(ROOT, "src", "faq.json")))
    page = head(f"{d['title']} | AquaZen", d["lead"])
    groups = ""
    for g in d["groups"]:
        items = "".join(f'<details class="qa"><summary>{e(q)}</summary><p>{e(a)}</p></details>' for q, a in g["items"])
        groups += f'<h2>{e(g["name"])}</h2>{items}'
    page += f"""<main>
<section class="tub-intro"><div class="wrap center"><h1 class="display">{e(d['title'])}</h1><p class="lede">{e(d['lead'])}</p></div></section>
<section class="legal faq"><div class="wrap prose">{groups}<p class="faq-more">Still wondering about something? Call or text <a href="tel:+12363044424">236-304-4424</a>. No question is too small.</p></div></section>
"""
    page += FOOT.format(fz="/find-your-zen/")
    ld = {"@context": "https://schema.org", "@type": "FAQPage", "mainEntity": [
        {"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}} for g in d["groups"] for q, a in g["items"]]}
    page = page.replace("</head>", f'<script type="application/ld+json">{json.dumps(ld, ensure_ascii=False)}</script>\n</head>', 1)
    write("questions/index.html", page)


def seo():
    """Canonical links, social cards, structured data, sitemap.xml, robots.txt. App pages are kept out of search."""
    import datetime
    by_url = {}
    for s in SERIES:
        by_url[f"/hot-tubs/{s['slug']}/"] = ("series", s)
        for k in s["models"]:
            by_url[f"/hot-tubs/{s['slug']}/{k}/"] = ("model", (s, k, MODELS[k]))
    urls = []
    for dirpath, _, files in os.walk(ROOT):
        rel = os.path.relpath(dirpath, ROOT)
        if rel.startswith((".git", "supabase", "src", "assets", "__pycache__")):
            continue
        if "index.html" not in files:
            continue
        path = "/" if rel == "." else "/" + rel.replace(os.sep, "/") + "/"
        full = os.path.join(dirpath, "index.html")
        txt = open(full).read()
        txt = re.sub(r"\n?<!-- seo -->.*?<!-- /seo -->", "", txt, flags=re.S)
        if 'http-equiv="refresh"' in txt:
            continue  # redirect pages (e.g. /mini-pools/, /visit/) stay out of the sitemap
        if path.strip("/").split("/")[0] in APP_DIRS or path.endswith("/preview/"):
            tags = '<!-- seo --><meta name="robots" content="noindex, nofollow"><!-- /seo -->'
        else:
            if path not in ("/your-hot-tub/", "/your-matches/", "/profile-created/"):
                urls.append(path)
            title = re.search(r"<title>(.*?)</title>", txt, re.S).group(1)
            dm = re.search(r'<meta name="description" content="([^"]*)"', txt)
            desc = dm.group(1) if dm else ""
            img = SITE + "/assets/img/og-aquazen.jpg"
            lds = []
            kind = by_url.get(path)
            if path == "/":
                lds.append({"@context": "https://schema.org", **STORE})
                lds.append({"@context": "https://schema.org", "@type": "WebSite", "@id": SITE + "/#site", "url": SITE + "/",
                            "name": "AquaZen", "publisher": {"@id": SITE + "/#store"}})
            if kind and kind[0] == "model":
                s, k, m = kind[1]
                img = f"{SITE}/assets/img/models/{k}-quarter.webp" if os.path.exists(os.path.join(ROOT, "assets/img/models", k + "-quarter.webp")) else img
                lds.append({"@context": "https://schema.org", "@type": "Product", "name": f"AquaSolus {m['name']} hot tub",
                            "brand": {"@type": "Brand", "name": "AquaSolus"}, "category": "Hot tub",
                            "description": f"{m['tag']} {m['fit']}", "image": img, "url": SITE + path,
                            "additionalProperty": [
                                {"@type": "PropertyValue", "name": "Seats", "value": m["people"]},
                                {"@type": "PropertyValue", "name": "Jets", "value": m["jets"]},
                                {"@type": "PropertyValue", "name": "Size", "value": m["in"]},
                                {"@type": "PropertyValue", "name": "Power", "value": m["power"]},
                                {"@type": "PropertyValue", "name": "Series", "value": f"{s['name']} ({s['range']})"}],
                            "seller": {"@id": SITE + "/#store"}})
            if kind and kind[0] == "series":
                s = kind[1]
                lds.append({"@context": "https://schema.org", "@type": "ItemList", "name": f"AquaSolus {s['name']} hot tubs",
                            "itemListElement": [{"@type": "ListItem", "position": i + 1, "name": MODELS[k]["name"],
                                                 "url": f"{SITE}/hot-tubs/{s['slug']}/{k}/"} for i, k in enumerate(s["models"])]})
            parts = [p for p in path.strip("/").split("/") if p]
            if parts:
                crumbs, acc = [{"@type": "ListItem", "position": 1, "name": "AquaZen", "item": SITE + "/"}], ""
                for i, p in enumerate(parts):
                    acc += "/" + p
                    name = {"hot-tubs": "Hot tubs"}.get(p) or (by_url.get(acc + "/", (None, None))[1] or {})
                    if isinstance(name, dict):
                        name = name.get("name", p.replace("-", " ").title())
                    elif isinstance(name, tuple):
                        name = name[2]["name"]
                    crumbs.append({"@type": "ListItem", "position": i + 2, "name": name, "item": SITE + acc + "/"})
                lds.append({"@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": crumbs})
            tags = ["<!-- seo -->",
                    f'<link rel="canonical" href="{SITE}{path}">',
                    '<meta property="og:type" content="website">',
                    '<meta property="og:site_name" content="AquaZen">',
                    '<meta property="og:locale" content="en_CA">',
                    f'<meta property="og:url" content="{SITE}{path}">',
                    f'<meta property="og:title" content="{title}">',
                    f'<meta property="og:description" content="{desc}">',
                    f'<meta property="og:image" content="{img}">',
                    '<meta name="twitter:card" content="summary_large_image">',
                    *([f'<meta name="google-site-verification" content="{GOOGLE_SITE_VERIFICATION}">'] if GOOGLE_SITE_VERIFICATION and path == "/" else []),
                    '<meta name="geo.region" content="CA-BC"><meta name="geo.placename" content="Burnaby">']
            if META_PIXEL_ID:
                tags.append("<script>!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};"
                            "if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;"
                            "s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');"
                            f"fbq('init','{META_PIXEL_ID}');fbq('track','PageView');</script>")
            # Noah, the website chat: at the end of the presentation, after Find your Zen, and on model pages.
            if path in ("/", "/how-we-deliver-zen/", "/find-your-zen/", "/your-hot-tub/", "/zen/") or (kind and kind[0] == "model"):
                import hashlib
                v = hashlib.md5(open(os.path.join(ROOT, "assets/js/noahchat.js"), "rb").read()).hexdigest()[:8]
                if kind and kind[0] == "model":
                    s_, k_, m_ = kind[1]
                    tags.append("<script>window.AZ_NOAH=" + json.dumps({"page": "model", "model": m_["name"], "series": s_["name"]}) + ";</script>")
                tags.append(f'<script src="/assets/js/noahchat.js?v={v}" defer></script>')
            if path in ("/your-hot-tub/", "/your-matches/", "/profile-created/", "/zen/"):
                tags.insert(0, '<meta name="robots" content="noindex">')
            tags += [f'<script type="application/ld+json">{json.dumps(x, ensure_ascii=False)}</script>' for x in lds]
            tags = "\n".join(tags) + "<!-- /seo -->"
        txt = txt.replace("</head>", tags + "\n</head>", 1)
        open(full, "w").write(txt)
    today = datetime.date.today().isoformat()
    pri = lambda u: "1.0" if u == "/" else "0.9" if u in ("/find-your-zen/", "/hot-tubs/", "/questions/", "/about-us/") else "0.3" if u in ("/privacy/", "/terms/") else "0.8"
    sm = "".join(f"<url><loc>{SITE}{u}</loc><lastmod>{today}</lastmod><priority>{pri(u)}</priority></url>\n" for u in sorted(urls))
    open(os.path.join(ROOT, "sitemap.xml"), "w").write('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + sm + "</urlset>\n")
    open(os.path.join(ROOT, "robots.txt"), "w").write("User-agent: *\nAllow: /\n" + "".join(f"Disallow: /{d}/\n" for d in APP_DIRS) + f"\nSitemap: {SITE}/sitemap.xml\n")



def llms():
    """llms.txt: a plain summary of AquaZen for AI assistants (ChatGPT, Claude, Gemini, Perplexity) that read the site."""
    lines = ["# AquaZen", "",
             "> AquaZen is a hot tub and swim spa store based in Burnaby, BC, Canada, owned by Shaun and Tovi. In-home consultations by appointment. It delivers anywhere from Whistler to Hope: " + ", ".join(DELIVERY_AREA) + ". "
             "It sells AquaSolus hot tubs and swim spas, set up with the right equipment from day one, with honest advice "
             "and care for the life of the tub. Founder: Shaun McAvoy, over twenty years in the hot tub industry. "
             "Phone or text 236-304-4424, email shaun@aquazen.ca.", "",
             "## Why people choose AquaZen",
             "- A hot tub is a place of peace at home. AquaZen helps people choose the tub that gives them that every night, and will recommend a smaller tub when it is the better fit.",
             "- Some stores cut corners and skip the best options, then make it up later on chemicals and service calls. AquaZen sells the right equipment from day one: 56-frame pumps (not 48-frame) on 240V tubs, water turned over in under 10 minutes, a double ozonator with a 45-second mixing chamber then UV, and AQ10 insulation that keeps 100% of the water insulated 100% of the time.",
             "- Simple water care: 1 teaspoon of chlorine granules after each soak. AquaZen recommends chlorine, not bromine.",
             "- Local help: an exclusive electrical partner, a pre-delivery guide with exact path sizes for every model, a delivery team that records each tub's serial number and photos, and a customer account with care guides and service requests.",
             "- AquaSolus tubs are handmade on a hand-welded 304 stainless steel frame with a sealed ABS base.", "",
             "## Hot tubs"]
    for se in SERIES:
        lines.append(f"- [{se['name']} ({se['range']})]({SITE}/hot-tubs/{se['slug']}/): {se['headline']} {se['lede']}")
        for k in se["models"]:
            m = MODELS[k]
            lines.append(f"  - [{m['name']}]({SITE}/hot-tubs/{se['slug']}/{k}/): {m['tag']} {m['people']} seats, {m['jets']} jets, {m['in']}, {m['power']}. Made for {m['fit'][0].lower() + m['fit'][1:]}")
    sw = DATA["swimspas"]
    lines += ["", "## Swim spas", f"- {sw['name']} ({sw['range']}): {sw['lede']}"]
    lines += [f"  - {m['name']}: {m['tag']} {m['length']}, {m['people']} people, {m['system']}." for m in SWIM.values()]
    lines += ["", "## Key pages",
              f"- [Find your Zen]({SITE}/find-your-zen/): answer a few questions and AquaZen recommends a model and books an in-home consultation.",
              f"- [How we deliver Zen]({SITE}/how-we-deliver-zen/): the massage, water flow, double ozonator, energy and insulation.",
              f"- [About us]({SITE}/about-us/): Shaun and Tovi, the owners. Shaun brings the Aqua (over twenty years in the hot tub business), Tovi brings the Zen (yoga, breathwork, meditation and Reiki).",
              f"- [Hot tub questions]({SITE}/questions/): buying, installing in BC (electrical, permits, base, delivery) and owning a hot tub.",
              "", "## Questions people ask"]
    faq = json.load(open(os.path.join(ROOT, "src", "faq.json")))
    for g in faq["groups"]:
        for q, a in g["items"]:
            lines.append(f"- **{q}** {a}")
    open(os.path.join(ROOT, "llms.txt"), "w").write("\n".join(lines) + "\n")


def build_visit():
    """/visit/ is retired (Dec 5, 2026: no street address on the site for now). Old links and the Google profile land on About us."""
    page = """<!doctype html><html lang="en-CA"><head><meta charset="utf-8"><title>About us | AquaZen</title>
<meta name="robots" content="noindex"><link rel="canonical" href="https://aquazen.ca/about-us/">
<meta http-equiv="refresh" content="0; url=/about-us/"><script>location.replace('/about-us/'+location.search)</script></head>
<body><p><a href="/about-us/">About us</a></p></body></html>
"""
    write("visit/index.html", page)

def build_story():
    """Our story: Shaun and Tovi, the owners. Shaun brings the Aqua, Tovi brings the Zen."""
    page = head("About us: Shaun and Tovi | AquaZen", "Meet Shaun and Tovi, the owners of AquaZen in Burnaby. Shaun brings the Aqua: over twenty years in the hot tub business. Tovi brings the Zen: yoga, breathwork, meditation and Reiki.")
    page += """<main>
<section class="tub-intro story-hero"><div class="wrap center">
<p class="eyebrow">About us</p>
<h1 class="display">Shaun brings the Aqua.<br><span class="zen-y">Tovi brings the Zen.</span></h1>
<p class="lede">AquaZen is two people who believe a hot tub should give you something rare: time that&rsquo;s truly yours. One of us makes sure your hot tub is built right. The other makes sure you know how to make it your place of peace.</p>
</div></section>
<section class="owners"><div class="wrap">
<article class="owner">
<img src="/assets/img/owners/shaun.jpg" alt="Shaun, co-owner of AquaZen" width="720" height="900" loading="lazy">
<div class="owner-txt">
<p class="owner-k">The Aqua</p>
<h2>Shaun</h2>
<p class="owner-role">Over twenty years in the hot tub business</p>
<p>Shaun loves hot tubs. After more than twenty years in the business, he still believes there&rsquo;s nothing quite like one: a place where the day slows down, where you can relax and unwind, and where the people you love actually sit together and talk.</p>
<p>He believes owning a hot tub should be the easiest, best part of your day. That&rsquo;s why AquaZen gives you the best options from day one, which means clean, easy water, a low hydro bill and a massage you actually feel, so all you have to do is enjoy it.</p>
<p>And he makes sure you end up with the hot tub that fits exactly how you want to live, then looks after you long after it&rsquo;s home.</p>
<blockquote>&ldquo;People want a hot tub because they want a place of peace. My job is to help you find yours.&rdquo;</blockquote>
</div>
</article>
<article class="owner owner-flip">
<img src="/assets/img/owners/tovi.jpg" alt="Tovi, co-owner of AquaZen" width="720" height="900" loading="lazy">
<div class="owner-txt">
<p class="owner-k">The Zen</p>
<h2>Tovi</h2>
<p class="owner-role">Yoga instructor, breathwork practitioner, meditation guide and Reiki healer</p>
<p>Tovi brings the Zen, and she encourages every AquaZen owner to find theirs. Put down the phone. Step away from the screens, the news and the feeds. Come back to the moment and to your breath, in the healing warmth of your own hot tub.</p>
<p>She believes owning a hot tub creates a space that&rsquo;s incredibly enjoyable, a place to find a few moments for yourself, with your partner, with your kids, or all on your own. That&rsquo;s what Zen Time is.</p>
<blockquote>&ldquo;Put the phone down, take a breath and let the water hold you. That&rsquo;s where you find your Zen.&rdquo;</blockquote>
</div>
</article>
</div></section>
<section class="story-why"><div class="wrap narrow center">
<h2 class="h2">Aqua and Zen. You need both.</h2>
<p class="lede">The best hot tub in the world doesn&rsquo;t help if you never get in it, and the best intentions don&rsquo;t help if the water&rsquo;s a chore. Shaun makes sure your hot tub is built right from day one. Tovi makes sure it becomes the place you go to breathe. Together, that&rsquo;s your Zen.</p>
<div class="hero-ctas"><a class="pill" href="/how-we-deliver-zen/">Play the 5-minute presentation</a><a class="link" href="tel:+12363044424">Or call 236-304-4424</a></div>
</div></section>
"""
    page += FOOT.format(fz="/find-your-zen/")
    write("about-us/index.html", page)

def build_mini():
    """Mini pools are off the website until Shaun has pricing (Dec 10, 2026). /mini-pools/ sends anyone with an old link home."""
    write("mini-pools/index.html", '<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex"><title>AquaZen</title><link rel="canonical" href="https://aquazen.ca/"><meta http-equiv="refresh" content="0; url=/"><a href="/">AquaZen</a>')

def build_yours():
    """Your hot tub (Dec 6, 2026, Shaun): after Find your Zen, their two matches side by side, choose one,
    then build it (colour, every upgrade at $0, steps, VX4 lifter and delivery at $0, coupon, totals, delivery time)
    and buy it online: the order is built on the server from Products, then they sign the agreement and pay by card."""
    data = {}
    for se in SERIES:
        for k in se["models"]:
            m = MODELS[k]
            data[k] = {"name": m["name"], "series": se["name"], "sslug": se["slug"], "seats": m["people"], "upright": m["seats"],
                       "loungers": m["loungers"], "jets": m["jets"], "size": m["in"], "power": m["power"], "gal": m["gal"],
                       "tag": m["tag"], "choose": (m.get("choose") or {}).get("points", []),
                       # Top-down first so the layouts can be compared, then the model's own studio photos (max 10).
                       # photos_od: the same model in the Odyssey shell, shown when they pick Odyssey (Shaun, Dec 7, 2026).
                       "photos": [x for x in [k + "-overhead"] + [p for p in m.get("photos", []) if p != k + "-overhead"]
                                  if os.path.exists(os.path.join(ROOT, "assets/img/models", x + ".webp"))][:10],
                       "photos_od": m.get("photos_od", [])[:10]}
    # Noah's video (Dec 14, 2026, Shaun): on /your-matches/, right after the questions, above Save to my profile.
    vid = os.path.join(ROOT, "assets/video/noah-save.mp4")
    noah_vid = ('<section class="yh-vid"><div class="wrap yh-vid-in"><video id="yhNoahVid" src="/assets/video/noah-save.mp4?v=' + str(int(os.path.getmtime(vid))) +
                '" autoplay muted playsinline preload="auto" poster="/assets/video/noah-save.jpg" aria-label="Noah on your free AquaZen profile"></video>'
                '<button type="button" class="yh-vid-snd" id="yhVidSnd">&#128266; Tap for sound</button></div>'
                '<div class="wrap yh-go"><a class="yh-go-btn" id="yhGoTwo" href="/your-hot-tub/"><b>Show me my two hot tubs</b><span>Your matches, with today&rsquo;s price</span></a></div></section>\n') if os.path.exists(vid) else ""
    sb = '<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.1/dist/umd/supabase.js"></script>\n<script src="/assets/js/app.js"></script>\n'
    none = """<section class="yh-none" id="yhNone" hidden><div class="wrap center">
<h1 class="display">Let&rsquo;s find yours first.</h1>
<p class="lede">Answer a few quick questions and we&rsquo;ll show you the two hot tubs that fit you best.</p>
<div class="hero-ctas"><a class="pill" href="/find-your-zen/">Find my hot tub</a><a class="link" href="tel:+12363044424">Or call 236-304-4424</a></div>
</div></section>
<script>window.AZ_YH=""" + json.dumps(data) + """;</script>
<script src="/assets/js/yours.js" defer></script>
"""
    foot = FOOT.format(fz="/find-your-zen/")
    foot = re.sub(r'<section class="find find-sm".*?</section>\n', "", foot, count=1, flags=re.S)
    # Step one (Dec 14, 2026, Shaun): Noah's video, then the value of an AquaZen profile, then "Or see your two first". No hot tubs here.
    mp = head("Your two are ready | AquaZen", "Save your two hot tubs, your cart and today's package to your free AquaZen profile.", sb)
    mp += """<main class="yh" id="yhSavePage">
<section class="yh-hero yh-hero-sm"><div class="wrap center">
<img class="find-mark" src="/assets/img/logo-mark.png" alt="" width="217" height="91">
<h1 class="display" id="yhTitle">Your two are ready.</h1>
<p class="lede" id="yhLede">Before you see them, here&rsquo;s how to keep everything you find today.</p>
</div></section>
""" + noah_vid + '<section class="yh-cp-sec" id="yhCp" hidden><div class="wrap" id="yhCpIn"></div></section>\n' + none + foot
    write("your-matches/index.html", mp)
    page = head("Your hot tub | AquaZen", "Your two hot tubs from Find your Zen, side by side. Choose yours, pick your colour and build it.", sb)
    page += """<main class="yh">
<section class="yh-hero"><div class="wrap center">
<img class="find-mark" src="/assets/img/logo-mark.png" alt="" width="217" height="91">
<h1 class="display" id="yhTitle">Your hot tub.</h1>
<p class="lede" id="yhLede">Two hot tubs picked from your answers. Choose the one you see in your backyard, then build it.</p>
<div id="yhCoupon"></div>
</div></section>
<section class="yh-pick"><div class="wrap"><div class="yh-pair" id="yhPair" hidden></div><div class="yh-two" id="yhTwo"></div><div id="yhDiff"></div></div></section>
<section class="yh-build" id="build" hidden><div class="wrap" id="yhBuild"></div></section>
<section class="yh-none" id="yhNone" hidden><div class="wrap center">
<h1 class="display">Let&rsquo;s find yours first.</h1>
<p class="lede">Answer a few quick questions and we&rsquo;ll show you the two hot tubs that fit you best.</p>
<div class="hero-ctas"><a class="pill" href="/find-your-zen/">Find my hot tub</a><a class="link" href="tel:+12363044424">Or call 236-304-4424</a></div>
</div></section>
<script>window.AZ_YH=""" + json.dumps(data) + """;</script>
<script src="/assets/js/yours.js" defer></script>
"""
    foot = FOOT.format(fz="/find-your-zen/")
    foot = re.sub(r'<section class="find find-sm".*?</section>\n', "", foot, count=1, flags=re.S)
    page += foot
    write("your-hot-tub/index.html", page)

def build_profile_created():
    """Thank-you page after someone creates their AquaZen profile (Dec 14, 2026, Shaun): a clean conversion for Meta.
    It fires CompleteRegistration once (the event the ads optimize for), then sends them straight on to build their hot tub."""
    page = head("Your AquaZen profile is ready | AquaZen", "Your AquaZen profile is ready. Your $500 off and today's package are locked in.")
    page += """<main class="pc">
<section class="pc-hero"><div class="wrap center">
<img class="find-mark" src="/assets/img/logo-mark.png" alt="" width="217" height="91">
<p class="pc-eye">Your AquaZen profile is ready</p>
<h1 class="display" id="pcTitle">You&rsquo;re in.</h1>
<p class="lede">Your $500 off and today&rsquo;s package are locked in. Now let&rsquo;s build your hot tub.</p>
<div class="pc-coupon" id="pcCoupon" hidden><span>Your $500 coupon</span><b id="pcCode"></b><em>Already applied when you build your Series Two or Series Three hot tub.</em></div>
<div class="hero-ctas pc-go"><a class="pill pc-build" id="pcBuild" href="/your-hot-tub/">Build my hot tub</a></div>
<p class="pc-two" id="pcTwo"></p>
<ul class="pc-list">
<li><b>Check your email.</b> Shaun just sent your two hot tubs with your price and your coupon.</li>
<li><b>Lock in today&rsquo;s package.</b> Every available upgrade, steps, a cover lifter and delivery at $0, for a limited time.</li>
<li><b>Shaun and Tovi are in your corner.</b> Questions? Call or text <a href="tel:+12363044424">236-304-4424</a>.</li>
</ul>
<p class="pc-more"><a class="link" href="/how-we-deliver-zen/?from=pc">Or watch the 5-minute presentation first</a></p>
</div></section>
</main>
<script>
(function () {
  var M = {}; try { M = JSON.parse(localStorage.getItem('az-match') || '{}') || {}; } catch (e) {}
  var NAMES = """ + json.dumps({k: MODELS[k]["name"] for se in SERIES for k in se["models"]}) + """;
  var q = new URLSearchParams(location.search), picks = (q.get('m') ? q.get('m').split(',') : (M.picks || [])).filter(function (k) { return NAMES[k]; }).slice(0, 2);
  var first = (M.first || '').trim(), pick = M.chosen && NAMES[M.chosen] ? M.chosen : picks[0];
  if (first) document.getElementById('pcTitle').textContent = 'You\u2019re in, ' + first + '.';
  if (M.coupon) { document.getElementById('pcCode').textContent = M.coupon; document.getElementById('pcCoupon').hidden = false; }
  if (pick) {
    var b = document.getElementById('pcBuild');
    b.textContent = 'Build my ' + NAMES[pick];
    b.href = '/your-hot-tub/?m=' + [pick].concat(picks.filter(function (k) { return k !== pick; })).join(',') + '&build=1' + (M.coupon ? '&c=' + encodeURIComponent(M.coupon) : '');
    if (picks.length > 1) document.getElementById('pcTwo').textContent = 'Your two: the ' + NAMES[picks[0]] + ' and the ' + NAMES[picks[1]] + '.';
  }
  // CompleteRegistration once per browser session: the event the Meta ads optimize for.
  var fire = function () {
    try { if (sessionStorage.getItem('az-reg')) return; if (!window.fbq) return setTimeout(fire, 400); fbq('track', 'CompleteRegistration', { content_name: 'AquaZen profile', where: 'thank-you' }); fbq('trackCustom', 'ProfileCreated'); sessionStorage.setItem('az-reg', '1'); } catch (e) {}
  };
  fire();
  document.getElementById('pcBuild').addEventListener('click', function () { try { if (window.fbq) fbq('trackCustom', 'BuildFromThankYou'); } catch (e) {} });
})();
</script>
"""
    foot = FOOT.format(fz="/find-your-zen/")
    foot = re.sub(r'<section class="find find-sm".*?</section>\n', "", foot, count=1, flags=re.S)
    page += foot
    write("profile-created/index.html", page)

def build_assess():
    """Free delivery assessment (Save my two, Dec 14, 2026): a lead opens /assess/?t=<token> from their
    "Your two hot tubs are saved" email and sends photos of their spot and the way in. No account needed."""
    page = head("Your free delivery assessment | AquaZen", "Send us photos of your spot and the way in, and we'll tell you which hot tub fits and how we'll get it there.")
    page += """<main class="as">
<section class="as-hero"><div class="wrap center">
<img class="find-mark" src="/assets/img/logo-mark.png" alt="" width="217" height="91">
<h1 class="display" id="asTitle">Your free delivery assessment.</h1>
<p class="lede">A few photos of where it's going and the way in, which means we can tell you which hot tub fits and exactly how we'll get it there. No surprises on delivery day.</p>
</div></section>
<section class="as-body"><div class="wrap" id="asBox"><p class="center muted">Loading&hellip;</p></div></section>
<script src="/assets/js/assess.js" defer></script>
"""
    foot = FOOT.format(fz="/find-your-zen/")
    foot = re.sub(r'<section class="find find-sm".*?</section>\n', "", foot, count=1, flags=re.S)
    page += foot
    write("assess/index.html", page)

def build_zen():
    """/zen/ (Dec 6, 2026, Shaun): the ad landing page. It picks up the video's message (your phone can have the night off,
    too many hot tubs never give you that, I started AquaZen to change that), shows how in three "which means" lines,
    the season of giving back with real Series Two and Three prices, then the five Find your Zen questions straight away,
    which open Your hot tub. The 5-minute presentation stays one tap away. Visits count in pres_runs as src zl-<from>."""
    two = next(x for x in SERIES if x["slug"] == "series-two")["models"]
    three = next(x for x in SERIES if x["slug"] == "series-three")["models"]
    page = head("Come back to each other | AquaZen", "Warm water, soft light and the person you love beside you. A place of peace and rejuvenation at home, every night. See the two AquaSolus hot tubs that fit you, with your price.")
    page += """<main class="zl">
<!-- Shaun's video ad (from=fbadlp) lands on Shaun, in his own words (Dec 7, 2026 test: most visitors left in about 11 seconds) -->
<section class="zl-hero zl-v" id="zlV"><div class="wrap zl-v-in">
<img class="zl-v-img" src="/assets/img/zen-shaun-video.webp" alt="Shaun, founder of AquaZen" width="900" height="917">
<div class="zl-v-t">
<p class="zl-eye">From Shaun&rsquo;s video</p>
<h1 class="display zl-h1">Is a hot tub actually worth it?</h1>
<p class="lede">It is, when it&rsquo;s built with the best of everything from day one. That&rsquo;s why Shaun started AquaZen.</p>
<ul class="zl-v-ticks"><li>Extremely high quality water</li><li>Really low maintenance</li><li>Very low running costs</li></ul>
<div class="hero-ctas zl-choose"><a class="pill" href="#finder" data-zl-go>Find my hot tub</a><a class="pill zl-ghost" href="/how-we-deliver-zen/?from=zl">Watch the 5-minute presentation</a></div>
<p class="zl-small">Five quick questions: your two hot tubs, with your price. Or the whole story in 5 minutes.</p>
<p class="zl-v-q">&ldquo;The best place to chill with your spouse, your family, your kids, or yourself.&rdquo; <span>Shaun</span></p>
</div></div></section>
<script>(function(){try{var f=(new URLSearchParams(location.search).get('from')||'').toLowerCase();if(f.indexOf('fbadlp')===0)document.documentElement.classList.add('zl-fromvid');}catch(e){}})();</script>
<section class="zl-hero" id="zlDefault"><div class="wrap center">
<p class="zl-eye">Your Zen is calling</p>
<h1 class="display zl-h1">Come back to<br>each other.</h1>
<p class="lede">Warm water, soft light and the stars overhead. The person you love beside you, and nowhere else to be. A place of peace in your own backyard, where the day melts away and you step out rejuvenated, every night.</p>
<div class="hero-ctas zl-choose"><a class="pill" href="#finder" data-zl-go>Find my hot tub</a><a class="pill zl-ghost" href="/how-we-deliver-zen/?from=zl">Watch the 5-minute presentation</a></div>
<p class="zl-small">Your choice: five quick questions to see your two hot tubs and your price, or the whole story first.</p>
</div></section>

<section class="zl-feel"><div class="wrap center">
<h2 class="h2">The best part of your day.</h2>
<div class="zl-moments">
<div><b>Slip in.</b><p>The warmth wraps around you and the jets find the knots the day left behind.</p></div>
<div><b>Slow down.</b><p>The lights glow under the water. You talk, really talk, the way you used to.</p></div>
<div><b>Step out renewed.</b><p>Rested, rejuvenated and a little closer than when you got in. Tomorrow night, you do it again.</p></div>
</div>
</div></section>

<section class="zl-gap"><div class="wrap center">
<h2 class="h2">Too many hot tubs get in the way of that.</h2>
<div class="zl-out">
<div><span class="zl-k">What&rsquo;s out there</span><b>Jets that itch.</b></div>
<div><span class="zl-k">What&rsquo;s out there</span><b>A hydro bill that climbs.</b></div>
<div><span class="zl-k">What&rsquo;s out there</span><b>A part-time chemist.</b></div>
</div>
<div class="zl-shaun"><img src="/assets/img/shaun.jpg" alt="Shaun, founder of AquaZen" width="120" height="120" loading="lazy">
<div><p class="zl-why">Some stores cut corners and skip the best options, then make it back on chemicals and service calls. Shaun started AquaZen to change that: the best options from day one, because the best experience is what keeps you in it.</p>
<blockquote><p>&ldquo;People want a hot tub because they want a place of peace. My job is to help you find yours.&rdquo;</p><cite>Shaun, over twenty years in the hot tub business</cite></blockquote></div></div>
</div></section>

<section class="zl-how"><div class="wrap">
<h2 class="h2 center">Here&rsquo;s how we make every evening feel this good.</h2>
<div class="zl-three">
<div class="zl-t"><span class="zl-n">The massage</span><h3>56-frame pumps and bigger plumbing,</h3><p><i>which means</i> four to five times more water through the jets, <i>which means</i> a massage that feels amazing, not itchy.</p></div>
<div class="zl-t"><span class="zl-n">The water</span><h3>All that water moves through the filter and ozone,</h3><p><i>which means</i> cleaner water, faster, <i>which means</i> fewer chemicals and no part-time chemist.</p></div>
<div class="zl-t"><span class="zl-n">The heat</span><h3>AQ10 insulation,</h3><p><i>which means</i> 100% of the water stays insulated, 100% of the time, <i>which means</i> the heat stays in and the hydro bill stays low.</p></div>
</div>
</div></section>

<section class="zl-offer"><div class="wrap center">
<p class="zl-eye dark">Right now is the best time to choose.</p>
<h2 class="h2">The season of giving back.</h2>
<p class="lede">Every available upgrade for your model, the ones that usually cost extra, is included at no cost for a limited time. Build your package to see how much more we&rsquo;re giving back to you.</p>
<div class="zl-prices">
<div class="zl-p"><span class="zl-n">Series Two</span><b data-zl-from="two">See your price</b><span class="zl-msrp" data-zl-msrp="two"></span><span class="zl-stock">In stock now</span></div>
<div class="zl-p"><span class="zl-n">Series Three</span><b data-zl-from="three">See your price</b><span class="zl-msrp" data-zl-msrp="three"></span><span class="zl-stock">In stock now</span></div>
</div>
</div></section>

<section class="find zl-find" id="find-your-zen"><div class="wrap center">
<img class="find-mark" src="/assets/img/logo-mark.png" alt="" width="217" height="91">
<h2 class="display sunset">Find your Zen.</h2>
<p class="lede">Five quick questions, and you&rsquo;ll see the two hot tubs made for your evenings, side by side. Then build yours and see your price.</p>
</div>
<div class="finder hz-finder" id="finder">
<div class="finder-bar" aria-hidden="true"><span id="fzBar"></span></div>
<form id="fzForm" class="finder-form" novalidate>
<div id="fzStage" class="finder-stage" aria-live="polite"></div>
<div class="finder-actions">
<button type="button" class="link-btn" id="fzBack">Back</button>
<button type="button" class="pill" id="fzNext">Continue</button>
</div>
<p class="finder-err" id="fzErr" role="alert"></p>
</form>
<noscript><p class="finder-noscript">Find your Zen needs JavaScript. You can also call or text us at 236-304-4424 or email shaun@aquazen.ca.</p></noscript>
</div>
<p class="hz-phone center">Rather see the whole story first? <a href="/how-we-deliver-zen/?from=zl">Watch the 5-minute presentation</a>.<br>Rather talk it through? Call or text <a href="tel:+12363044424">236-304-4424</a>, or <a href="#" data-noah-skip>ask Noah</a>.</p>
</section>
<script>
(function () {
  var S = """ + json.dumps({"two": two, "three": three}) + """;
  var fmt = function (n) { return '$' + Math.round(n).toLocaleString('en-CA'); };
  fetch('https://zfqzajshbjfmflbttabq.supabase.co/rest/v1/rpc/public_prices', { method: 'POST', headers: { apikey: 'sb_publishable_Eao54p2Rys-aF9nmwptL1Q_w8vkQsLz', 'Content-Type': 'application/json' }, body: '{}' })
    .then(function (r) { return r.ok ? r.json() : []; }).then(function (rows) {
      var by = {}; (rows || []).forEach(function (r) { by[r.key] = r; });
      Object.keys(S).forEach(function (k) {
        var best = null;
        S[k].forEach(function (m) { var p = by['hot_tub:' + m]; if (p && p.zen_price && (!best || p.zen_price < best.zen_price)) best = p; });
        if (!best) return;
        document.querySelector('[data-zl-from="' + k + '"]').textContent = 'From ' + fmt(best.zen_price);
        if (best.msrp > best.zen_price) document.querySelector('[data-zl-msrp="' + k + '"]').innerHTML = 'MSRP <s>' + fmt(best.msrp) + '</s>';
      });
    }).catch(function () {});
  document.querySelectorAll('[data-zl-go]').forEach(function (a) { a.addEventListener('click', function (e) { e.preventDefault(); document.getElementById('find-your-zen').scrollIntoView({ behavior: 'smooth', block: 'start' }); }); });
})();
</script>
"""
    foot = FOOT.format(fz="/find-your-zen/")
    foot = re.sub(r'<section class="find find-sm".*?</section>\n', "", foot, count=1, flags=re.S)
    foot = foot.replace('<script src="/assets/js/tubs.js"></script>', '<script src="/assets/js/finder.js"></script>')
    write("zen/index.html", page + foot)

def build_tubspecs():
    """Sizes and weights for the server (delivery crew emails), from src/tubs.json."""
    t = DATA
    out = {}
    for group in ("models", "swimspa_models"):
        for k, m in (t.get(group) or {}).items():
            out[m["name"].lower()] = {"name": m["name"], "size": m.get("in", ""), "mm": m.get("mm", ""), "dry": m.get("dry", ""), "full": m.get("full", ""), "gal": m.get("gal", ""), "power": m.get("power", "")}
    body = "// Generated by build.py from src/tubs.json. Do not edit.\nexport const TUB_SPECS: Record<string, { name: string; size: string; mm: string; dry: string; full: string; gal: string; power: string }> = " + json.dumps(out, indent=1, ensure_ascii=False) + ";\n"
    write("supabase/functions/_shared/tubspecs.ts", body)


if __name__ == "__main__":
    build_hub()
    for s in SERIES:
        build_series(s)
        for k in s["models"]:
            build_model(k, MODELS[k])
    sw = DATA["swimspas"]
    if SWIM_READY:
        build_series(sw, SWIM, "/swim-spas/", [], "swim")
        for k in sw["models"]:
            build_model(k, SWIM[k], sw, SWIM, "/swim-spas/", [], "swim")
    else:
        print("swim spa photos missing: swim spa pages and dropdown held back")
    inject_home_header()
    build_legal()
    build_how()
    build_faq()
    build_visit()
    build_story()
    build_mini()  # Mini pools are off the website for now (Dec 10, 2026): this writes a redirect home
    build_yours()
    build_assess()
    build_profile_created()
    build_zen()
    build_app()
    build_tubspecs()
    socials()
    stamp_assets()
    seo()
    llms()
    print("built", 1 + len(SERIES) + len(MODELS) + 1 + len(SWIM), "pages")
