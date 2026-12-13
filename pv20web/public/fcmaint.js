// Forecast + Maintenance pages (data: analytics bundle from dashboard.html + analytics tags)
import { t, tl, getLang } from './i18n.js';
import { S, fmt, esc, fmtDate, fmtTime, ageText, bkk, statusColor, chart, timeAxis, C, PALETTE } from './core.js';

const B = () => S.data.bundles?.analytics || null;
const noBundle = root => { root.innerHTML = `<div class="card"><p class="muted">analytics bundle — ${t('no_rows')}</p></div>`; };
const MODEL = { 1: 'physics', 2: 'linear', 3: 'gbm', 4: 'gbm_ratio', 5: 'blend', 6: 'sensor', 7: 'gbm_ratio_aer', 8: 'blend_aer' };
const kpi = (label, val, unit = '', cls = '', sub = '') => `<div class="kpi-card ${cls}"><div class="l">${esc(label)}</div>
  <div class="v">${val}<small>${esc(unit)}</small></div>${sub ? `<div class="s">${sub}</div>` : ''}</div>`;
const ts = s => new Date(s.length <= 10 ? s + 'T00:00:00+07:00' : bkk(s)).getTime();

// =====================================================================
export const forecastView = {
  title: 'nav_forecast', icon: '☀',
  async render(root) {
    const b = B(); if (!b) return noBundle(root);
    const A = S.ana, mm = S.status.model_monitor?.data;
    root.innerHTML = `
      <div class="kpis">
        ${kpi(t('fc_today'), fmt(A['fc.kwh_today'], 1), ' kWh', '', `${t('fc_remaining')} ${fmt(A['fc.kwh_today_remaining'], 1)} kWh`)}
        ${kpi(t('energy_today'), fmt(S.sig.plant_day_kwh?.value, 1), ' kWh', '', `${t('expected_sofar')} ${fmt(A['perf.expected_kwh_today'], 1)} kWh`)}
        ${kpi(t('deviation'), fmt(A['perf.deviation_pct_today'], 1), ' %', Math.abs(A['perf.deviation_pct_today']) > 15 ? 'warn' : '')}
        ${kpi(t('fc_tomorrow'), fmt(A['fc.kwh_tomorrow'], 1), ' kWh', '', `P10 ${fmt(A['fc.kwh_tomorrow_p10'], 1)} – P90 ${fmt(A['fc.kwh_tomorrow_p90'], 1)}`)}
        ${kpi(t('fc_next_hour'), fmt(A['fc.kw_next_hour'], 2), ' kW')}
        ${kpi(t('fc_valid'), A['fc.valid'] === 0 ? t('fc_fallback') : t('fc_api'), '', A['fc.valid'] === 0 ? 'warn' : 'ok',
            `${t('fc_model')}: ${MODEL[Math.round(A['fc.model_code'])] || '—'}`)}
        ${kpi(t('fc_haze'), t('haze_' + Math.max(0, Math.round(A['fc.haze_flag'] ?? 1))), '', A['fc.haze_flag'] >= 2 ? 'warn' : '',
            `AOD ${fmt(A['wx.aod_tomorrow'], 3)} · PM2.5 ${fmt(A['wx.pm25'], 1)}`)}
        ${kpi('PR', fmt(A['perf.pr_7d'], 3), '', '', `ref ${fmt(A['perf.pr_ref'], 3)} · ${t('h') === 'h' ? 'yday' : 'เมื่อวาน'} ${fmt(A['perf.pr_yesterday'], 3)}`)}
      </div>
      <p class="muted small">analytics: ${esc(b.generated || '')} · ${ageText(bkk(b.generated))}</p>
      <div class="grid2">
        <div class="card"><h3>${t('today_hourly')}</h3><div class="chart-box"><canvas id="cToday"></canvas></div></div>
        <div class="card"><h3>${t('next7')}</h3><div class="chart-box"><canvas id="cDays"></canvas></div></div>
        <div class="card span2"><h3>${t('next192')}</h3><div class="chart-box"><canvas id="c192"></canvas></div></div>
        <div class="card span2"><h3>${t('actual_vs_expected')}</h3><div class="chart-box"><canvas id="cHist"></canvas></div></div>
        <div class="card"><h3>${t('backtest')}</h3><div class="tbl-wrap" id="bt"></div></div>
        <div class="card"><h3>${t('model_monitor')}</h3>${mm ? `<table class="kv">
          <tr><th>${t('drift')}</th><td class="${mm.drift ? 'bad' : 'ok'}">${mm.drift ? 'DRIFT' : 'OK'} · ${esc(mm.why || '')}</td></tr>
          <tr><th>MAE daily (live)</th><td>${fmt(mm.mae_daily, 2)} kWh</td></tr>
          <tr><th>MAE daily (backtest)</th><td>${fmt(mm.backtest_mae_daily, 2)} kWh</td></tr>
          <tr><th>MAE ratio</th><td class="${mm.mae_ratio > 1.5 ? 'warn' : ''}">${fmt(mm.mae_ratio, 2)}</td></tr>
          <tr><th>Bias</th><td>${fmt(mm.bias_pct, 1)} %</td></tr>
          <tr><th>${t('days')}</th><td>${mm.days ?? '—'}</td></tr>
          <tr><th>${t('time')}</th><td>${fmtTime(bkk(mm.at))}</td></tr></table>` : `<p class="muted">${t('no_rows')}</p>`}
          <h3 style="margin-top:14px">${t('tasks')}</h3><div id="hb"></div></div>
      </div>`;
    this.charts(root, b);
    this.tables(root, b);
  },
  async charts(root, b) {
    // today: forecast band + actual hourly mean from history
    const day = b.fc_hourly[0][0].slice(0, 10);
    const todayRows = b.fc_hourly.filter(r => r[0].startsWith(day));
    const from = ts(day), to = from + 864e5;
    const h = await S.src.history(['ac_kw'], from, Math.min(to, Date.now()));
    const hourly = new Map();
    for (const [x, y] of h.ac_kw || []) { const k = Math.floor((x - from) / 36e5); const a = hourly.get(k) || [0, 0]; a[0] += y; a[1]++; hourly.set(k, a); }
    const isToday = new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10) === day;
    chart(root.querySelector('#cToday'), { data: { labels: todayRows.map(r => r[0].slice(11, 16)), datasets: [
      { type: 'line', label: 'P90', data: todayRows.map(r => r[3]), borderWidth: 0, pointRadius: 0, fill: '+1', backgroundColor: 'rgba(74,168,255,.18)' },
      { type: 'line', label: 'P10', data: todayRows.map(r => r[1]), borderWidth: 0, pointRadius: 0, fill: false },
      { type: 'line', label: 'P50', data: todayRows.map(r => r[2]), borderColor: C.blue, pointRadius: 0, borderWidth: 2 },
      { type: 'bar', label: `${t('actual')}${isToday ? '' : ' (' + t('demo') + ')'}`, data: todayRows.map((_, i) => hourly.has(i) ? hourly.get(i)[0] / hourly.get(i)[1] : null),
        backgroundColor: 'rgba(61,220,132,.65)' }] },
      options: { scales: { y: { title: { display: true, text: 'kW' }, beginAtZero: true } },
        plugins: { legend: { labels: { filter: i => i.text !== 'P10' } } } } });
    // 8 days with rain
    const rain = b.days_rain || {};
    chart(root.querySelector('#cDays'), { data: { labels: b.fc_daily.map(r => fmtDate(r[0])), datasets: [
      { type: 'bar', label: t('band'), data: b.fc_daily.map(r => [r[1], r[3]]), backgroundColor: 'rgba(74,168,255,.25)', yAxisID: 'y' },
      { type: 'line', label: 'P50', data: b.fc_daily.map(r => r[2]), borderColor: C.blue, backgroundColor: C.blue, yAxisID: 'y' },
      { type: 'bar', label: t('rain'), data: b.fc_daily.map(r => rain[r[0]] ?? null), backgroundColor: 'rgba(52,211,224,.6)', yAxisID: 'y2', barPercentage: 0.35 }] },
      options: { scales: { y: { title: { display: true, text: 'kWh' }, beginAtZero: true },
        y2: { position: 'right', title: { display: true, text: 'mm' }, grid: { display: false }, beginAtZero: true } } } });
    // 192 h
    const r192 = b.fc_hourly.map(r => ({ x: ts(r[0]), p10: r[1], p50: r[2], p90: r[3] }));
    chart(root.querySelector('#c192'), { type: 'line', data: { datasets: [
      { label: 'P90', data: r192.map(r => ({ x: r.x, y: r.p90 })), pointRadius: 0, borderWidth: 0, fill: '+1', backgroundColor: 'rgba(74,168,255,.18)' },
      { label: 'P10', data: r192.map(r => ({ x: r.x, y: r.p10 })), pointRadius: 0, borderWidth: 0 },
      { label: 'P50', data: r192.map(r => ({ x: r.x, y: r.p50 })), pointRadius: 0, borderColor: C.blue, borderWidth: 1.6 }] },
      options: { parsing: false, scales: { x: timeAxis(), y: { title: { display: true, text: 'kW' }, beginAtZero: true } },
        plugins: { legend: { labels: { filter: i => i.text !== 'P10' } } } } });
    // daily actual vs expected, last 90 days
    const kwh = (b.hist?.kwh || []).slice(-90), exp = new Map((b.hist?.expected || []).map(r => [r[0], r[1]]));
    chart(root.querySelector('#cHist'), { data: { labels: kwh.map(r => fmtDate(r[0])), datasets: [
      { type: 'bar', label: t('actual'), data: kwh.map(r => r[1]), backgroundColor: 'rgba(61,220,132,.6)' },
      { type: 'line', label: t('expected'), data: kwh.map(r => exp.get(r[0]) ?? null), borderColor: C.amber, pointRadius: 0, borderWidth: 1.5 }] },
      options: { scales: { y: { title: { display: true, text: 'kWh' }, beginAtZero: true }, x: { ticks: { maxTicksLimit: 12 } } } } });
  },
  tables(root, b) {
    const bt = b.backtest || [];
    const best = {};
    for (const r of bt) { const k = r.level + r.season; if (!best[k] || r.MAE < best[k].MAE) best[k] = r; }
    root.querySelector('#bt').innerHTML = `<table class="tbl"><thead><tr><th>${t('level')}</th><th>${t('season')}</th><th>${t('model')}</th>
      <th>n</th><th>MAE</th><th>RMSE</th><th>MAPE %</th><th>bias</th></tr></thead><tbody>${bt.map(r => `<tr class="${best[r.level + r.season] === r ? 'hl' : ''}">
      <td>${r.level}</td><td>${r.season}</td><td>${r.model}${best[r.level + r.season] === r ? ` ★` : ''}</td><td>${r.n}</td><td>${fmt(r.MAE, 2)}</td>
      <td>${fmt(r.RMSE, 2)}</td><td>${fmt(r.MAPE, 1)}</td><td>${fmt(r.bias, 2)}</td></tr>`).join('')}</tbody></table>`;
    const hb = S.status.heartbeat?.data || {};
    root.querySelector('#hb').innerHTML = taskTable(hb);
  },
};

