"""Física del saque (fase B): el mismo vuelo que calcula la web (src/app/serveSim.js), paso a paso.

Gravedad, rozamiento del aire, efecto Magnus y temblor del flotante, todo con la semilla del saque, así que el vuelo es siempre
el mismo. Está aislado: solo se usa si el duelo se creó con `sim.on`. Se comprueba contra los mismos casos de referencia que la web
(tests/data/serve_sim_vectors.json). Ejes (m, desde quien saca): u = a su derecha, s = hacia delante (0 = la red, negativo = su campo),
h = altura del balón (sin el radio). Campo: x = (u + 4,5) / 9, depth = s / 9.
"""

import math

SIM_VERSION = 1
G = 9.81
NET_H = 2.43
COURT_W = 9
COURT_L = 9
START = {"u": 0.45, "s": -8.645, "h": 2.11}

SIM_DEFAULTS = {
    "on": False,
    "arcade": 1.4,
    "pull": 0.6,
    "depth": "length",
    "timeScale": 1.35,
    "drag": 0.0346,
    "magnusTop": 0.09,
    "magnusSide": 0.55,
    "knuckle": 22,
    "windMs": 30,
    "speeds": {"power": [19, 27], "float": [14, 19]},
}
SIM_LIMITS = {"arcade": (0.5, 3), "pull": (0, 1), "timeScale": (0.8, 2.5)}

DT = 0.008
SAMPLE_EVERY = 2


def _clamp(v, lo, hi):
    return max(lo, min(hi, v))


def _round(v, n):
    return math.floor(v * 10**n + 0.5) / 10**n


def _num(value, default):
    try:
        number = float(value)
    except (TypeError, ValueError):
        return default
    return default if number != number or number == 0 else number


def sim_config(over=None):
    over = over or {}
    cfg = {**SIM_DEFAULTS, **{k: v for k, v in over.items() if k in SIM_DEFAULTS}}
    cfg["speeds"] = {**SIM_DEFAULTS["speeds"], **(over.get("speeds") or {})}
    cfg["on"] = bool(cfg["on"])
    cfg["arcade"] = _clamp(_num(cfg["arcade"], SIM_DEFAULTS["arcade"]), *SIM_LIMITS["arcade"])
    pull = over.get("pull", cfg["pull"])
    try:
        pull = float(pull)
    except (TypeError, ValueError):
        pull = SIM_DEFAULTS["pull"]
    cfg["pull"] = _clamp(pull if pull >= 0 else SIM_DEFAULTS["pull"], *SIM_LIMITS["pull"])
    cfg["timeScale"] = _clamp(_num(cfg["timeScale"], SIM_DEFAULTS["timeScale"]), *SIM_LIMITS["timeScale"])
    cfg["depth"] = "speed" if cfg["depth"] == "speed" else "length"
    return cfg


def _imul(a, b):
    return ((a & 0xFFFFFFFF) * (b & 0xFFFFFFFF)) & 0xFFFFFFFF


def mulberry32(seed):
    state = [seed & 0xFFFFFFFF]

    def rand():
        state[0] = (state[0] + 0x6D2B79F5) & 0xFFFFFFFF
        t = state[0]
        t = _imul(t ^ (t >> 15), t | 1)
        t ^= (t + _imul(t ^ (t >> 7), t | 61)) & 0xFFFFFFFF
        t &= 0xFFFFFFFF
        return ((t ^ (t >> 14)) & 0xFFFFFFFF) / 4294967296

    return rand


def knuckle_noise(seed):
    rand = mulberry32(seed)
    axes = []
    for _ in range(2):
        waves = []
        for _ in range(3):
            f = 0.9 + rand() * 1.6
            phase = rand() * 2 * math.pi
            waves.append((f, phase))
        axes.append(waves)
    weights = [1, 0.6, 0.4]

    def noise(t):
        return [sum(weights[i] * math.sin(2 * math.pi * f * t + phase) / 2 for i, (f, phase) in enumerate(waves)) for waves in axes]

    return noise


