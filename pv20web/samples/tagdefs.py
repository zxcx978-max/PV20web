"""Single source of truth for every SCADA tag of pv20_analytics.

Used by scada_export (CSV), the validator and scada/make_scd_analytics.py (SCD,
mapping, reader SCIL, units/DP SCIL). Change tags only here, then re-run the
generator and re-import the SCD.

Each entry: (tag, unit, dp, bay, description, na_value)
  bay      : group of 5 values = one MMXU LN = one View Builder bay (split later)
  na_value : value written when the analytics cannot compute the tag (no NaN
             is ever written to the CSV)

Dates are YYMMDD numbers (e.g. 261125 = 25 Nov 2026), NOT YYYYMMDD: SYS600
analog values are 32-bit floats and 20261125 is stored as 20261124 (float32
keeps only 24 bits; odd numbers above 16 777 216 are lost). 0 = no date.
Status tags: 0 normal, 1 watch, 2 action, -1 not enough data.
"""

UNIT_NONE = ""

# fmt: off
TAGS = [
    # ---------------- FCAST : forecast ----------------
    ("fc.valid",               "",     0, "FCAST1", "Forecast valid (1 weather API, 0 fallback)", 0),
    ("fc.kwh_today",           "kWh",  1, "FCAST1", "Forecast energy today (P50)", 0),
    ("fc.kwh_today_remaining", "kWh",  1, "FCAST1", "Forecast energy rest of today", 0),
    ("fc.kwh_tomorrow",        "kWh",  1, "FCAST1", "Forecast energy tomorrow (P50)", 0),
    ("fc.kwh_tomorrow_p10",    "kWh",  1, "FCAST1", "Forecast tomorrow P10", 0),
    ("fc.kwh_tomorrow_p90",    "kWh",  1, "FCAST2", "Forecast tomorrow P90", 0),
    ("fc.kw_next_hour",        "kW",   2, "FCAST2", "Forecast mean power next hour", 0),
    ("fc.kwh_next_hour",       "kWh",  2, "FCAST2", "Forecast energy next hour", 0),
    ("fc.kwh_d2",              "kWh",  1, "FCAST2", "Forecast energy day+2", 0),
    ("fc.kwh_d3",              "kWh",  1, "FCAST2", "Forecast energy day+3", 0),
    ("fc.kwh_d4",              "kWh",  1, "FCAST3", "Forecast energy day+4", 0),
    ("fc.kwh_d5",              "kWh",  1, "FCAST3", "Forecast energy day+5", 0),
    ("fc.kwh_d6",              "kWh",  1, "FCAST3", "Forecast energy day+6", 0),
    ("fc.kwh_d7",              "kWh",  1, "FCAST3", "Forecast energy day+7", 0),
    ("fc.model_code",          "",     0, "FCAST3", "Model 1 phys 2 lin 3 gbm 4 gbm_ratio 5 blend 6 sensor 7 gbm_ratio_aer 8 blend_aer", 0),
    # ---------------- PERF : performance ----------------
    ("perf.pr_yesterday",      "",     3, "PERF1",  "PR yesterday (API irradiance)", 0),
    ("perf.pr_7d",             "",     3, "PERF1",  "PR last 7 valid days (median)", 0),
    ("perf.pr_ref",            "",     3, "PERF1",  "Reference PR (P90 clear days)", 0),
    ("perf.expected_kwh_today","kWh",  1, "PERF1",  "Expected energy so far today", 0),
    ("perf.deviation_pct_today","%",   1, "PERF1",  "Actual vs expected so far today", 0),
    ("perf.kw_expected_now",   "kW",   2, "PERF2",  "Expected power now", 0),
    ("perf.expected_kwh_yday", "kWh",  1, "PERF2",  "Expected energy yesterday", 0),
    ("perf.deviation_pct_yday","%",    1, "PERF2",  "Actual vs expected yesterday", 0),
    ("perf.lost_kwh_yday",     "kWh",  1, "PERF2",  "Lost energy yesterday (actionable)", 0),
    ("perf.pr_tc_yesterday",   "",     3, "PERF2",  "Temperature-corrected PR yesterday", 0),
    # ---------------- MAINT : indicators ----------------
    ("mt.soiling_loss_pct",    "%",    1, "MAINT1", "Soiling loss estimate", 0),
    ("mt.soiling_status",      "",     0, "MAINT1", "Soiling status 0/1/2", -1),
    ("mt.soiling_rate_pct_day","%/d",  3, "MAINT1", "Soiling rate per day", 0),
    ("mt.days_since_clean",    "d",    0, "MAINT1", "Days since heavy rain or cleaning", 0),
    ("mt.inv_temp_status",     "",     0, "MAINT1", "Inverter thermal status 0/1/2", -1),
    ("mt.inv_temp_max_7d",     "degC", 1, "MAINT2", "Inverter temperature max 7 days", 0),
    ("mt.eff_7d",              "%",    2, "MAINT2", "Inverter AC/DC efficiency 7 days", 0),
    ("mt.eff_status",          "",     0, "MAINT2", "Efficiency status 0/1/2", -1),
    ("mt.degradation_pct_yr",  "%/yr", 2, "MAINT2", "Degradation per year (low confidence)", 0),
    ("mt.degradation_status",  "",     0, "MAINT2", "Degradation status 0/1/2", -1),
    ("mt.grid_events_7d",      "",     0, "MAINT3", "Grid events / daytime stops 7 days", 0),
    ("mt.grid_status",         "",     0, "MAINT3", "Grid status 0/1/2", -1),
    ("mt.data_complete_pct",   "%",    0, "MAINT3", "Data completeness daytime", 0),
    ("mt.data_status",         "",     0, "MAINT3", "Data status 0/1/2", -1),
    ("mt.health_index",        "",     0, "MAINT3", "Health index 0-100", 0),
    # ---------------- STRING ----------------
    ("mt.str1_dev_pct",        "%",    1, "STRING1", "PV1 current vs median of 4", 0),
    ("mt.str2_dev_pct",        "%",    1, "STRING1", "PV2 current vs median of 4", 0),
    ("mt.str3_dev_pct",        "%",    1, "STRING1", "PV3 current vs median of 4", 0),
    ("mt.str4_dev_pct",        "%",    1, "STRING1", "PV4 current vs median of 4", 0),
    ("mt.string_status",       "",     0, "STRING1", "String status 0/1/2", -1),
    ("mt.str_loss_pct",        "%",    1, "STRING2", "DC output missing from strings", 0),
    ("mt.lost_string_kwh_7d",  "kWh",  1, "STRING2", "Lost by strings 7 days", 0),
    ("mt.lost_soiling_kwh_7d", "kWh",  1, "STRING2", "Lost by soiling 7 days", 0),
    ("mt.lost_downtime_kwh_7d","kWh",  1, "STRING2", "Lost by stops 7 days", 0),
    ("mt.lost_other_kwh_7d",   "kWh",  1, "STRING2", "Unexplained gap 7 days (not actionable)", 0),
    # ---------------- PLAN : planner ----------------
    ("mt.next_action_code",    "",     0, "PLAN1",  "Next task 0 none 1 clean 2 string 3 inverter 4 thermo 5 electrical", 0),
    ("mt.next_action_date",    "",     0, "PLAN1",  "Next task date YYMMDD", 0),
    ("mt.trigger_type",        "",     0, "PLAN1",  "0 none 1 routine 2 loss-justified 3 fault", 0),
    ("mt.next_clean_date",     "",     0, "PLAN1",  "Recommended cleaning date YYMMDD", 0),
    ("mt.clean_wait_rain",     "",     0, "PLAN1",  "1 = wait for forecast rain", 0),
    ("mt.best_shutdown_date",  "",     0, "PLAN2",  "Best shutdown day in 7 days YYMMDD", 0),
    ("mt.best_shutdown_loss_kwh","kWh",1, "PLAN2",  "Energy lost 08-16 on that day", 0),
    ("mt.lost_kwh_7d",         "kWh",  1, "PLAN2",  "Actionable lost energy 7 days", 0),
    ("mt.lost_thb_30d",        "THB",  0, "PLAN2",  "Actionable lost money 30 days", 0),
    ("mt.loss_since_last_thb", "THB",  0, "PLAN2",  "Lost money since last maintenance", 0),
    ("mt.clean_due_days",      "d",    0, "PLAN3",  "Days to routine cleaning", 0),
    ("mt.string_due_days",     "d",    0, "PLAN3",  "Days to routine string check", 0),
    ("mt.inverter_due_days",   "d",    0, "PLAN3",  "Days to routine inverter check", 0),
    ("mt.thermo_due_days",     "d",    0, "PLAN3",  "Days to routine thermography", 0),
    ("mt.electrical_due_days", "d",    0, "PLAN3",  "Days to routine electrical test", 0),
    # ---------------- ANA : health of the analytics itself ----------------
    ("ana.rows",               "",     0, "ANA1",   "Rows in this file (integrity check)", 0),
    ("ana.ok_mask",            "",     0, "ANA1",   "Parts OK bits: 1 perf 2 maint 4 fc 8 plan", 0),
    ("ana.stale",              "",     0, "ANA1",   "1 = file older than 2 h (set by reader)", 0),
    ("ana.age_min",            "min",  0, "ANA1",   "File age in minutes (set by reader)", 0),
    ("ana.run_hhmm",           "",     0, "ANA1",   "Time of the analytics run HHMM", 0),
    # ---------------- AER : aerosol / dust (A4, appended 2026-12) ----------------
    ("wx.aod",                 "",     3, "AER1",   "AOD 550 nm now (CAMS)", -1),
    ("wx.aod_tomorrow",        "",     3, "AER1",   "AOD forecast tomorrow 09-15 mean", -1),
    ("wx.pm25",                "ug/m3",1, "AER1",   "PM2.5 KMUTT sensor (CAMS if no sensor)", -1),
    ("fc.haze_flag",           "",     0, "AER1",   "Tomorrow haze 0 clean 1 normal 2 haze", -1),
    ("wx.aer_source",          "",     0, "AER1",   "Aerosol source 0 CAMS 1 KMUTT sensor 2 fallback", 2),
]

