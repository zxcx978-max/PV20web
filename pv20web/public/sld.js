import { inverterSleeping } from './analysis.js';
// Single line diagram: PV1–PV4 → MPPT1/2 → inverter → AC bus → meter → grid
import { t, tl } from './i18n.js';
import { S, sv, quality, fmt, esc, openTrend, BY_ID, ageText, fmtDate } from './core.js';

const W = 1280, H = 720;
const STR_Y = [70, 225, 380, 535], STR_H = 120;

function valBox(x, y, id, { w = 150, label = null, unit = null } = {}) {
  const s = BY_ID[id];
  return `<g class="val" data-sig="${id}" transform="translate(${x},${y})" tabindex="0" role="button">
    <rect width="${w}" height="24" rx="3"/>
    <text class="lbl" x="6" y="16">${esc(label ?? tl(s))}</text>
    <text class="num" x="${w - 34}" y="16" text-anchor="end">—</text>
    <text class="unit" x="${w - 30}" y="16">${esc(unit ?? s?.unit ?? '')}</text>
    <text class="q" x="${w + 4}" y="16"></text></g>`;
}
function panelIcon(x, y) {
  let s = `<g class="pvicon" transform="translate(${x},${y})">`;
  for (let r = 0; r < 3; r++) for (let c = 0; c < 6; c++) s += `<rect x="${c * 13}" y="${r * 17}" width="11" height="15"/>`;
  return s + '</g>';
}