def _fly(launch, spin, flutter, wind, cfg, record=False):
    speed, theta, psi = launch["speed"], launch["theta"], launch["psi"]
    p = [START["u"], START["s"], START["h"]]
    horizontal = speed * math.cos(theta)
    v = [horizontal * math.sin(psi), horizontal * math.cos(psi), speed * math.sin(theta)]
    w = [-spin["top"] * cfg["magnusTop"], 0, -spin["side"] * cfg["magnusSide"]]
    km = cfg["arcade"]
    drag = cfg["drag"]
    samples = [[0, p[0], p[1], p[2]]] if record else None
    t = 0.0
    for step in range(1, 700):
        rel = [v[0] - wind[0], v[1] - wind[1], v[2]]
        air = math.hypot(rel[0], rel[1], rel[2])
        cross = [w[1] * v[2] - w[2] * v[1], w[2] * v[0] - w[0] * v[2], w[0] * v[1] - w[1] * v[0]]
        a = [-drag * air * rel[0] + km * cross[0], -drag * air * rel[1] + km * cross[1], -G - drag * air * rel[2] + km * cross[2]]
        if flutter:
            nu, nh = flutter["noise"](t)
            ramp = min(1, t / 0.15)
            a[0] += cfg["knuckle"] * cfg["arcade"] * flutter["amount"] * ramp * nu
            a[2] += cfg["knuckle"] * cfg["arcade"] * flutter["amount"] * ramp * nh
        v = [v[0] + a[0] * DT, v[1] + a[1] * DT, v[2] + a[2] * DT]
        q = [p[0] + v[0] * DT, p[1] + v[1] * DT, p[2] + v[2] * DT]
        t += DT
        if p[1] < 0 <= q[1]:
            f = -p[1] / (q[1] - p[1])
            h = p[2] + (q[2] - p[2]) * f
            if h < NET_H:
                tn = t - DT * (1 - f)
                un = p[0] + (q[0] - p[0]) * f
                if samples is not None:
                    samples.append([tn, un, 0, h])
                return {"land": {"u": un, "s": 0}, "t": tn, "net": True, "samples": samples}
        if q[2] <= 0:
            f = p[2] / (p[2] - q[2])
            land = {"u": p[0] + (q[0] - p[0]) * f, "s": p[1] + (q[1] - p[1]) * f}
            tl = t - DT * (1 - f)
            if samples is not None:
                samples.append([tl, land["u"], land["s"], 0])
            return {"land": land, "t": tl, "net": False, "samples": samples}
        p = q
        if samples is not None and step % SAMPLE_EVERY == 0:
            samples.append([t, p[0], p[1], p[2]])
    return {"land": {"u": p[0], "s": p[1]}, "t": t, "net": False, "samples": samples}


def _height_at_net(launch, spin, wind, cfg):
    pts = _fly(launch, spin, None, wind, cfg, True)["samples"]
    for i in range(1, len(pts)):
        if pts[i - 1][2] < 0 <= pts[i][2]:
            f = -pts[i - 1][2] / (pts[i][2] - pts[i - 1][2])
            return pts[i - 1][3] + (pts[i][3] - pts[i - 1][3]) * f
    return None


