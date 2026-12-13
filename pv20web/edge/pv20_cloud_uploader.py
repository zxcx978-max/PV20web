#!/usr/bin/env python3
"""PV20 cloud uploader  (Python 3.8+, standard library only)

Runs on the edge PC (Acer) every minute from Task Scheduler. It only READS the
files written by the existing collector and analytics system and sends them to
the web (Vercel API). It never writes into the collector or analytics folders.

  all_tags.csv / analytics_tags.csv / sensor_tags.csv  -> POST /api/ingest  kind=tags
  analytics/output/dashboard.html  (<script id="data">) -> kind=bundle name=analytics
  heartbeat.json, watchdog.json, wx_status.json,
  model_monitor.json, maint_events.csv                  -> kind=status
  uploader heartbeat (every 5 min)                      -> kind=status component=uploader
  thermal inbox folder (MLX90640 CSV 24x32 / JSON)      -> POST /api/thermal
  --backfill DAYS  : inverter_log.csv                   -> kind=history
  history files (inverter_log, power_daily/hourly, weather, air quality,
  analytics results) -> kind=history/hourly/daily: the newest part is sent
  whenever a file changes; --import-history sends everything once.

Usage:
  python pv20_cloud_uploader.py --config config.json            (one cycle, for Task Scheduler)
  python pv20_cloud_uploader.py --config config.json --loop     (run forever, every 60 s)
  python pv20_cloud_uploader.py --config config.json --dry-run  (print what would be sent)
  python pv20_cloud_uploader.py --config config.json --backfill 30
  python pv20_cloud_uploader.py --config config.json --import-history   (all history, run once)
"""
import argparse
import csv
import datetime as dt
import glob
import io
import json
import logging
import logging.handlers
import math
import os
import re
import socket
import sys
import time
import urllib.error
import urllib.request

VERSION = "1.1"
TZ = dt.timezone(dt.timedelta(hours=7))            # Asia/Bangkok, no DST
log = logging.getLogger("pv20up")

DEFAULTS = {
    "base_url": "https://YOUR-PROJECT.vercel.app",
    "ingest_key": "",                               # or env PV20_INGEST_KEY
    "collector_dir": r"C:\Users\Acer\Desktop\DATA\Fusionsolar20Kw",
    "analytics_dir": r"C:\Users\Acer\Desktop\DATA\Forecast\analytics",
    "thermal_inbox": r"C:\Users\Acer\Desktop\DATA\thermal_inbox",
    "thermal_default_device": "cam1",
    "state_file": "uploader_state.json",
    "log_file": "uploader.log",
    "heartbeat_min": 5,
    "timeout_s": 30,
    "loop_interval_s": 60,
}

# columns of inverter_log.csv -> web signal id (same as public/signals.js INVERTER_LOG_COLUMNS)
INVERTER_LOG_COLUMNS = {
    "active_power_kW": "ac_kw", "mppt_power_kW": "dc_kw", "efficiency_pct": "eff",
    "Ia_A": "ia", "Ib_A": "ib", "Ic_A": "ic", "Va_V": "va", "Vb_V": "vb", "Vc_V": "vc", "freq_Hz": "hz",
    "PV1_A": "pv1_i", "PV2_A": "pv2_i", "PV3_A": "pv3_i", "PV4_A": "pv4_i",
    "PV1_V": "pv1_v", "PV2_V": "pv2_v", "PV3_V": "pv3_v", "PV4_V": "pv4_v", "temp_C": "inv_temp",
}


# ---------------------------------------------------------------- helpers
def read_text(path):
    with open(path, "rb") as f:
        raw = f.read()
    for enc in ("utf-8-sig", "cp874", "latin-1"):
        try:
            return raw.decode(enc)
        except UnicodeDecodeError:
            continue
    return raw.decode("utf-8", "replace")


TS_FORMATS = ("%Y-%m-%d %H:%M:%S", "%Y-%m-%dT%H:%M:%S", "%Y-%m-%d %H:%M", "%Y-%m-%dT%H:%M", "%d/%m/%Y %H:%M:%S",
              "%d/%m/%Y %H:%M", "%Y/%m/%d %H:%M:%S", "%Y-%m-%d")


