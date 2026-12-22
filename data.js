/* =========================================================
   Données partagées par les 3 maquettes — Wind Forecast Mauritius
   Sources gratuites, sans clé, mises à jour à chaque ouverture :
   - Open-Meteo Forecast : vent, rafales, direction, météo (7 jours)
   - Open-Meteo Marine   : hauteur d'eau (marée estimée), houle
   - GDACS (ONU / UE)    : cyclones tropicaux actifs
   ========================================================= */

const TZ = 'Indian/Mauritius';
const APP_NAME = 'Wind Forecast Mauritius';

/* ---------- Langue (FR / EN), mémorisée dans le navigateur ---------- */
const LANG = (() => { try { return localStorage.getItem('wfm-lang') || 'fr'; } catch (e) { return 'fr'; } })();
const EN = LANG === 'en';
const T = (fr, en) => (EN ? en : fr);
const KN = T('nds', 'kts');
document.documentElement.lang = LANG;
function setLang(l) { try { localStorage.setItem('wfm-lang', l); } catch (e) {} location.reload(); }
/* Lien vers l'autre version (site ordinateur / appli téléphone), mémorisé par index.html */
function viewSwitch(to) {
  return to === 'app'
    ? `<a class="view-switch" href="index.html?v=app">📱 ${T('Version appli', 'App version')}</a>`
    : `<a class="view-switch" href="index.html?v=site">🖥️ ${T('Version site', 'Website version')}</a>`;
}
/* Petit sélecteur FR | EN pour le pied de page */
function langToggle(style = '') {
  return `<span class="lang-toggle" style="${style}">
    <button onclick="setLang('fr')" class="${EN ? '' : 'on'}">FR</button><button onclick="setLang('en')" class="${EN ? 'on' : ''}">EN</button></span>`;
}

const SPOTS = [
  { id: 'anse',  name: 'Anse la Raie',    zone: T('Nord', 'North'),          lat: -19.993, lon: 57.627,
    holfuy: 1329, live: { id: 26539, name: T('La Tour (iWind)', 'The Tower (iWind)') }, note: T('Lagon plat, idéal débutants', 'Flat lagoon, ideal for beginners') },
  { id: 'morne', name: 'Le Morne',        zone: T('Sud-Ouest', 'South-West'), lat: -20.455, lon: 57.315,
    live: { id: 211, name: 'Le Morne (iWind)' }, note: T('Lagon + One Eye (vagues)', 'Lagoon + One Eye (waves)') },
  { id: 'poste', name: 'Poste Lafayette', zone: T('Est', 'East'),             lat: -20.130, lon: 57.752,
    wgStation: 15322, note: T('Côte au vent, plus fort et plus haché', 'Windward coast, stronger and choppier') },
];

const MAURITIUS = { lat: -20.2, lon: 57.55 };

const LINKS = {
  windguru: 'https://www.windguru.cz/207023',
  holfuy:   'https://holfuy.com/en/weather/1329',
  windy:    'https://www.windy.com/-20.2/57.55?wind,-20.2,57.55,10',
  mms:      'http://metservice.intnet.mu/',
  mmsCyclone: 'http://metservice.intnet.mu/cyclone-bulletin-english.php',
};

/* ---------- Helpers d'affichage ---------- */

const DIRS = EN ? ['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW']
                : ['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSO','SO','OSO','O','ONO','NO','NNO'];
const DIR_LONG = EN ? {
  N:'North', NNE:'North-North-East', NE:'North-East', ENE:'East-North-East', E:'East', ESE:'East-South-East',
  SE:'South-East', SSE:'South-South-East', S:'South', SSW:'South-South-West', SW:'South-West', WSW:'West-South-West',
  W:'West', WNW:'West-North-West', NW:'North-West', NNW:'North-North-West',
} : {
  N:'Nord', NNE:'Nord-Nord-Est', NE:'Nord-Est', ENE:'Est-Nord-Est', E:'Est', ESE:'Est-Sud-Est',
  SE:'Sud-Est', SSE:'Sud-Sud-Est', S:'Sud', SSO:'Sud-Sud-Ouest', SO:'Sud-Ouest', OSO:'Ouest-Sud-Ouest',
  O:'Ouest', ONO:'Ouest-Nord-Ouest', NO:'Nord-Ouest', NNO:'Nord-Nord-Ouest',
};
const dirLabel = deg => DIRS[Math.round(((deg % 360) + 360) % 360 / 22.5) % 16];
const dirLong  = deg => DIR_LONG[dirLabel(deg)];

/* Note "kite" en nœuds (moyenne) */
function rate(kn) {
  if (kn == null) return { key: 'na', label: '—', color: '#94a3b8' };
  if (kn < 11)  return { key: 'flat',   label: T('Trop faible', 'Too light'), color: '#94a3b8' };
  if (kn < 15)  return { key: 'light',  label: T('Léger', 'Light'), color: '#38bdf8' };
  if (kn < 20)  return { key: 'good',   label: T('Bon', 'Good'), color: '#22c55e' };
  if (kn < 26)  return { key: 'great',  label: T('Top', 'Epic'), color: '#16a34a' };
  if (kn < 32)  return { key: 'strong', label: T('Fort', 'Strong'), color: '#f59e0b' };
  return              { key: 'storm',  label: T('Très fort', 'Very strong'),   color: '#ef4444' };
}
/* Couleur continue pour les graphes / barres */
function windColor(kn) {
  const stops = [[0,'#cbd5e1'],[8,'#7dd3fc'],[12,'#38bdf8'],[16,'#22c55e'],[22,'#16a34a'],[27,'#f59e0b'],[33,'#ef4444'],[40,'#a21caf']];
  for (let i = stops.length - 1; i >= 0; i--) if (kn >= stops[i][0]) return stops[i][1];
  return stops[0][1];
}
/* Taille d'aile conseillée (rider ~75 kg) — indicatif */
function kiteSize(kn) {
  if (kn < 11) return '—';
  if (kn < 14) return '14–17 m²';
  if (kn < 17) return '12–14 m²';
  if (kn < 21) return '10–12 m²';
  if (kn < 25) return '8–10 m²';
  if (kn < 30) return '7–8 m²';
  return '5–7 m²';
}

