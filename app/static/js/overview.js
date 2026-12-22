/* Vue d'ensemble : tous les sports */
const root = document.getElementById('app');

fetchJSON(`/api/overview${YEAR ? '?year=' + YEAR : ''}`).then(render).catch(e => {
  root.innerHTML = `<div class="loading">Erreur de chargement (${e.message}). La base est-elle accessible ?</div>`;
});

function render(p) {
  root.innerHTML = '';
  const who = p.athlete ? `${p.athlete.firstname}` : '';
  const periode = YEAR ? `en ${YEAR}` : 'depuis le début';
  if (p.empty) {
    hero(root, { title: 'Vue d\'ensemble', sub: `Aucune activité ${periode}. Lance « python sync.py » pour récupérer tes activités.`, years: p.years });
    return;
  }
  const k = p.kpis, R = p.regularity, c = p.charts, F = p.fun;
  hero(root, { kicker: YEAR ? `Saison ${YEAR}` : 'Tous sports · depuis le début', title: who ? `Salut ${who} 👋` : 'Vue d\'ensemble',
    num: fmt.n(k.km), unit: 'km', color: C.s[1], years: p.years,
    sub: `<b>${fmt.n(k.count)}</b> activités · <b>${fmt.dur(k.seconds)}</b> en mouvement · <b>${fmt.n(k.elev)} m</b> de D+<br>du ${fmt.date(k.first.date)} au ${fmt.date(k.last.date)}` +
      ` · <a class="act" href="/annee${YEAR ? '?year=' + YEAR : ''}">Voir mon année en récap →</a>`,
    ridge: sumSeries(c.monthly_hours), ridgeLabel: 'heures par mois',
    traces: fetchOnce(`/api/map/all${YEAR ? '?year=' + YEAR : ''}`).then(t => t.map(x => x.pl)) });

  kpiTiles(root, [
    { l: 'Activités', v: fmt.n(k.count), d: `${k.sports} sports différents` },
    { l: 'Distance', v: `${fmt.n(k.km)}<small>km</small>` },
    { l: 'Temps en mouvement', v: fmt.dur(k.seconds), d: `soit ${fmt.n(F.days, 1)} jours non-stop` },
    { l: 'Dénivelé positif', v: `${fmt.n(k.elev)}<small>m</small>` },
    { l: 'Jours actifs', v: fmt.n(R.active_days), d: `${fmt.pct(R.active_ratio)} des jours` },
    k.calories ? { l: 'Calories', v: `${fmt.n(k.calories)}<small>kcal</small>` } : null,
    { l: 'Kudos reçus', v: fmt.n(k.kudos) },
  ]);

  // ================================================================ Sports (tuiles cliquables)
  const tiles = el('div', { class: 'sports' });
  p.by_group.forEach(x => {
    const wk = c.weekly_hours[x.group], url = GROUP_URL[x.group];
    tiles.append(el(url ? 'a' : 'div', { class: 'sport-tile', style: `--hc:${GROUP_COLOR[x.group]}`, href: url ? url + (YEAR ? '?year=' + YEAR : '') : null, html: `
      <div class="st-name">${esc(x.label)}</div>
      <div class="st-num">${x.km ? fmt.n(x.km) + '<small>km</small>' : fmt.n(x.hours) + '<small>h</small>'}</div>
      <div class="st-sub">${fmt.n(x.count)} sortie${x.count > 1 ? 's' : ''} · ${fmt.n(x.hours)} h</div>
      ${wk ? ridgeSVG(wk.avg4, GROUP_COLOR[x.group], { W: 300, H: 56 }) : ''}` }));
  });
  root.append(tiles);

  // ================================================================ Dernières sorties
  sectionTitle(root, 'Dernières sorties');
  const last8 = el('div', { class: 'recents' });
  const cards = p.recent.slice(0, 8).map(r => {
    const col = GROUP_COLOR[r.group] || GROUP_COLOR.autre;
    const a = el('a', { class: 'recent', href: `/activite/${r.id}`, style: `--hc:${col}`, html: `
      <div class="rc-trace"></div>
      <div class="rc-k">${typeLabel(r.sport_type)} · ${fmt.date(r.date)}</div>
      <div class="rc-n">${esc(r.name)}</div>
      <div class="rc-p">${esc(r.place || '')}</div>
      <div class="rc-v">${r.km ? `<b>${fmt.km(r.km)}</b>` : ''}<span>${fmt.dur(r.moving_time)}</span>${r.elev ? `<span>${fmt.m(r.elev)} D+</span>` : ''}</div>` });
    last8.append(a);
    return [r, a, col];
  });
  root.append(last8);
  fetchOnce(`/api/map/all${YEAR ? '?year=' + YEAR : ''}`).then(tr => {
    const byId = new Map(tr.map(t => [t.id, t.pl]));
    cards.forEach(([r, a, col]) => { const pl = byId.get(r.id); if (pl) a.querySelector('.rc-trace').innerHTML = tracesSVG([pl], { color: col, width: 2.5, opacity: 1, meet: true, W: 300, H: 150 }); });
  }).catch(() => {});

  // ================================================================ Fun facts
  sectionTitle(root, 'En images');
  facts(root, [
    { l: '🌍 Tour de la Terre', v: `${fmt.n(F.earth, 1)} %`, w: `${fmt.km(k.km, 0)} sur 40 075 km` },
    { l: '🌙 Distance Terre-Lune', v: `${fmt.n(F.moon, 2)} %`, w: '384 400 km' },
    { l: '🏔️ Everest gravis', v: `${fmt.n(F.everest, 1)} ×`, w: `soit ${fmt.n(F.mont_blanc, 1)} fois le Mont Blanc` },
    { l: '🚗 Allers Paris-Annecy', v: `${fmt.n(F.paris_annecy, 1)} ×`, w: '540 km chacun' },
    F.croissants ? { l: '🥐 Croissants brûlés', v: fmt.n(F.croissants), w: 'à 230 kcal pièce' } : null,
    { l: '⏱️ Journées en mouvement', v: `${fmt.n(F.days, 1)} <small>jours</small>`, w: '24 h sur 24' },
  ]);

  // ================================================================ Répartition
  const gR = section(root, 'Répartition');
  {
    const cc = card(gR, { title: 'Part de chaque sport', cls: 'c5', canvas: false });
    const bg = p.by_group;
    for (const [key, label, f] of [['hours', 'du temps', v => fmt.n(v) + ' h'], ['count', 'des sorties', v => fmt.n(v)], ['km', 'de la distance', v => fmt.km(v, 0)]]) {
      const tot = bg.reduce((s, x) => s + x[key], 0) || 1;
      const bar = el('div', { class: 'split-bar' });
      bg.forEach(x => x[key] && bar.append(el('div', { style: `flex:${x[key]};background:${GROUP_COLOR[x.group]}`, title: `${x.label} : ${f(x[key])} (${fmt.pct(x[key] / tot * 100)})` })));
      cc.card.append(el('div', { class: 'hint', style: 'margin:10px 0 0' }, `Part ${label}`), bar);
    }
    legendRow(cc.card, bg.map(x => [x.label, GROUP_COLOR[x.group]]));
    table(cc.card, [
      { key: 'label', label: 'Sport', fmt: (v, r) => GROUP_URL[r.group] ? `<a class="act" href="${GROUP_URL[r.group]}${YEAR ? '?year=' + YEAR : ''}">${v}</a>` : v },
      { key: 'count', label: 'Sorties', num: true },
      { key: 'hours', label: 'Heures', num: true, fmt: v => fmt.n(v) },
      { key: 'km', label: 'km', num: true, fmt: v => fmt.n(v) },
      { key: 'elev', label: 'D+', num: true, fmt: v => fmt.n(v) },
    ], bg);
  }
  {
    const st = c.sport_types;
    const cc = card(gR, { title: 'Heures par type d\'activité', hint: 'Tous les types Strava, y compris ceux sans page dédiée', cls: 'c7', size: 'tall' });
    barChart(cc.canvas, { horizontal: true, labels: st.map(x => typeLabel(x.type)), yFmt: v => fmt.n(v) + ' h',
      tipTitle: i => `${typeLabel(st[i].type)} · ${st[i].count} sorties`,
      datasets: [{ label: 'Heures', data: st.map(x => x.hours), color: st.map(x => GROUP_COLOR[x.group] || GROUP_COLOR.autre) }], legend: false });
  }

  // ================================================================ Volume
  const gV = section(root, 'Volume');
  {
    const groups = GROUPS_ORDER.filter(g => c.weekly_hours[g]);
    const any = c.weekly_hours[groups[0]];
    const cc = card(gV, { title: 'Heures par semaine', hint: YEAR ? `Semaines de ${YEAR}` : '52 dernières semaines', cls: 'c12' });
    barChart(cc.canvas, { labels: any.labels, stacked: true, xLabelFmt: fmt.dateShort, tipTitle: i => 'Semaine du ' + fmt.date(any.labels[i]),
      yFmt: v => fmt.n(v, 1) + ' h', datasets: groups.map(g => ({ label: GROUP_LABEL[g], data: c.weekly_hours[g].data, color: GROUP_COLOR[g] })) });
  }
  {
    const m = c.monthly_hours;
    const cc = card(gV, { title: 'Heures par mois', cls: 'c8' });
    barChart(cc.canvas, { labels: m.labels, stacked: true, xLabelFmt: YEAR ? (l => MONTHS[+l.slice(5) - 1]) : fmt.monthShort, tipTitle: i => fmt.month(m.labels[i]),
      yFmt: v => fmt.n(v, 1) + ' h', datasets: GROUPS_ORDER.map(g => m.series.find(s => s.name === g)).filter(Boolean)
        .map(s => ({ label: GROUP_LABEL[s.name], data: s.data, color: GROUP_COLOR[s.name] })) });
  }
  {
    const y = c.yearly_hours;
    const cc = card(gV, { title: 'Heures par année', hint: 'Toutes années', cls: 'c4' });
    barChart(cc.canvas, { labels: y.labels, stacked: true, yFmt: v => fmt.n(v) + ' h',
      datasets: GROUPS_ORDER.map(g => y.series.find(s => s.name === g)).filter(Boolean).map(s => ({ label: GROUP_LABEL[s.name], data: s.data, color: GROUP_COLOR[s.name] })) });
  }
  {
    const cc = card(gV, { title: 'Heures par mois et par année', cls: 'c12', canvas: false });
    matrix(cc.card, c.matrix_hours, v => nf(0).format(v) + ' h');
  }

  // ================================================================ Forme
  if (c.load && c.load.length) {
    const L_ = c.load;
    const gF = section(root, 'Forme & fatigue');
    const cc = card(gF, { title: 'Condition physique et fatigue', hint: 'Forme (CTL) = charge moyenne sur 42 jours · Fatigue (ATL) = sur 7 jours. Charge = TRIMP calculé avec ta FC.', cls: 'c8', size: 'tall' });
    new Chart(cc.canvas, { type: 'line', data: { labels: L_.map(x => x.d), datasets: [
      { label: 'Condition (CTL)', data: L_.map(x => x.ctl), borderColor: C.s[0], backgroundColor: C.s[0], borderWidth: 2, pointRadius: 0, tension: 0.2 },
      { label: 'Fatigue (ATL)', data: L_.map(x => x.atl), borderColor: C.s[7], backgroundColor: C.s[7], borderWidth: 2, pointRadius: 0, tension: 0.2 },
    ] }, options: { interaction: { mode: 'index', intersect: false },
      plugins: { legend: { position: 'top', align: 'end' }, tooltip: { callbacks: { title: it => fmt.date(it[0].label), label: it => ` ${it.dataset.label} : ${fmt.n(it.parsed.y)}` } } },
      scales: { x: { ...axisX(), ticks: { maxRotation: 0, autoSkipPadding: 30, callback: function (v) { return fmt.dateShort(this.getLabelForValue(v)); } } }, y: axisY() } } });
    const cc2 = card(gF, { title: 'Fraîcheur (TSB)', hint: 'Condition − fatigue · positif = reposé, négatif = chargé', cls: 'c4', size: 'tall' });
    new Chart(cc2.canvas, { type: 'bar', data: { labels: L_.map(x => x.d), datasets: [{ label: 'Fraîcheur', data: L_.map(x => x.tsb),
      backgroundColor: L_.map(x => x.tsb >= 0 ? C.s[2] : C.s[1]), borderRadius: 1, barPercentage: 1, categoryPercentage: 1 }] },
      options: { plugins: { legend: { display: false }, tooltip: { callbacks: { title: it => fmt.date(it[0].label), label: it => ` Fraîcheur : ${fmt.n(it.parsed.y)}` } } },
        scales: { x: { ...axisX(), ticks: { maxRotation: 0, autoSkipPadding: 30, callback: function (v) { return fmt.dateShort(this.getLabelForValue(v)); } } }, y: { ...axisY(), beginAtZero: false } } } });
    const last = L_[L_.length - 1];
    const when = LIVE ? 'aujourd\'hui' : `au ${fmt.date(last.d)}`;
    facts(gF.appendChild(el('div', { class: 'c12' })), [
      { l: `Condition ${when}`, v: fmt.n(last.ctl) },
      { l: `Fatigue ${when}`, v: fmt.n(last.atl) },
      { l: `Fraîcheur ${when}`, v: `<span class="${last.tsb >= 0 ? 'up' : 'down'}">${fmt.n(last.tsb)}</span>`, w: last.tsb > 5 ? 'Bien reposé' : last.tsb < -20 ? 'Grosse fatigue accumulée' : last.tsb < -5 ? 'En charge' : 'Équilibré' },
      { l: 'Pic de condition sur la période', v: fmt.n(Math.max(...L_.map(x => x.ctl))), w: fmt.date(L_.reduce((a, b) => b.ctl > a.ctl ? b : a).d) },
    ]);
  }

  // ================================================================ Calendrier & habitudes
  const gC = section(root, 'Calendrier');
  {
    const cc = card(gC, { title: YEAR ? `Calendrier ${YEAR}` : 'Les 365 derniers jours', hint: 'Couleur = temps d\'activité dans la journée (tous sports)', cls: 'c12', canvas: false });
    calendarHeatmap(cc.card, c.calendar, v => fmt.dur(v * 60), 'minutes');
  }
  {
    const pc = c.punchcard;
    const cc = card(gC, { title: 'Quand fais-tu du sport ?', hint: 'Nombre d\'activités selon le jour et l\'heure de départ', cls: 'c8', canvas: false });
    const max = Math.max(1, ...pc.values.flat());
    let h = '<table class="matrix"><thead><tr><th></th>' + Array.from({ length: 24 }, (_, i) => `<th>${i % 3 === 0 ? i + 'h' : ''}</th>`).join('') + '</tr></thead><tbody>';
    pc.values.forEach((row, i) => {
      h += `<tr><th style="text-align:left">${pc.weekdays[i].slice(0, 3)}.</th>` + row.map((v, j) => {
        const bg = seqColor(v, max);
        return `<td style="background:${bg};padding:9px 0" title="${pc.weekdays[i]} ${j}h : ${v} activité(s)"></td>`;
      }).join('') + '</tr>';
    });
    cc.card.append(el('div', { class: 'tbl-wrap', html: h + '</tbody></table>' }));
  }
  {
    const m = c.monthly_count;
    const cc = card(gC, { title: 'Activités par mois', cls: 'c4' });
    barChart(cc.canvas, { labels: m.labels, stacked: true, xLabelFmt: YEAR ? (l => MONTHS[+l.slice(5) - 1]) : fmt.monthShort, tipTitle: i => fmt.month(m.labels[i]),
      datasets: GROUPS_ORDER.map(g => m.series.find(s => s.name === g)).filter(Boolean)
        .map(s => ({ label: GROUP_LABEL[s.name], data: s.data, color: GROUP_COLOR[s.name] })) });
  }

  // ================================================================ Régularité
  sectionTitle(root, 'Régularité');
  const g = R.longest_gap, E = p.extra;
  facts(root, [
    g && { big: true, l: 'Plus longue période sans aucun sport', v: nU(g.days, 'jour'), w: `du ${fmt.date(g.from)} au ${fmt.date(g.to)}<br>${actLink(g.from_act)} → ${actLink(g.to_act)}` },
    LIVE && { l: 'Jours depuis la dernière activité', v: fmt.n(R.current_gap.days), w: actLink(R.current_gap.act) },
    { l: 'Plus longue série de jours actifs', v: nU(R.longest_streak.days, 'jour'), w: `du ${fmt.date(R.longest_streak.from)} au ${fmt.date(R.longest_streak.to)}` },
    { l: 'Plus longue série de semaines actives', v: nU(R.longest_week_streak.weeks, 'semaine'), w: LIVE ? `en cours : ${R.current_week_streak} semaine(s)` : '' },
    { l: 'Semaine la plus chargée', v: `${fmt.n(R.best_week_hours.hours, 1)} <small>h</small>`, w: 'semaine du ' + fmt.date(R.best_week_hours.from) },
    { l: 'Journée la plus chargée', v: fmt.dur(E.busiest_day.seconds), w: `${fmt.date(E.busiest_day.date)} : ${E.busiest_day.acts.map(actLink).join(', ')}` },
    { l: 'Jours multisports', v: fmt.n(E.multi_sport_days), w: 'jours avec au moins 2 sports différents' },
    { l: 'Écart moyen entre deux jours actifs', v: nU(R.avg_gap, 'jour', 1) },
  ]);

  // ================================================================ Par sport
  const gS = section(root, 'Par sport');
  for (const [grp, r] of Object.entries(p.group_records)) {
    const cc = card(gS, { title: r.label, cls: 'c4', canvas: false });
    cc.card.style.borderTop = `3px solid ${GROUP_COLOR[grp]}`;
    cc.card.append(el('div', { class: 'hint' }, `${fmt.n(r.count)} sorties`));
    cc.card.append(el('div', { html: `
      <p>📏 Plus longue : <b>${fmt.km(r.longest.km)}</b> · ${actLink(r.longest.act)}</p>
      ${r.elev.m ? `<p>⛰️ Plus de D+ : <b>${fmt.m(r.elev.m)}</b> · ${actLink(r.elev.act)}</p>` : ''}
      ${r.gap ? `<p>💤 Plus grande pause : <b>${r.gap.days} jours</b> (${fmt.date(r.gap.from)} → ${fmt.date(r.gap.to)})</p>` : ''}
      <p><a class="act" href="${GROUP_URL[grp]}${YEAR ? '?year=' + YEAR : ''}">Toutes les stats ${r.label.toLowerCase()} →</a></p>` }));
  }

  // ================================================================ Carte
  const gM = section(root, 'Carte');
  {
    const cc = card(gM, { title: 'Heatmap tous sports', cls: 'c12', canvas: false });
    legendRow(cc.card, GROUPS_ORDER.map(x => [GROUP_LABEL[x], GROUP_COLOR[x]]));
    tracksMap(cc.card, `/api/map/all${YEAR ? '?year=' + YEAR : ''}`, t => GROUP_COLOR[t.group] || GROUP_COLOR.autre);
  }

  finishPage(root);
}