def to_iso(value, fallback=None):
    """Timestamp text from the CSV (local Bangkok time unless it has an offset) -> ISO 8601 with +07:00."""
    if value is None or str(value).strip() == "":
        return fallback
    s = str(value).strip()
    if re.fullmatch(r"\d{10}(\.\d+)?", s):                        # unix seconds
        return dt.datetime.fromtimestamp(float(s), TZ).isoformat(timespec="seconds")
    try:
        d = dt.datetime.fromisoformat(s.replace("Z", "+00:00"))
    except ValueError:
        d = None
        for fmt in TS_FORMATS:
            try:
                d = dt.datetime.strptime(s, fmt)
                break
            except ValueError:
                continue
        if d is None:
            return fallback
    if d.tzinfo is None:
        d = d.replace(tzinfo=TZ)
    return d.astimezone(TZ).isoformat(timespec="seconds")


def mtime_iso(path):
    return dt.datetime.fromtimestamp(os.path.getmtime(path), TZ).isoformat(timespec="seconds")


def file_sig(path):
    st = os.stat(path)
    return "%d:%d" % (int(st.st_mtime), st.st_size)


def clean_json(o):
    """NaN/Infinity -> None so the payload is valid JSON."""
    if isinstance(o, float) and (math.isnan(o) or math.isinf(o)):
        return None
    if isinstance(o, dict):
        return {k: clean_json(v) for k, v in o.items()}
    if isinstance(o, list):
        return [clean_json(v) for v in o]
    return o


def load_json_file(path):
    return clean_json(json.loads(read_text(path), parse_constant=lambda c: None))


# ---------------------------------------------------------------- readers
def read_tags_csv(path):
    """TAG,VALUE,UNIT,TIMESTAMP (header names are matched loosely). Empty VALUE is kept as ''
    so the API keeps the previous value (same rule as the SYS600 reader)."""
    text = read_text(path)
    rows = list(csv.reader(io.StringIO(text)))
    if not rows:
        return []
    head = [h.strip().lower() for h in rows[0]]

    def col(*names):
        for n in names:
            if n in head:
                return head.index(n)
        return None
    it, iv, iu, its = col("tag", "name"), col("value", "val"), col("unit", "units"), col("timestamp", "ts", "time", "datetime")
    if it is None or iv is None:                                   # no header: assume fixed order
        it, iv, iu, its = 0, 1, 2, 3
        data = rows
    else:
        data = rows[1:]
    fallback = mtime_iso(path)
    out = []
    for r in data:
        if len(r) <= max(it, iv) or not r[it].strip():
            continue
        v = r[iv].strip()
        out.append({"tag": r[it].strip(), "value": v,
                    "unit": r[iu].strip() if iu is not None and iu < len(r) else "",
                    "ts": to_iso(r[its], fallback) if its is not None and its < len(r) else fallback})
    return out


DATA_RE = re.compile(r'<script[^>]*id=["\']data["\'][^>]*>(.*?)</script>', re.S | re.I)


def read_dashboard_bundle(path):
    m = DATA_RE.search(read_text(path))
    if not m:
        raise ValueError("no <script id=\"data\"> in %s" % path)
    return clean_json(json.loads(m.group(1), parse_constant=lambda c: None))


def read_maint_events(path):
    rows = list(csv.DictReader(io.StringIO(read_text(path))))
    out = []
    for r in rows:
        try:
            out.append({"indicator": r.get("indicator", ""), "start": r.get("start", ""), "end": r.get("end", ""),
                        "days": int(float(r.get("days") or 0)), "lost_kwh": float(r.get("lost_kwh") or 0)})
        except ValueError:
            continue
    return {"rows": out}