export function taskTable(hb) {
  const rows = Object.entries(hb);
  if (!rows.length) return `<p class="muted">${t('no_rows')}</p>`;
  return `<table class="tbl"><thead><tr><th>task</th><th>${t('last_seen')}</th><th>rc</th><th>${t('fails')}</th><th>s</th><th>${t('model')}</th></tr></thead>
    <tbody>${rows.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${fmtTime(bkk(v.last_ok))} <span class="muted">(${ageText(bkk(v.last_ok))})</span></td>
    <td class="${v.last_rc ? 'bad' : 'ok'}">${v.last_rc ?? '—'}</td><td class="${v.fails_in_row ? 'bad' : ''}">${v.fails_in_row ?? '—'}</td>
    <td>${fmt(v.duration_s, 1)}</td><td class="small">${esc(v.model_version || '')}</td></tr>`).join('')}</tbody></table>`;
}

// =====================================================================
const IND = [
  ['mt.string_status', ['สตริง PV1–PV4', 'Strings PV1–PV4'], a => `PV1 ${fmt(a['mt.str1_dev_pct'], 1)} · PV2 ${fmt(a['mt.str2_dev_pct'], 1)} · PV3 ${fmt(a['mt.str3_dev_pct'], 1)} · PV4 ${fmt(a['mt.str4_dev_pct'], 1)} %`],
  ['mt.soiling_status', ['ฝุ่นบนแผง', 'Soiling'], a => `${fmt(a['mt.soiling_loss_pct'], 1)} % · ${fmt(a['mt.days_since_clean'], 0)} d`],
  ['mt.eff_status', ['ประสิทธิภาพอินเวอร์เตอร์', 'Inverter efficiency'], a => `${fmt(a['mt.eff_7d'], 2)} % (7 d)`],
  ['mt.inv_temp_status', ['อุณหภูมิอินเวอร์เตอร์', 'Inverter temperature'], a => `max ${fmt(a['mt.inv_temp_max_7d'], 1)} °C (7 d)`],
  ['mt.grid_status', ['กริด / หยุดกลางวัน', 'Grid / daytime stops'], a => `${fmt(a['mt.grid_events_7d'], 0)} / 7 d`],
  ['mt.data_status', ['ความครบของข้อมูล', 'Data completeness'], a => `${fmt(a['mt.data_complete_pct'], 0)} %`],
  ['mt.degradation_status', ['การเสื่อมสภาพ', 'Degradation'], a => `${fmt(a['mt.degradation_pct_yr'], 2)} %/yr`],
];

export const maintView = {
  title: 'nav_maint', icon: '🔧',
  render(root) {
    const b = B(); if (!b) return noBundle(root);
    const A = S.ana, L = getLang() === 'en' ? 1 : 0;
    const hi = A['mt.health_index'] ?? 0;
    const code = Math.round(A['mt.next_action_code'] || 0), trig = Math.round(A['mt.trigger_type'] || 0);
    const ev = S.status.maint_events?.data?.rows || [];
    root.innerHTML = `
      <div class="grid3">
        <div class="card health"><h3>${t('health')}</h3>
          <div class="ring" style="--p:${hi}"><span>${fmt(hi, 0)}</span></div>
          <div class="next ${trig === 3 ? 'bad' : trig ? 'warn' : 'ok'}"><b>${t('next_action')}:</b> ${t('act_' + code)} · ${fmtDate(A['mt.next_action_date'])}
            <br><small>${t('trigger')}: ${t('tr_' + trig)}</small></div>
          <table class="kv small">
            <tr><th>${t('best_shutdown')}</th><td>${fmtDate(A['mt.best_shutdown_date'])} (${fmt(A['mt.best_shutdown_loss_kwh'], 1)} kWh)</td></tr>
            <tr><th>${t('lost_7d')}</th><td>${fmt(A['mt.lost_kwh_7d'], 1)} kWh</td></tr>
            <tr><th>${t('lost_thb_30d')}</th><td>${fmt(A['mt.lost_thb_30d'], 0)} ฿</td></tr></table></div>
        <div class="card"><h3>${t('indicators')}</h3><div class="ind-grid">
          ${IND.map(([tag, name, val]) => { const s = A[tag]; return `<div class="ind ${statusColor(s)}"><i></i><div><b>${esc(name[L])}</b>
            <span>${val(A)}</span></div><em>${t('st_' + (s === undefined ? -1 : Math.round(s)))}</em></div>`; }).join('')}
          </div>
          <h3 style="margin-top:12px">${t('analytics_summary')}</h3>
          <ul class="sumlist">${(b.status || []).map(s => `<li class="${statusColor(s.status)}"><i></i><b>${esc(s.label)}</b> ${esc(s.value)}</li>`).join('')}</ul></div>
      </div>
      <div class="grid2">
        <div class="card"><h3>${t('string_dev')}</h3><div class="chart-box short"><canvas id="cDev"></canvas></div></div>
        <div class="card"><h3>${t('lost_7d')}</h3><div class="chart-box short"><canvas id="cLost7"></canvas></div></div>
        <div class="card span2"><h3>${t('plan')}</h3><div class="tbl-wrap">${planTable(b.plan || [])}</div></div>
        <div class="card"><h3>${t('lost_monthly')}</h3><div class="chart-box"><canvas id="cLostM"></canvas></div></div>
        <div class="card"><h3>${t('string_dev_hist')}</h3><div class="chart-box"><canvas id="cStrH"></canvas></div></div>
        <div class="card"><h3>${t('pr_soiling')}</h3><div class="chart-box"><canvas id="cPR"></canvas></div></div>
        <div class="card"><h3>${t('maint_events')}</h3><div class="tbl-wrap scroll">${ev.length ? `<table class="tbl"><thead><tr><th>${t('indicator')}</th>
          <th>${t('start')}</th><th>${t('end')}</th><th>${t('days')}</th><th>${t('lost_kwh')}</th></tr></thead><tbody>${ev.slice().reverse().map(r =>
          `<tr><td>${esc(r.indicator)}</td><td>${fmtDate(r.start)}</td><td>${fmtDate(r.end)}</td><td>${r.days}</td><td>${fmt(r.lost_kwh, 1)}</td></tr>`).join('')}</tbody></table>`
          : `<p class="muted">${t('no_rows')}</p>`}</div>
          <h3 style="margin-top:12px">${t('due_routine')}</h3><table class="kv small">${['clean', 'string', 'inverter', 'thermo', 'electrical'].map((k, i) =>
            `<tr><th>${t('act_' + (i + 1))}</th><td class="${A[`mt.${k}_due_days`] < 0 ? 'warn' : ''}">${fmt(A[`mt.${k}_due_days`], 0)} ${t('d')}</td></tr>`).join('')}</table></div>
      </div>`;
    this.charts(root, b);
  },
  charts(root, b) {
    const A = S.ana, lim = S.data.config.alarms.string_dev_pct;
    const dev = [1, 2, 3, 4].map(n => A[`mt.str${n}_dev_pct`] ?? 0);
    chart(root.querySelector('#cDev'), { type: 'bar', data: { labels: ['PV1', 'PV2', 'PV3', 'PV4'], datasets: [{ label: '%', data: dev,
      backgroundColor: dev.map(d => Math.abs(d) > lim ? C.red : Math.abs(d) > 5 ? C.amber : C.green) }] },
      options: { indexAxis: 'y', plugins: { legend: { display: false } }, scales: { x: { min: -Math.max(20, lim + 5), max: Math.max(20, lim + 5), title: { display: true, text: '%' } } } } });
    const l7 = [A['mt.lost_string_kwh_7d'], A['mt.lost_soiling_kwh_7d'], A['mt.lost_downtime_kwh_7d'], A['mt.lost_other_kwh_7d']];
    chart(root.querySelector('#cLost7'), { type: 'doughnut', data: { labels: [t('l_string'), t('l_soiling'), t('l_downtime'), t('l_other')],
      datasets: [{ data: l7, backgroundColor: [C.purple, C.amber, C.red, C.grey], borderWidth: 0 }] },
      options: { interaction: {}, plugins: { legend: { position: 'right' }, tooltip: { callbacks: { label: c => `${c.label}: ${fmt(c.raw, 1)} kWh` } } } } });
    const lm = b.lost_monthly || [];
    chart(root.querySelector('#cLostM'), { type: 'bar', data: { labels: lm.map(r => r[0]), datasets: [
      [t('l_string'), C.purple], [t('l_soiling'), C.amber], [t('l_downtime'), C.red], [t('l_other'), C.grey]].map(([label, c], i) =>
      ({ label, data: lm.map(r => r[i + 1]), backgroundColor: c })) },
      options: { scales: { x: { stacked: true }, y: { stacked: true, title: { display: true, text: 'kWh' } } } } });
    const H = b.hist || {};
    const series = (k, n = 180) => (H[k] || []).slice(-n).map(([d, v]) => ({ x: ts(d), y: v }));
    chart(root.querySelector('#cStrH'), { type: 'line', data: { datasets: [1, 2, 3, 4].map(n => ({ label: `PV${n}`, data: series(`str${n}`),
      borderColor: PALETTE[n - 1], pointRadius: 0, borderWidth: 1.3 })) },
      options: { parsing: false, scales: { x: timeAxis({ time: { unit: 'month' } }), y: { title: { display: true, text: '%' } } } } });
    chart(root.querySelector('#cPR'), { type: 'line', data: { datasets: [
      { label: 'PR (temp-corr.)', data: series('pr_tc'), borderColor: C.blue, pointRadius: 0, borderWidth: 1.2 },
      { label: 'PR ref', data: series('pr_ref'), borderColor: C.green, pointRadius: 0, borderWidth: 1.2, borderDash: [4, 3] },
      { label: `${t('l_soiling')} %`, data: series('soiling'), borderColor: C.amber, pointRadius: 0, borderWidth: 1.2, yAxisID: 'y2' }] },
      options: { parsing: false, scales: { x: timeAxis({ time: { unit: 'month' } }), y: { min: 0, max: 1.3 },
        y2: { position: 'right', grid: { display: false }, title: { display: true, text: '%' } } } } });
  },
};

function planTable(plan) {
  if (!plan.length) return `<p class="muted">${t('no_rows')}</p>`;
  return `<table class="tbl plan"><thead><tr><th>#</th><th>${t('task')}</th><th>${t('trigger')}</th><th>${t('recommended')}</th>
    <th>${t('last_done')}</th><th>${t('due_days')}</th><th>${t('value_thb')}</th><th>${t('cost_thb')}</th><th>${t('shutdown')}</th>
    <th>${t('est_loss')}</th><th>${t('note')}</th></tr></thead><tbody>${plan.map(p => { const tr = Math.round(+p.trigger_type);
      return `<tr class="tr${tr}"><td>${esc(p.code)}</td><td>${getLang() === 'en' ? t('act_' + p.code) : esc(p.name_th)}</td>
      <td><span class="pill ${tr === 3 ? 'bad' : tr ? 'warn' : 'ok'}">${t('tr_' + tr)}</span></td><td><b>${fmtDate(p.recommended)}</b></td>
      <td>${fmtDate(p.last_done)}</td><td class="${+p.due_days < 0 ? 'warn' : ''}">${fmt(p.due_days, 0)}</td><td>${fmt(p.value_thb, 0)}</td>
      <td>${fmt(p.cost_thb, 0)}</td><td>${p.shutdown === 'True' || p.shutdown === true ? t('yes') : t('no')}</td><td>${fmt(p.est_loss_kwh, 1)}</td>
      <td class="note">${esc(p.note)}</td></tr>`; }).join('')}</tbody></table>`;
}
