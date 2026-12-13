"""End-to-end test: edge uploader -> real API handlers (node test/local-server.js) -> in-memory DB.
Run:  python3 -I test/test_uploader.py      (needs node 18+)"""
import json, os, shutil, subprocess, sys, tempfile, time, unittest, urllib.request, csv, math

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "edge"))
import pv20_cloud_uploader as U   # noqa: E402

PORT = 8799
BASE = "http://127.0.0.1:%d" % PORT


def db():
    return json.loads(urllib.request.urlopen(BASE + "/__db").read())


class EndToEnd(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.srv = subprocess.Popen(["node", os.path.join(ROOT, "test", "local-server.js"), str(PORT)],
                                   stdout=subprocess.PIPE, stderr=subprocess.STDOUT, cwd=ROOT)
        for _ in range(50):
            try:
                urllib.request.urlopen(BASE + "/__db"); break
            except Exception:
                time.sleep(0.1)
        cls.tmp = tempfile.mkdtemp()
        t = cls.tmp
        col = os.path.join(t, "Fusionsolar20Kw"); ana = os.path.join(t, "analytics"); inbox = os.path.join(t, "inbox")
        for d in (os.path.join(col, "DATA", "realtime"), os.path.join(col, "DATA", "history"), os.path.join(ana, "cache"),
                  os.path.join(ana, "output"), inbox):
            os.makedirs(d)
        now = time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(time.time() + 7 * 3600 - time.localtime().tm_gmtoff))
        with open(os.path.join(col, "DATA", "realtime", "all_tags.csv"), "w", encoding="utf-8-sig", newline="") as f:
            w = csv.writer(f); w.writerow(["TAG", "VALUE", "UNIT", "TIMESTAMP"])
            for tag, v, u in [("inv.active_power", "12.3", "kW"), ("inv.data_valid", "1", ""), ("plant.day_power", "40.1", "kWh"),
                              ("inv.pv1_i", "8.0", "A"), ("inv.pv2_i", "8.1", "A"), ("inv.pv3_i", "7.9", "A"), ("inv.pv4_i", "8.0", "A"),
                              ("inv.temperature", "", "°C"), ("hour.10", "9.5", "kWh")]:
                w.writerow([tag, v, u, now])
        bundle = json.load(open(os.path.join(ROOT, "public", "demo_bundle.json"), encoding="utf-8"))
        with open(os.path.join(col, "DATA", "realtime", "analytics_tags.csv"), "w", encoding="utf-8") as f:
            f.write("TAG,VALUE,UNIT,TIMESTAMP\n")
            for k, v in bundle["tags"].items():
                f.write("%s,%s,,%s\n" % (k, v, now))
        html = '<html><body><h1>x</h1><script id="data" type="application/json">%s</script></body></html>' % \
            json.dumps(bundle, ensure_ascii=False).replace('"kwp": 18.72', '"kwp": NaN')
        open(os.path.join(ana, "output", "dashboard.html"), "w", encoding="utf-8").write(html)
        for src, dst in (("heartbeat.json", ("cache", "heartbeat.json")), ("wx_status.json", ("cache", "wx_status.json")),
                         ("model_monitor.json", ("output", "model_monitor.json")), ("maint_events.csv", ("output", "maint_events.csv"))):
            shutil.copy(os.path.join(ROOT, "samples", src), os.path.join(ana, *dst))
        with open(os.path.join(col, "DATA", "history", "inverter_log.csv"), "w", encoding="utf-8") as f:
            f.write("timestamp,active_power_kW,PV1_A,temp_C,freq_Hz\n")
            f.write("%s,10.5,7.5,51.2,50.01\n" % now)
            f.write("2020-01-01 10:00:00,1,1,1,50\n")          # too old for --backfill 7
        # thermal inbox: CSV 24x32 with a hotspot, and one broken file
        rows = [[30.0 + (x % 3) * 0.1 for x in range(32)] for _ in range(24)]
        rows[12][20] = 58.0
        with open(os.path.join(inbox, "cam1_20261213_103000.csv"), "w") as f:
            f.write("\n".join(",".join("%.1f" % v for v in r) for r in rows))
        open(os.path.join(inbox, "broken.csv"), "w").write("1,2,3\n")
        old = time.time() - 60
        for p in os.listdir(inbox):
            os.utime(os.path.join(inbox, p), (old, old))
        cls.cfg = dict(U.DEFAULTS, base_url=BASE, ingest_key="local-ingest", collector_dir=col, analytics_dir=ana,
                       thermal_inbox=inbox, state_file=os.path.join(t, "state.json"), log_file=os.path.join(t, "up.log"))

    @classmethod
    def tearDownClass(cls):
        cls.srv.terminate(); shutil.rmtree(cls.tmp, ignore_errors=True)

    def test_1_full_cycle(self):
        up = U.Uploader(self.cfg)
        self.assertTrue(up.run_once())
        d = db()
        tags = {r["tag"]: r for r in d["tags_latest"]}
        self.assertEqual(tags["inv.active_power"]["value"], 12.3)
        self.assertEqual(tags["inv.active_power"]["signal"], "ac_kw")
        self.assertTrue(tags["inv.active_power"]["ts"].endswith("+07:00"))
        self.assertEqual(tags["mt.health_index"]["src"], "analytics")
        self.assertIsNone(tags["hour.10"]["signal"])
        b = {r["name"]: r for r in d["bundles"]}
        self.assertIn("analytics", b)
        self.assertIsNone(b["analytics"]["data"]["kwp"])          # NaN -> null
        self.assertEqual(len(b["analytics"]["data"]["fc_hourly"]), 192)
        st = {r["component"]: r for r in d["system_status"]}
        for c in ("uploader", "heartbeat", "wx_status", "model_monitor", "maint_events", "file:all_tags", "file:analytics", "thermal:cam1"):
            self.assertIn(c, st, c)
        self.assertEqual(st["uploader"]["data"]["event"], "start")
        self.assertEqual(len(st["maint_events"]["data"]["rows"]), 16)
        fr = d["thermal_frames"]
        self.assertEqual(len(fr), 1)
        self.assertEqual(fr[0]["device"], "cam1")
        self.assertEqual(fr[0]["ts"][:19], "2026-12-13T03:30:00")   # 10:30 +07:00
        self.assertEqual(fr[0]["severity"], 2)
        self.assertTrue(any(a["key"] == "HOTSPOT:cam1" and a["active"] for a in d["alarms"]))
        self.assertTrue(any(a["key"] == "ANA:mt.inv_temp_status" for a in d["alarms"]))
        self.assertIn("broken.csv", json.load(open(self.cfg["state_file"]))["thermal_sent"])

    def test_2_second_cycle_sends_nothing_new(self):
        up = U.Uploader(self.cfg)
        n = up.cycle()
        self.assertEqual(n, 0)

    def test_3_backfill(self):
        up = U.Uploader(self.cfg)
        self.assertEqual(up.backfill(7), 4)
        hist = [r for r in db()["signal_history"] if r["signal"] == "inv_temp"]
        self.assertTrue(any(r["value"] == 51.2 for r in hist))

    def test_4_helpers(self):
        self.assertEqual(U.to_iso("2026-12-13 12:56:45"), "2026-12-13T12:56:45+07:00")
        self.assertEqual(U.to_iso("2026-12-13T05:56:45Z"), "2026-12-13T12:56:45+07:00")
        self.assertEqual(U.to_iso("13/12/2026 08:00"), "2026-12-13T08:00:00+07:00")
        self.assertEqual(U.to_iso("", "fb"), "fb")
        self.assertIsNone(U.clean_json({"a": [float("nan")]})["a"][0])

    def test_5_dry_run_and_bad_key(self):
        up = U.Uploader(dict(self.cfg, ingest_key="wrong", state_file=os.path.join(self.tmp, "s2.json")))
        with self.assertRaises(RuntimeError) as cm:
            up.post("/api/ingest", {"items": []})
        self.assertIn("401", str(cm.exception))
        dry = U.Uploader(dict(self.cfg, state_file=os.path.join(self.tmp, "s3.json")), dry_run=True)
        self.assertGreater(dry.cycle(), 0)
        self.assertFalse(os.path.exists(os.path.join(self.tmp, "s3.json")))


if __name__ == "__main__":
    unittest.main(verbosity=2)
