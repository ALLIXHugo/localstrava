/* =====================================================================
   Bibliothèque commune : formats, couleurs, graphes, tableaux, carte
   ===================================================================== */

// Palette catégorielle (étapes sombres, ordre fixe validé daltonisme)
const C = {
  s: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'],
  text: '#eef1f3', text2: '#99a3ab', grid: '#262d33', axis: '#434c54', surface: '#161b1f',
  // rampe séquentielle bleue (sombre -> clair = peu -> beaucoup)
  seq: ['#0f4a96', '#1b64be', '#2370cd', '#338ced', '#6aabf1', '#b6d5f8'],
  empty: '#20272c',
  water: '#8fdcf0',   // natation : bleu clair, distinct du bleu vélo même pour un daltonien
};
const GROUP_COLOR = { velo: C.s[0], course: C.s[1], rando: C.s[2], autre: C.s[3], natation: C.water, ski: C.s[4] };
const GROUP_LABEL = { velo: 'Vélo', course: 'Course à pied', natation: 'Natation', rando: 'Rando & marche', ski: 'Ski', autre: 'Autres sports' };
const GROUP_URL = { velo: '/sport/velo', course: '/sport/course', natation: '/sport/natation', rando: '/sport/rando', ski: '/sport/ski' };
const GROUPS_ORDER = ['velo', 'course', 'rando', 'autre', 'natation', 'ski'];   // ordre des empilements (paires de couleurs validées)
// une couleur fixe par type dans sa page (ne dépend jamais du classement)
const TYPE_SLOT = { Ride: 0, VirtualRide: 1, GravelRide: 2, MountainBikeRide: 3, EBikeRide: 4, EMountainBikeRide: 5,
  Velomobile: 6, Handcycle: 7, Run: 1, TrailRun: 2, VirtualRun: 0, Hike: 2, Walk: 0,
  AlpineSki: 4, BackcountrySki: 0, NordicSki: 2, Snowboard: 1, Snowshoe: 3, RollerSki: 6 };
const TYPE_LABEL = { Ride: 'Vélo', VirtualRide: 'Vélo virtuel', GravelRide: 'Gravel', MountainBikeRide: 'VTT',
  EBikeRide: 'Vélo électrique', EMountainBikeRide: 'VTT électrique', Velomobile: 'Vélomobile', Handcycle: 'Handbike',
  Run: 'Course', TrailRun: 'Trail', VirtualRun: 'Course virtuelle', Hike: 'Randonnée', Walk: 'Marche',
  Swim: 'Natation', AlpineSki: 'Ski alpin', BackcountrySki: 'Ski de rando', NordicSki: 'Ski de fond',
  Snowshoe: 'Raquettes', Snowboard: 'Snowboard', RollerSki: 'Ski-roues', WeightTraining: 'Muscu', Workout: 'Entraînement', Yoga: 'Yoga', Rowing: 'Aviron',
  Kayaking: 'Kayak', RockClimbing: 'Escalade', StandUpPaddling: 'Paddle', Elliptical: 'Elliptique',
  InlineSkate: 'Roller', IceSkate: 'Patin', Golf: 'Golf', Soccer: 'Foot', Tennis: 'Tennis' };
const typeColor = t => t === 'Swim' ? C.water : C.s[TYPE_SLOT[t] ?? 3];
const typeLabel = t => TYPE_LABEL[t] || t;

const YEAR = new URLSearchParams(location.search).get('year');
const CUR_YEAR = new Date().getFullYear();
// période en cours (« Tout » ou cette année) : la pause / série « actuelle » n'a de sens que là
const LIVE = !YEAR || +YEAR === CUR_YEAR;