def read_thermal_file(path, default_device):
    """MLX90640 frame from the inbox. CSV: 24 rows x 32 values (or one row of 768).
    JSON: {"device": "cam1", "ts": "...", "temps": [...]}  Device can also come from the file name: cam2_20261213_1200.csv"""
    name = os.path.basename(path)
    m = re.match(r"([A-Za-z][\w-]*?)_", name)
    device = m.group(1) if m else default_device
    ts = mtime_iso(path)
    m2 = re.search(r"(20\d{6})[_-]?(\d{4,6})", name)
    if m2:
        d, t = m2.group(1), m2.group(2).ljust(6, "0")
        ts = to_iso("%s-%s-%s %s:%s:%s" % (d[:4], d[4:6], d[6:], t[:2], t[2:4], t[4:6]), ts)
    if name.lower().endswith(".json"):
        j = load_json_file(path)
        return {"device": j.get("device", device), "ts": j.get("ts", ts), "temps": j["temps"],
                "w": j.get("w"), "h": j.get("h")}
    rows = [[float(x) for x in r if x.strip() != ""]
            for r in csv.reader(io.StringIO(read_text(path).replace(";", ","))) if any(c.strip() for c in r)]
    rows = [r for r in rows if r]
    if len(rows) == 1:
        temps, w, h = rows[0], None, None
    else:
        temps, w, h = [x for r in rows for x in r], len(rows[0]), len(rows)
    return {"device": device, "ts": ts, "temps": temps, "w": w, "h": h}


# ---------------------------------------------------------------- long-term history (History / Trends page)
# Every reader returns a list of rows for /api/ingest:
#   kind "history" : {signal, ts, value}               raw 5-min  (kept 365 days in the cloud)
#   kind "hourly"  : {signal, ts, avg, min, max, n}     hourly     (kept forever)
#   kind "daily"   : {signal, day, avg[, sum]}          daily      (kept forever)
# The files are only READ. Times in the files are Bangkok local time.
def _f(v):
    try:
        x = float(str(v).strip())
    except (TypeError, ValueError):
        return None
    return x if math.isfinite(x) else None


def _local(s):
    """'2024-12-06 00:00[:00]' -> aware datetime (Bangkok) or None"""
    iso = to_iso(s)
    return dt.datetime.fromisoformat(iso) if iso else None


def _csv_rows(path):
    return list(csv.DictReader(io.StringIO(read_text(path))))


def hour_rollup(points, signal):
    """[(datetime, value)] (any step <= 1 h) -> hourly rows avg/min/max/n"""
    b = {}
    for t, v in points:
        if t is None or v is None:
            continue
        h = t.replace(minute=0, second=0, microsecond=0)
        b.setdefault(h, []).append(v)
    return [{"signal": signal, "ts": h.isoformat(timespec="seconds"), "avg": round(sum(vs) / len(vs), 4),
             "min": min(vs), "max": max(vs), "n": len(vs)} for h, vs in sorted(b.items())]


def read_inverter_log(path):
    out = []
    rows = _csv_rows(path)
    if not rows:
        return out
    cols = list(rows[0].keys())
    tcol = next((c for c in cols if c and c.strip().lower() in ("timestamp", "time", "datetime", "ts", "date_time")), cols[0])
    for r in rows:
        iso = to_iso(r.get(tcol))
        if not iso:
            continue
        iso = iso[:17] + "00" + iso[19:]                 # floor to the minute, same key as the live tags
        for c, sig in INVERTER_LOG_COLUMNS.items():
            v = _f(r.get(c))
            if v is not None:
                out.append({"signal": sig, "ts": iso, "value": v})
    return out


def read_power_daily(path):
    out = []
    for r in _csv_rows(path):
        d = (r.get("date") or "").strip()[:10]
        if not re.fullmatch(r"\d{4}-\d\d-\d\d", d):
            continue
        kwh, y = _f(r.get("day_power_kWh")), _f(r.get("perpower_ratio"))
        if kwh is not None:
            out.append({"signal": "plant_day_kwh", "day": d, "avg": kwh})
        if y is not None:
            out.append({"signal": "day_yield", "day": d, "avg": y})
    return out


WEATHER_DAILY_COLS = {"temp_max_C": "wx_tmax", "temp_min_C": "wx_tmin", "temp_mean_C": "wx_tmean",
                      "solar_MJ_m2": "wx_solar", "rain_mm": "wx_rain"}


def read_weather_daily(path):
    out = []
    for r in _csv_rows(path):
        d = (r.get("date") or "").strip()[:10]
        if not re.fullmatch(r"\d{4}-\d\d-\d\d", d):
            continue
        for c, sig in WEATHER_DAILY_COLS.items():
            v = _f(r.get(c))
            if v is not None:
                out.append({"signal": sig, "day": d, "avg": v})
    return out


def read_power_hourly(path):
    pts = []
    for r in _csv_rows(path):
        t = _local("%s %s" % ((r.get("date") or "").strip(), (r.get("time") or "").strip()))
        pts.append((t, _f(r.get("power_kWh"))))
    return hour_rollup(pts, "hour_kwh")