# Bays added after the sensor bays were imported into SYS600. Their rows are at the
# end of TAGS (= end of analytics_tags.csv) and their LN numbers come AFTER the
# sensor bays, so every existing object (PV20C1Q1AM03<n>) keeps its name.
LATE_BAYS = ("AER1",)

# sensor tags live in their own file (60 s reader) but are in the same SCD
SENSOR_TAGS = [
    ("sens.poa_wm2",           "W/m2", 0, "SENSOR1", "Plane-of-array irradiance", 0),
    ("sens.ghi_wm2",           "W/m2", 0, "SENSOR1", "Horizontal irradiance", 0),
    ("sens.module_temp",       "degC", 1, "SENSOR1", "Module back temperature", 0),
    ("sens.ambient_temp",      "degC", 1, "SENSOR1", "Ambient temperature", 0),
    ("sens.humidity",          "%",    0, "SENSOR1", "Relative humidity", 0),
    ("sens.wind",              "m/s",  1, "SENSOR2", "Wind speed", 0),
    ("sens.rain_mm_today",     "mm",   1, "SENSOR2", "Rain today", 0),
    ("sens.soiling_ratio",     "",     3, "SENSOR2", "Soiled / clean reference cell", 0),
    ("perf.pr_now",            "",     3, "SENSOR2", "Instant PR from POA sensor", 0),
    ("perf.kw_expected_sensor","kW",   2, "SENSOR2", "Expected power from POA sensor", 0),
    ("sens.irr_source",        "",     0, "SENSQ1",  "Irradiance source 0 API 1 sensor 2 fallback", 0),
    ("sens.temp_source",       "",     0, "SENSQ1",  "Temperature source 0 API 1 sensor 2 fallback", 0),
    ("sens.status",            "",     0, "SENSQ1",  "Sensor status 0 ok 1 watch 2 bad 3 not installed", 3),
    ("sens.age_s",             "s",    0, "SENSQ1",  "Seconds since last sensor sample", 0),
    ("sens.stale",             "",     0, "SENSQ1",  "1 = sensor file older than 10 min (reader)", 0),
]
# fmt: on