function svg() {
  const P = S.data.config.plant, kwpStr = (P.panels_per_string * P.panel_w / 1000).toFixed(2);
  let g = `<svg viewBox="0 0 ${W} ${H}" class="sld" xmlns="http://www.w3.org/2000/svg">
  <defs><pattern id="gridbg" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M20 0H0V20" fill="none" stroke="rgba(120,150,180,.06)"/></pattern></defs>
  <rect width="${W}" height="${H}" fill="url(#gridbg)"/>
  <text class="title" x="20" y="34">${esc(P.name)} · ${P.strings}×${P.panels_per_string}×${P.panel_w} W = ${P.kwp} kWp</text>`;
  // strings
  STR_Y.forEach((y, i) => {
    const n = i + 1;
    g += `<g class="string" data-str="${n}" transform="translate(20,${y})">
      <rect class="box" width="240" height="${STR_H}" rx="4"/>
      ${panelIcon(10, 10)}
      <text class="name" x="96" y="24">PV${n}</text>
      <text class="sub" x="96" y="42">${P.panels_per_string} × ${P.panel_w} W</text>
      <text class="sub" x="96" y="58">${kwpStr} kWp</text>
      <text class="pkw" x="230" y="24" text-anchor="end" data-calc="str${n}_kw">—</text></g>`;
    g += valBox(30, y + 66, `pv${n}_v`, { w: 105, label: 'V' });
    g += valBox(145, y + 66, `pv${n}_i`, { w: 105, label: 'I' });
    g += `<text class="dev" x="30" y="${y + 112}" data-calc="str${n}_dev"></text>`;
  });
  // DC lines string -> MPPT
  const MP = [{ y: 210, s: [1, 2] }, { y: 520, s: [3, 4] }];
  MP.forEach((m, k) => {
    m.s.forEach(n => {
      const y = STR_Y[n - 1] + 40;
      g += `<path class="line dc" data-line="pv${n}" d="M260 ${y} H320 V${m.y + 20} H380"/>`;
    });
    g += `<g class="mppt" transform="translate(380,${m.y - 20})"><rect class="box" width="130" height="80" rx="4"/>
      <text class="name" x="65" y="24" text-anchor="middle">MPPT${k + 1}</text>
      <text class="sub" x="65" y="42" text-anchor="middle">PV${m.s[0]} + PV${m.s[1]}</text>
      <text class="pkw" x="65" y="66" text-anchor="middle" data-calc="mppt${k + 1}_kw">—</text></g>`;
    g += `<path class="line dc" data-line="mppt${k + 1}" d="M510 ${m.y + 20} H540 V${k ? 400 : 320} H580"/>`;
  });
  // inverter
  g += `<g class="inverter" transform="translate(580,240)"><rect class="box" width="210" height="240" rx="6"/>
    <g transform="translate(20,18)"><rect class="sym" width="60" height="60"/><line class="sym" x1="0" y1="60" x2="60" y2="0"/>
      <text class="symt" x="8" y="22">=</text><text class="symt" x="36" y="52">~</text></g>
    <text class="name" x="92" y="36">${esc(t('inverter'))}</text>
    <text class="sub" x="92" y="54">${esc(P.inverter)}</text>
    <text class="state" x="92" y="74" data-calc="inv_state">—</text></g>`;
  g += valBox(592, 340, 'dc_kw', { w: 186, label: t('dc_power') });
  g += valBox(592, 370, 'eff', { w: 186 });
  g += valBox(592, 400, 'inv_temp', { w: 186, label: t('temp') });
  g += valBox(592, 430, 'inv_day_kwh', { w: 186, label: t('energy_today') });
  // AC side
  g += `<path class="line ac" data-line="ac" d="M790 360 H850"/>
    <g class="breaker" transform="translate(850,346)"><rect width="28" height="28" class="cb"/></g>
    <path class="line ac" data-line="ac" d="M878 360 H990"/>
    <g class="meter" transform="translate(1010,360)"><circle r="20" class="sym"/><text class="symt" y="5" text-anchor="middle" style="font-size:11px">kWh</text></g>
    <path class="line ac" data-line="ac" d="M1030 360 H1150"/>
    <g class="gridsym" transform="translate(1170,360)"><circle cx="0" cy="0" r="18" class="sym"/><circle cx="22" cy="0" r="18" class="sym"/>
      <path class="sym" d="M52 -36 L66 36 M80 -36 L66 36 M52 -36 H80 M55 -20 H77 M58 0 H74" fill="none"/></g>
    <text class="name" x="1170" y="410" text-anchor="middle">${esc(t('grid'))}</text>
    <text class="sub" x="1010" y="400" text-anchor="middle">${esc(t('meter'))}</text>
    <text class="sub" x="934" y="342" text-anchor="middle">${esc(t('ac_bus'))}</text>`;
  g += `<g transform="translate(830,440)"><rect class="panel" width="430" height="250" rx="4"/>
     <text class="ptitle" x="12" y="22">AC / Grid</text></g>`;
  [['va', 'vab'], ['vb', 'vbc'], ['vc', 'vca']].forEach(([a, b], i) => {
    g += valBox(842, 476 + i * 30, a, { w: 200 }); g += valBox(1050, 476 + i * 30, `i${a[1]}`, { w: 195 });
  });
  g += valBox(842, 576, 'ac_kw', { w: 200 }); g += valBox(1050, 576, 'q_kvar', { w: 195 });
  g += valBox(842, 606, 'pf', { w: 200 }); g += valBox(1050, 606, 'hz', { w: 195 });
  g += valBox(842, 636, 'plant_total_kwh', { w: 200 }); g += valBox(1050, 636, 'plant_month_kwh', { w: 195, label: t('month_energy') });
  // KPI panel
  g += `<g transform="translate(830,40)"><rect class="panel" width="430" height="270" rx="4"/>
    <text class="ptitle" x="12" y="22">KPI</text>
    ${[['energy_today', 'k_day', 'kWh'], ['forecast_today', 'k_fc', 'kWh'], ['expected_now', 'k_exp', 'kW'], ['deviation', 'k_dev', '%'],
       ['revenue_today', 'k_thb', '฿'], ['health', 'k_health', '/100'], ['pr', 'k_pr', '7 d'], ['next_action', 'k_next', '']]
      .map(([l, id, u], i) => `<g transform="translate(${12 + (i % 2) * 210},${36 + Math.floor(i / 2) * 56})" class="kpi">
        <rect width="200" height="48" rx="3"/><text class="lbl" x="8" y="16">${esc(t(l))}</text>
        <text class="big${id === 'k_next' ? ' small' : ''}" x="8" y="40" data-calc="${id}">—</text><text class="unit" x="192" y="40" text-anchor="end">${u}</text></g>`).join('')}
  </g>
  <text class="hint" x="20" y="${H - 10}">${esc(t('click_trend'))}</text>
  </svg>`;
  return g;
}

