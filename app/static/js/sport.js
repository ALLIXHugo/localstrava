/* Page d'un sport (vélo / course / natation / rando / ski) */
const root = document.getElementById('app');

fetchJSON(`/api/sport/${GROUP}${YEAR ? '?year=' + YEAR : ''}`).then(render).catch(e => {
  root.innerHTML = `<div class="loading">Erreur de chargement (${e.message}). La base est-elle accessible ?</div>`;
});

function render(p) {
  root.innerHTML = '';
  const U = p.unit, sp = speedFmt(U), main = GROUP_COLOR[GROUP], PACE = isPace(U);
  const kd = GROUP === 'natation' ? 1 : 0;   // décimales des km : les distances de nage sont courtes
  const periode = YEAR ? `en ${YEAR}` : 'depuis le début';
  if (p.empty) {
    hero(root, { title: p.label, sub: 'Aucune activité ' + periode + '.', years: p.years, color: GROUP_COLOR[GROUP] });
    return;
  }
  const k = p.kpis, R = p.regularity, c = p.charts;
  const mapUrl = `/api/map/${GROUP}${YEAR ? '?year=' + YEAR : ''}`;
  hero(root, { kicker: YEAR ? `Saison ${YEAR}` : 'Depuis le début', title: p.label, num: fmt.n(k.km), unit: 'km', color: main, years: p.years,
    sub: `<b>${fmt.n(k.count)}</b> sorties · <b>${fmt.dur(k.seconds)}</b> en mouvement${k.elev ? ` · <b>${fmt.n(k.elev)} m</b> de D+` : ''}<br>du ${fmt.date(k.first.date)} au ${fmt.date(k.last.date)}`,
    ridge: sumSeries(c.monthly_km), ridgeLabel: 'km par mois',
    traces: fetchOnce(mapUrl).then(t => t.map(x => x.pl)) });

  // ================================================================ KPI
  const ytd = p.ytd;
  let ytdTile = null;
  if (LIVE) {
    const diff = ytd.last.km ? (ytd.this.km - ytd.last.km) / ytd.last.km * 100 : null;
    ytdTile = { l: `Depuis le 1er janv. ${ytd.this.year}`, v: `${fmt.n(ytd.this.km)}<small>km</small>`,
      d: `${fmt.n(ytd.last.km)} km en ${ytd.last.year} à la même date` + (diff != null ? ` · <span class="${diff >= 0 ? 'up' : 'down'}">${diff >= 0 ? '▲ +' : '▼ '}${fmt.n(diff)} %</span>` : '') };
  }
  kpiTiles(root, [
    { l: 'Sorties', v: fmt.n(k.count), d: `${fmt.n(R.active_days)} jours actifs (${fmt.pct(R.active_ratio)} des jours)` },
    { l: 'Distance', v: `${fmt.n(k.km)}<small>km</small>`, d: `${fmt.km(k.avg_km)} en moyenne` },
    { l: 'Temps en mouvement', v: fmt.dur(k.seconds), d: `${fmt.dur(k.avg_seconds)} en moyenne` },
    k.elev ? { l: 'Dénivelé positif', v: `${fmt.n(k.elev)}<small>m</small>`, d: `${fmt.n(k.elev_per_km, 1)} m/km · ${fmt.n(k.elev / 8849, 1)} Everest` } : null,
    { l: PACE ? 'Allure moyenne' : 'Vitesse moyenne', v: sp(k.avg_speed) },
    k.avg_hr ? { l: 'FC moyenne', v: `${fmt.n(k.avg_hr)}<small>bpm</small>` } : null,
    k.kj ? { l: 'Travail total', v: `${fmt.n(k.kj)}<small>kJ</small>` } : (k.calories ? { l: 'Calories', v: `${fmt.n(k.calories)}<small>kcal</small>` } : null),
    { l: 'Kudos reçus', v: fmt.n(k.kudos), d: `${fmt.n(k.prs)} records perso Strava` },
    ytdTile,
  ]);

  // ================================================================ Régularité
  sectionTitle(root, 'Régularité & pauses');
  const g = R.longest_gap;
  facts(root, [
    g && { big: true, l: 'Plus grande pause entre 2 sorties', v: nU(g.days, 'jour'),
      w: `du ${fmt.date(g.from)} au ${fmt.date(g.to)}<br>${actLink(g.from_act)} → ${actLink(g.to_act)}` },
    LIVE && { l: 'Pause actuelle', v: nU(R.current_gap.days, 'jour'), w: `dernière sortie : ${actLink(R.current_gap.act)}` },
    { l: 'Plus longue série de jours consécutifs', v: nU(R.longest_streak.days, 'jour'), w: `du ${fmt.date(R.longest_streak.from)} au ${fmt.date(R.longest_streak.to)}` },
    { l: 'Plus longue série de semaines avec au moins 1 sortie', v: nU(R.longest_week_streak.weeks, 'semaine'),
      w: `du ${fmt.date(R.longest_week_streak.from)} au ${fmt.date(R.longest_week_streak.to)}${LIVE ? ` · série en cours : ${R.current_week_streak} sem.` : ''}` },
    R.avg_gap != null && { l: 'Écart moyen entre deux sorties', v: nU(R.avg_gap, 'jour', 1) },
    { l: 'Meilleure semaine', v: `${fmt.n(R.best_week.km, kd)} <small>km</small>`, w: `du ${fmt.date(R.best_week.from)} au ${fmt.date(R.best_week.to)}` },
    { l: 'Meilleur mois', v: `${fmt.n(R.best_month.km, kd)} <small>km</small>`, w: fmt.month(R.best_month.month) },
    { l: 'Meilleure année', v: `${fmt.n(R.best_year.km)} <small>km</small>`, w: String(R.best_year.year) },
    { l: 'Plus grosse journée', v: `${fmt.n(R.best_day.km, kd)} <small>km</small>`, w: fmt.date(R.best_day.date) },
    { l: 'Max de sorties le même jour', v: R.max_per_day.count, w: fmt.date(R.max_per_day.date) },
    GROUP !== 'natation' && { l: "Nombre d'Eddington", v: R.eddington.e,
      w: `${R.eddington.e} jours à au moins ${R.eddington.e} km · encore ${R.eddington.missing} jour(s) à ${R.eddington.e + 1} km pour passer à ${R.eddington.e + 1}` },
    { l: 'Tes habitudes', v: `${R.fav_weekday} <small>${R.fav_hour}h</small>`, w: 'jour et heure de départ les plus fréquents' },
  ]);
  const gReg = el('div', { class: 'grid', style: 'margin-top:14px' });
  root.append(gReg);
  if (c.hist_gaps) {
    const cc = card(gReg, { title: 'Jours entre deux sorties', hint: 'Combien de fois tu as attendu X jours avant de ressortir', cls: 'c8' });
    barChart(cc.canvas, { labels: c.hist_gaps.labels, datasets: [{ label: 'Pauses', data: c.hist_gaps.data, color: main }], legend: false });
  }
  if (R.top_gaps) {
    const cc = card(gReg, { title: 'Les 5 plus longues pauses', cls: 'c4', canvas: false });
    table(cc.card, [
      { key: 'days', label: 'Jours', num: true },
      { key: 'from', label: 'Du', fmt: fmt.date },
      { key: 'to', label: 'Au', fmt: fmt.date },
    ], R.top_gaps);
  }

  // ================================================================ Records
  sectionTitle(root, 'Records');
  if (p.excluded_count) root.append(el('p', { class: 'muted', style: 'margin:-6px 0 12px', html: `${p.excluded_count} sortie(s) exclue(s) des records et classements · <a class="act" href="/activites?status=excluded">voir la liste</a>` }));
  facts(root, p.records.map(r => ({
    l: r.label, v: fmtByKind[r.fmt](r.value),
    w: (r.extra ? r.extra + '<br>' : '') + `${actLink(r.act)} · ${fmt.date(r.act.date)}`,
  })));

  // ================================================================ Volume
  const gV = section(root, 'Volume');
  {
    const m = c.monthly_km;
    const cc = card(gV, { title: 'Distance par mois', hint: m.series.length > 1 ? 'Empilée par type de sortie' : '', cls: 'c8', size: 'tall' });
    barChart(cc.canvas, { labels: m.labels, stacked: true, xLabelFmt: YEAR ? (l => MONTHS[+l.slice(5) - 1]) : fmt.monthShort,
      tipTitle: i => fmt.month(m.labels[i]), yFmt: v => fmt.km(v, kd),
      datasets: m.series.map(s => ({ label: typeLabel(s.name), data: s.data, color: typeColor(s.name) })) });
  }
  {
    const cc = card(gV, { title: 'Répartition par type', cls: 'c4', canvas: false });
    const types = p.sport_types, tot = types.reduce((s, t) => s + t.hours, 0) || 1;
    const bar = el('div', { class: 'split-bar' });
    types.forEach(t => bar.append(el('div', { style: `flex:${t.hours};background:${typeColor(t.type)}`, title: `${typeLabel(t.type)} : ${fmt.n(t.hours / tot * 100)} % du temps` })));
    cc.card.append(el('div', { class: 'hint' }, 'Part du temps total'), bar);
    table(cc.card, [
      { key: 'type', label: 'Type', fmt: v => `<i style="display:inline-block;width:9px;height:9px;border-radius:3px;background:${typeColor(v)};margin-right:6px"></i>${typeLabel(v)}` },
      { key: 'count', label: 'Sorties', num: true, fmt: v => fmt.n(v) },
      { key: 'km', label: 'Distance', num: true, fmt: v => fmt.km(v, 0) },
      { key: 'hours', label: 'Heures', num: true, fmt: v => fmt.n(v) },
    ], types);
  }
  {
    const w = c.weekly_km;
    const cc = card(gV, { title: 'Distance par semaine', hint: (YEAR ? `Semaines de ${YEAR}` : '52 dernières semaines') + ' · ligne = moyenne sur 4 semaines', cls: 'c12' });
    barChart(cc.canvas, { labels: w.labels, xLabelFmt: fmt.dateShort, tipTitle: i => 'Semaine du ' + fmt.date(w.labels[i]), yFmt: v => fmt.km(v, kd),
      datasets: [{ label: 'Distance', data: w.data, color: main }, { type: 'line', label: 'Moyenne 4 sem.', data: w.avg4, color: C.text }] });
  }
  if (k.elev) {
    const m = c.monthly_elev;
    const cc = card(gV, { title: 'Dénivelé positif par mois', cls: 'c6' });
    barChart(cc.canvas, { labels: m.labels, xLabelFmt: YEAR ? (l => MONTHS[+l.slice(5) - 1]) : fmt.monthShort, tipTitle: i => fmt.month(m.labels[i]),
      yFmt: fmt.m, datasets: [{ label: 'D+', data: m.series[0]?.data || [], color: main }], legend: false });
  }
  {
    const m = c.monthly_count, h = c.monthly_hours;
    const tg = el('div', { class: 'toggle' });
    const cc = card(gV, { title: 'Sorties et heures par mois', cls: 'c6', extra: tg });
    let ch;
    const draw = which => {
      ch && ch.destroy();
      const src = which === 'n' ? m : h;
      ch = barChart(cc.canvas, { labels: src.labels, xLabelFmt: YEAR ? (l => MONTHS[+l.slice(5) - 1]) : fmt.monthShort, tipTitle: i => fmt.month(src.labels[i]),
        yFmt: which === 'n' ? (v => fmt.n(v)) : (v => fmt.n(v, 1) + ' h'),
        datasets: [{ label: which === 'n' ? 'Sorties' : 'Heures', data: src.series[0]?.data || [], color: main }], legend: false });
      tg.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.w === which));
    };
    tg.append(el('button', { 'data-w': 'n', onclick: () => draw('n') }, 'Sorties'), el('button', { 'data-w': 'h', onclick: () => draw('h') }, 'Heures'));
    draw('n');
  }

  // ================================================================ Années
  const gY = section(root, 'Années');
  {
    const cu = c.cumulative;
    const cc = card(gY, { title: 'Distance cumulée au fil de l\'année', hint: 'Une courbe par année : où en étais-tu à la même date ?', cls: 'c8', size: 'tall' });
    const recent = cu.slice(-4); // 4 dernières années en couleur, les autres en gris
    const labels = Array.from({ length: 366 }, (_, i) => i);
    new Chart(cc.canvas, {
      type: 'line',
      data: { labels, datasets: cu.map(y => {
        const idx = recent.indexOf(y), col = idx >= 0 ? [C.s[0], C.s[1], C.s[2], C.s[3]][recent.length - 1 - idx] : '#555';
        return { label: String(y.year), data: y.data, borderColor: col, backgroundColor: col, borderWidth: y.year === CUR_YEAR ? 3 : 2, pointRadius: 0, tension: 0.1 };
      }) },
      options: {
        interaction: { mode: 'index', intersect: false },
        plugins: { legend: { position: 'top', align: 'end' }, tooltip: { itemSort: (a, b) => b.parsed.y - a.parsed.y, callbacks: {
          title: it => { const d = new Date(2021, 0, 1 + it[0].dataIndex); return `${d.getDate()} ${MONTHS[d.getMonth()]}`; },
          label: it => ` ${it.dataset.label} : ${fmt.km(it.parsed.y, kd)}` } } },
        scales: { x: { ...axisX(), ticks: { autoSkip: false, maxRotation: 0, callback: v => { const d = new Date(2021, 0, 1 + v); return d.getDate() === 1 ? MONTHS[d.getMonth()] : null; } } },
          y: { ...axisY(), ticks: { callback: v => fmt.km(v, 0) } } },
      },
    });
  }
  {
    const cc = card(gY, { title: 'Bilan par année', cls: 'c4', canvas: false });
    table(cc.card, [
      { key: 'year', label: 'Année' },
      { key: 'count', label: 'Sorties', num: true },
      { key: 'km', label: 'km', num: true, fmt: v => fmt.n(v) },
      { key: 'hours', label: 'Heures', num: true, fmt: v => fmt.n(v) },
      { key: 'elev', label: 'D+', num: true, fmt: v => fmt.n(v) },
      { key: 'days', label: 'Jours', num: true },
    ], [...c.yearly].reverse());
  }
  {
    const cc = card(gY, { title: 'Kilomètres par mois et par année', cls: 'c12', canvas: false });
    matrix(cc.card, c.matrix, v => nf(kd).format(v));
  }
  {
    const y = c.yearly;
    const cc = card(gY, { title: 'Distance moyenne par sortie, par année', cls: 'c6' });
    barChart(cc.canvas, { labels: y.map(r => r.year), yFmt: v => fmt.km(v, 1), datasets: [{ label: 'Distance moyenne', data: y.map(r => r.avg_km), color: main }], legend: false });
    const cc2 = y.some(r => r.elev) && card(gY, { title: 'Dénivelé par année', cls: 'c6' });
    if (cc2) barChart(cc2.canvas, { labels: y.map(r => r.year), yFmt: fmt.m, datasets: [{ label: 'D+', data: y.map(r => r.elev), color: main }], legend: false });
  }

  // ================================================================ Calendrier
  const gC = section(root, 'Calendrier');
  {
    const cc = card(gC, { title: YEAR ? `Calendrier ${YEAR}` : 'Les 365 derniers jours', hint: 'Une case = un jour, couleur = distance', cls: 'c12', canvas: false });
    calendarHeatmap(cc.card, c.calendar, v => fmt.km(v), 'km');
  }

  // ================================================================ Habitudes
  const gH = section(root, 'Habitudes');
  {
    const cc = card(gH, { title: 'Jour de la semaine', hint: 'Nombre de sorties', cls: 'c6' });
    barChart(cc.canvas, { labels: c.weekday.labels.map(l => l.slice(0, 3) + '.'), tipTitle: i => c.weekday.labels[i],
      datasets: [{ label: 'Sorties', data: c.weekday.count, color: main }], legend: false });
    const cc2 = card(gH, { title: 'Heure de départ', hint: 'Nombre de sorties selon l\'heure', cls: 'c6' });
    barChart(cc2.canvas, { labels: c.hour.labels, datasets: [{ label: 'Sorties', data: c.hour.count, color: main }], legend: false });
    const cc3 = card(gH, { title: 'Distribution des distances', cls: 'c6' });
    barChart(cc3.canvas, { labels: c.hist_distance.labels, datasets: [{ label: 'Sorties', data: c.hist_distance.data, color: main }], legend: false });
    const cc4 = card(gH, { title: 'Distribution des durées', cls: 'c6' });
    barChart(cc4.canvas, { labels: c.hist_duration.labels, datasets: [{ label: 'Sorties', data: c.hist_duration.data, color: main }], legend: false });
  }

  // ================================================================ Performance
  const gP = section(root, 'Performance');
  const yAxisSpeed = v => PACE ? fmt.paceS(v) : nf(0).format(v);
  {
    const cc = card(gP, { title: `${PACE ? 'Allure' : 'Vitesse'} selon la distance`, hint: `Chaque point est une sortie · <span style="color:${C.s[1]}">●</span> ${YEAR || CUR_YEAR}, <span style="color:${C.s[0]}">●</span> autres années. Clique pour ouvrir.`, cls: 'c6', size: 'tall' });
    const hl = +(YEAR || CUR_YEAR);
    const mk = pts => pts.map(q => ({ x: q.x, y: speedVal(U, q.y), q }));
    const ds = [
      { label: 'Autres années', data: mk(c.scatter.filter(q => q.year !== hl)), backgroundColor: C.s[0] + '70', pointRadius: 3 },
      { label: String(hl), data: mk(c.scatter.filter(q => q.year === hl)), backgroundColor: C.s[1] + 'cc', pointRadius: 4 },
    ];
    new Chart(cc.canvas, { type: 'scatter', data: { datasets: ds }, options: {
      onClick: (e, els) => { if (els.length) location = '/activite/' + ds[els[0].datasetIndex].data[els[0].index].q.id; },
      plugins: { legend: { position: 'top', align: 'end' }, tooltip: { callbacks: {
        title: it => it[0].raw.q.name, label: it => ` ${fmt.date(it.raw.q.date)} · ${fmt.km(it.raw.q.x)} · ${sp(it.raw.q.y)}` } } },
      scales: { x: { ...axisX(), type: 'linear', ticks: { callback: v => fmt.km(v, kd) } },
        y: { ...axisY({ beginAtZero: false }), reverse: PACE, ticks: { callback: yAxisSpeed }, title: { display: true, text: speedUnitLabel(U) },
          ...(PACE ? paceAxis(c.scatter.map(q => speedVal(U, q.y))) : {}) } },
    } });
  }
  {
    const t = c.trend_speed;
    const cc = card(gP, { title: `Évolution de ${PACE ? "l'allure" : 'la vitesse'} moyenne`, hint: 'Ligne = moyenne glissante sur 10 sorties', cls: 'c6', size: 'tall' });
    timeScatter(cc.canvas, { points: t.points.map(q => ({ ...q, y: speedVal(U, q.y) })), rolling: t.rolling.map(v => speedVal(U, v)),
      color: main, yFmt: yAxisSpeed, reverse: PACE, yTitle: speedUnitLabel(U) });
  }
  if (c.trend_hr.points.length) {
    const cc = card(gP, { title: 'Évolution de la FC moyenne', hint: 'Sorties de plus de 10 min · moyenne glissante sur 10 sorties', cls: 'c6' });
    timeScatter(cc.canvas, { points: c.trend_hr.points, rolling: c.trend_hr.rolling, color: C.s[7], yFmt: v => fmt.n(v) + ' bpm' });
  }
  if (c.efficiency.points.length) {
    const cc = card(gP, { title: 'Efficacité cardio', hint: 'Mètres parcourus par battement de cœur (vitesse ÷ FC) · plus c\'est haut, mieux c\'est', cls: 'c6' });
    timeScatter(cc.canvas, { points: c.efficiency.points, rolling: c.efficiency.rolling, color: C.s[2], yFmt: v => fmt.n(v, 2) + ' m/batt.', rollLabel: 'Moyenne 15 sorties' });
  }
  if (c.splits_profile && c.splits_profile.length > 1) {
    const s = c.splits_profile;
    const cc = card(gP, { title: `${PACE ? 'Allure' : 'Vitesse'} moyenne selon le kilomètre`, hint: 'Moyenne de tous tes splits : vois-tu la fatigue arriver ?', cls: 'c6' });
    const o = speedBarOpts(U, s.map(x => x.speed));
    barChart(cc.canvas, { labels: s.map(x => 'km ' + x.split), yFmt: o.yFmt, extraAxis: o.extraAxis,
      tipTitle: i => `Kilomètre ${s[i].split} (${s[i].n} sorties)`,
      datasets: [{ label: PACE ? 'Allure' : 'Vitesse', data: o.data, color: main }], legend: false });
  }
  if (c.hist_cadence) {
    const cc = card(gP, { title: 'Cadence moyenne', hint: ({ course: 'Pas par minute', velo: 'Tours de pédale par minute', natation: 'Mouvements de bras par minute' }[GROUP] || 'Cycles par minute'), cls: 'c6' });
    barChart(cc.canvas, { labels: c.hist_cadence.labels, datasets: [{ label: 'Sorties', data: c.hist_cadence.data, color: main }], legend: false });
  }
  if (c.hist_vam) {
    const cc = card(gP, { title: 'Vitesse ascensionnelle', hint: 'Mètres de D+ par heure de mouvement (sorties avec plus de 50 m de D+)', cls: 'c6' });
    barChart(cc.canvas, { labels: c.hist_vam.labels.map(l => l + ' m/h'), datasets: [{ label: 'Sorties', data: c.hist_vam.data, color: main }], legend: false });
  }
  if (c.elev_high && c.elev_high.length) {
    const cc = card(gP, { title: 'Altitude maximale atteinte', hint: 'Point le plus haut de chaque sortie', cls: 'c6' });
    timeScatter(cc.canvas, { points: c.elev_high, color: main, yFmt: fmt.m });
  }

  // ================================================================ Cardio
  const z = c.hr_zones;
  if (z.total.length) {
    const gZ = section(root, 'Zones cardio');
    const zc = ['#1757ac', '#2370cd', '#338ced', '#6aabf1', '#b6d5f8'];
    const bounds = z.bounds.length ? z.bounds : null;
    const zl = i => `Z${i + 1}` + (bounds && bounds[i] ? ` (${bounds[i].min_bpm}${bounds[i].max_bpm ? '–' + bounds[i].max_bpm : '+'} bpm)` : '');
    const tot = z.total.reduce((s, x) => s + x.seconds, 0);
    const cc = card(gZ, { title: 'Temps passé dans chaque zone', hint: `${fmt.dur(tot)} avec cardio`, cls: 'c5' });
    barChart(cc.canvas, { horizontal: true, labels: z.total.map(x => zl(x.zone - 1)), yFmt: v => fmt.dur(v),
      tipTitle: i => `${zl(z.total[i].zone - 1)} · ${fmt.pct(z.total[i].seconds / tot * 100, 1)}`,
      datasets: [{ label: 'Temps', data: z.total.map(x => x.seconds), color: z.total.map(x => zc[x.zone - 1]) }], legend: false });
    const m = z.monthly;
    const cc2 = card(gZ, { title: 'Zones cardio par mois', hint: 'Heures passées dans chaque zone', cls: 'c7' });
    barChart(cc2.canvas, { labels: m.labels, stacked: true, xLabelFmt: fmt.monthShort, tipTitle: i => fmt.month(m.labels[i]), yFmt: v => fmt.n(v, 1) + ' h',
      datasets: m.series.map((s, i) => ({ label: s.name, data: s.data, color: zc[i] })) });
  }

  // ================================================================ Puissance
  const pc = c.power_curve;
  if (pc) {
    const gW = section(root, 'Puissance');
    const lab = d => d < 60 ? `${d} s` : d < 3600 ? `${d / 60} min` : `${d / 3600} h`;
    const cc = card(gW, { title: 'Courbe de puissance', hint: 'Meilleure puissance moyenne tenue sur chaque durée', cls: 'c8', size: 'tall' });
    new Chart(cc.canvas, { type: 'line', data: { labels: pc.durations.map(lab), datasets: [
      { label: 'Record absolu', data: pc.alltime, borderColor: C.s[0], backgroundColor: C.s[0], borderWidth: 2, pointRadius: 3, tension: 0.2 },
      { label: String(pc.year), data: pc.year_values, borderColor: C.s[1], backgroundColor: C.s[1], borderWidth: 2, pointRadius: 3, tension: 0.2 },
      { label: String(pc.year - 1), data: pc.prev_values, borderColor: C.s[2], backgroundColor: C.s[2], borderWidth: 2, pointRadius: 3, tension: 0.2 },
    ] }, options: { interaction: { mode: 'index', intersect: false },
      plugins: { legend: { position: 'top', align: 'end' }, tooltip: { callbacks: { label: it => ` ${it.dataset.label} : ${fmt.n(it.parsed.y)} W` } } },
      scales: { x: axisX(), y: { ...axisY(), ticks: { callback: v => v + ' W' } } } } });
    const cc2 = card(gW, { title: 'Records de puissance', cls: 'c4', canvas: false });
    table(cc2.card, [
      { key: 'd', label: 'Durée' }, { key: 'w', label: 'Puissance', num: true, fmt: v => fmt.n(v) + ' W' },
      { key: 'act', label: 'Sortie', fmt: (v) => actLink(v) },
    ], pc.durations.map((d, i) => ({ d: lab(d), w: pc.alltime[i], act: pc.alltime_acts[i] })), { maxHeight: '340px' });
    if (c.power_trend.length) {
      const cc3 = card(gW, { title: 'Puissance normalisée par sortie', hint: 'Sorties avec capteur de puissance · moyenne glissante sur 10 sorties', cls: 'c12' });
      const pts = c.power_trend.filter(q => q.np).map(q => ({ x: q.x, y: q.np, id: q.id, name: q.name }));
      timeScatter(cc3.canvas, { points: pts, rolling: (() => { const r = []; const a = []; pts.forEach(q => { a.push(q.y); if (a.length > 10) a.shift(); r.push(a.reduce((s, v) => s + v, 0) / a.length); }); return r; })(),
        color: C.s[4], yFmt: v => fmt.n(v) + ' W' });
    }
  }

  // ================================================================ Meilleurs efforts
  const dr = c.distance_records;
  if (dr.table.length || c.climb_records.length) {
    const gE = section(root, 'Meilleurs efforts');
    if (dr.table.length) {
      const cc = card(gE, { title: 'Temps record par distance', hint: 'Calculé seconde par seconde sur tes streams (portion la plus rapide de chaque sortie)', cls: 'c6', canvas: false });
      table(cc.card, [
        { key: 'label', label: 'Distance' },
        { key: 'seconds', label: 'Temps', num: true, fmt: v => fmt.hms(v) },
        { key: 'speed', label: PACE ? 'Allure' : 'Vitesse', num: true, fmt: (v, r) => sp(r.distance_m / r.seconds) },
        { key: 'act', label: 'Sortie', fmt: v => actLink(v) + ` <span class="muted">${fmt.date(v.date)}</span>` },
        { key: 'n', label: 'Sorties ≥', num: true },
      ], dr.table);
    }
    if (dr.progression.length) {
      const cc = card(gE, { title: 'Progression sur ' + dr.progression.map(x => x.label).join(' et '), hint: 'Meilleur temps réalisé sur la distance à chaque sortie (plus bas = plus rapide)', cls: 'c6' });
      const ds = dr.progression.map((pr, i) => ({ type: 'scatter', label: pr.label, data: pr.points.map(q => ({ x: Date.parse(q.x), y: q.y, q })),
        backgroundColor: [C.s[0], C.s[1]][i] + '99', pointRadius: 3 }));
      new Chart(cc.canvas, { data: { datasets: ds }, options: { parsing: false,
        onClick: (e, els) => { if (els.length) location = '/activite/' + ds[els[0].datasetIndex].data[els[0].index].q.id; },
        plugins: { legend: { position: 'top', align: 'end' }, tooltip: { callbacks: { title: it => it[0].raw.q.name, label: it => ` ${it.dataset.label} : ${fmt.hms(it.parsed.y)} · ${fmt.date(it.raw.q.x)}` } } },
        scales: { x: { type: 'linear', ...axisX(), ticks: { callback: v => { const d = new Date(v); return `${MONTHS[d.getMonth()]} ${String(d.getFullYear()).slice(2)}`; } } },
          y: { ...axisY({ beginAtZero: false }), ticks: { callback: v => fmt.hms(v) } } } } });
    }
    if (c.climb_records.length) {
      const cc = card(gE, { title: 'Meilleures montées', hint: 'Plus gros dénivelé positif cumulé sur une durée', cls: 'c6', canvas: false });
      const lab = d => d < 3600 ? `${d / 60} min` : `${d / 3600} h`;
      table(cc.card, [
        { key: 'duration_s', label: 'Durée', fmt: v => lab(v) },
        { key: 'gain_m', label: 'D+', num: true, fmt: fmt.m },
        { key: 'vam', label: 'VAM', num: true, fmt: v => fmt.n(v) + ' m/h' },
        { key: 'act', label: 'Sortie', fmt: v => actLink(v) + ` <span class="muted">${fmt.date(v.date)}</span>` },
      ], c.climb_records);
    }
  }

  // ================================================================ Équipement & segments
  if (c.gear.length || c.segments.length) {
    const gG = section(root, 'Matériel & segments');
    if (c.gear.length) {
      const cc = card(gG, { title: GROUP === 'velo' ? 'Kilomètres par vélo' : 'Kilomètres par paire', hint: 'Sur la période choisie', cls: 'c6' });
      barChart(cc.canvas, { horizontal: true, labels: c.gear.map(x => x.name + (x.retired ? ' (retiré)' : '')), yFmt: v => fmt.km(v, 0),
        tipTitle: i => `${c.gear[i].name} · ${c.gear[i].count} sorties · ${fmt.n(c.gear[i].hours)} h` + (c.gear[i].total_km ? ` · ${fmt.km(c.gear[i].total_km, 0)} au total sur Strava` : ''),
        datasets: [{ label: 'Distance', data: c.gear.map(x => x.km), color: main }], legend: false,
        onClick: i => { location = '/activites?gear=' + encodeURIComponent(c.gear[i].id); } });
      cc.card.querySelector('.hint').innerHTML = 'Sur la période choisie · clique sur une barre pour voir ses sorties';
    }
    if (c.segments.length) {
      const cc = card(gG, { title: 'Segments les plus parcourus', cls: 'c6', canvas: false });
      table(cc.card, [
        { key: 'segment_name', label: 'Segment' }, { key: 'n', label: 'Passages', num: true },
        { key: 'best', label: 'Meilleur temps', num: true, fmt: v => fmt.hms(v) },
        { key: 'dist', label: 'Distance', num: true, fmt: v => fmt.km(v / 1000, 2) },
        { key: 'grade', label: 'Pente', num: true, fmt: v => v == null ? '–' : fmt.n(v, 1) + ' %' },
      ], c.segments);
    }
  }

  // ================================================================ Carte
  const gM = section(root, 'Carte');
  {
    const cc = card(gM, { title: 'Heatmap', hint: 'Plus une route est empruntée, plus elle est lumineuse', cls: 'c12', canvas: false });
    const types = p.sport_types.map(t => t.type);
    if (types.length > 1) legendRow(cc.card, types.map(t => [typeLabel(t), typeColor(t)]));
    tracksMap(cc.card, mapUrl, t => typeColor(t.type));
  }

  // ================================================================ Tops
  const gT = section(root, 'Top 10');
  for (const [title, rows] of Object.entries(p.top)) {
    const cc = card(gT, { title, cls: 'c6', canvas: false });
    table(cc.card, [
      { key: 'name', label: 'Sortie', fmt: (v, r) => actLink(r) },
      { key: 'date', label: 'Date', fmt: fmt.date, sortVal: r => r.date },
      { key: 'km', label: 'Distance', num: true, fmt: v => fmt.km(v) },
      { key: 'elev', label: 'D+', num: true, fmt: fmt.m },
      { key: 'speed', label: PACE ? 'Allure' : 'Vitesse', num: true, fmt: v => sp(v), sortVal: r => r.speed },
      { key: 'kudos', label: 'Kudos', num: true },
    ], rows);
  }

  // ================================================================ Liste
  const gL = section(root, 'Toutes les sorties');
  {
    const cc = card(gL, { title: 'Liste complète', hint: 'Clique sur un en-tête pour trier', cls: 'c12', canvas: false });
    table(cc.card, [
      { key: 'date', label: 'Date', fmt: fmt.date },
      { key: 'name', label: 'Nom', fmt: (v, r) => actLink(r) },
      { key: 'place', label: 'Lieu', fmt: v => esc(v || '–') },
      { key: 'sport_type', label: 'Type', fmt: typeLabel },
      { key: 'km', label: 'Distance', num: true, fmt: v => fmt.km(v, 2) },
      { key: 'moving_time', label: 'Durée', num: true, fmt: fmt.dur },
      { key: 'elev', label: 'D+', num: true, fmt: fmt.m },
      { key: 'speed', label: PACE ? 'Allure' : 'Vitesse', num: true, fmt: v => sp(v) },
      { key: 'hr', label: 'FC', num: true, fmt: v => v ? fmt.n(v) : '–' },
      ...(GROUP === 'velo' ? [{ key: 'watts', label: 'Watts', num: true, fmt: v => v ? fmt.n(v) : '–' }] : []),
      { key: 'kudos', label: 'Kudos', num: true },
    ], p.activities, { search: true, maxHeight: '640px', limit: 40 });
  }
  finishPage(root);
}
