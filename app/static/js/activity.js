/* Page d'une activité */
const root = document.getElementById('app');

fetchJSON(`/api/activity/${AID}`).then(render).catch(e => {
  root.innerHTML = `<div class="loading">Activité introuvable (${e.message}).</div>`;
});

function render(a) {
  root.innerHTML = '';
  document.body.style.setProperty('--accent', GROUP_COLOR[a.sport_group] || GROUP_COLOR.autre);
  document.title = `${a.name} · Mes stats Strava`;
  const U = a.unit, sp = speedFmt(U), main = GROUP_COLOR[a.sport_group] || GROUP_COLOR.autre, PACE = isPace(U);
  const back = GROUP_URL[a.sport_group] ? `<a class="act" href="${GROUP_URL[a.sport_group]}">← ${GROUP_LABEL[a.sport_group]}</a>` : '';
  const [d, t] = a.start_date_local.split(' ');
  const pl = a.polyline || a.summary_polyline;
  hero(root, { kicker: `${typeLabel(a.sport_type)} · ${fmt.date(d)} à ${t.replace(':', 'h')}`, title: a.name,
    num: fmt.n(a.distance / 1000, 2), unit: `km · ${a.total_elevation_gain ? fmt.n(a.total_elevation_gain) + ' m D+ · ' : ''}${fmt.hms(a.moving_time)}`, color: main,
    sub: [back, a.place && `<b>${esc(a.place)}</b>`, a.device_name && esc(a.device_name), a.gear_name && esc(a.gear_name),
      `<a class="act" href="https://www.strava.com/activities/${a.id}" target="_blank" rel="noopener">Voir sur Strava ↗</a>`].filter(Boolean).join(' · '),
    ridge: a.streams && a.streams.altitude, ridgeLabel: 'profil d\'altitude',
    traces: pl ? [pl] : null, single: true });
  // actions : exclure des classements / supprimer du site
  const bar = el('div', { class: 'act-actions' });
  if (a.hidden) bar.append(el('span', { class: 'flag bad' }, '🗑 Supprimée du site : elle n\'apparaît plus nulle part'));
  else if (a.excluded) bar.append(el('span', { class: 'flag' }, '🚫 Exclue des records et classements (comptée dans les totaux)'));
  if (!a.hidden) bar.append(a.excluded
    ? el('button', { class: 'btn', onclick: () => setFlags(a.id, { excluded: false }).then(() => location.reload()) }, 'Réintégrer dans les classements')
    : confirmButton('Exclure des classements', 'Confirmer l\'exclusion ?', '', () => setFlags(a.id, { excluded: true }).then(() => location.reload())));
  bar.append(a.hidden
    ? el('button', { class: 'btn', onclick: () => setFlags(a.id, { hidden: false }).then(() => location.reload()) }, 'Restaurer la sortie')
    : confirmButton('Supprimer du site', 'Confirmer la suppression ?', 'danger', () => setFlags(a.id, { hidden: true }).then(() => location.reload())));
  bar.append(el('span', { class: 'muted', style: 'font-size:12px' }, 'Rien n\'est modifié sur Strava.'));
  root.append(bar);
  if (a.description) root.append(el('p', { class: 'muted', style: 'margin-top:-6px' }, a.description));

  kpiTiles(root, [
    { l: 'Distance', v: `${fmt.n(a.distance / 1000, 2)}<small>km</small>` },
    { l: 'Temps en mouvement', v: fmt.hms(a.moving_time), d: `temps total ${fmt.hms(a.elapsed_time)}` },
    a.sport_group === 'natation' ? null : { l: 'Dénivelé positif', v: `${fmt.n(a.total_elevation_gain)}<small>m</small>`, d: a.elev_high ? `point haut ${fmt.m(a.elev_high)}` : '' },
    { l: PACE ? 'Allure moyenne' : 'Vitesse moyenne', v: sp(a.average_speed), d: `max ${sp(a.max_speed)}` },
    a.average_heartrate ? { l: 'FC moyenne', v: `${fmt.n(a.average_heartrate)}<small>bpm</small>`, d: `max ${fmt.n(a.max_heartrate)} bpm` } : null,
    a.average_watts ? { l: 'Puissance moyenne', v: `${fmt.n(a.average_watts)}<small>W</small>`, d: a.weighted_average_watts ? `normalisée ${a.weighted_average_watts} W · max ${a.max_watts} W` : '' } : null,
    a.average_cadence ? { l: 'Cadence moyenne', v: fmt.n(a.average_cadence * (a.sport_group === 'course' ? 2 : 1)), d: { course: 'pas/min', natation: 'mouvements/min' }[a.sport_group] || 'tr/min' } : null,
    a.calories ? { l: 'Calories', v: `${fmt.n(a.calories)}<small>kcal</small>`, d: a.kilojoules ? `${fmt.n(a.kilojoules)} kJ` : '' } : null,
    a.average_temp != null ? { l: 'Température', v: `${fmt.n(a.average_temp)}<small>°C</small>` } : null,
    a.training_load ? { l: 'Charge (TRIMP)', v: fmt.n(a.training_load) } : null,
    { l: 'Kudos', v: fmt.n(a.kudos_count), d: `${a.achievement_count || 0} trophées · ${a.pr_count || 0} records` },
  ]);

  const s = a.streams;
  // ---- vue 3D
  if ((s && s.latlng) || a.polyline || a.summary_polyline) {
    const g3 = section(root, 'Vue 3D');
    const cc = card(g3, { title: 'Ta sortie en relief', hint: 'Clic gauche pour tourner, molette pour zoomer, clic droit pour te déplacer · ▶ pour rejouer la sortie', cls: 'c12', canvas: false });
    const box = el('div', { class: 'v3d-host' }, el('div', { class: 'empty-note' }, 'Préparation de la 3D…'));
    cc.card.append(box);
    const go = () => window.View3D.mount(box, a).then(ok => { if (!ok) g3.previousSibling.remove(), g3.remove(); })
      .catch(err => { box.innerHTML = '<div class="empty-note">La vue 3D n\'a pas pu démarrer (WebGL désactivé ?).</div>'; console.error(err); });
    whenActive(() => whenNear(box, () => window.View3D ? go() : window.addEventListener('view3d-ready', go, { once: true })));
  }
  const grid = section(root, 'Parcours');
  // ---- carte
  const pts = s && s.latlng ? s.latlng : (a.polyline || a.summary_polyline ? decodePolyline(a.polyline || a.summary_polyline) : null);
  {
    const cc = card(grid, { title: 'Carte', cls: a.zones.length ? 'c7' : 'c12', canvas: false });
    if (pts && pts.length > 1) {
      const div = el('div', { class: 'map small' });
      cc.card.append(div);
      whenNear(div, () => loadLeaflet().then(() => {
        const map = baseMap(div);
        const line = L.polyline(pts, { color: main, weight: 4 }).addTo(map);
        L.circleMarker(pts[0], { radius: 6, color: '#fff', fillColor: C.s[5], fillOpacity: 1, weight: 2 }).addTo(map).bindTooltip('Départ');
        L.circleMarker(pts[pts.length - 1], { radius: 6, color: '#fff', fillColor: C.s[7], fillOpacity: 1, weight: 2 }).addTo(map).bindTooltip('Arrivée');
        map.fitBounds(line.getBounds(), { padding: [20, 20] });
      }));
    } else cc.card.append(el('div', { class: 'empty-note' }, a.trainer ? 'Sortie sur home trainer : pas de trace GPS.' : 'Pas de trace GPS.'));
  }
  // ---- zones
  if (a.zones.length) {
    const zc = ['#1757ac', '#2370cd', '#338ced', '#6aabf1', '#b6d5f8'];
    const tot = a.zones.reduce((x, z) => x + z.seconds, 0);
    const cc = card(grid, { title: 'Zones cardio', cls: 'c5', size: 'tall' });
    barChart(cc.canvas, { horizontal: true, labels: a.zones.map(z => 'Z' + z.zone), yFmt: v => fmt.dur(v),
      tipTitle: i => `Zone ${a.zones[i].zone} · ${fmt.pct(a.zones[i].seconds / tot * 100, 1)}`,
      datasets: [{ label: 'Temps', data: a.zones.map(z => z.seconds), color: a.zones.map(z => zc[z.zone - 1]) }], legend: false });
  }

  // ---- courbes
  if (s && s.time) {
    const gS = section(root, 'Données seconde par seconde');
    const useDist = s.distance && s.distance[s.distance.length - 1] > 500;
    const xs = useDist ? s.distance.map(v => v / 1000) : s.time.map(v => v / 60);
    const xFmt = useDist ? (v => fmt.km(v, 1)) : (v => fmt.n(v) + ' min');
    const plot = (title, values, color, yFmt, opts = {}) => {
      if (!values || !values.some(v => v)) return;
      const cc = card(gS, { title, cls: opts.cls || 'c6', size: opts.size || 'short' });
      new Chart(cc.canvas, { type: 'line', data: { datasets: [{ label: title, data: xs.map((x, i) => ({ x, y: values[i] })),
        borderColor: color, backgroundColor: color + '33', fill: opts.fill ? 'start' : false, borderWidth: 1.5, pointRadius: 0, tension: 0.2 }] },
      options: { parsing: false, interaction: { mode: 'index', intersect: false },
        plugins: { legend: { display: false }, tooltip: { callbacks: { title: it => xFmt(it[0].parsed.x), label: it => ' ' + yFmt(it.parsed.y) } } },
        scales: { x: { type: 'linear', ...axisX(), max: xs[xs.length - 1], ticks: { callback: xFmt } },
          y: { ...axisY({ beginAtZero: false }), reverse: !!opts.reverse, ticks: { callback: yFmt }, ...(opts.y || {}) } } } });
    };
    plot('Altitude', s.altitude, C.s[2], fmt.m, { cls: 'c12', fill: true });
    if (s.velocity_smooth) {
      const v = s.velocity_smooth.map(x => PACE ? (x > (U === 'swim' ? 0.3 : 0.8) ? paceBase(U) / x : null) : x * 3.6);
      plot(PACE ? 'Allure' : 'Vitesse', v, main, PACE ? (x => fmt.paceS(x) + (U === 'swim' ? ' /100 m' : ' /km')) : (x => fmt.n(x) + ' km/h'), { reverse: PACE, y: PACE ? paceAxis(v) : {} });
    }
    plot('Fréquence cardiaque', s.heartrate, C.s[7], v => fmt.n(v) + ' bpm');
    plot('Puissance', s.watts, C.s[4], v => fmt.n(v) + ' W');
    plot('Cadence', s.cadence, C.s[3], v => fmt.n(v));
    plot('Pente', s.grade_smooth, C.s[6], v => fmt.n(v, 1) + ' %');
    plot('Température', s.temp, C.s[5], v => fmt.n(v) + ' °C');
  }

  // ---- splits
  if (a.splits.length > 1) {
    const gK = section(root, 'Kilomètre par kilomètre');
    const cc = card(gK, { title: PACE ? 'Allure par km' : 'Vitesse par km', cls: 'c7', size: 'tall' });
    const sps = a.splits.map(x => x.average_speed);
    const o = speedBarOpts(U, sps);
    barChart(cc.canvas, { labels: a.splits.map(x => x.split), tipTitle: i => `Km ${a.splits[i].split}`, yFmt: o.yFmt, extraAxis: o.extraAxis,
      datasets: [{ label: PACE ? 'Allure' : 'Vitesse', data: o.data, color: sps.map(v => v > a.average_speed ? main : main + '88') }], legend: false });
    const cc2 = card(gK, { title: 'Détail des splits', hint: 'Couleur pleine = plus rapide que ta moyenne', cls: 'c5', canvas: false });
    table(cc2.card, [
      { key: 'split', label: 'Km', num: true },
      { key: 'moving_time', label: 'Temps', num: true, fmt: v => fmt.hms(v) },
      { key: 'average_speed', label: PACE ? 'Allure' : 'Vitesse', num: true, fmt: v => sp(v) },
      { key: 'elevation_difference', label: 'Dénivelé', num: true, fmt: v => v == null ? '–' : (v > 0 ? '+' : '') + fmt.n(v) + ' m' },
      { key: 'average_heartrate', label: 'FC', num: true, fmt: v => v ? fmt.n(v) : '–' },
    ], a.splits, { maxHeight: '340px' });
  }

  // ---- efforts, puissance, tours, segments
  const gX = section(root, 'Efforts');
  let any = false;
  if (a.efforts.length) {
    any = true;
    const cc = card(gX, { title: 'Meilleurs temps de la sortie', hint: 'Rang = classement parmi toutes tes sorties du même sport', cls: 'c6', canvas: false });
    table(cc.card, [
      { key: 'label', label: 'Distance' },
      { key: 'seconds', label: 'Temps', num: true, fmt: v => fmt.hms(v) },
      { key: 'distance_m', label: PACE ? 'Allure' : 'Vitesse', num: true, fmt: (v, r) => sp(r.distance_m / r.seconds) },
      { key: 'rank', label: 'Rang', num: true, fmt: v => v === 1 ? '🥇 1' : v === 2 ? '🥈 2' : v === 3 ? '🥉 3' : v },
    ], a.efforts);
  }
  if (a.power_curve) {
    any = true;
    const pc = a.power_curve;
    const lab = d => d < 60 ? `${d} s` : d < 3600 ? `${d / 60} min` : `${d / 3600} h`;
    const cc = card(gX, { title: 'Courbe de puissance', cls: 'c6' });
    new Chart(cc.canvas, { type: 'line', data: { labels: pc.durations.map(lab), datasets: [
      { label: 'Cette sortie', data: pc.watts, borderColor: C.s[4], backgroundColor: C.s[4], borderWidth: 2, pointRadius: 3 },
      { label: 'Ton record', data: pc.best, borderColor: C.s[0], backgroundColor: C.s[0], borderWidth: 2, pointRadius: 3 },
    ] }, options: { interaction: { mode: 'index', intersect: false }, plugins: { legend: { position: 'top', align: 'end' },
      tooltip: { callbacks: { label: it => ` ${it.dataset.label} : ${fmt.n(it.parsed.y)} W` } } },
      scales: { x: axisX(), y: { ...axisY(), ticks: { callback: v => v + ' W' } } } } });
  }
  if (a.laps.length > 1) {
    any = true;
    const cc = card(gX, { title: `Tours (${a.laps.length})`, cls: 'c6', canvas: false });
    table(cc.card, [
      { key: 'lap_index', label: '#', num: true },
      { key: 'distance', label: 'Distance', num: true, fmt: v => fmt.km(v / 1000, 2) },
      { key: 'moving_time', label: 'Temps', num: true, fmt: v => fmt.hms(v) },
      { key: 'average_speed', label: PACE ? 'Allure' : 'Vitesse', num: true, fmt: v => sp(v) },
      { key: 'average_heartrate', label: 'FC', num: true, fmt: v => v ? fmt.n(v) : '–' },
      { key: 'average_watts', label: 'Watts', num: true, fmt: v => v ? fmt.n(v) : '–' },
    ], a.laps, { maxHeight: '340px' });
  }
  if (a.segments.length) {
    any = true;
    const cc = card(gX, { title: `Segments (${a.segments.length})`, cls: 'c6', canvas: false });
    table(cc.card, [
      { key: 'segment_name', label: 'Segment' },
      { key: 'distance', label: 'Distance', num: true, fmt: v => fmt.km(v / 1000, 2) },
      { key: 'average_grade', label: 'Pente', num: true, fmt: v => v == null ? '–' : fmt.n(v, 1) + ' %' },
      { key: 'elapsed_time', label: 'Temps', num: true, fmt: v => fmt.hms(v) },
      { key: 'pr_rank', label: 'Record', num: true, fmt: v => v ? `PR ${v}` : '' },
    ], a.segments, { maxHeight: '340px' });
  }
  if (!any) gX.previousSibling.remove(), gX.remove();
  finishPage(root);
}