# History trends (Workplace X reads only FTU_TRDn). kind: hourly / daily (12:00 stamp)
# are appended by command procedure ANA_DAY_APP from scada\history\<file>.csv
# (logging off); live = sampled every 300 s from the source tag (+ backfill).
TRENDS = [
    # (FTU no, file/name,     description,                         kind,     HR,     source tag)
    (28, "ANA_FC_HKWH", "Forecast kWh per hour day-ahead (vs TRD22)", "hourly", 20000, "fc.kwh_next_hour"),
    (29, "ANA_EXP_KW",  "Expected kW (vs TRD23)",                      "live",   105120, "perf.kw_expected_now"),
    (30, "ANA_PR_DAY",  "PR daily temperature-corrected",              "daily",  2000,  "perf.pr_tc_yesterday"),
    (31, "ANA_SOIL",    "Soiling loss % daily",                        "daily",  2000,  "mt.soiling_loss_pct"),
    (32, "ANA_HEALTH",  "Health index daily",                          "daily",  2000,  "mt.health_index"),
    (33, "ANA_STR1",    "PV1 deviation % daily",                       "daily",  2000,  "mt.str1_dev_pct"),
    (34, "ANA_STR2",    "PV2 deviation % daily",                       "daily",  2000,  "mt.str2_dev_pct"),
    (35, "ANA_STR3",    "PV3 deviation % daily",                       "daily",  2000,  "mt.str3_dev_pct"),
    (36, "ANA_STR4",    "PV4 deviation % daily",                       "daily",  2000,  "mt.str4_dev_pct"),
    (37, "ANA_FC_DKWH", "Forecast kWh per day day-ahead (vs TRD2)",    "daily",  2000,  "fc.kwh_tomorrow"),
]
SENSOR_TRENDS = [   # created later by CREATE_TRENDS_SENSOR.scil (after installation)
    (38, "SENS_POA",   "POA irradiance W/m2",   "live60", 105120, "sens.poa_wm2"),
    (39, "SENS_TMOD",  "Module temperature",     "live60", 105120, "sens.module_temp"),
    (40, "SENS_PRNOW", "PR now (sensor)",        "live60", 105120, "perf.pr_now"),
    (41, "SENS_SOILR", "Soiling ratio (sensor)", "live60", 105120, "sens.soiling_ratio"),
]