// ------------------------------------------------------------------ formats
const nf = (d = 0) => new Intl.NumberFormat('fr-FR', { maximumFractionDigits: d, minimumFractionDigits: 0 });
const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const fmt = {
  n: (v, d = 0) => v == null ? '–' : nf(d).format(v),
  km: (v, d = 1) => v == null ? '–' : nf(d).format(v) + ' km',
  m: v => v == null ? '–' : nf(0).format(v) + ' m',
  dur(s) {
    if (s == null) return '–';
    s = Math.round(s);
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
    if (h >= 100) return nf(0).format(h) + ' h';
    if (h) return `${h} h ${String(m).padStart(2, '0')}`;
    return `${m} min`;
  },
  hms(s) {
    if (s == null) return '–';
    s = Math.round(s);
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
    return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`;
  },
  paceS(secPerKm) {
    if (!secPerKm || !isFinite(secPerKm)) return '–';
    const m = Math.floor(secPerKm / 60), s = Math.round(secPerKm % 60);
    return s === 60 ? `${m + 1}:00` : `${m}:${String(s).padStart(2, '0')}`;
  },
  pace: v => v ? fmt.paceS(1000 / v) + ' /km' : '–',
  swim: v => v ? fmt.paceS(100 / v) + ' /100 m' : '–',
  speed: v => v == null ? '–' : nf(1).format(v * 3.6) + ' km/h',
  date(iso) {
    if (!iso) return '–';
    const [y, mo, d] = iso.slice(0, 10).split('-').map(Number);
    return `${d} ${MONTHS[mo - 1]} ${y}`;
  },
  dateShort(iso) { const [y, mo, d] = iso.slice(0, 10).split('-').map(Number); return `${d} ${MONTHS[mo - 1]}`; },
  month(ym) { const [y, m] = ym.split('-').map(Number); return `${MONTHS[m - 1]} ${y}`; },
  monthShort(ym) { const [y, m] = ym.split('-').map(Number); return `${MONTHS[m - 1]} ${String(y).slice(2)}`; },
  clock: min => `${Math.floor(min / 60)}h${String(min % 60).padStart(2, '0')}`,
  pct: (v, d = 0) => v == null ? '–' : nf(d).format(v) + ' %',
  days: n => n == null ? '–' : `${nf(0).format(n)} jour${n > 1 ? 's' : ''}`,
};
// « 3 <small>jours</small> » avec accord au pluriel
const nU = (n, word, d = 0) => `${fmt.n(n, d)} <small>${word}${Math.abs(n) >= 2 ? 's' : ''}</small>`;
// pas « rond » pour un axe d'allure (en secondes)
const paceStep = range => [5, 10, 15, 30, 60, 120, 300].find(x => range / x <= 7) || 600;
const paceAxis = values => { const v = values.filter(x => x != null && isFinite(x)); if (!v.length) return {}; return { ticks: { stepSize: paceStep(Math.max(...v) - Math.min(...v)), callback: x => fmt.paceS(x) } }; };
// unités en allure (temps par distance) : course = min/km, natation = min/100 m
const isPace = unit => unit === 'pace' || unit === 'swim';
const paceBase = unit => unit === 'swim' ? 100 : 1000;
// barres d'allure : hauteur = vitesse (plus haut = plus rapide), graduations en min/km
function speedBarOpts(unit, speeds) {
  const pace = isPace(unit), base = paceBase(unit);
  const ok = speeds.filter(v => v > 0);
  const lo = ok.length ? Math.min(...ok) : 0, hi = ok.length ? Math.max(...ok) : 1;
  return {
    data: speeds.map(v => pace ? v : (v == null ? null : v * 3.6)),
    yFmt: pace ? (v => fmt.paceS(base / v)) : (v => fmt.n(v, 1) + ' km/h'),
    extraAxis: pace ? { beginAtZero: false, min: Math.max(lo * 0.5, lo - (hi - lo) * 0.3 - 0.05),
      afterBuildTicks: ax => {  // graduations sur des allures rondes
        const pMax = base / ax.min, pMin = base / ax.max, st = paceStep(pMax - pMin);
        const t = [];
        for (let p = Math.ceil(pMin / st) * st; p <= pMax; p += st) t.push({ value: base / p });
        ax.ticks = t;
      } } : { beginAtZero: false, min: Math.max(0, (lo - (hi - lo) * 0.3) * 3.6) },
  };
}
// vitesse selon la page : km/h ou allure
const speedFmt = unit => ({ pace: fmt.pace, swim: fmt.swim }[unit] || fmt.speed);
const speedVal = (unit, v) => isPace(unit) ? (v ? paceBase(unit) / v : null) : (v == null ? null : v * 3.6);
const speedUnitLabel = unit => ({ pace: 'allure (min/km)', swim: 'allure (min/100 m)' }[unit] || 'km/h');
const fmtByKind = {
  km: v => fmt.km(v, 2), duration: fmt.dur, m: fmt.m, bpm: v => fmt.n(v) + ' bpm', W: v => fmt.n(v) + ' W',
  kJ: v => fmt.n(v) + ' kJ', kcal: v => fmt.n(v) + ' kcal', clock: fmt.clock, '°C': v => fmt.n(v) + ' °C',
  'm/km': v => fmt.n(v, 1) + ' m/km', 'm/h': v => fmt.n(v) + ' m/h', speed: fmt.speed, pace: fmt.pace, swim: fmt.swim, '': v => fmt.n(v),
};

// ------------------------------------------------------------------ DOM
function el(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k === 'html') e.innerHTML = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v != null) e.setAttribute(k, v);
  }
  for (const c of children.flat()) if (c != null) e.append(c.nodeType ? c : document.createTextNode(c));
  return e;
}
const actLink = a => a ? `<a class="act" href="/activite/${a.id}" title="${esc(a.name)}">${esc(a.name)}</a>` : '';
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

let SECTION_N = 0;
function sectionTitle(parent, title) {
  SECTION_N++;
  const h = el('h2', { class: 'section', id: 's' + SECTION_N, 'data-title': title },
    title);
  parent.append(h);
  return h;
}
function section(parent, title) {
  sectionTitle(parent, title);
  const g = el('div', { class: 'grid' });
  parent.append(g);
  return g;
}

// ------------------------------------------------------------------ habillage
const _cache = {};
const fetchOnce = url => _cache[url] || (_cache[url] = fetchJSON(url));

// dessine des traces (polylines encodées) en SVG, cadré sur la zone la plus dense
function tracesSVG(polylines, { color = '#fff', width = 1, opacity = 0.2, W = 1000, H = 360, maxPts = 40000, meet = false } = {}) {
  let tracks = polylines.map(decodePolyline).filter(t => t.length > 1);
  if (!tracks.length) return '';
  const tot = tracks.reduce((a, t) => a + t.length, 0), step = Math.max(1, Math.ceil(tot / maxPts));
  tracks = tracks.map(t => t.filter((_, i) => i % step === 0 || i === t.length - 1));
  let la, lo;
  if (tracks.length > 3) {   // plusieurs traces : on cadre sur 10-90 % des départs
    const st = tracks.map(t => t[0]), q = (a, f) => a.sort((x, y) => x - y)[Math.floor((a.length - 1) * f)];
    const lats = st.map(p => p[0]), lngs = st.map(p => p[1]);
    la = [q([...lats], 0.1), q([...lats], 0.9)]; lo = [q([...lngs], 0.1), q([...lngs], 0.9)];
    const pl = (la[1] - la[0]) * 0.6 + 0.01, pg = (lo[1] - lo[0]) * 0.6 + 0.015;
    la = [la[0] - pl, la[1] + pl]; lo = [lo[0] - pg, lo[1] + pg];
  } else {
    const all = tracks.flat();
    la = [Math.min(...all.map(p => p[0])), Math.max(...all.map(p => p[0]))];
    lo = [Math.min(...all.map(p => p[1])), Math.max(...all.map(p => p[1]))];
  }
  const k = Math.cos((la[0] + la[1]) / 2 * Math.PI / 180);
  const gw = (lo[1] - lo[0]) * k || 1e-6, gh = (la[1] - la[0]) || 1e-6;
  const sc = meet ? Math.min(W / gw, H / gh) * 0.9 : Math.max(W / gw, H / gh);
  const ox = W / 2 - ((lo[0] + lo[1]) / 2) * k * sc, oy = H / 2 + ((la[0] + la[1]) / 2) * sc;
  const d = tracks.map(t => 'M' + t.map(p => `${(p[1] * k * sc + ox).toFixed(1)},${(oy - p[0] * sc).toFixed(1)}`).join('L')).join('');
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="${meet ? 'xMidYMid meet' : 'xMidYMid slice'}" aria-hidden="true"><path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-opacity="${opacity}" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg>`;
}

// silhouette de montagnes : une série de valeurs (volume par mois, altitude…) dessinée en relief
function ridgeSVG(values, color, { W = 1200, H = 150, cls = 'ridge' } = {}) {
  let v = values.map(x => x || 0);
  if (v.length < 2 || !v.some(x => x)) return '';
  if (v.length > 240) { const st = v.length / 240; v = Array.from({ length: 240 }, (_, i) => v[Math.floor(i * st)]); }
  const lo = Math.min(...v), hi = Math.max(...v), y = x => (H - 4 - (x - lo) / ((hi - lo) || 1) * (H - 14)).toFixed(1);
  const line = v.map((x, i) => `${(i / (v.length - 1) * W).toFixed(1)},${y(x)}`).join('L');
  const id = 'rg' + (ridgeSVG.n = (ridgeSVG.n || 0) + 1);
  return `<svg class="${cls}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">` +
    `<stop offset="0" stop-color="${color}" stop-opacity=".5"/><stop offset="1" stop-color="${color}" stop-opacity=".04"/></linearGradient></defs>` +
    `<path d="M0,${H}L${line}L${W},${H}Z" fill="url(#${id})"/><path d="M${line}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>`;
}
// somme, mois par mois, des séries empilées d'un graphe
const sumSeries = m => m.labels.map((_, i) => m.series.reduce((s, x) => s + (x.data[i] || 0), 0));

// bandeau de page : gros titre, gros chiffre, traces en fond
function hero(root, { kicker, title, num, unit, sub, years, color = C.s[0], traces, single = false, compact = false, ridge, ridgeLabel }) {
  const h = el('section', { class: 'hero' + (compact ? ' compact' : ''), style: `--hc:${color}` });
  const bg = el('div', { class: 'hero-bg' });
  h.append(bg);
  const relief = ridge && ridgeSVG(ridge, color);
  if (relief) {
    h.classList.add('has-ridge');
    h.append(el('div', { class: 'hero-ridge', html: relief }), el('div', { class: 'ridge-label' }, ridgeLabel || ''));
  }
  const txt = el('div', { class: 'hero-txt' },
    kicker ? el('div', { class: 'kicker' }, kicker) : null,
    el('h1', {}, title),
    num != null ? el('div', { class: 'hero-num', html: `<span class="cnt">${num}</span><small>${unit || ''}</small>` }) : null,
    sub ? el('div', { class: 'sub', html: sub }) : null);
  h.append(txt);
  if (years) { const y = el('div', { class: 'hero-years' }); yearButtons(y, years); h.append(y); }
  root.append(h);
  // après le premier affichage : dessiner des centaines de traces prend du temps
  if (traces) Promise.all([traces, new Promise(r => requestAnimationFrame(() => setTimeout(r, 60)))]).then(([pl]) => {
    if (single) bg.classList.add('single');
    bg.innerHTML = tracesSVG(pl, single ? { color, width: 3, opacity: 0.95, meet: true, W: 600, H: 400 } : { color, width: 1, opacity: 0.22 });
    bg.classList.add('in');
  }).catch(() => {});
  return h;
}

// chiffres qui défilent jusqu'à leur valeur (une seule fois)
const REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
function animateNumbers(scope) {
  if (REDUCED) return;
  scope.querySelectorAll('.hero-num .cnt, .kpi .v, .fact .v').forEach(node => {
    const tn = [...node.childNodes].find(c => c.nodeType === 3 && /\d/.test(c.textContent));
    if (!tn) return;
    const m = tn.textContent.match(/^([^\d-]*)(-?\d(?:[\d\u202f\u00a0 ]*\d)?(?:,\d+)?)(.*)$/s);
    if (!m || /[:h]/.test(m[3].slice(0, 1))) return;   // pas les durées « 1:02:03 » / « 3 h 21 »
    const target = parseFloat(m[2].replace(/[\u202f\u00a0 ]/g, '').replace(',', '.'));
    if (!isFinite(target) || Math.abs(target) < 2) return;
    const dec = (m[2].split(',')[1] || '').length, f = nf(dec), t0 = performance.now(), dur = 900;
    const tick = now => {
      const p = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - p, 3);
      tn.textContent = m[1] + f.format(target * e) + m[3];
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

// apparition en fondu des cartes quand elles arrivent à l'écran (une seule fois)
function reveal(scope) {
  const items = scope.querySelectorAll('.card, .kpi, .fact');
  if (REDUCED || !('IntersectionObserver' in window)) return;
  const io = new IntersectionObserver(es => es.forEach(e => {
    if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
  }), { rootMargin: '0px 0px -40px 0px' });
  items.forEach(x => { x.classList.add('rv'); io.observe(x); });
}

// sommaire collant des sections, avec la section courante surlignée
function sectionNav(root) {
  const hs = [...root.querySelectorAll('h2.section')];
  if (hs.length < 4) return;
  const nav = el('nav', { class: 'secnav' });
  hs.forEach(h => nav.append(el('a', { href: '#' + h.id, 'data-id': h.id }, h.dataset.title)));
  const anchor = root.querySelector('.kpis') || root.querySelector('.hero')?.nextSibling || root.firstChild;
  anchor.before(nav);
  const io = new IntersectionObserver(es => es.forEach(e => {
    if (e.isIntersecting) nav.querySelectorAll('a').forEach(a => {
      const on = a.dataset.id === e.target.id;
      a.classList.toggle('on', on);
      if (on) a.scrollIntoView({ block: 'nearest', inline: 'center' });
    });
  }), { rootMargin: '-120px 0px -70% 0px' });
  hs.forEach(h => io.observe(h));
}

// hauteur réelle de l'en-tête (il passe sur 2 lignes si la fenêtre est étroite) pour les éléments collants
new ResizeObserver(([e]) => document.documentElement.style.setProperty('--top-h', e.target.offsetHeight + 'px'))
  .observe(document.querySelector('header.top'));

function finishPage(root) { sectionNav(root); animateNumbers(root); reveal(root); }

function card(parent, { title, hint, cls = 'c6', size = '', canvas = true, extra }) {
  const c = el('div', { class: `card ${cls}` });
  const head = el('div', { class: 'card-head' }, el('div', {}, el('h3', {}, title), hint ? el('div', { class: 'hint', html: hint }) : null));
  if (extra) head.append(extra);
  c.append(head);
  let cv = null, box = null;
  if (canvas) {
    box = el('div', { class: `chart-box ${size}` });
    cv = el('canvas');
    box.append(cv);
    c.append(box);
  }
  parent.append(c);
  return { card: c, canvas: cv, box };
}

function yearButtons(parent, years) {
  const wrap = el('div', { class: 'years' });
  const mk = (label, y) => el('button', {
    class: (String(y ?? '') === String(YEAR ?? '')) ? 'on' : '',
    onclick: () => { const u = new URL(location); y ? u.searchParams.set('year', y) : u.searchParams.delete('year'); location = u; },
  }, label);
  wrap.append(mk('Tout', null));
  for (const y of years) wrap.append(mk(String(y), y));
  parent.append(wrap);
}

function pageHead(root, title, sub, years) {
  const h = el('div', { class: 'page-head' }, el('div', {}, el('h1', {}, title), el('div', { class: 'sub', html: sub || '' })));
  if (years) yearButtons(h, years);
  root.append(h);
}

function kpiTiles(parent, items) {
  const g = el('div', { class: 'kpis' });
  for (const k of items) {
    if (k == null) continue;
    g.append(el('div', { class: 'kpi' },
      el('div', { class: 'l' }, k.l),
      el('div', { class: 'v', html: k.v }),
      k.d ? el('div', { class: 'd', html: k.d }) : null));
  }
  parent.append(g);
}

function facts(parent, items) {
  const g = el('div', { class: 'facts' });
  for (const f of items) {
    if (!f) continue;
    g.append(el('div', { class: 'fact' + (f.big ? ' big' : '') },
      el('div', { class: 'l' }, f.l), el('div', { class: 'v', html: f.v }), f.w ? el('div', { class: 'w', html: f.w }) : null));
  }
  parent.append(g);
  return g;
}

// exécute fn quand l'élément approche de l'écran
function whenNear(node, fn) {
  const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { io.disconnect(); fn(); } }, { rootMargin: '500px' });
  io.observe(node);
  return io;
}

// ------------------------------------------------------------------ Chart.js
// un graphe n'est dessiné que lorsqu'il approche de l'écran : la page s'affiche bien plus vite
const ChartNow = window.Chart;
window.Chart = function (canvas, config) {
  let chart = null;
  const io = whenNear(canvas, () => { chart = new ChartNow(canvas, config); });
  return { destroy() { io.disconnect(); if (chart) chart.destroy(); } };
};
Chart.defaults = ChartNow.defaults;
Chart.defaults.color = C.text2;
Chart.defaults.borderColor = C.grid;
Chart.defaults.font.family = 'Barlow, system-ui, -apple-system, "Segoe UI", sans-serif';
Chart.defaults.font.size = 12;
Chart.defaults.maintainAspectRatio = false;
Chart.defaults.animation.duration = 350;
Chart.defaults.plugins.legend.labels.boxWidth = 10;
Chart.defaults.plugins.legend.labels.boxHeight = 10;
Chart.defaults.plugins.legend.labels.useBorderRadius = true;
Chart.defaults.plugins.legend.labels.borderRadius = 3;
Object.assign(Chart.defaults.plugins.tooltip, {
  backgroundColor: '#232b31', borderColor: '#38424a', borderWidth: 1, titleColor: C.text, bodyColor: C.text,
  padding: 10, cornerRadius: 8, boxPadding: 4, usePointStyle: true,
});
Chart.defaults.elements.point.hoverRadius = 6;

const axisX = (extra = {}) => ({ grid: { display: false }, border: { color: C.axis }, ticks: { maxRotation: 0, autoSkipPadding: 12 }, ...extra });
const axisY = (extra = {}) => ({ grid: { color: C.grid }, border: { display: false }, beginAtZero: true, ...extra });

function noData(cardObj, msg = 'Pas encore de données (il faut les streams pour ce graphe).') {
  if (cardObj.box) cardObj.box.replaceWith(el('div', { class: 'empty-note' }, msg));
}

function barChart(canvas, { labels, datasets, stacked = false, yFmt = v => fmt.n(v), xLabelFmt, tipTitle, horizontal = false,
  legend, extraAxis = {}, onClick }) {
  const many = datasets.length > 1;
  return new Chart(canvas, {
    type: 'bar',
    data: {
      labels,
      datasets: datasets.map(d => ({
        type: d.type || 'bar', label: d.label, data: d.data,
        backgroundColor: d.color, borderColor: d.type === 'line' ? d.color : C.surface,
        borderWidth: d.type === 'line' ? 2 : (stacked ? { top: 2 } : 0),
        borderRadius: stacked ? 2 : 4, borderSkipped: 'start', pointRadius: 0, tension: 0.3,
        maxBarThickness: 34, categoryPercentage: 0.85, barPercentage: 0.9, order: d.type === 'line' ? 0 : 1,
      })),
    },
    options: {
      indexAxis: horizontal ? 'y' : 'x',
      interaction: { mode: 'index', intersect: false },
      onClick: onClick ? (e, els) => els.length && onClick(els[0].index) : undefined,
      plugins: {
        legend: { display: legend ?? many, position: 'top', align: 'end' },
        tooltip: {
          callbacks: {
            title: items => tipTitle ? tipTitle(items[0].dataIndex) : (xLabelFmt ? xLabelFmt(labels[items[0].dataIndex]) : items[0].label),
            label: it => ` ${it.dataset.label ? it.dataset.label + ' : ' : ''}${yFmt(it.parsed[horizontal ? 'x' : 'y'])}`,
            footer: stacked && many ? items => 'Total : ' + yFmt(items.reduce((s, i) => s + (i.dataset.type === 'line' ? 0 : i.parsed[horizontal ? 'x' : 'y']), 0)) : undefined,
          },
        },
      },
      scales: horizontal ? {
        y: { ...axisX(), grid: { display: false } },
        x: { ...axisY(), stacked, ticks: { callback: v => yFmt(v) } },
      } : {
        x: { ...axisX(), stacked, ticks: { maxRotation: 0, autoSkipPadding: 14, callback: function (v) { const l = this.getLabelForValue(v); return xLabelFmt ? xLabelFmt(l) : l; } } },
        y: { ...axisY(), stacked, ticks: { callback: v => yFmt(v) }, ...extraAxis },
      },
    },
  });
}

// nuage de points dans le temps (x = date ISO) + moyenne glissante
function timeScatter(canvas, { points, rolling, color = C.s[0], yFmt = v => fmt.n(v), reverse = false, label = 'Sortie', rollLabel = 'Moyenne glissante', yTitle }) {
  const ts = points.map(p => Date.parse(p.x));
  const ds = [{ type: 'scatter', label, data: points.map((p, i) => ({ x: ts[i], y: p.y, p })),
    backgroundColor: color + '66', borderColor: 'transparent', pointRadius: 3, pointHoverRadius: 6 }];
  if (rolling) ds.push({ type: 'line', label: rollLabel, data: rolling.map((v, i) => ({ x: ts[i], y: v })),
    borderColor: C.text, borderWidth: 2, pointRadius: 0, tension: 0.3 });
  return new Chart(canvas, {
    data: { datasets: ds },
    options: {
      parsing: false,
      onClick: (e, els) => { const p = els.length && ds[els[0].datasetIndex].data[els[0].index].p; if (p && p.id) location = '/activite/' + p.id; },
      plugins: {
        legend: { display: !!rolling, position: 'top', align: 'end' },
        tooltip: { callbacks: {
          title: items => fmt.date(new Date(items[0].parsed.x).toISOString()),
          label: it => { const p = it.raw.p; return ` ${p ? p.name + ' : ' : 'Moyenne : '}${yFmt(it.parsed.y)}`; },
        } },
      },
      scales: {
        x: { type: 'linear', ...axisX(), min: ts[0], max: ts[ts.length - 1], ticks: { maxRotation: 0, autoSkipPadding: 20, callback: v => { const d = new Date(v); return `${MONTHS[d.getMonth()]} ${String(d.getFullYear()).slice(2)}`; } } },
        y: { ...axisY({ beginAtZero: false }), reverse, ticks: { callback: v => yFmt(v) }, title: yTitle ? { display: true, text: yTitle } : undefined,
          ...(reverse ? paceAxis(points.map(p => p.y)) : {}) },
      },
    },
  });
}

// ------------------------------------------------------------------ calendrier (style GitHub)
function seqColor(v, max) {
  if (!v) return C.empty;
  const r = Math.min(1, Math.sqrt(v / max));
  return C.seq[Math.min(C.seq.length - 1, Math.floor(r * C.seq.length))];
}

function calendarHeatmap(container, cal, valueFmt, unitLabel) {
  const start = new Date(cal.start + 'T00:00:00'), end = new Date(cal.end + 'T00:00:00');
  const first = new Date(start); first.setDate(first.getDate() - ((first.getDay() + 6) % 7));
  const vals = Object.values(cal.values);
  const max = vals.length ? [...vals].sort((a, b) => a - b)[Math.floor(vals.length * 0.95)] || Math.max(...vals) : 1;
  const gap = 3, left = 28, top = 18;
  const weeks = Math.ceil((Math.round((end - first) / 86400000) + 1) / 7);
  const avail = (container.clientWidth || 1200) - 40;
  const cell = Math.max(10, Math.min(20, Math.floor((avail - left) / weeks) - gap));
  const W = left + weeks * (cell + gap), H = top + 7 * (cell + gap);
  let svg = `<svg width="${W}" height="${H}" role="img" aria-label="Calendrier d'activité">`;
  ['L', '', 'M', '', 'V', '', 'D'].forEach((l, i) => { if (l) svg += `<text x="0" y="${top + i * (cell + gap) + 10}">${l}</text>`; });
  let lastMonth = -1;
  for (let d = new Date(first); d <= end; d.setDate(d.getDate() + 1)) {
    const w = Math.floor(Math.round((d - first) / 86400000) / 7), wd = (d.getDay() + 6) % 7;
    const x = left + w * (cell + gap), y = top + wd * (cell + gap);
    if (d < start) continue;
    if (d.getDate() <= 7 && wd === 0 && d.getMonth() !== lastMonth) {
      lastMonth = d.getMonth();
      svg += `<text x="${x}" y="11">${MONTHS[d.getMonth()]}</text>`;
    }
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const v = cal.values[iso] || 0;
    svg += `<rect x="${x}" y="${y}" width="${cell}" height="${cell}" rx="3" fill="${seqColor(v, max)}"><title>${fmt.date(iso)} : ${v ? valueFmt(v) : 'repos'}</title></rect>`;
  }
  svg += '</svg>';
  container.append(el('div', { class: 'cal', html: svg }));
  const lg = el('div', { class: 'legend-scale' }, 'moins ');
  [C.empty, ...C.seq].forEach(c => lg.append(el('span', { class: 'sq', style: `background:${c}` })));
  lg.append(` plus (${unitLabel})`);
  container.append(lg);
}

// ------------------------------------------------------------------ matrice année × mois
function matrix(container, m, valueFmt, totalFmt = valueFmt) {
  const all = m.values.flat().filter(v => v > 0);
  const max = all.length ? Math.max(...all) : 1;
  let h = '<table class="matrix"><thead><tr><th></th>' + MONTHS.map(x => `<th>${x}</th>`).join('') + '<th>Total</th></tr></thead><tbody>';
  m.years.forEach((y, i) => {
    const row = m.values[i];
    h += `<tr><th>${y}</th>` + row.map((v, j) => {
      const bg = seqColor(v, max);
      const light = bg === C.seq[5] || bg === C.seq[4];
      return `<td style="background:${bg};color:${light ? '#0b0b0b' : (v ? '#fff' : '#555')}" title="${MONTHS[j]} ${y} : ${valueFmt(v)}">${v ? valueFmt(v) : '·'}</td>`;
    }).join('') + `<td class="tot">${totalFmt(row.reduce((a, b) => a + b, 0))}</td></tr>`;
  });
  container.append(el('div', { class: 'tbl-wrap', html: h + '</tbody></table>' }));
}

// ------------------------------------------------------------------ tableau triable
function table(container, columns, rows, { search = false, maxHeight, limit = Infinity } = {}) {
  let sortKey = null, asc = false, filter = '';
  const wrap = el('div', { class: 'tbl-wrap' });
  if (maxHeight) wrap.style.maxHeight = maxHeight;
  const input = search ? el('input', { class: 'search', placeholder: 'Nom, lieu ou date…', oninput: e => { filter = e.target.value.toLowerCase(); draw(); } }) : null;
  if (input) container.append(input);
  container.append(wrap);
  function draw() {
    let r = rows;
    if (filter) r = r.filter(x => (x.name || '').toLowerCase().includes(filter) || (x.place || '').toLowerCase().includes(filter) || (x.date || '').includes(filter));
    if (sortKey) {
      const col = columns.find(c => c.key === sortKey);
      const get = col.sortVal || (x => x[sortKey]);
      r = [...r].sort((a, b) => { const va = get(a), vb = get(b); if (va == null) return 1; if (vb == null) return -1; return (va > vb ? 1 : va < vb ? -1 : 0) * (asc ? 1 : -1); });
    }
    let h = '<table class="t"><thead><tr>' + columns.map(c => `<th data-k="${c.key}" class="${c.num ? 'num' : ''} ${sortKey === c.key ? 'sorted' + (asc ? ' asc' : '') : ''}">${c.label}</th>`).join('') + '</tr></thead><tbody>';
    const hiddenRows = r.length - limit;
    if (hiddenRows > 0) r = r.slice(0, limit);
    for (const x of r) h += '<tr>' + columns.map(c => `<td class="${c.num ? 'num' : ''}">${c.fmt ? c.fmt(x[c.key], x) : esc(x[c.key] ?? '–')}</td>`).join('') + '</tr>';
    wrap.innerHTML = h + '</tbody></table>';
    if (hiddenRows > 0) wrap.append(el('button', { class: 'btn', style: 'display:block;margin:12px auto', onclick: () => { limit = Infinity; draw(); } }, `Afficher les ${fmt.n(hiddenRows)} autres`));
    wrap.querySelectorAll('th').forEach(th => th.onclick = () => {
      const k = th.dataset.k;
      if (sortKey === k) asc = !asc; else { sortKey = k; asc = false; }
      draw();
    });
  }
  draw();
}

// ------------------------------------------------------------------ carte
function decodePolyline(str) {
  let i = 0, lat = 0, lng = 0;
  const out = [];
  while (i < str.length) {
    for (const k of [0, 1]) {
      let b, shift = 0, res = 0;
      do { b = str.charCodeAt(i++) - 63; res |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
      const dv = (res & 1) ? ~(res >> 1) : (res >> 1);
      if (k === 0) lat += dv; else lng += dv;
    }
    out.push([lat / 1e5, lng / 1e5]);
  }
  return out;
}

// Leaflet n'est chargé que lorsqu'une carte approche de l'écran
let _leaflet;
const loadLeaflet = () => _leaflet || (_leaflet = new Promise((ok, ko) => {
  document.head.append(el('link', { rel: 'stylesheet', href: '/static/vendor/leaflet.css' }));
  const s = el('script', { src: '/static/vendor/leaflet.js' });
  s.onload = ok; s.onerror = () => ko(new Error('Leaflet'));
  document.head.append(s);
}));

function baseMap(div) {
  const map = L.map(div, { preferCanvas: true, zoomControl: true });
  // tuiles OpenStreetMap standard (les mêmes que folium), sans clé API
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; contributeurs OpenStreetMap', maxZoom: 19,
  }).addTo(map);
  return map;
}

function tracksMap(container, url, colorFn) {
  const div = el('div', { class: 'map' });
  container.append(div);
  const note = el('div', { class: 'hint', style: 'margin-top:8px' }, 'Chargement des traces…');
  container.append(note);
  whenNear(div, () => Promise.all([fetchOnce(url), loadLeaflet()]).then(([tracks]) => {
    if (!tracks.length) { div.remove(); note.textContent = 'Aucune trace GPS.'; return; }
    const map = baseMap(div);
    const renderer = L.canvas({ padding: 0.5 });
    const bounds = L.latLngBounds([]), starts = [];
    tracks.forEach(t => {
      const pts = decodePolyline(t.pl);
      if (pts.length < 2) return;
      starts.push(pts[0]);
      const line = L.polyline(pts, { color: colorFn(t), weight: 2, opacity: 0.45, renderer });
      line.bindPopup(`<b>${esc(t.name)}</b><br>${fmt.date(t.date)} · ${typeLabel(t.type)}<br><a href="/activite/${t.id}">Voir l'activité →</a>`);
      line.on('mouseover', () => line.setStyle({ opacity: 1, weight: 4 }));
      line.on('mouseout', () => line.setStyle({ opacity: 0.45, weight: 2 }));
      line.addTo(map);
      pts.forEach(p => bounds.extend(p));
    });
    // cadre sur la zone où il y a le plus de traces (évite le dézoom à cause d'un voyage)
    const lat = starts.map(p => p[0]).sort((a, b) => a - b), lng = starts.map(p => p[1]).sort((a, b) => a - b);
    const q = (arr, f) => arr[Math.floor((arr.length - 1) * f)];
    const core = L.latLngBounds([q(lat, 0.1), q(lng, 0.1)], [q(lat, 0.9), q(lng, 0.9)]);
    map.fitBounds(core.isValid() ? core.pad(0.4) : bounds, { maxZoom: 13 });
    note.textContent = `${nf(0).format(tracks.length)} traces · clique sur une trace pour ouvrir l'activité`;
  }).catch(e => { note.textContent = `Traces non chargées (${e.message}).`; }));
}

// légende HTML simple (quand Chart.js n'affiche pas la sienne)
function legendRow(parent, items) {
  const r = el('div', { class: 'legend-row' });
  items.forEach(([label, color]) => r.append(el('span', { html: `<i style="background:${color}"></i>${esc(label)}` })));
  parent.append(r);
}

// l'adresse porte la version des données : tant qu'elles n'ont pas changé, le navigateur ne redemande rien
const versioned = url => /^\/api\/(overview|sport|map|wrap|activity|filters)/.test(url) ? url + (url.includes('?') ? '&' : '?') + 'v=' + DATA_V : url;
// charge d'avance, une par une, les données des autres pages (une seule fois par version)
function warmUp() {
  if (navigator.connection?.saveData || sessionStorage.warm === DATA_V) return;
  const urls = ['/api/overview', '/api/map/all', ...Object.keys(GROUP_URL).flatMap(g => [`/api/sport/${g}`, `/api/map/${g}`]), '/api/filters', '/api/wrap'];
  (async () => {
    for (const u of urls) { const r = await fetch(versioned(u), { priority: 'low' }); if (!r.ok) return; await r.arrayBuffer(); }
    sessionStorage.warm = DATA_V;
  })().catch(() => {});
}
const whenActive = fn => document.prerendering ? document.addEventListener('prerenderingchange', fn, { once: true }) : fn();
addEventListener('load', () => whenActive(() => setTimeout(warmUp, 1500)));
// retour arrière sur une page gardée en mémoire alors que les données ont changé
addEventListener('pageshow', e => { if (e.persisted && sessionStorage.changed > +performance.timeOrigin) location.reload(); });
const markChanged = () => { sessionStorage.changed = Date.now(); };

function fetchJSON(url) { return fetch(versioned(url)).then(r => { if (r.status === 401) location = '/login'; if (!r.ok) throw new Error(r.status); return r.json(); }); }

// ------------------------------------------------------------------ masquer / exclure une sortie
function setFlags(id, body) {
  return fetch(`/api/activity/${id}/flags`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    .then(r => { if (!r.ok) throw new Error(r.status); markChanged(); return r.json(); });
}
// bouton en deux temps : 1er clic = « Confirmer ? », 2e clic = action
function confirmButton(label, confirmLabel, cls, action) {
  const b = el('button', { class: 'btn ' + cls }, label);
  let armed = false, t;
  b.onclick = e => {
    e.preventDefault(); e.stopPropagation();
    if (!armed) { armed = true; b.textContent = confirmLabel; b.classList.add('armed'); t = setTimeout(() => { armed = false; b.textContent = label; b.classList.remove('armed'); }, 3500); return; }
    clearTimeout(t); b.disabled = true;
    Promise.resolve(action()).catch(() => { armed = false; b.disabled = false; b.classList.remove('armed'); b.textContent = 'Échec, réessayer'; });
  };
  return b;
}