WEATHER_HOURLY_COLS = {"shortwave_radiation": "wx_ghi", "temperature_2m": "wx_temp", "cloud_cover": "wx_cloud",
                       "relative_humidity_2m": "wx_rh", "precipitation": "wx_rainh", "wind_speed_10m": "wx_wind"}


def read_weather_hourly(path):
    rows = _csv_rows(path)
    out = []
    for c, sig in WEATHER_HOURLY_COLS.items():
        out += hour_rollup([(_local(r.get("time")), _f(r.get(c))) for r in rows], sig)
    return out


AQ_COLS = {"pm25_cams": "aq_pm25", "pm10_cams": "aq_pm10", "aod_cams": "aq_aod", "pm25_kmutt_ugm3": "aq_pm25_kmutt"}


def read_aq(path):
    rows = _csv_rows(path)
    out = []
    for c, sig in AQ_COLS.items():
        out += hour_rollup([(_local(r.get("time")), _f(r.get(c))) for r in rows], sig)
    return out


def _ymd_points(path, scale=1.0):
    """SYS600-style export Y,M,D,h,m,value,iso -> [(datetime, value)]"""
    pts = []
    for r in _csv_rows(path):
        t = _local(r.get("iso")) if r.get("iso") else None
        if t is None:
            try:
                t = dt.datetime(int(r["Y"]), int(r["M"]), int(r["D"]), int(r.get("h") or 0), int(r.get("m") or 0), tzinfo=TZ)
            except (KeyError, ValueError):
                continue
        v = _f(r.get("value"))
        pts.append((t, None if v is None or v <= -998 else v * scale))
    return pts


def ymd_hourly(signal, scale=1.0):
    return lambda p: hour_rollup(_ymd_points(p, scale), signal)


def ymd_daily(signal, scale=1.0):
    return lambda p: [{"signal": signal, "day": t.date().isoformat(), "avg": round(v, 4)}
                      for t, v in _ymd_points(p, scale) if t is not None and v is not None]


# FusionSolar web export (30 min) used by the analytics system: SCD\HISTORY\fs2\FTU_TRDn.csv
FS2_TRENDS = {"FTU_TRD3": "ia", "FTU_TRD4": "ib", "FTU_TRD5": "ic", "FTU_TRD6": "pv1_i", "FTU_TRD7": "pv2_i",
              "FTU_TRD8": "pv3_i", "FTU_TRD9": "pv4_i", "FTU_TRD10": "va", "FTU_TRD11": "vb", "FTU_TRD12": "vc",
              "FTU_TRD13": "pv1_v", "FTU_TRD14": "pv2_v", "FTU_TRD15": "pv3_v", "FTU_TRD16": "pv4_v",
              "FTU_TRD23": "ac_kw", "FTU_TRD24": "dc_kw", "FTU_TRD25": "eff", "FTU_TRD27": "hz"}

# analytics results (SCD-style history files written daily by the analytics system)
ANA_FILES = [  # file, kind, signal, scale
    ("ANA_EXP_KW", "hourly", "exp_kw", 1.0), ("ANA_FC_HKWH", "hourly", "fc_hkwh", 1.0),
    ("ANA_FC_DKWH", "daily", "fc_dkwh", 1.0), ("ANA_PR_DAY", "daily", "ana_pr", 100.0),
    ("ANA_SOIL", "daily", "ana_soil", 1.0), ("ANA_HEALTH", "daily", "ana_health", 1.0),
    ("ANA_STR1", "daily", "ana_str1", 1.0), ("ANA_STR2", "daily", "ana_str2", 1.0),
    ("ANA_STR3", "daily", "ana_str3", 1.0), ("ANA_STR4", "daily", "ana_str4", 1.0),
]

TAIL = {"history": dt.timedelta(hours=6), "hourly": dt.timedelta(days=3), "daily": dt.timedelta(days=10)}


def row_time(kind, r):
    if kind == "daily":
        return dt.datetime.fromisoformat(r["day"] + "T12:00:00+07:00")
    return dt.datetime.fromisoformat(r["ts"])