function calc() {
  const c = {}, P = S.data.config.plant;
  const sk = n => { const v = sv(`pv${n}_v`), i = sv(`pv${n}_i`); return v !== null && i !== null ? v * i / 1000 : null; };
  const cur = [1, 2, 3, 4].map(n => sv(`pv${n}_i`));
  const med = [...cur].filter(x => x !== null).sort((a, b) => a - b);
  const m = med.length === 4 ? (med[1] + med[2]) / 2 : null;
  for (let n = 1; n <= 4; n++) {
    c[`str${n}_kw`] = sk(n) === null ? '—' : `${fmt(sk(n), 2)} kW`;
    const dev = m && m >= S.data.config.alarms.string_min_current_a ? (cur[n - 1] - m) / m * 100 : null;
    c[`str${n}_dev`] = dev === null ? '' : `Δ ${dev >= 0 ? '+' : ''}${fmt(dev, 1)} %`;
    c[`str${n}_devv`] = dev;
  }
  P.mppt_pairs.forEach(([a, b], k) => { const x = sk(a), y = sk(b); c[`mppt${k + 1}_kw`] = x === null || y === null ? '—' : `${fmt(x + y, 2)} kW`; });
  const ac = sv('ac_kw');
  c.inv_state = ac > 0.05 ? t('running') : t('standby');
  if (sv('inv_state') !== null) c.inv_state += ` (${sv('inv_state')})`;
  const A = S.ana, day = sv('plant_day_kwh');
  c.k_day = fmt(day, 1); c.k_fc = fmt(A['fc.kwh_today'], 1); c.k_exp = fmt(sv('exp_kw') ?? A['perf.kw_expected_now'], 2);
  const exp = sv('exp_kw') ?? A['perf.kw_expected_now'];
  c.k_dev = ac !== null && exp > 0.3 ? `${ac / exp * 100 - 100 >= 0 ? '+' : ''}${fmt(ac / exp * 100 - 100, 1)}` : fmt(A['perf.deviation_pct_today'], 1);
  c.k_thb = fmt(day * (S.data.bundles?.analytics?.tariff || 4.23), 0); c.k_health = fmt(A['mt.health_index'], 0);
  c.k_pr = fmt(A['perf.pr_7d'], 3);
  const code = Math.round(A['mt.next_action_code'] || 0);
  c.k_next = code ? `${t('act_' + code)} ${fmtDate(A['mt.next_action_date'])}` : t('act_0');
  return c;
}

export const sldView = {
  title: 'nav_sld', icon: '⌁',
  render(root) {
    root.innerHTML = `<div class="sld-wrap">${svg()}</div>`;
    root.querySelectorAll('.val').forEach(g => {
      const go = () => openTrend([g.dataset.sig]);
      g.addEventListener('click', go); g.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
    });
    root.querySelectorAll('.string').forEach(g => g.addEventListener('click', () => {
      const n = g.dataset.str; openTrend([`pv${n}_v`, `pv${n}_i`]); }));
    root.querySelector('.inverter').addEventListener('click', () => openTrend(['ac_kw', 'dc_kw', 'exp_kw']));
    this.update();
  },
  update() {
    const root = document.querySelector('.sld'); if (!root) return;
    root.querySelectorAll('.val').forEach(g => {
      const id = g.dataset.sig, s = BY_ID[id], q = quality(id);
      g.querySelector('.num').textContent = fmt(sv(id), s?.dp ?? 1);
      g.setAttribute('class', `val q-${q}`);
      g.querySelector('.q').textContent = q === 'old' ? t('quality_old') : q === 'invalid' ? t('quality_invalid') : '';
    });
    const c = calc();
    root.querySelectorAll('[data-calc]').forEach(e => { e.textContent = c[e.dataset.calc] ?? ''; });
    for (let n = 1; n <= 4; n++) {
      const d = c[`str${n}_devv`], el = root.querySelector(`[data-calc="str${n}_dev"]`);
      el.setAttribute('class', `dev ${d === null ? '' : Math.abs(d) > S.data.config.alarms.string_dev_pct ? 'bad' : Math.abs(d) > 5 ? 'warn' : 'ok'}`);
    }
    const invalid = sv('data_valid') === 0 && !inverterSleeping(S.sig, S.data.config).off, old = quality('ac_kw') === 'old';
    const en = { ac: sv('ac_kw') > 0.05, mppt1: sv('pv1_i') > 0.1 || sv('pv2_i') > 0.1, mppt2: sv('pv3_i') > 0.1 || sv('pv4_i') > 0.1 };
    for (let n = 1; n <= 4; n++) en[`pv${n}`] = sv(`pv${n}_i`) > 0.1;
    root.querySelectorAll('[data-line]').forEach(l => {
      const k = l.dataset.line, cls = l.classList.contains('dc') ? 'dc' : 'ac';
      l.setAttribute('class', `line ${cls} ${invalid ? 'invalid' : old ? 'old' : en[k] ? 'on flow' : 'off'}`);
    });
    root.querySelector('.inverter').classList.toggle('on', en.ac);
    root.querySelector('.cb').classList.toggle('on', en.ac);
    root.querySelectorAll('.string').forEach(g => g.classList.toggle('on', en[`pv${g.dataset.str}`]));
  },
};
