/* Toutes les activités, filtrables, chargées par pages de 50 */
const root = document.getElementById('app');
const PAGE = 50;
const MULTI = ['types', 'gear', 'workout'];
const FIELDS = ['q', 'from', 'to', 'dmin', 'dmax', 'emin', 'emax', 'tmin', 'tmax', 'trainer', 'status', 'sort', 'order'];

// ---------- état (lu depuis l'URL pour pouvoir partager / revenir en arrière)
const url = new URL(location);
const S = { sort: 'date', order: 'desc', status: 'visible' };
FIELDS.forEach(k => { if (url.searchParams.get(k)) S[k] = url.searchParams.get(k); });
MULTI.forEach(k => { S[k] = url.searchParams.getAll(k); });

let agg = null;   // totaux de la sélection
let offset = 0, loading = false, done = false, reqId = 0;
let tbody, totalsEl, sentinel, moreBtn, emptyEl;

fetchJSON('/api/filters').then(buildUI).catch(e => { root.innerHTML = `<div class="loading">Erreur (${e.message}).</div>`; });

function qs(extra = {}) {
  const p = new URLSearchParams();
  FIELDS.forEach(k => { if (S[k] && !(k === 'status' && S[k] === 'visible') && !(k === 'sort' && S[k] === 'date') && !(k === 'order' && S[k] === 'desc')) p.set(k, S[k]); });
  MULTI.forEach(k => (S[k] || []).forEach(v => p.append(k, v)));
  Object.entries(extra).forEach(([k, v]) => p.set(k, v));
  return p;
}