# ---------------------------------------------------------------- uploader
class Uploader:
    def __init__(self, cfg, dry_run=False):
        self.cfg = cfg
        self.dry = dry_run
        self.key = os.environ.get("PV20_INGEST_KEY") or cfg.get("ingest_key", "")
        self.state_path = cfg["state_file"]
        self.state = {"files": {}, "thermal_sent": {}, "last_beat": 0, "last_run": 0, "errors": 0}
        if os.path.exists(self.state_path):
            try:
                self.state.update(json.loads(read_text(self.state_path)))
            except ValueError:
                log.warning("state file damaged, starting fresh")
        self.sent = 0

    # -- paths
    def p_collector(self, *parts):
        return os.path.join(self.cfg["collector_dir"], *parts)

    def p_analytics(self, *parts):
        return os.path.join(self.cfg["analytics_dir"], *parts)

    def save_state(self):
        if self.dry:
            return
        tmp = self.state_path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(self.state, f, ensure_ascii=False, indent=1)
        os.replace(tmp, self.state_path)

    # -- http
    def post(self, path, payload, header="x-ingest-key"):
        body = json.dumps(payload, ensure_ascii=False, allow_nan=False).encode("utf-8")
        if self.dry:
            log.info("[dry-run] POST %s %d bytes %s", path, len(body), json.dumps(payload, ensure_ascii=False)[:300])
            return {"ok": True, "dry_run": True}
        if not self.key:
            raise RuntimeError("ingest_key missing (config.json or env PV20_INGEST_KEY)")
        url = self.cfg["base_url"].rstrip("/") + path
        req = urllib.request.Request(url, data=body, method="POST", headers={
            "content-type": "application/json", header: self.key, "user-agent": "pv20-uploader/" + VERSION})
        last = None
        for attempt in range(3):
            try:
                with urllib.request.urlopen(req, timeout=self.cfg["timeout_s"]) as r:
                    self.sent += 1
                    return json.loads(r.read().decode("utf-8") or "{}")
            except urllib.error.HTTPError as e:
                msg = e.read().decode("utf-8", "replace")[:300]
                if 400 <= e.code < 500:
                    raise RuntimeError("HTTP %d %s: %s" % (e.code, path, msg))
                last = "HTTP %d: %s" % (e.code, msg)
            except (urllib.error.URLError, socket.timeout, ConnectionError) as e:
                last = str(e)
            time.sleep(2 * (attempt + 1))
        raise RuntimeError("POST %s failed: %s" % (path, last))

    # -- one step = read if changed, send, then remember (so a failure is retried next minute)
    def changed(self, key, path):
        if not os.path.exists(path):
            return None
        sig = file_sig(path)
        return sig if self.state["files"].get(key) != sig else None

    def step(self, key, path, make_item):
        sig = self.changed(key, path)
        if not sig:
            return 0
        try:
            item = make_item(path)
        except Exception as e:                         # file being written / malformed -> next cycle
            log.warning("read %s: %s", path, e)
            return 0
        res = self.post("/api/ingest", {"items": [item]})
        self.state["files"][key] = sig
        log.info("sent %s (%s) -> %s", key, os.path.basename(path), json.dumps(res.get("result", res), ensure_ascii=False)[:200])
        return 1

    def cycle(self):
        n = 0
        rt = self.p_collector("DATA", "realtime")
        for key, fname, src in (("all_tags", "all_tags.csv", "all_tags"), ("analytics_tags", "analytics_tags.csv", "analytics"),
                                ("sensor_tags", "sensor_tags.csv", "sensor")):
            n += self.step(key, os.path.join(rt, fname), lambda p, s=src: {
                "kind": "tags", "src": s, "rows": read_tags_csv(p), "file_ts": mtime_iso(p), "mtime": mtime_iso(p)})
        n += self.step("dashboard", self.p_analytics("output", "dashboard.html"),
                       lambda p: {"kind": "bundle", "name": "analytics", "data": read_dashboard_bundle(p)})
        for comp, rel in (("heartbeat", ("cache", "heartbeat.json")), ("watchdog", ("output", "watchdog.json")),
                          ("wx_status", ("cache", "wx_status.json")), ("model_monitor", ("output", "model_monitor.json"))):
            n += self.step(comp, self.p_analytics(*rel), lambda p, c=comp: {"kind": "status", "component": c, "data": load_json_file(p)})
        n += self.step("maint_events", self.p_analytics("output", "maint_events.csv"),
                       lambda p: {"kind": "status", "component": "maint_events", "data": read_maint_events(p)})
        n += self.thermal_inbox()
        try:
            n += self.sync_history()
        except Exception as e:                          # history must never stop the live data
            log.error("history sync failed: %s", e)
        return n

    def thermal_inbox(self):
        inbox = self.cfg.get("thermal_inbox")
        if not inbox or not os.path.isdir(inbox):
            return 0
        n = 0
        files = sorted(glob.glob(os.path.join(inbox, "*.csv")) + glob.glob(os.path.join(inbox, "*.json")), key=os.path.getmtime)
        for path in files:
            name = os.path.basename(path)
            if time.time() - os.path.getmtime(path) < 5:      # still being copied
                continue
            sig = file_sig(path)
            if self.state["thermal_sent"].get(name) == sig:
                continue
            try:
                frame = read_thermal_file(path, self.cfg["thermal_default_device"])
            except Exception as e:
                log.warning("thermal %s unreadable: %s", name, e)
                self.state["thermal_sent"][name] = sig        # do not retry a broken file forever
                continue
            frame["note"] = "inbox " + name
            try:
                res = self.post("/api/thermal", {k: v for k, v in frame.items() if v is not None}, header="x-device-key")
                log.info("thermal %s -> id %s dT %s", name, res.get("id"), res.get("analysis", {}).get("max_dt"))
            except RuntimeError as e:
                if "HTTP 400" in str(e):                        # bad frame: remember it, do not resend
                    log.warning("thermal %s rejected: %s", name, e)
                else:
                    raise
            self.state["thermal_sent"][name] = sig
            n += 1
        # forget files that were removed from the inbox
        present = {os.path.basename(p) for p in files}
        self.state["thermal_sent"] = {k: v for k, v in self.state["thermal_sent"].items() if k in present}
        return n


    # -- long-term history files
    def hist_sources(self):
        """(key, kind, path, reader, live) — live sources are re-sent (newest part) when the file changes"""
        c, a = self.p_collector, self.p_analytics
        src = [("h:inverter_log", "history", c("DATA", "history", "inverter_log.csv"), read_inverter_log, True),
               ("h:power_daily", "daily", c("DATA", "history", "power_daily.csv"), read_power_daily, True),
               ("h:weather_daily", "daily", c("DATA", "history", "weather_daily.csv"), read_weather_daily, True),
               ("h:power_hourly", "hourly", c("DATA", "history", "power_hourly_history.csv"), read_power_hourly, True),
               ("h:wx_hourly", "hourly", a("cache", "weather_hourly_archive.csv"), read_weather_hourly, True)]
        for p in sorted(glob.glob(c("DATA", "history", "air_quality", "aq_????-??.csv"))):
            src.append(("h:aq:" + os.path.basename(p), "hourly", p, read_aq, True))
        for name, kind, sig, scale in ANA_FILES:
            rd = ymd_hourly(sig, scale) if kind == "hourly" else ymd_daily(sig, scale)
            src.append(("h:ana:" + name, kind, a("scada", "history", name + ".csv"), rd, True))
        fs2 = c("SCD", "HISTORY", "fs2")
        for name, sig in FS2_TRENDS.items():             # one-off web export, import only
            src.append(("h:fs2:" + name, "hourly", os.path.join(fs2, name + ".csv"), ymd_hourly(sig), False))
        return [s for s in src if os.path.exists(s[2])]

    def send_rows(self, kind, rows, chunk=4000):
        for i in range(0, len(rows), chunk):
            self.post("/api/ingest", {"items": [{"kind": kind, "rows": rows[i:i + chunk]}]})
        return len(rows)

    def rollup(self, t_from, t_to):
        """raw -> hourly -> daily in the cloud, in 31-day pieces"""
        t = t_from
        while t < t_to:
            t2 = min(t + dt.timedelta(days=31), t_to)
            self.post("/api/ingest", {"items": [{"kind": "rollup", "from": t.isoformat(), "to": t2.isoformat()}]})
            t = t2

    def sync_history(self):
        """send the newest part of every live history file that changed (normal cycle)"""
        n = 0
        hl = self.state.setdefault("hist_last", {})
        for key, kind, path, reader, live in self.hist_sources():
            if not live:
                continue
            sig = self.changed(key, path)
            if not sig:
                continue
            try:
                rows = reader(path)
            except Exception as e:
                log.warning("history read %s: %s", path, e)
                continue
            now = dt.datetime.now(TZ)
            since = now - TAIL[kind]
            if kind == "history" and hl.get(key):
                since = max(dt.datetime.fromisoformat(hl[key]) - dt.timedelta(minutes=1), now - dt.timedelta(days=3))
            rows = [r for r in rows if row_time(kind, r) >= since]
            if rows:
                self.send_rows(kind, rows)
                if kind == "history":
                    newest = max(row_time(kind, r) for r in rows)
                    oldest = min(row_time(kind, r) for r in rows)
                    if now - oldest > dt.timedelta(hours=2):          # catching up after a gap
                        self.rollup(oldest, now + dt.timedelta(minutes=1))
                    hl[key] = newest.isoformat()
                log.info("history %s: %d %s rows", key, len(rows), kind)
                n += 1
            self.state["files"][key] = sig
        return n

    def import_history(self, raw_days=365):
        """send ALL history once (then the normal cycle keeps it up to date)"""
        now = dt.datetime.now(TZ)
        raw_since = now - dt.timedelta(days=raw_days)
        total = {"history": 0, "hourly": 0, "daily": 0}
        first = {"history": now, "hourly": now}
        hourly_kwh_from = None
        fs2_ac = []
        for key, kind, path, reader, live in self.hist_sources():
            try:
                rows = reader(path)
            except Exception as e:
                log.warning("history read %s: %s", path, e)
                continue
            if kind == "history":
                rows = [r for r in rows if row_time(kind, r) >= raw_since]
            if key == "h:power_hourly" and rows:
                hourly_kwh_from = min(row_time(kind, r) for r in rows)
            if key == "h:fs2:FTU_TRD23":
                fs2_ac = rows
            if rows and kind in first:
                first[kind] = min(first[kind], min(row_time(kind, r) for r in rows))
            log.info("import %s: %d %s rows", key, len(rows), kind)
            total[kind] += self.send_rows(kind, rows)
            if live:
                self.state["files"][key] = file_sig(path)
                if kind == "history" and rows:
                    self.state.setdefault("hist_last", {})[key] = max(row_time(kind, r) for r in rows).isoformat()
            self.save_state()
        # hourly energy before the collector's hourly file existed: average AC kW of the hour = kWh of that hour
        if fs2_ac:
            lim = hourly_kwh_from or now
            derived = [{**r, "signal": "hour_kwh", "min": r["avg"], "max": r["avg"]}
                       for r in fs2_ac if row_time("hourly", r) < lim]
            log.info("import hour_kwh from 30-min AC power: %d rows (before %s)", len(derived), lim.date())
            total["hourly"] += self.send_rows("hourly", derived)
        start = min(first.values()).replace(hour=0, minute=0, second=0, microsecond=0)
        log.info("rollup %s .. now", start.date())
        self.rollup(start, now + dt.timedelta(minutes=1))
        log.info("import done: %s", total)
        return total

    def heartbeat(self, force=False, error=None):
        now = time.time()
        first = now - self.state.get("last_run", 0) > 15 * 60
        if not (force or first or error or now - self.state.get("last_beat", 0) >= self.cfg["heartbeat_min"] * 60):
            return
        data = {"host": socket.gethostname(), "version": VERSION, "event": "start" if first else "beat",
                "sent": self.sent, "errors": self.state.get("errors", 0), "python": sys.version.split()[0],
                "at": dt.datetime.now(TZ).isoformat(timespec="seconds")}
        if error:
            data["last_error"] = str(error)[:300]
        self.post("/api/ingest", {"items": [{"kind": "status", "component": "uploader", "data": data}]})
        self.state["last_beat"] = now

    def run_once(self):
        err = None
        try:
            self.cycle()
            self.state["errors"] = 0
        except Exception as e:
            err = e
            self.state["errors"] = self.state.get("errors", 0) + 1
            log.error("cycle failed: %s", e)
        try:
            self.heartbeat(error=err)
        except Exception as e:
            log.error("heartbeat failed: %s", e)
            err = err or e
        self.state["last_run"] = time.time()
        self.save_state()
        return err is None

    # -- history backfill from inverter_log.csv
    def backfill(self, days):
        path = self.p_collector("DATA", "history", "inverter_log.csv")
        rows = list(csv.DictReader(io.StringIO(read_text(path))))
        if not rows:
            log.warning("inverter_log.csv empty"); return 0
        cols = list(rows[0].keys())
        tcol = next((c for c in cols if c and c.strip().lower() in ("timestamp", "time", "datetime", "ts", "date_time")), cols[0])
        since = dt.datetime.now(TZ) - dt.timedelta(days=days)
        out = []
        for r in rows:
            iso = to_iso(r.get(tcol))
            if not iso or dt.datetime.fromisoformat(iso) < since:
                continue
            for c, sig in INVERTER_LOG_COLUMNS.items():
                v = (r.get(c) or "").strip()
                if v == "":
                    continue
                try:
                    f = float(v)
                except ValueError:
                    continue
                if math.isfinite(f):
                    out.append({"signal": sig, "ts": iso, "value": f})
        log.info("backfill: %d values from %d rows (time column %r)", len(out), len(rows), tcol)
        for i in range(0, len(out), 3000):
            self.post("/api/ingest", {"items": [{"kind": "history", "rows": out[i:i + 3000]}]})
        return len(out)