def solve_launch(target, speed0, cfg):
    no_wind = [0, 0]
    no_spin = {"top": 0, "side": 0}
    dx = target["u"] - START["u"]
    dy = target["s"] - START["s"]
    psi = math.atan2(dx, dy)
    dist = math.hypot(dx, dy)

    def rng(speed, theta):
        r = _fly({"speed": speed, "theta": theta, "psi": psi}, no_spin, None, no_wind, cfg)
        return math.hypot(r["land"]["u"] - START["u"], r["land"]["s"] - START["s"])

    speed = speed0
    guard = 0
    while guard < 40 and rng(speed, 0.65) < dist:
        speed *= 1.06
        guard += 1

    def solve(v):
        lo, hi = -0.35, 0.65
        for _ in range(28):
            mid = (lo + hi) / 2
            if rng(v, mid) < dist:
                lo = mid
            else:
                hi = mid
        return (lo + hi) / 2

    theta = solve(speed)
    if target["s"] > 0.5:
        for _ in range(14):
            h = _height_at_net({"speed": speed, "theta": theta, "psi": psi}, no_spin, no_wind, cfg)
            if h is None or h >= NET_H + 0.12:
                break
            speed *= 0.95
            up = 0
            while up < 40 and rng(speed, 0.65) < dist:
                speed *= 1.02
                up += 1
            theta = solve(speed)
    return {"speed": speed, "theta": theta, "psi": psi}


def simulate_serve(shot, wind, seed, over=None):
    """`shot`: dict con aim, power, curve, kind y, si hay, vel y top. Devuelve el vuelo guardable (mismas claves que la web)."""
    cfg = sim_config(over)
    kind = "float" if shot.get("kind") == "float" else "power"
    aim = -0.15 + shot["aim"] * 1.3
    depth = -0.2 + shot["power"] * 1.45
    target = {"u": (aim - 0.5) * COURT_W, "s": depth * COURT_L}
    vel = _clamp(shot["vel"] if shot.get("vel") is not None else shot["power"], 0, 1)
    lo, hi = cfg["speeds"][kind]
    speed0 = lo + (hi - lo) * vel
    curve = _clamp(shot.get("curve") or 0, -1, 1)
    if kind == "float":
        spin = {"top": 0, "side": curve * 0.15}
        flutter = {"noise": knuckle_noise(seed), "amount": 1}
    else:
        top = shot["top"] if shot.get("top") is not None else 0.15 + 0.4 * vel
        spin = {"top": _clamp(top, -1, 1), "side": curve}
        flutter = None
    air = [((wind or {}).get("x", 0)) * cfg["windMs"], ((wind or {}).get("d", 0)) * cfg["windMs"]]

    def here(aimed):
        return _fly(solve_launch(aimed, speed0, cfg), spin, flutter, [0, 0], cfg)["land"]

    natural = here(target)
    goal = {"u": target["u"] + (1 - cfg["pull"]) * (natural["u"] - target["u"]), "s": target["s"] + (1 - cfg["pull"]) * (natural["s"] - target["s"])}
    aimed = dict(target)
    for _ in range(7):
        land = here(aimed)
        aimed = {"u": aimed["u"] + (goal["u"] - land["u"]), "s": aimed["s"] + (goal["s"] - land["s"])}
    launch = solve_launch(aimed, speed0, cfg)
    result = _fly(launch, spin, flutter, air, cfg, True)
    assisted = 0
    while result["net"] and target["s"] > 0.3 and assisted < 15:
        assisted += 1
        launch["theta"] += 0.012
        result = _fly(launch, spin, flutter, air, cfg, True)

    k = cfg["timeScale"] * 1000
    samples = [[int(_round(t * k, 0)), int(_round(u * 100, 0)), int(_round(s * 100, 0)), int(_round(h * 100, 0))] for t, u, s, h in result["samples"]]
    return {
        "v": SIM_VERSION,
        "seed": seed & 0xFFFFFFFF,
        "ms": int(_round(result["t"] * k, 0)),
        "k": samples,
        "land": {"x": _round((result["land"]["u"] + COURT_W / 2) / COURT_W, 4), "depth": -0.01 if result["net"] else _round(result["land"]["s"] / COURT_L, 4)},
        "net": result["net"],
        "spin": {"top": _round(spin["top"], 3), "side": _round(spin["side"], 3)},
        "speed": _round(launch["speed"], 2),
        "angle": _round(launch["theta"] * 180 / math.pi, 2),
        "assisted": assisted,
    }
