/* « Mon année » : récap à faire défiler, façon Wrapped */
const root = document.getElementById('app');
const Y = YEAR || '';

Promise.all([fetchJSON(`/api/wrap${Y ? '?year=' + Y : ''}`)]).then(([p]) => render(p)).catch(e => {
  root.innerHTML = `<div class="loading">Erreur de chargement (${e.message}).</div>`;
});

function render(p) {
  root.innerHTML = '';
  root.classList.add('wrap-page');
  const bar = el('div', { class: 'wrap-years' });
  yearButtons(bar, p.years);
  bar.querySelector('button')?.remove();          // pas de « Tout » ici
  if (!YEAR) bar.querySelector('button')?.classList.add('on');
  root.append(bar);
  if (p.empty) { root.append(panel('', `<div class="w-title wu">Aucune activité en ${p.year}.</div>`)); return; }

  const T = p.totals, R = p.regularity, P = p.prev, yr = p.year;
  const pct = (a, b) => b ? Math.round((a - b) / b * 100) : null;
  const evo = (a, b, unit) => {
    const v = pct(a, b);
    if (v == null) return '';
    return `<div class="w-note wu" style="--d:.9s">${v >= 0 ? '▲' : '▼'} <b>${v >= 0 ? '+' : ''}${v} %</b> par rapport à ${yr - 1} (${fmt.n(b)} ${unit})</div>`;
  };
  const fav = p.groups[0];

  // 1. intro
  root.append(panel('intro', `
    <div class="w-kicker wu">Ton année en sport${p.name ? ', ' + esc(p.name) : ''}</div>
    <div class="w-year wu" style="--d:.15s">${yr}</div>
    <div class="w-note wu" style="--d:.5s">${fmt.n(T.count)} activités · du ${fmt.date(p.first.date)} au ${fmt.date(p.last.date)}</div>
    <div class="w-scroll wu" style="--d:1s">fais défiler ↓</div>`, C.s[1]));

  // 2. temps
  root.append(panel('', `
    <div class="w-kicker wu">Cette année, tu as bougé pendant</div>
    <div class="w-big wu" style="--d:.15s"><span data-count="${T.hours}">0</span><small>heures</small></div>
    <div class="w-note wu" style="--d:.5s">soit <b>${fmt.n(T.hours / 24, 1)} jours</b> non-stop, répartis sur <b>${T.days} jours</b> actifs (${fmt.pct(R.active_ratio)} de l'année)</div>
    ${P ? evo(T.hours, P.hours, 'h') : ''}`, C.s[0]));

  // 3. distance
  root.append(panel('', `
    <div class="w-kicker wu">Pour un total de</div>
    <div class="w-big wu" style="--d:.15s"><span data-count="${T.km}">0</span><small>km</small></div>
    <div class="w-note wu" style="--d:.5s">${fmt.n(T.km / 40075 * 100, 1)} % du tour de la Terre · ${fmt.n(T.km / 540, 1)} allers Paris-Annecy</div>
    ${P ? evo(T.km, P.km, 'km') : ''}`, C.s[2]));

  // 4. dénivelé
  const ev = T.elev / 8849;
  root.append(panel('', `
    <div class="w-kicker wu">Et tu as grimpé</div>
    <div class="w-big wu" style="--d:.15s"><span data-count="${T.elev}">0</span><small>m de D+</small></div>
    <div class="w-peaks wu" style="--d:.45s">${Array.from({ length: Math.min(40, Math.floor(ev)) }, (_, k) => `<i style="--i:${k}"></i>`).join('')}${ev % 1 > 0.05 && ev < 40 ? `<i class="part" style="--p:${(ev % 1).toFixed(2)}"></i>` : ''}</div>
    <div class="w-note wu" style="--d:.7s">c'est <b>${fmt.n(ev, 1)} fois l'Everest</b>${ev > 40 ? ' (on a arrêté de dessiner à 40)' : ''}</div>`, C.s[3]));

  // 5. sport préféré
  const totH = p.groups.reduce((s, g) => s + g.hours, 0) || 1;
  root.append(panel('', `
    <div class="w-kicker wu">Ton sport de l'année</div>
    <div class="w-title wu" style="--d:.15s; color:${GROUP_COLOR[fav.group] || C.s[3]}">${fav.label}</div>
    <div class="w-note wu" style="--d:.35s"><b>${fmt.pct(fav.hours / totH * 100)}</b> de ton temps · ${fmt.n(fav.count)} sorties · ${fmt.km(fav.km, 0)}</div>
    <div class="w-split wu" style="--d:.55s">${p.groups.map(g => `<div style="--w:${g.hours / totH};background:${GROUP_COLOR[g.group] || C.s[3]}" title="${g.label}"></div>`).join('')}</div>
    <div class="w-legend wu" style="--d:.7s">${p.groups.map(g => `<span><i style="background:${GROUP_COLOR[g.group] || C.s[3]}"></i>${g.label} · ${fmt.n(g.hours)} h</span>`).join('')}</div>`,
    GROUP_COLOR[fav.group]));

  // 6. mois
  const mx = Math.max(...p.months, 1);
  root.append(panel('', `
    <div class="w-kicker wu">Ton plus gros mois</div>
    <div class="w-title wu" style="--d:.15s">${['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'][p.best_month]}</div>
    <div class="w-note wu" style="--d:.3s">${fmt.n(p.months[p.best_month], 1)} heures de sport · meilleure semaine : <b>${fmt.km(R.best_week.km, 0)}</b> (semaine du ${fmt.dateShort(R.best_week.from)})</div>
    <div class="w-months wu" style="--d:.45s">${p.months.map((h, i) => `<div class="${i === p.best_month ? 'hl' : ''}"><span style="--h:${h / mx}"></span><em>${MONTHS[i].slice(0, 3)}</em></div>`).join('')}</div>`, C.s[6]));

  // 7. régularité
  const g = R.longest_gap;
  root.append(panel('', `
    <div class="w-kicker wu">Régularité</div>
    <div class="w-duo">
      <div class="wu" style="--d:.15s"><div class="w-mid"><span data-count="${R.longest_streak.days}">0</span><small>jours</small></div>
        <div class="w-note">d'affilée sans rater un jour<br>du ${fmt.dateShort(R.longest_streak.from)} au ${fmt.dateShort(R.longest_streak.to)}</div></div>
      ${g ? `<div class="wu" style="--d:.4s"><div class="w-mid"><span data-count="${g.days}">0</span><small>jours</small></div>
        <div class="w-note">ta plus longue pause<br>du ${fmt.dateShort(g.from)} au ${fmt.dateShort(g.to)}</div></div>` : ''}
    </div>
    <div class="w-note wu" style="--d:.7s">${R.longest_week_streak.weeks} semaines de suite avec au moins une sortie</div>`, C.s[4]));

  // 8. les sorties marquantes
  root.append(panel('tops', `
    <div class="w-kicker wu">Tes sorties marquantes</div>
    <div class="w-tops">${p.tops.map((t, i) => `
      <a class="w-top wu" style="--d:${0.15 + i * 0.2}s; --hc:${GROUP_COLOR[t.group] || C.s[3]}" href="/activite/${t.id}">
        <div class="w-top-trace">${t.pl ? tracesSVG([t.pl], { color: GROUP_COLOR[t.group] || C.s[3], width: 2.5, opacity: 1, meet: true, W: 300, H: 200 }) : ''}</div>
        <div class="w-top-k">${t.title}</div>
        <div class="w-top-v">${t.value}</div>
        <div class="w-top-n">${esc(t.name)}<br><span>${fmt.date(t.date)} · ${typeLabel(t.sport_type)}</span></div>
      </a>`).join('')}</div>`, C.s[0]));

  // 9. habitudes
  root.append(panel('', `
    <div class="w-kicker wu">Tes habitudes</div>
    <div class="w-title wu" style="--d:.15s">Le ${R.fav_weekday.toLowerCase()}, vers ${R.fav_hour}h</div>
    <div class="w-note wu" style="--d:.35s">c'est le jour et l'heure où tu pars le plus souvent</div>
    <div class="w-duo">
      <div class="wu" style="--d:.5s"><div class="w-mid">🌅 <span data-count="${p.early}">0</span></div><div class="w-note">sorties avant 8h</div></div>
      <div class="wu" style="--d:.7s"><div class="w-mid">🌙 <span data-count="${p.late}">0</span></div><div class="w-note">sorties après 20h</div></div>
    </div>`, C.s[2]));

  // 10. la carte qui se dessine
  const mp = panel('map', `
    <div class="w-kicker wu">Toutes tes traces de ${yr}</div>
    <div class="w-map wu" style="--d:.2s"></div>
    <div class="w-note wu" style="--d:.4s">dessinées dans l'ordre où tu les as faites</div>`, C.s[1]);
  root.append(mp);
  mp._onEnter = () => fetchJSON(`/api/map/all?year=${yr}`).then(tr => drawTraces(mp.querySelector('.w-map'), tr));

  // 11. fin
  root.append(panel('outro', `
    <div class="w-kicker wu">Et pour finir</div>
    <div class="w-big wu" style="--d:.15s"><span data-count="${T.kudos}">0</span><small>kudos</small></div>
    <div class="w-note wu" style="--d:.4s">reçus cette année · ${fmt.n(T.prs)} records perso battus</div>
    <div class="w-title wu" style="--d:.7s">À toi, ${yr + 1} 💪</div>
    <div class="w-note wu" style="--d:.9s"><a class="act" href="/${YEAR ? '?year=' + YEAR : ''}">Voir toutes les stats →</a></div>`, C.s[1]));

  observePanels();
}