MODEL_CODES = {"physics": 1, "linear": 2, "gbm": 3, "gbm_ratio": 4, "blend": 5, "sensor": 6,
               "gbm_ratio_aer": 7, "blend_aer": 8}

# MMXU slot order: TotW, TotVAr, TotVA, TotPF -> object M03<inst> IX 20..23 ; Hz -> M04<inst> IX 24
SLOTS = [("TotW", "M03", 20), ("TotVAr", "M03", 21), ("TotVA", "M03", 22),
         ("TotPF", "M03", 23), ("Hz", "M04", 24)]


def assign(tags=None):
    """Assign every tag to (LN instance, DO, object type, IX) in bay order.

    Returns list of dicts. LN instance numbers start at 1 and follow bay order;
    each bay holds at most 5 tags.
    """
    rows = []
    if tags is None:
        tags = ([t for t in TAGS if t[3] not in LATE_BAYS] + SENSOR_TAGS
                + [t for t in TAGS if t[3] in LATE_BAYS])
    bays = []
    for t in tags:
        if t[3] not in bays:
            bays.append(t[3])
    for inst, bay in enumerate(bays, start=1):
        items = [t for t in tags if t[3] == bay]
        if len(items) > 5:
            raise ValueError(f"bay {bay} has {len(items)} tags (max 5)")
        for slot, t in zip(SLOTS, items):
            tag, unit, dp, _, desc, na = t
            rows.append({"tag": tag, "unit": unit, "dp": dp, "bay": bay, "desc": desc, "na": na,
                         "inst": inst, "do": slot[0], "otype": slot[1], "ix": slot[2],
                         "sensor": tag in {s[0] for s in SENSOR_TAGS}})
    return rows


def by_tag():
    return {r["tag"]: r for r in assign()}