const WMO_EN = {
  0:['Clear sky','☀️'],1:['Mostly clear','🌤️'],2:['Partly cloudy','⛅'],3:['Overcast','☁️'],
  45:['Fog','🌫️'],48:['Fog','🌫️'],51:['Drizzle','🌦️'],53:['Drizzle','🌦️'],55:['Drizzle','🌦️'],
  61:['Light rain','🌧️'],63:['Rain','🌧️'],65:['Heavy rain','🌧️'],80:['Showers','🌦️'],81:['Showers','🌦️'],
  82:['Heavy showers','⛈️'],95:['Thunderstorm','⛈️'],96:['Thunderstorm','⛈️'],99:['Thunderstorm','⛈️'],
};
const WMO = EN ? WMO_EN : {
  0:['Ciel dégagé','☀️'],1:['Plutôt dégagé','🌤️'],2:['Partiellement nuageux','⛅'],3:['Couvert','☁️'],
  45:['Brouillard','🌫️'],48:['Brouillard','🌫️'],51:['Bruine','🌦️'],53:['Bruine','🌦️'],55:['Bruine','🌦️'],
  61:['Pluie faible','🌧️'],63:['Pluie','🌧️'],65:['Forte pluie','🌧️'],80:['Averses','🌦️'],81:['Averses','🌦️'],
  82:['Fortes averses','⛈️'],95:['Orage','⛈️'],96:['Orage','⛈️'],99:['Orage','⛈️'],
};
const wx = code => WMO[code] || ['—','🌡️'];