# ---------------------------------------------------------------- main
def load_config(path):
    cfg = dict(DEFAULTS)
    if path and os.path.exists(path):
        cfg.update(json.loads(read_text(path)))
    base = os.path.dirname(os.path.abspath(path or __file__))
    for k in ("state_file", "log_file"):
        if not os.path.isabs(cfg[k]):
            cfg[k] = os.path.join(base, cfg[k])
    return cfg


def setup_logging(cfg, verbose):
    log.setLevel(logging.INFO)
    fmt = logging.Formatter("%(asctime)s %(levelname)s %(message)s")
    h = logging.handlers.RotatingFileHandler(cfg["log_file"], maxBytes=1_000_000, backupCount=3, encoding="utf-8")
    h.setFormatter(fmt); log.addHandler(h)
    if verbose or sys.stdout and sys.stdout.isatty():
        s = logging.StreamHandler(); s.setFormatter(fmt); log.addHandler(s)


class Lock:
    """single instance guard (in addition to Task Scheduler 'Do not start a new instance')"""
    def __init__(self, path):
        self.path = path; self.fd = None

    def __enter__(self):
        try:
            if os.path.exists(self.path) and time.time() - os.path.getmtime(self.path) > 600:
                os.remove(self.path)                    # stale lock from a crash
            self.fd = os.open(self.path, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
            os.write(self.fd, str(os.getpid()).encode())
            return True
        except FileExistsError:
            return False

    def __exit__(self, *a):
        if self.fd is not None:
            os.close(self.fd)
            try:
                os.remove(self.path)
            except OSError:
                pass


def main(argv=None):
    ap = argparse.ArgumentParser(description="PV20 cloud uploader (read-only)")
    ap.add_argument("--config", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "config.json"))
    ap.add_argument("--loop", action="store_true", help="run forever (instead of Task Scheduler every minute)")
    ap.add_argument("--dry-run", action="store_true", help="read files and print payloads, send nothing")
    ap.add_argument("--backfill", type=int, metavar="DAYS", help="send inverter_log.csv history of the last DAYS days")
    ap.add_argument("--import-history", action="store_true", help="send ALL history files once (History page)")
    ap.add_argument("--force", action="store_true", help="resend every file now (ignore remembered mtimes)")
    ap.add_argument("-v", "--verbose", action="store_true")
    a = ap.parse_args(argv)
    cfg = load_config(a.config)
    setup_logging(cfg, a.verbose or a.dry_run)
    up = Uploader(cfg, dry_run=a.dry_run)
    if a.force:
        up.state["files"] = {}
    with Lock(cfg["state_file"] + ".lock") as got:
        if not got:
            log.info("another instance is running, exit"); return 0
        if a.backfill:
            up.backfill(a.backfill); return 0
        if a.import_history:
            up.import_history(); up.save_state(); return 0
        if a.loop:
            while True:
                up.run_once()
                time.sleep(cfg["loop_interval_s"])
        return 0 if up.run_once() else 1


if __name__ == "__main__":
    sys.exit(main())