function buildUI(opt) {
  root.innerHTML = '';
  hero(root, { kicker: 'Toutes tes sorties', title: 'Activités', color: C.s[6], compact: true,
    sub: 'Filtre comme tu veux : dates, distance, dénivelé, durée, sport, type de sortie, équipement…' });

  const f = el('div', { class: 'card filters' });
  root.append(f);

  // --- ligne 1 : recherche + dates
  const quick = el('div', { class: 'chips' });
  const y = new Date().getFullYear(), p2 = n => String(n).padStart(2, '0'),
    iso = d => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`, today = new Date();
  [['Tout', null, null], [`${y}`, `${y}-01-01`, `${y}-12-31`], [`${y - 1}`, `${y - 1}-01-01`, `${y - 1}-12-31`],
   ['12 derniers mois', iso(new Date(today.getFullYear() - 1, today.getMonth(), today.getDate() + 1)), iso(today)],
   ['30 derniers jours', iso(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 29)), iso(today)]].forEach(([lab, a, b]) =>
    quick.append(el('button', { class: 'chip', onclick: () => { S.from = a; S.to = b; f.querySelector('[name=from]').value = a || ''; f.querySelector('[name=to]').value = b || ''; refresh(); } }, lab)));
  f.append(row('Période', el('div', { class: 'frow' },
    input('q', 'text', 'Nom, ville ou département…', 'wide'), input('from', 'date'), el('span', { class: 'muted' }, 'au'), input('to', 'date'), quick)));

  // --- ligne 2 : bornes
  f.append(el('div', { class: 'franges' },
    range('Distance', 'dmin', 'dmax', 'km'), range('Dénivelé +', 'emin', 'emax', 'm'), range('Durée', 'tmin', 'tmax', 'min')));

  // --- sports par groupe
  const byG = {};
  opt.types.forEach(t => (byG[t.sport_group] = byG[t.sport_group] || []).push(t));
  const sp = el('div', { class: 'chips' });
  GROUPS_ORDER.filter(g => byG[g]).forEach(g => {
    sp.append(el('span', { class: 'chip-sep', style: `color:${GROUP_COLOR[g]}` }, GROUP_LABEL[g]));
    byG[g].forEach(t => sp.append(toggleChip('types', t.sport_type, `${typeLabel(t.sport_type)} <em>${t.n}</em>`, GROUP_COLOR[g])));
  });
  f.append(row('Sport', sp));

  // --- type de sortie + intérieur
  const wk = el('div', { class: 'chips' });
  opt.workouts.forEach(w => wk.append(toggleChip('workout', w.key, w.label)));
  wk.append(el('span', { class: 'chip-sep' }, 'Lieu'));
  [['', 'Partout'], ['0', 'Dehors'], ['1', 'Home trainer / tapis']].forEach(([v, lab]) =>
    wk.append(radioChip('trainer', v, lab)));
  f.append(row('Type de sortie', wk));

  // --- équipement
  if (opt.gear.length) {
    const ge = el('div', { class: 'chips' });
    opt.gear.forEach(g => ge.append(toggleChip('gear', g.id, `${g.gear_type === 'bike' ? '🚲' : '👟'} ${esc(g.name)}${g.retired ? ' (retiré)' : ''} <em>${fmt.km(g.km, 0)}</em>`)));
    ge.append(toggleChip('gear', 'none', 'Sans équipement'));
    f.append(row('Équipement', ge));
  }

  // --- affichage + reset
  const st = el('div', { class: 'chips' });
  [['visible', 'Sorties visibles'], ['excluded', `Exclues des classements (${opt.excluded})`], ['hidden', `Supprimées du site (${opt.hidden})`], ['all', 'Tout']].forEach(([v, lab]) =>
    st.append(radioChip('status', v, lab)));
  st.append(el('button', { class: 'btn', style: 'margin-left:auto', onclick: () => { location = '/activites'; } }, 'Réinitialiser les filtres'));
  f.append(row('Afficher', st));

  // --- totaux + tableau
  totalsEl = el('div', { class: 'totals' });
  root.append(totalsEl);
  const card_ = el('div', { class: 'card' });
  root.append(card_);
  const cols = [['date', 'Date'], [null, 'Nom'], [null, 'Type'], ['distance', 'Distance'], ['duration', 'Durée'], ['elev', 'D+'],
    ['speed', 'Vitesse / allure'], ['hr', 'FC'], [null, 'Équipement'], ['kudos', 'Kudos'], [null, '']];
  const table_ = el('table', { class: 't list' });
  const thr = el('tr');
  cols.forEach(([k, lab], i) => {
    const th = el('th', { class: (i >= 3 && i <= 7) || k === 'kudos' ? 'num' : '' }, lab);
    if (k) {
      th.dataset.k = k;
      th.onclick = () => { if (S.sort === k) S.order = S.order === 'asc' ? 'desc' : 'asc'; else { S.sort = k; S.order = 'desc'; } refresh(); };
    } else th.style.cursor = 'default';
    thr.append(th);
  });
  table_.append(el('thead', {}, thr));
  tbody = el('tbody');
  table_.append(tbody);
  card_.append(el('div', { class: 'tbl-wrap', style: 'max-height:none' }, table_));
  emptyEl = el('div', { class: 'empty-note', style: 'display:none' }, 'Aucune activité ne correspond à ces filtres.');
  moreBtn = el('button', { class: 'btn', style: 'display:none;margin:14px auto 0', onclick: loadMore }, 'Charger plus');
  sentinel = el('div', { style: 'height:1px' });
  card_.append(emptyEl, el('div', { style: 'display:flex' }, moreBtn), sentinel);
  new IntersectionObserver(es => { if (es[0].isIntersecting) loadMore(); }, { rootMargin: '600px' }).observe(sentinel);
  refresh();
}

// ---------- composants de filtre
function row(label, content) { return el('div', { class: 'fline' }, el('div', { class: 'flabel' }, label), content); }
let deb;
function input(name, type, ph, cls = '') {
  const i = el('input', { name, type, placeholder: ph || '', class: 'finput ' + cls, value: S[name] || '' });
  i.oninput = () => { S[name] = i.value || null; clearTimeout(deb); deb = setTimeout(refresh, type === 'date' ? 50 : 350); };
  return i;
}
function range(label, a, b, unit) {
  const mk = n => { const i = input(n, 'number', n.endsWith('min') ? 'min' : 'max', 'num'); i.min = 0; return i; };
  return el('div', { class: 'frange' }, el('div', { class: 'flabel' }, label), el('div', { class: 'frow' }, mk(a), el('span', { class: 'muted' }, '–'), mk(b), el('span', { class: 'muted' }, unit)));
}
function toggleChip(key, value, html, color) {
  const on = () => S[key].includes(value);
  const c = el('button', { class: 'chip' + (on() ? ' on' : ''), html, style: color ? `--cc:${color}` : '' });
  c.onclick = () => { S[key] = on() ? S[key].filter(x => x !== value) : [...S[key], value]; c.classList.toggle('on', on()); refresh(); };
  return c;
}
function radioChip(key, value, label) {
  const c = el('button', { class: 'chip radio' + ((S[key] || '') === value || (!S[key] && key === 'status' && value === 'visible') ? ' on' : ''), 'data-key': key }, label);
  c.onclick = () => {
    S[key] = value || null;
    c.parentNode.querySelectorAll(`.chip.radio[data-key=${key}]`).forEach(x => x.classList.toggle('on', x === c));
    refresh();
  };
  return c;
}

// ---------- chargement
function refresh() {
  offset = 0; done = false;
  history.replaceState(null, '', '/activites' + (qs().toString() ? '?' + qs() : ''));
  document.querySelectorAll('table.list th[data-k]').forEach(th => {
    th.classList.toggle('sorted', th.dataset.k === S.sort);
    th.classList.toggle('asc', th.dataset.k === S.sort && S.order === 'asc');
  });
  tbody.innerHTML = '';
  load(true);
}
function loadMore() { if (!loading && !done && tbody) load(false); }
function load(first) {
  loading = true;
  const id = ++reqId;
  fetchJSON('/api/activities?' + qs({ limit: PAGE, offset })).then(d => {
    if (id !== reqId) return;   // une requête plus récente a été lancée
    agg = d;
    showTotals();
    d.rows.forEach(r => tbody.append(rowEl(r)));
    offset += d.rows.length;
    done = offset >= d.total;
    emptyEl.textContent = 'Aucune activité ne correspond à ces filtres.';
    emptyEl.style.display = d.total ? 'none' : 'block';
    moreBtn.style.display = done ? 'none' : 'block';
    showMore();
    loading = false;
    // grand écran : le bas de liste est encore visible, on enchaîne
    if (!done && sentinel.getBoundingClientRect().top < innerHeight + 600) loadMore();
  }).catch(e => {
    if (id !== reqId) return;
    loading = false;
    emptyEl.textContent = `Chargement impossible (${e.message}).`;
    emptyEl.style.display = 'block';
    moreBtn.style.display = 'block';
    moreBtn.textContent = 'Réessayer';
  });
}
function showMore() { moreBtn.textContent = `Charger plus (${fmt.n(agg.total - offset)} restantes)`; }
function showTotals() {
  const d = agg;
  totalsEl.innerHTML = `<b>${fmt.n(d.total)}</b> activité${d.total > 1 ? 's' : ''} · <b>${fmt.km(d.km, 0)}</b> · <b>${fmt.dur(d.seconds)}</b> · <b>${fmt.n(d.elev)} m</b> de D+` +
    (d.total ? ` · moyenne <b>${fmt.km(d.km / d.total, 1)}</b> et <b>${fmt.dur(d.seconds / d.total)}</b> par sortie` : '');
}
// une ligne quitte la sélection : totaux à jour, et la page suivante ne doit pas sauter une sortie
function rowGone(r) {
  offset--;
  agg = { ...agg, total: agg.total - 1, km: agg.km - r.km, seconds: agg.seconds - (r.moving_time || 0), elev: agg.elev - (r.elev || 0) };
  showTotals(); showMore();
}

function failed(e) { alert(`Modification non enregistrée (${e.message}).`); }

function rowEl(r) {
  const sp = speedFmt({ course: 'pace', natation: 'swim' }[r.group]);
  const tr = el('tr', { class: (r.hidden ? 'is-hidden ' : '') + (r.excluded ? 'is-excluded' : '') });
  tr.innerHTML = `
    <td>${fmt.date(r.date)} <span class="muted">${r.time}</span></td>
    <td class="name">${actLink(r)}${r.workout ? ` <span class="pill">${r.workout}</span>` : ''}${r.excluded ? ' <span class="pill warn" title="Exclue des classements">exclue</span>' : ''}${r.hidden ? ' <span class="pill bad">supprimée</span>' : ''}${r.place ? `<div class="place">${esc(r.place)}</div>` : ''}</td>
    <td><i class="sw" style="background:${GROUP_COLOR[r.group] || GROUP_COLOR.autre}"></i>${typeLabel(r.sport_type)}${r.trainer ? ' <span class="muted">(intérieur)</span>' : ''}</td>
    <td class="num">${fmt.km(r.km, 2)}</td>
    <td class="num">${fmt.dur(r.moving_time)}</td>
    <td class="num">${fmt.m(r.elev)}</td>
    <td class="num">${sp(r.speed)}</td>
    <td class="num">${r.hr ? fmt.n(r.hr) : '–'}</td>
    <td class="muted">${esc(r.gear || '–')}</td>
    <td class="num">${r.kudos ?? 0}</td>
    <td class="acts"></td>`;
  const a = tr.querySelector('.acts');
  if (r.hidden) a.append(el('button', { class: 'ibtn', title: 'Restaurer', onclick: () => setFlags(r.id, { hidden: false }).then(() => {
    if (S.status === 'hidden') { rowGone(r); tr.remove(); } else tr.replaceWith(rowEl({ ...r, hidden: false }));
  }).catch(failed) }, '↺'));
  else {
    a.append(el('button', { class: 'ibtn' + (r.excluded ? ' on' : ''), title: r.excluded ? 'Réintégrer dans les classements' : 'Exclure des classements',
      onclick: () => setFlags(r.id, { excluded: !r.excluded }).then(x => {
        if (S.status === 'excluded' && !x.excluded) { rowGone(r); tr.remove(); } else tr.replaceWith(rowEl({ ...r, excluded: x.excluded }));
      }).catch(failed) }, '🚫'));
    const del = confirmButton('🗑', 'Sûr ?', 'ibtn', () => setFlags(r.id, { hidden: true }).then(() => {
      if (S.status === 'all') { tr.replaceWith(rowEl({ ...r, hidden: true })); return; }
      rowGone(r); tr.classList.add('gone'); setTimeout(() => tr.remove(), 300); }));
    del.title = 'Supprimer du site (rien n\'est modifié sur Strava)';
    a.append(del);
  }
  return tr;
}