function panel(cls, html, color) {
  return el('section', { class: `w-panel ${cls}`, style: color ? `--pc:${color}` : '', html: `<div class="w-inner">${html}</div>` });
}

function countUp(node) {
  const target = parseFloat(node.dataset.count), dec = target % 1 && target < 100 ? 1 : 0, t0 = performance.now(), dur = 1400;
  if (REDUCED) { node.textContent = nf(dec).format(target); return; }
  const tick = now => {
    const q = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - q, 4);
    node.textContent = nf(dec).format(target * e);
    if (q < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

function observePanels() {
  const io = new IntersectionObserver(es => es.forEach(e => {
    if (!e.isIntersecting) return;
    const p = e.target;
    p.classList.add('on');
    p.querySelectorAll('[data-count]').forEach(n => setTimeout(() => countUp(n), 250));
    if (p._onEnter) { p._onEnter(); p._onEnter = null; }
    io.unobserve(p);
  }), { threshold: 0.35 });
  document.querySelectorAll('.w-panel').forEach(p => io.observe(p));
}

// traces dessinées une à une (SVG, sans fond de carte)
function drawTraces(box, tracks) {
  tracks = tracks.filter(t => decodePolyline(t.pl).length > 1);
  if (!tracks.length) { box.innerHTML = '<div class="w-note">Aucune trace GPS cette année.</div>'; return; }
  const svg = tracesSVG(tracks.map(t => t.pl), { color: '#fff', width: 1.6, opacity: 0.85, W: 1000, H: 620 });
  // une trace par <path> pour pouvoir les animer séparément
  const tmp = document.createElement('div');
  tmp.innerHTML = svg;
  const s = tmp.firstChild, d = s.querySelector('path').getAttribute('d').split('M').filter(Boolean);
  s.querySelector('path').remove();
  const n = d.length, total = Math.min(6000, 1500 + n * 25);
  d.forEach((seg, i) => {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', 'M' + seg);
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', GROUP_COLOR[tracks[i].group] || C.s[3]);
    path.setAttribute('stroke-width', '1.6');
    path.setAttribute('stroke-opacity', '0.8');
    path.setAttribute('stroke-linecap', 'round');
    path.setAttribute('vector-effect', 'non-scaling-stroke');
    s.append(path);
  });
  box.append(s);
  if (REDUCED) return;
  s.querySelectorAll('path').forEach((path, i) => {
    const L = path.getTotalLength();
    path.style.strokeDasharray = L;
    path.style.strokeDashoffset = L;
    path.animate([{ strokeDashoffset: L }, { strokeDashoffset: 0 }],
      { duration: 900, delay: i / n * total, easing: 'ease-out', fill: 'forwards' });
  });
}