const fmtTime = iso => iso ? (EN ? iso.slice(11, 16) : iso.slice(11, 16).replace(':', 'h')) : '—';
/* '12h32' (format Météo Maurice) → '12:32' en anglais */
const hTime = t => t ? (EN ? t.replace('h', ':') : t) : '—';
const DAYS = EN ? ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'] : ['Dim','Lun','Mar','Mer','Jeu','Ven','Sam'];
const DAYS_LONG = EN ? ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'] : ['Dimanche','Lundi','Mardi','Mercredi','Jeudi','Vendredi','Samedi'];
const MONTHS = EN ? ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'] : ['janv.','févr.','mars','avr.','mai','juin','juil.','août','sept.','oct.','nov.','déc.'];
function dayName(dateStr, long = false) {
  const d = new Date(dateStr + 'T12:00:00');
  return (long ? DAYS_LONG : DAYS)[d.getDay()];
}
function dateLong(dateStr) {
  const d = new Date(dateStr + 'T12:00:00');
  return EN ? `${DAYS_LONG[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}` : `${DAYS_LONG[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}
/* Heure locale Maurice "YYYY-MM-DDTHH" */
function nowMU() {
  const s = new Date().toLocaleString('sv-SE', { timeZone: TZ });
  return s.replace(' ', 'T').slice(0, 13);
}

/* ---------- Marées : extrema de la hauteur d'eau horaire ---------- */
function tideExtrema(times, levels) {
  const out = [];
  for (let i = 1; i < levels.length - 1; i++) {
    const a = levels[i - 1], b = levels[i], c = levels[i + 1];
    if (a == null || b == null || c == null) continue;
    const isMax = b > a && b >= c, isMin = b < a && b <= c;
    if (!isMax && !isMin) continue;
    // interpolation parabolique pour une heure à la minute près
    const denom = a - 2 * b + c;
    const off = denom !== 0 ? 0.5 * (a - c) / denom : 0;
    const h = b - 0.25 * (a - c) * off;
    const base = new Date(times[i] + ':00Z').getTime() + off * 3600e3;
    const iso = new Date(base).toISOString().slice(0, 16);
    out.push({ type: isMax ? 'high' : 'low', time: iso, h: +h.toFixed(2) });
  }
  return out;
}

/* ---------- Chargement ---------- */
async function getJSON(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(url + ' → ' + r.status);
  return r.json();
}

async function loadForecast() {
  const lat = SPOTS.map(s => s.lat).join(','), lon = SPOTS.map(s => s.lon).join(',');
  const fUrl = 'https://api.open-meteo.com/v1/forecast?latitude=' + lat + '&longitude=' + lon +
    '&current=wind_speed_10m,wind_gusts_10m,wind_direction_10m,temperature_2m,weather_code' +
    '&hourly=wind_speed_10m,wind_gusts_10m,wind_direction_10m,temperature_2m,weather_code,precipitation_probability,cloud_cover' +
    '&daily=weather_code,temperature_2m_max,temperature_2m_min,wind_speed_10m_max,wind_gusts_10m_max,wind_direction_10m_dominant,sunrise,sunset,uv_index_max,precipitation_probability_max' +
    '&wind_speed_unit=kn&timezone=' + encodeURIComponent(TZ) + '&forecast_days=7';
  const mUrl = 'https://marine-api.open-meteo.com/v1/marine?latitude=' + lat + '&longitude=' + lon +
    '&hourly=sea_level_height_msl,wave_height,wave_period,wave_direction' +
    '&daily=wave_height_max&timezone=' + encodeURIComponent(TZ) + '&forecast_days=7';

  const [f, m, live] = await Promise.all([getJSON(fUrl), getJSON(mUrl).catch(() => null), loadLive()]);
  const fetchedAt = Date.now();
  const fArr = Array.isArray(f) ? f : [f];
  const mArr = m ? (Array.isArray(m) ? m : [m]) : [];
  const now = nowMU();

  return SPOTS.map((spot, i) => {
    const F = fArr[i], M = mArr[i];
    const H = F.hourly, D = F.daily;
    const hours = H.time.map((t, k) => ({
      time: t, kn: H.wind_speed_10m[k], gust: H.wind_gusts_10m[k], dir: H.wind_direction_10m[k],
      temp: H.temperature_2m[k], code: H.weather_code[k], rain: H.precipitation_probability[k],
      cloud: H.cloud_cover[k],
      wave: M ? M.hourly.wave_height[k] : null, level: M ? M.hourly.sea_level_height_msl[k] : null,
    }));
    const tides = M ? tideExtrema(M.hourly.time, M.hourly.sea_level_height_msl) : [];
    const days = D.time.map((d, k) => {
      const dh = hours.filter(h => h.time.startsWith(d));
      const session = dh.filter(h => +h.time.slice(11, 13) >= 8 && +h.time.slice(11, 13) <= 17);
      const avg = session.reduce((s, h) => s + h.kn, 0) / (session.length || 1);
      const kitable = session.filter(h => h.kn >= 14).length;
      return {
        date: d, code: D.weather_code[k], tmax: D.temperature_2m_max[k], tmin: D.temperature_2m_min[k],
        knMax: D.wind_speed_10m_max[k], gustMax: D.wind_gusts_10m_max[k], dir: D.wind_direction_10m_dominant[k],
        sunrise: D.sunrise[k], sunset: D.sunset[k], uv: D.uv_index_max[k], rain: D.precipitation_probability_max[k],
        waveMax: M ? M.daily.wave_height_max[k] : null,
        knAvg: +avg.toFixed(1), kitableHours: kitable, hours: dh,
        tides: tides.filter(t => t.time.startsWith(d)),
      };
    });
    const nowH = hours.find(h => h.time.startsWith(now)) || hours[0];
    const L = live[spot.id];
    const fresh = L && (fetchedAt - L.at) < 45 * 60e3;
    const forecastNow = {
      kn: F.current.wind_speed_10m, gust: F.current.wind_gusts_10m, dir: F.current.wind_direction_10m,
      at: new Date(F.current.time + ':00+04:00').getTime(),
    };
    return {
      ...spot,
      live: L || null,
      forecastNow,
      fetchedAt,
      current: {
        ...(fresh ? { kn: L.kn, gust: L.gust, dir: L.dir, at: L.at, source: 'live', sourceName: spot.live.name }
                  : { ...forecastNow, source: 'forecast', sourceName: T('Prévision Open-Meteo', 'Open-Meteo forecast') }),
        stale: !!(L && !fresh),
        temp: F.current.temperature_2m, code: F.current.weather_code, time: F.current.time,
        wave: nowH.wave, level: nowH.level,
      },
      hours, days, tides,
      nextTides: tides.filter(t => t.time >= now).slice(0, 4),
    };
  });
}

/* Mesures en direct des stations iWind (vent en nœuds, mesure toutes les 5 à 10 min) */
async function loadLive() {
  const out = {};
  await Promise.all(SPOTS.filter(s => s.live).map(async s => {
    try {
      const r = await fetch('https://www.iwind.at/spot/' + s.live.id + '?hours=2', { headers: { Accept: 'application/json' }, cache: 'no-store' });
      if (!r.ok) return;
      const j = await r.json();
      const pts = (j.data || []).filter(d => d.wind != null);
      if (!pts.length) return;
      const last = pts[pts.length - 1];
      out[s.id] = {
        kn: last.wind, gust: last.gusts ?? last.wind, dir: last.direction_deg ?? last.direction,
        maxGust: last.maxgusts, temp: last.temperature, at: last.measured_at_utc_epoch * 1000,
        history: pts.map(d => ({ at: d.measured_at_utc_epoch * 1000, kn: d.wind, gust: d.gusts, dir: d.direction_deg })),
      };
    } catch (e) { /* station muette : on retombe sur la prévision */ }
  }));
  return out;
}

/* ---------- Horodatage ---------- */
const hhmm = ms => { const t = new Date(ms).toLocaleTimeString('fr-FR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }); return EN ? t : t.replace(':', 'h'); };
function ago(ms) {
  const m = Math.round((Date.now() - ms) / 60e3);
  if (m < 1) return T("à l'instant", 'just now');
  if (m < 60) return T(`il y a ${m} min`, `${m} min ago`);
  return T(`il y a ${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`, `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} ago`);
}
/* Ligne discrète sous un bloc live : "● Live · mesuré à 08h18 (il y a 4 min) · La Tour (iWind)" */
function stampCurrent(c) {
  const old = Date.now() - c.at > 30 * 60e3;
  if (c.source === 'live')
    return `<span class="upd ${old ? 'upd-old' : ''}"><i class="upd-dot"></i>Live · ${T('mesuré à', 'measured at')} ${hhmm(c.at)} (${ago(c.at)}) · ${c.sourceName}</span>`;
  return `<span class="upd ${c.stale ? 'upd-old' : ''}">${T('Prévision', 'Forecast')} · ${hhmm(c.at)}${c.stale ? T(' · station muette, prévision affichée', ' · station offline, showing forecast') : ''} · Open-Meteo</span>`;
}
function stampFetch(ms, label) {
  label = label || T('Prévisions', 'Forecast');
  return `<span class="upd">${label} ${T('mises à jour à', 'updated at')} ${hhmm(ms)}</span>`;
}
/* Styles des tampons, injectés une fois */
document.head.insertAdjacentHTML('beforeend', `<style>
  .upd{display:inline-flex;align-items:center;gap:6px;font-size:11px;opacity:.6;font-weight:500;letter-spacing:0;text-transform:none}
  .upd-old{opacity:1;color:#d97706;font-weight:700}
  .upd-dot{width:7px;height:7px;border-radius:50%;background:#22c55e;display:inline-block;animation:upd-p 2s infinite}
  @keyframes upd-p{0%{box-shadow:0 0 0 0 #22c55e88}70%{box-shadow:0 0 0 6px transparent}}
  .lang-toggle{display:inline-flex;gap:2px;padding:3px;border-radius:99px;background:rgba(127,127,127,.14)}
  .lang-toggle button{border:0;background:transparent;color:inherit;font:inherit;font-size:11px;font-weight:700;padding:4px 11px;border-radius:99px;cursor:pointer;opacity:.55}
  .lang-toggle button.on{opacity:1;background:rgba(127,127,127,.3)}
  .view-switch{font-size:12px;font-weight:700;color:inherit;text-decoration:none;padding:6px 12px;border-radius:99px;background:rgba(127,127,127,.14);margin-right:8px}
  .clock{display:inline-flex;align-items:center;gap:7px;font-size:12px;font-weight:700;padding:6px 12px;border-radius:99px;font-variant-numeric:tabular-nums}
</style>`);

/* Horloge Maurice : met à jour tous les éléments .clock-mu chaque seconde */
setInterval(() => document.querySelectorAll('.clock-mu').forEach(el =>
  el.textContent = new Date().toLocaleTimeString('fr-FR', { timeZone: TZ, hour: '2-digit', minute: '2-digit', second: '2-digit' })), 1000);

/* Rafraîchissement automatique : toutes les `every` ms + au retour sur l'onglet/l'appli */
function autoRefresh(fn, every = 5 * 60e3) {
  let last = Date.now();
  const run = () => { last = Date.now(); fn(); };
  setInterval(run, every);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - last > 2 * 60e3) run();
  });
}

/* Cyclones actifs dans le sud-ouest de l'océan Indien (GDACS) */
function distKm(a, b) {
  const R = 6371, rad = x => x * Math.PI / 180;
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(s)));
}
async function loadCyclones() {
  try {
    const j = await getJSON('https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH?eventlist=TC');
    const limit = Date.now() - 3 * 864e5;
    return (j.features || [])
      .map(f => {
        const p = f.properties, [lon, lat] = f.geometry.coordinates;
        return {
          name: p.eventname, level: p.alertlevel, current: p.iscurrent === 'true',
          to: p.todate, lat, lon, dist: distKm(MAURITIUS, { lat, lon }), url: p.url && p.url.report,
        };
      })
      .filter(c => c.lat < 0 && c.lon > 25 && c.lon < 100 && (c.current || new Date(c.to + 'Z').getTime() > limit))
      .sort((a, b) => a.dist - b.dist);
  } catch (e) {
    return null; // null = source indisponible, [] = aucun cyclone
  }
}

/* ---------- Petits composants SVG réutilisables ---------- */

/* Flèche qui indique où VA le vent (direction météo + 180°) */
function arrowSVG(deg, size = 24, color = 'currentColor') {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" style="display:inline-block;vertical-align:middle">
    <path d="M12 2 L18 20 L12 16 L6 20 Z" fill="${color}" transform="rotate(${deg + 180} 12 12)"/></svg>`;
}

/* Courbe de marée sur 24 h */
function tideCurveSVG(day, opts = {}) {
  const w = opts.w || 320, h = opts.h || 90, stroke = opts.stroke || '#0ea5e9', fill = opts.fill || 'rgba(14,165,233,.15)';
  const pts = day.hours.filter(x => x.level != null);
  if (!pts.length) return `<p class="muted">${T('Marée indisponible', 'Tide unavailable')}</p>`;
  const lv = pts.map(p => p.level), mn = Math.min(...lv) - 0.05, mx = Math.max(...lv) + 0.05;
  const X = i => (i / (pts.length - 1)) * w, Y = v => h - 14 - ((v - mn) / (mx - mn)) * (h - 28);
  let d = `M0 ${Y(lv[0])}`;
  for (let i = 1; i < pts.length; i++) {
    const x0 = X(i - 1), x1 = X(i), xm = (x0 + x1) / 2;
    d += ` C${xm} ${Y(lv[i - 1])} ${xm} ${Y(lv[i])} ${x1} ${Y(lv[i])}`;
  }
  const now = nowMU(); const ni = pts.findIndex(p => p.time.startsWith(now));
  const marks = day.tides.map(t => {
    const hr = +t.time.slice(11, 13) + +t.time.slice(14, 16) / 60;
    const x = (hr / 23) * w, y = Y(t.h);
    return `<circle cx="${x}" cy="${y}" r="3.5" fill="${stroke}"/>
      <text x="${Math.min(Math.max(x, 18), w - 18)}" y="${t.type === 'high' ? y - 7 : y + 15}" text-anchor="middle" font-size="10" font-weight="600" fill="${opts.text || '#334155'}">${fmtTime(t.time)}</text>`;
  }).join('');
  return `<svg viewBox="0 0 ${w} ${h}" width="100%" height="${Math.round(h * 1.15)}" preserveAspectRatio="none" style="overflow:visible;display:block">
    <path d="${d} L${w} ${h} L0 ${h} Z" fill="${fill}"/>
    <path d="${d}" fill="none" stroke="${stroke}" stroke-width="2"/>
    ${ni >= 0 ? `<line x1="${X(ni)}" x2="${X(ni)}" y1="0" y2="${h}" stroke="${opts.text || '#334155'}" stroke-dasharray="3 3" opacity=".5"/>` : ''}
    ${marks}</svg>`;
}

/* Graphe vent + rafales sur une plage d'heures */
function windChartSVG(hours, opts = {}) {
  const w = opts.w || 640, h = opts.h || 160, pad = 22, text = opts.text || '#64748b';
  const max = Math.max(30, ...hours.map(x => x.gust)) + 2;
  const bw = (w - pad) / hours.length;
  const Y = v => h - pad - (v / max) * (h - pad - 8);
  const bars = hours.map((x, i) => {
    const bx = pad + i * bw;
    return `<rect x="${bx + 1}" y="${Y(x.kn)}" width="${bw - 2}" height="${h - pad - Y(x.kn)}" rx="2" fill="${windColor(x.kn)}"/>
      ${i % (opts.every || 1) === 0 ? `<text x="${bx + bw / 2}" y="${h - 6}" font-size="10" text-anchor="middle" fill="${text}">${x.time.slice(11, 13)}h</text>` : ''}
      ${opts.arrows !== false && i % (opts.every || 1) === 0 ? `<g transform="translate(${bx + bw / 2 - 6},${Y(x.gust) - 18})">${arrowSVG(x.dir, 12, text)}</g>` : ''}`;
  }).join('');
  let gust = '';
  hours.forEach((x, i) => { gust += (i ? ' L' : 'M') + (pad + i * bw + bw / 2) + ' ' + Y(x.gust); });
  const grid = [10, 20, 30].filter(v => v < max).map(v =>
    `<line x1="${pad}" x2="${w}" y1="${Y(v)}" y2="${Y(v)}" stroke="${text}" opacity=".15"/>
     <text x="0" y="${Y(v) + 3}" font-size="9" fill="${text}">${v}</text>`).join('');
  return `<svg viewBox="0 0 ${w} ${h}" width="100%">${grid}${bars}
    <path d="${gust}" fill="none" stroke="${opts.gustColor || '#0f172a'}" stroke-width="1.5" stroke-dasharray="4 3" opacity=".6"/></svg>`;
}

/* Carte de Maurice (contour OpenStreetMap simplifié) avec flèche de vent par spot */
const MU_PATH = 'M63.6 249.6 L66.4 251.3 L69.3 247.2 L76.4 247.1 L83.5 259.6 L89.6 260.3 L91.9 256.5 L90.9 261.8 L110.6 271.5 L119.5 270.6 L123.9 266.5 L138.6 274.8 L154.3 276.5 L155.3 273.7 L160.1 277.8 L184.2 272.0 L200.4 262.9 L213.7 261.0 L225.6 254.9 L224.0 252.7 L237.8 242.0 L233.6 238.4 L241.5 240.7 L245.4 236.8 L246.2 231.9 L242.0 227.1 L239.7 228.8 L241.9 230.3 L242.2 232.0 L239.1 228.4 L237.9 220.6 L235.1 220.2 L236.2 222.2 L235.4 223.1 L230.9 217.3 L234.6 217.0 L234.7 205.5 L238.0 204.1 L239.8 209.8 L246.4 208.4 L253.7 197.9 L262.0 196.3 L261.9 190.4 L268.3 190.8 L263.7 187.7 L264.6 181.9 L269.2 178.9 L269.0 174.4 L265.7 172.2 L268.9 168.6 L266.5 164.1 L270.4 169.6 L274.6 168.6 L272.5 163.3 L276.5 157.8 L274.3 154.7 L277.0 150.0 L271.6 146.8 L281.2 141.2 L267.3 124.1 L265.3 111.7 L257.6 107.7 L259.7 110.7 L257.3 112.3 L252.2 107.7 L255.3 102.9 L251.3 100.1 L256.1 99.7 L259.4 93.3 L254.5 84.2 L238.3 80.2 L236.0 76.4 L239.0 74.0 L235.4 74.6 L233.9 69.9 L229.7 68.4 L227.7 62.0 L229.3 61.7 L229.6 61.4 L225.7 60.3 L225.5 55.1 L227.3 56.9 L228.3 55.9 L226.2 55.1 L227.6 50.0 L224.4 48.3 L226.7 47.7 L226.2 43.2 L224.1 43.4 L223.1 42.1 L226.2 43.2 L226.9 38.3 L221.2 37.9 L213.7 32.5 L212.3 35.7 L204.8 30.7 L205.6 28.2 L195.3 25.4 L182.9 31.8 L180.6 37.6 L183.1 40.8 L177.0 40.9 L177.5 35.4 L169.6 34.0 L171.4 42.9 L165.0 53.0 L157.8 55.7 L152.2 68.9 L154.1 73.7 L150.7 78.1 L154.5 83.6 L147.9 86.4 L145.2 92.7 L149.5 99.4 L140.1 100.7 L146.6 104.7 L146.3 107.4 L147.6 106.5 L148.8 106.4 L149.0 107.0 L144.8 109.6 L138.7 103.0 L134.7 115.2 L132.8 110.1 L117.2 114.8 L104.9 126.3 L104.2 134.3 L101.0 134.2 L97.8 139.0 L96.3 150.1 L87.5 168.0 L89.1 180.0 L94.4 184.0 L88.5 188.8 L86.2 198.1 L91.1 204.0 L94.8 204.1 L86.0 206.2 L85.6 209.9 L95.2 215.6 L89.3 217.8 L89.5 226.4 L79.2 240.6 L69.6 239.1 L71.3 236.0 L69.7 234.6 L63.6 249.6Z';
const MU_PROJ = s => ({ x: 60 + (s.lon - 57.30) * 435, y: 20 + (-s.lat - 19.97) * 464 });
/* Position des étiquettes (dans la mer, pas sur l'île) */
const MU_LABEL = { anse: { dx: 26, dy: -4, a: 'start' }, poste: { dx: 26, dy: 4, a: 'start' }, morne: { dx: -8, dy: 34, a: 'start' } };
function mapSVG(data, opts = {}) {
  const dark = !!opts.dark;
  const land = opts.land || '#e8efe6', text = opts.text || '#0f172a';
  const sea = opts.sea || (dark ? 'transparent' : '#eaf6fb');
  const reef = opts.reef || (dark ? '#22d3ee33' : '#9fe3e8');
  const pins = data.map(s => {
    const p = MU_PROJ(s), c = s.current, r = rate(c.kn), selected = opts.selected === s.id, L = MU_LABEL[s.id] || { dx: 24, dy: 0, a: 'start' };
    const live = c.source === 'live';
    return `<g class="pin" data-id="${s.id}" style="cursor:pointer">
      <circle cx="${p.x}" cy="${p.y}" r="${selected ? 21 : 18}" fill="${r.color}" stroke="#fff" stroke-width="2.5" style="filter:drop-shadow(0 3px 6px rgba(0,0,0,.25))"/>
      <path d="M0 -11 L7 9 L0 4.5 L-7 9 Z" fill="#fff" transform="translate(${p.x},${p.y}) rotate(${c.dir + 180})"/>
      ${live ? `<circle cx="${p.x + 14}" cy="${p.y - 14}" r="4.5" fill="#22c55e" stroke="#fff" stroke-width="1.5"><animate attributeName="r" values="4.5;6;4.5" dur="2s" repeatCount="indefinite"/></circle>` : ''}
      <text x="${p.x + L.dx}" y="${p.y + L.dy - 6}" text-anchor="${L.a}" font-size="13" font-weight="800" fill="${text}">${s.name}</text>
      <text x="${p.x + L.dx}" y="${p.y + L.dy + 9}" text-anchor="${L.a}" font-size="12" font-weight="700" fill="${r.color}">${Math.round(c.kn)} ${KN} <tspan fill="${text}" opacity=".75">${dirLabel(c.dir)} · ${T('raf.', 'gust')} ${Math.round(c.gust)}</tspan></text>
      <text x="${p.x + L.dx}" y="${p.y + L.dy + 22}" text-anchor="${L.a}" font-size="10" fill="${text}" opacity=".7">${live ? '<tspan fill="#16a34a">●</tspan> live ' + hhmm(c.at) : T('prévision ', 'forecast ') + hhmm(c.at)}</text>
    </g>`;
  }).join('');
  return `<svg viewBox="0 0 390 312" width="100%" style="background:${sea};border-radius:16px;display:block">
    <path d="${MU_PATH}" fill="none" stroke="${reef}" stroke-width="9" stroke-linejoin="round" opacity=".8"/>
    <path d="${MU_PATH}" fill="${land}" stroke="${opts.stroke || '#b9cdb5'}" stroke-width="1.2" stroke-linejoin="round"/>
    <text x="196" y="160" text-anchor="middle" font-size="11" letter-spacing="3" font-weight="700" fill="${text}" opacity=".18">${T('MAURICE', 'MAURITIUS')}</text>
    <g transform="translate(360,28)" opacity=".55"><path d="M0 -12 L5 4 L0 1 L-5 4Z" fill="${text}"/><text y="18" text-anchor="middle" font-size="10" font-weight="700" fill="${text}">N</text></g>
    ${pins}</svg>`;
}

/* Embeds externes */
const embedWindy = (lat = -20.2, lon = 57.55, zoom = 9) =>
  `https://embed.windy.com/embed2.html?lat=${lat}&lon=${lon}&detailLat=${lat}&detailLon=${lon}&zoom=${zoom}&level=surface&overlay=wind&product=ecmwf&menu=&message=true&marker=&calendar=now&pressure=&type=map&location=coordinates&detail=&metricWind=kt&metricTemp=%C2%B0C&radarRange=-1`;
const embedHolfuy = id => `https://widget.holfuy.com/?station=${id}&su=knots&t=C&lang=${LANG}&mode=detailed`;

/* =========================================================
   Bulletin Météo Maurice (mms.json, écrit chaque matin
   par scripts/bulletin_mms.py via la tâche planifiée)
   ========================================================= */
LINKS.iwindMorne = 'https://www.iwind.at/spot/211';
LINKS.wgPoste = 'https://www.windguru.cz/station/15322';
// Widget officiel Windguru (station 15322, Poste Lafayette)
const embedWindguruStation = id => `https://www.windguru.cz/wglive-iframe.php?s=${id}&wj=knots&tj=c&m=3&gsize=300&msize=300&show=n,g,c&direct=1`;
LINKS.mmsBulletin = 'https://metservice.intnet.mu/forecast-bulletin-french-mauritius.php';
LINKS.mmsBulletinEn = 'https://metservice.intnet.mu/forecast-bulletin-english-mauritius.php';

async function loadMMS() {
  try {
    const r = await fetch('mms.json?' + Date.now(), { cache: 'no-store' });
    if (!r.ok) return null;
    return await r.json();
  } catch (e) { return null; }
}

const MMS_LEVEL = {
  rouge:  { bg: '#fee2e2', fg: '#991b1b', dot: '#ef4444', label: T('Alerte', 'Warning') },
  orange: { bg: '#ffedd5', fg: '#9a3412', dot: '#f97316', label: T('Attention', 'Caution') },
  jaune:  { bg: '#fef9c3', fg: '#854d0e', dot: '#eab308', label: T('Vigilance', 'Watch') },
  info:   { bg: '#e0f2fe', fg: '#075985', dot: '#0ea5e9', label: 'Info' },
};

/* Marées officielles triées : [{type:'high'|'low', time:'12h32', demain}] */
function mmsTides(mms) {
  if (!mms || !mms.marees) return [];
  const all = [...(mms.marees.hautes || []).map(t => ({ ...t, type: 'high' })),
               ...(mms.marees.basses || []).map(t => ({ ...t, type: 'low' }))];
  return all.sort((a, b) => (a.demain - b.demain) || a.time.localeCompare(b.time));
}

/* Bulletin de l'après-midi (≈16h) du jour même = prévisions pour demain */
function mmsForTomorrow(mms) {
  if (!mms || !mms.emis || !mms.emis.heure) return false;
  const h = parseInt(mms.emis.heure, 10);
  const day = ((mms.emis.date || '').match(/\b(\d{1,2})\b/) || [])[1];
  return h >= 12 && day && +day === +nowMU().slice(8, 10);
}

/* Phrase courte "Attention aujourd'hui : …" (ou "demain" pour le bulletin du soir) */
function mmsHeadline(mms) {
  const a = mms.alertes || [], tmrw = mmsForTomorrow(mms);
  if (!a.length) return tmrw ? T('Pas d\'alerte de Météo Maurice pour demain.', 'No warning from Mauritius Meteorological Services for tomorrow.')
                             : T('Pas d\'alerte de Météo Maurice aujourd\'hui.', 'No warning from Mauritius Meteorological Services today.');
  const top = a.filter(x => x.niveau !== 'info').map(x => x.titre.toLowerCase());
  const lvl = MMS_LEVEL[a[0].niveau].label;
  const when = tmrw ? T('demain :', 'tomorrow:') : T("aujourd'hui :", 'today:');
  return top.length ? `${lvl} ${when} ${top.join(', ')}.` : a.map(x => x.titre).join(' · ');
}

/* Bandeau complet. opts.dark pour la maquette sombre, opts.compact pour mobile */
/* Bulletin dans la langue choisie (marées et soleil viennent de la version française) */
function mmsLocal(mms) {
  if (!mms) return null;
  return EN && mms.en ? { ...mms, ...mms.en, marees: mms.marees, soleil: mms.soleil, recupere_le: mms.recupere_le } : mms;
}
/* ---------- Évolution du vent sur la journée ----------
   Tableau : une colonne par heure, vent coloré selon les conditions. */
function dayWindTable(day) {
  const now = nowMU().slice(0, 13);
  const hrs = day.hours.filter(h => +h.time.slice(11, 13) >= 6 && +h.time.slice(11, 13) <= 19);
  const cls = h => h.time.slice(0, 13) === now ? 'now' : h.time.slice(0, 13) < now ? 'past' : '';
  const row = (label, cell) => `<tr><th>${label}</th>${hrs.map(h => `<td class="${cls(h)}">${cell(h)}</td>`).join('')}</tr>`;
  const legend = [[5, '< 11'], [12, '11–14'], [17, '15–19'], [22, '20–25'], [28, '26–31'], [35, '32 +']]
    .map(([kn, txt]) => `<span><i style="background:${rate(kn).color}88"></i>${txt} ${rate(kn).label}</span>`).join('');
  return `
  <style>
    .dw-scroll{overflow-x:auto;-webkit-overflow-scrolling:touch}
    .dw{border-collapse:separate;border-spacing:3px 4px;width:100%;font-size:14px;text-align:center}
    .dw th,.dw td{border:0;padding:0;text-transform:none;letter-spacing:0}
    .dw th{position:sticky;left:0;z-index:1;background:#fff;text-align:left;font-size:12px;font-weight:600;color:var(--muted);padding-right:8px;white-space:nowrap}
    .dw td{min-width:42px;text-align:center}
    .dw .past{opacity:.45}
    .dw .hr{display:block;font-size:12px;font-weight:600;color:var(--muted);padding:3px 0;border-radius:8px}
    .dw .now .hr{background:var(--ink);color:#fff}
    .dw .wd{display:block;font-size:17px;font-weight:800;color:#0f2a36;padding:9px 0;border-radius:9px}
    .dw .gs{display:block;font-weight:600;padding:3px 0}
    .dw .dr{display:block;font-size:11px;font-weight:600;color:var(--muted);line-height:1.5}
    .dw-leg{display:flex;flex-wrap:wrap;gap:4px 14px;margin-top:10px;font-size:12px;color:var(--muted)}
    .dw-leg i{display:inline-block;width:11px;height:11px;border-radius:3px;margin-right:5px;vertical-align:-1px}
  </style>
  <div class="dw-scroll"><table class="dw">
    ${row(T('Heure', 'Time'), h => `<span class="hr">${+h.time.slice(11, 13)}h</span>`)}
    ${row(`${T('Vent', 'Wind')} (${KN})`, h => `<span class="wd" style="background:${rate(h.kn).color}88">${Math.round(h.kn)}</span>`)}
    ${row(`${T('Rafales', 'Gusts')} (${KN})`, h => `<span class="gs">${Math.round(h.gust)}</span>`)}
    ${row(T('Direction', 'Direction'), h => `<span class="dr">${arrowSVG(h.dir, 17)}<br>${dirLabel(h.dir)}</span>`)}
  </table></div>
  <div class="dw-leg">${legend}</div>`;
}
/* Sur petit écran, place l'heure actuelle à gauche du tableau */
function dayWindToNow() {
  document.querySelectorAll('.dw-scroll').forEach(b => {
    const c = b.querySelector('td.now'), th = b.querySelector('th');
    if (c) b.scrollLeft = c.offsetLeft - th.offsetWidth - 50;
  });
}

/* ---------- Coefficient de marée ----------
   Même échelle que les annuaires français (20 à 120, référence Brest) : amplitude de la
   marée semi-diurne à Brest, à l'instant donné, rapportée à 3,05 m. */
const TIDE_WAVES = [ // [amplitude cm, retard °, τ, s, h, p, ps, N : 1 = correction M2, 2 = K2, 0 = aucune, +180]
  [205.1, 109, 2, 0, 0, 0, 0, 1, 0], [75.0, 149, 2, 2, -2, 0, 0, 0, 0], [41.6, 90, 2, -1, 0, 1, 0, 1, 0],
  [21.4, 146, 2, 2, 0, 0, 0, 2, 0], [5.5, 71, 2, -2, 0, 2, 0, 1, 0], [7.9, 93, 2, -1, 2, -1, 0, 1, 0],
  [6.5, 86, 2, -2, 2, 0, 0, 1, 0], [6.8, 105, 2, 1, 0, -1, 0, 1, 180], [4.3, 140, 2, 2, -3, 0, 1, 0, 0],
];
function tideCoef(ms) {
  const d = (ms - Date.UTC(2000, 0, 1, 12)) / 864e5, c = d / 36525, R = Math.PI / 180;
  const s = 218.3165 + 481267.8812 * c, h = 280.4665 + 36000.7698 * c, p = 83.3532 + 4069.0137 * c;
  const N = (125.0445 - 1934.1363 * c) * R, ps = 282.9373 + 1.7195 * c;
  const tau = 360 * (d % 1) + h - s; // 360*(d%1) = angle horaire du soleil moyen (d part de midi)
  let x = 0, y = 0;
  for (const [a, g, t, ks, kh, kp, kps, n, plus] of TIDE_WAVES) {
    const f = n === 1 ? 1 - 0.037 * Math.cos(N) : n === 2 ? 1.024 + 0.286 * Math.cos(N) : 1;
    const u = n === 1 ? -2.1 * Math.sin(N) : n === 2 ? -17.7 * Math.sin(N) : 0;
    const v = (t * tau + ks * s + kh * h + kp * p + kps * ps + u + plus - g) * R;
    x += a * f * Math.cos(v); y += a * f * Math.sin(v);
  }
  return Math.round(Math.max(20, Math.min(120, Math.hypot(x, y) / 305 * 100)));
}
const coefOf = time => tideCoef(Date.parse(time.slice(0, 16) + ':00+04:00')); // heure de Maurice
const coefNote = () => T('Coef. calculé, échelle de Brest : 20 = petite marée, 120 = très grande marée', 'Coef. = calculated tidal coefficient (Brest scale): 20 = small tide, 120 = very large tide');

/* Marées officielles à venir, datées. Dans chaque liste les heures se suivent : une heure
   plus petite que la précédente (ou que l'heure du bulletin) est donc le lendemain. */
function officialNextTides(mms) {
  if (!mms || !mms.marees || !mms.emis) return [];
  const m = (mms.emis.date || '').match(/(\d{1,2})\s+(\S+)\s+(\d{4})/);
  const mo = m ? ['janv', 'févr', 'mars', 'avr', 'mai', 'juin', 'juil', 'août', 'sept', 'oct', 'nov', 'déc'].findIndex(x => m[2].toLowerCase().startsWith(x)) : -1;
  if (mo < 0) return [];
  const walk = (list, type) => {
    let prev = mms.emis.heure, add = 0;
    return (list || []).map(t => {
      if (t.time < prev) add++;
      prev = t.time;
      const day = new Date(Date.UTC(+m[3], mo, +m[1] + add)).toISOString().slice(0, 10);
      return { type, time: day + 'T' + t.time.replace('h', ':') };
    });
  };
  const now = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 16); // Maurice = UTC+4
  return [...walk(mms.marees.hautes, 'high'), ...walk(mms.marees.basses, 'low')]
    .filter(t => t.time >= now).sort((a, b) => a.time.localeCompare(b.time));
}
/* Une seule source affichée : l'officielle, sinon l'estimation du modèle */
function upcomingTides(spot, mms) {
  const off = officialNextTides(mms);
  return off.length ? { official: true, list: off, label: T('Météo Maurice, Port-Louis', 'Mauritius Met Services, Port Louis') }
                    : { official: false, list: spot.nextTides.slice(0, 4), label: T('estimation, à 1 h près', 'estimate, within 1 h') };
}

/* Cyclone : ce que dit Météo Maurice passe avant GDACS */
function mmsCyclone(mms) {
  const M = mmsLocal(mms);
  return M ? (M.alertes || []).find(x => x.icone === '🌀') || null : null;
}
function mmsBanner(mms, opts = {}) {
  mms = mmsLocal(mms);
  if (!mms) return '';
  const dark = !!opts.dark;
  const a = mms.alertes || [], lvl = MMS_LEVEL[(a[0] || {}).niveau || 'info'];
  const bg = a.length ? (dark ? lvl.dot + '1f' : lvl.bg) : (dark ? '#22c55e1a' : '#dcfce7');
  const fg = dark ? '#e6f1f8' : (a.length ? lvl.fg : '#166534');
  const border = a.length ? lvl.dot : '#22c55e';
  const tides = mmsTides(mms);
  const v = mms.vent || {};
  const chips = a.map(x => {
    const L = MMS_LEVEL[x.niveau];
    return `<span class="mms-chip" style="background:${dark ? L.dot + '26' : '#fff'};color:${dark ? '#e6f1f8' : L.fg};border-color:${L.dot}55">${x.icone} ${x.titre}</span>`;
  }).join('');
  const facts = [
    tides.length ? tides.map(t => `${t.type === 'high' ? '▲' : '▼'} ${hTime(t.time)}${t.demain ? T(' (dem.)', ' (tmrw)') : ''}`).join(' · ') : '',
    mms.soleil && mms.soleil.lever ? `☀️ ${hTime(mms.soleil.lever)} → ${hTime(mms.soleil.coucher)}` : '',
    v.direction ? `💨 ${v.direction}${v.noeuds ? ' ~' + v.noeuds + ' ' + KN : ''}` : '',
  ].filter(Boolean).map(f => `<span>${f}</span>`).join('');
  const details = [
    ...a.filter(x => x.texte).map(x => `<li><b>${x.icone} ${x.titre}</b> — ${x.texte}</li>`),
    v.texte ? `<li><b>💨 ${T('Vent', 'Wind')}</b> — ${v.texte}</li>` : '',
    ...(mms.mer || []).map(m => `<li><b>🌊 ${T('Mer', 'Sea')}</b> — ${m}</li>`),
  ].filter(Boolean).join('');
  return `
  <style>
    .mms{border-radius:18px;padding:14px 16px;border:1px solid;border-left-width:5px;margin-bottom:16px;font-size:14px;line-height:1.45}
    .mms-top{display:flex;gap:14px;align-items:center}
    .mms-emoji{font-size:${opts.compact ? 36 : 44}px;line-height:1;flex-shrink:0}
    .mms-h{font-weight:800;font-size:${opts.compact ? 15 : 17}px}
    .mms-sub{font-size:12px;opacity:.75;margin-top:2px}
    .mms-chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}
    .mms-chip{font-size:12px;font-weight:700;padding:4px 10px;border-radius:99px;border:1px solid}
    .mms-facts{display:flex;flex-wrap:wrap;gap:6px 16px;margin-top:10px;font-size:13px;font-weight:600}
    .mms details{margin-top:8px}.mms summary{cursor:pointer;font-size:13px;font-weight:700;opacity:.85}
    .mms ul{margin:8px 0 0;padding-left:18px}.mms li{margin:4px 0}
    .mms a{color:inherit}
  </style>
  <div class="mms" style="background:${bg};color:${fg};border-color:${border}">
    <div class="mms-top">
      <div class="mms-emoji" title="${mms.ciel ? mms.ciel.label : ''}">${mms.ciel ? mms.ciel.emoji : '🌡️'}</div>
      <div style="flex:1;min-width:0">
        <div class="mms-h">${a.length && a[0].niveau !== 'info' ? '⚠️ ' : ''}${mmsHeadline(mms)}</div>
        <div class="mms-sub">${mmsForTomorrow(mms) ? '<b>' + T('📅 Prévisions pour demain', '📅 Forecast for tomorrow') + '</b> · ' : ''}${mms.ciel ? mms.ciel.label + ' · ' : ''}${T('Bulletin Météo Maurice de', 'Mauritius Met Services bulletin issued at')} ${hTime(mms.emis.heure)}${mms.recupere_le ? T(' · vérifié à ', ' · checked at ') + hhmm(new Date(mms.recupere_le).getTime()) : ''}${mms.a_jour === false ? T(' · ⚠️ bulletin pas encore mis à jour aujourd\'hui', ' · ⚠️ bulletin not yet updated today') : ''}${mms.erreur ? T(' · dernière lecture échouée', ' · last check failed') : ''}</div>
      </div>
    </div>
    ${chips ? `<div class="mms-chips">${chips}</div>` : ''}
    ${facts && opts.facts !== false ? `<div class="mms-facts">${facts}</div>` : ''}
    ${details ? `<details><summary>${T('Lire le détail du bulletin', 'Read the full bulletin')}</summary><ul>${details}</ul>
      <div class="mms-sub" style="margin-top:8px">${T('Marées officielles : Port-Louis (référence Météo Maurice).', 'Official tides: Port Louis (Mauritius Met Services reference).')} <a href="${EN ? LINKS.mmsBulletinEn : LINKS.mmsBulletin}" target="_blank">${T('Bulletin complet', 'Full bulletin')} ↗</a></div></details>` : ''}
  </div>`;
}
