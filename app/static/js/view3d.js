/* =====================================================================
   Vue 3D d'une activité (Three.js)
   - relief réel : tuiles d'altitude Terrarium (AWS, gratuites, sans clé)
   - fond de carte OpenStreetMap drapé sur le relief
   - sans relief (home trainer, réseau coupé) : trace en « rideau » sur un sol plat
   ===================================================================== */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';

const TILE = 256;
const DEM_URL = (z, x, y) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;
const OSM_URL = (z, x, y) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;
// rampe « chaleur » (exception sémantique : vitesse / FC / pente / altitude), légende min-max affichée
const HEAT = ['#fde68a', '#fbb315', '#f47230', '#dc3c3d', '#a3195b'].map(c => new THREE.Color(c));

// ------------------------------------------------------------------ utilitaires
function lngLatToPx(lng, lat, z) {
  const s = TILE * 2 ** z, r = lat * Math.PI / 180;
  return [(lng + 180) / 360 * s, (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * s];
}
function loadImg(url) {
  return new Promise((res, rej) => {
    const im = new Image();
    im.crossOrigin = 'anonymous';
    im.onload = () => res(im);
    im.onerror = () => rej(new Error(url));
    im.src = url;
  });
}
async function tileCanvas(urlFn, z, x0, x1, y0, y1) {
  const c = document.createElement('canvas');
  c.width = (x1 - x0 + 1) * TILE; c.height = (y1 - y0 + 1) * TILE;
  const ctx = c.getContext('2d');
  const jobs = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++)
    jobs.push(loadImg(urlFn(z, x, y)).then(im => ctx.drawImage(im, (x - x0) * TILE, (y - y0) * TILE)));
  await Promise.all(jobs);
  return c;
}
function heatColor(t) {
  t = Math.min(1, Math.max(0, t)) * (HEAT.length - 1);
  const i = Math.min(HEAT.length - 2, Math.floor(t));
  return HEAT[i].clone().lerp(HEAT[i + 1], t - i);
}
function quantile(arr, q) {
  const a = arr.filter(v => v != null && isFinite(v)).sort((x, y) => x - y);
  return a.length ? a[Math.floor((a.length - 1) * q)] : 0;
}
const nf = d => new Intl.NumberFormat('fr-FR', { maximumFractionDigits: d });
const paceS = s => { if (!s || !isFinite(s)) return '–'; s = Math.round(s); const m = Math.floor(s / 60), x = s % 60; return `${m}:${String(x).padStart(2, '0')}`; };

// ------------------------------------------------------------------ montage
async function mount(container, a) {
  const s = a.streams || {};
  let latlng = s.latlng;
  if (!latlng && (a.polyline || a.summary_polyline)) latlng = window.decodePolyline(a.polyline || a.summary_polyline);
  if (!latlng || latlng.length < 2) return false;
  const n = latlng.length;
  const hasStreams = !!(s.latlng && s.time);
  const alt = hasStreams && s.altitude ? s.altitude : null;
  const PACE = a.unit === 'pace' || a.unit === 'swim', swim = a.unit === 'swim';
  const paceM = swim ? 100 : 1000, paceU = swim ? ' /100 m' : ' /km', minV = swim ? 0.3 : 0.8;   // allure par 100 m ou par km

  // ---------- interface
  container.innerHTML = '';
  const wrap = document.createElement('div');
  wrap.className = 'v3d';
  wrap.innerHTML = `
    <div class="v3d-stage"><div class="v3d-info"></div><div class="v3d-legend"></div><div class="v3d-msg">Chargement du relief…</div></div>
    <div class="v3d-bar">
      <button class="v3d-play" title="Lecture">▶</button>
      <input class="v3d-pos" type="range" min="0" max="${n - 1}" value="0" step="1">
      <select class="v3d-speed" title="Vitesse de lecture"><option value="60">lent</option><option value="25" selected>normal</option><option value="10">rapide</option></select>
    </div>
    <div class="v3d-opts">
      <label>Couleur <select class="v3d-color">
        ${alt ? '<option value="alt">Altitude</option>' : ''}
        ${s.velocity_smooth ? `<option value="speed">${PACE ? 'Allure' : 'Vitesse'}</option>` : ''}
        ${s.heartrate ? '<option value="hr">Fréquence cardiaque</option>' : ''}
        ${s.watts && s.watts.some(v => v) ? '<option value="watts">Puissance</option>' : ''}
        ${s.grade_smooth ? '<option value="grade">Pente</option>' : ''}
        <option value="none">Couleur du sport</option></select></label>
      <label>Fond <select class="v3d-base"><option value="dark">Carte sombre</option><option value="light">Carte claire</option><option value="relief">Relief seul</option></select></label>
      <label>Relief ×<input class="v3d-ex" type="range" min="1" max="4" step="0.25" value="1.5"><span class="v3d-exv">1,5</span></label>
      <label><input type="checkbox" class="v3d-follow"> Suivre</label>
      <label><input type="checkbox" class="v3d-rot"> Rotation auto</label>
      <button class="v3d-reset">Recentrer</button>
    </div>`;
  container.append(wrap);
  const $ = sel => wrap.querySelector(sel);
  const stage = $('.v3d-stage'), info = $('.v3d-info'), legend = $('.v3d-legend'), msg = $('.v3d-msg');

  // ---------- projection (Web Mercator -> mètres locaux, nord = -z)
  const lats = latlng.map(p => p[0]), lngs = latlng.map(p => p[1]);
  const minLat = Math.min(...lats), maxLat = Math.max(...lats), minLng = Math.min(...lngs), maxLng = Math.max(...lngs);
  const padLat = Math.max((maxLat - minLat) * 0.25, 0.004), padLng = Math.max((maxLng - minLng) * 0.25, 0.006);
  const bb = { s: minLat - padLat, n: maxLat + padLat, w: minLng - padLng, e: maxLng + padLng };
  let z = 15, tx0, tx1, ty0, ty1;
  for (; z >= 6; z--) {
    const [ax, ay] = lngLatToPx(bb.w, bb.n, z), [bx, by] = lngLatToPx(bb.e, bb.s, z);
    tx0 = Math.floor(ax / TILE); tx1 = Math.floor(bx / TILE); ty0 = Math.floor(ay / TILE); ty1 = Math.floor(by / TILE);
    if ((tx1 - tx0 + 1) * (ty1 - ty0 + 1) <= 16) break;
  }
  const [pxW, pxN] = lngLatToPx(bb.w, bb.n, z), [pxE, pxS] = lngLatToPx(bb.e, bb.s, z);
  const cLat = (minLat + maxLat) / 2;
  const mpp = 156543.03392 * Math.cos(cLat * Math.PI / 180) / 2 ** z;
  const cx = (pxW + pxE) / 2, cy = (pxN + pxS) / 2;
  const W = (pxE - pxW) * mpp, H = (pxS - pxN) * mpp;
  const span = Math.max(W, H);
  const pts = latlng.map(([la, lo]) => { const [px, py] = lngLatToPx(lo, la, z); return [(px - cx) * mpp, (py - cy) * mpp, px, py]; });

  // ---------- scène
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  stage.prepend(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#111111');
  scene.fog = new THREE.Fog('#111111', span * 1.6, span * 4);
  const camera = new THREE.PerspectiveCamera(45, 1, span / 1000, span * 20);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI * 0.49;
  controls.autoRotateSpeed = 0.6;
  scene.add(new THREE.HemisphereLight(0xffffff, 0x303030, 1.4));
  const sun = new THREE.DirectionalLight(0xffffff, 2.2);
  sun.position.set(-span, span * 1.2, -span * 0.6);  // lumière venant du nord-ouest (ombrage classique)
  scene.add(sun);

  const resetCam = () => {
    camera.position.set(span * 0.1, span * 0.45, span * 0.7);
    controls.target.set(0, 0, 0);
    controls.update();
  };
  resetCam();

  // ---------- relief
  let heights = null, hW = 0, hH = 0, hOffX = 0, hOffY = 0, base = 0, terrainOK = false;
  let terrain = null, imgDark = null, imgLight = null;
  const sampleH = (px, py) => {   // altitude (m) au pixel global (px, py) au zoom z
    const x = Math.min(hW - 1, Math.max(0, px - hOffX)), y = Math.min(hH - 1, Math.max(0, py - hOffY));
    const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(hW - 1, x0 + 1), y1 = Math.min(hH - 1, y0 + 1);
    const fx = x - x0, fy = y - y0, g = (i, j) => heights[j * hW + i];
    return (g(x0, y0) * (1 - fx) + g(x1, y0) * fx) * (1 - fy) + (g(x0, y1) * (1 - fx) + g(x1, y1) * fx) * fy;
  };
  try {
    if (a.trainer) throw new Error('trainer');
    const dem = await tileCanvas(DEM_URL, z, tx0, tx1, ty0, ty1);
    const d = dem.getContext('2d').getImageData(0, 0, dem.width, dem.height).data;
    hW = dem.width; hH = dem.height; hOffX = tx0 * TILE; hOffY = ty0 * TILE;
    heights = new Float32Array(hW * hH);
    for (let i = 0; i < hW * hH; i++) heights[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768;
    // géométrie du terrain
    const nx = Math.round(220 * W / span), ny = Math.round(220 * H / span);
    const geo = new THREE.PlaneGeometry(W, H, Math.max(nx, 20), Math.max(ny, 20));
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    let mn = Infinity;
    const hs = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      const h = sampleH(cx + pos.getX(i) / mpp, cy + pos.getZ(i) / mpp);
      hs[i] = h; if (h < mn) mn = h;
    }
    base = mn;
    for (let i = 0; i < pos.count; i++) pos.setY(i, hs[i] - base);
    geo.computeVertexNormals();
    terrain = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x8a8a8a, roughness: 1, metalness: 0 }));
    scene.add(terrain);
    // bords du bloc (effet maquette)
    {
      const gx = geo.parameters.widthSegments, gy = geo.parameters.heightSegments, loop = [];
      for (let i = 0; i <= gx; i++) loop.push(i);
      for (let j = 1; j <= gy; j++) loop.push(j * (gx + 1) + gx);
      for (let i = gx - 1; i >= 0; i--) loop.push(gy * (gx + 1) + i);
      for (let j = gy - 1; j >= 0; j--) loop.push(j * (gx + 1));
      const depth = -span * 0.03, P = [], I = [];
      loop.forEach((vi, k) => {
        P.push(pos.getX(vi), pos.getY(vi), pos.getZ(vi), pos.getX(vi), depth, pos.getZ(vi));
        if (k) { const b = k * 2; I.push(b - 2, b - 1, b, b - 1, b + 1, b); }
      });
      const sg = new THREE.BufferGeometry();
      sg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      sg.setIndex(I); sg.computeVertexNormals();
      terrain.add(new THREE.Mesh(sg, new THREE.MeshStandardMaterial({ color: 0x2a2622, roughness: 1, side: THREE.DoubleSide })));
    }
    terrainOK = true;
    msg.textContent = 'Chargement du fond de carte…';
    // fond OSM drapé (zoom +1 si le nombre de tuiles reste raisonnable)
    try {
      const zi = (tx1 - tx0 + 1) * (ty1 - ty0 + 1) <= 9 ? z + 1 : z, k = 2 ** (zi - z);
      const img = await tileCanvas(OSM_URL, zi, tx0 * k, tx1 * k + k - 1, ty0 * k, ty1 * k + k - 1);
      const crop = filter => {
        const c = document.createElement('canvas');
        c.width = Math.round((pxE - pxW) * k); c.height = Math.round((pxS - pxN) * k);
        const ctx = c.getContext('2d');
        if (filter) ctx.filter = filter;
        ctx.drawImage(img, (pxW - tx0 * TILE) * k, (pxN - ty0 * TILE) * k, c.width, c.height, 0, 0, c.width, c.height);
        const t = new THREE.CanvasTexture(c);
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = renderer.capabilities.getMaxAnisotropy();
        return t;
      };
      imgLight = crop(null);
      imgDark = crop('invert(1) hue-rotate(180deg) brightness(0.95) contrast(0.85) saturate(0.6)');
    } catch (e) { /* relief sans fond de carte */ }
    msg.remove();
  } catch (e) {
    msg.textContent = a.trainer ? 'Sortie sur home trainer : trace sans relief.' : 'Relief indisponible (pas de connexion ?) : trace seule.';
    setTimeout(() => msg.remove(), 4000);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(W * 1.2, H * 1.2), new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 1 }));
    ground.rotation.x = -Math.PI / 2;
    scene.add(ground);
    const grid = new THREE.GridHelper(span * 1.2, 24, 0x333333, 0x262626);
    grid.position.y = 0.01;
    scene.add(grid);
  }

  // ---------- trace
  const altFlat = alt ? (() => { const m = Math.min(...alt.filter(v => v != null)); return alt.map(v => (v ?? m) - m); })() : null;
  const trackY = terrainOK ? pts.map(p => sampleH(p[2], p[3]) - base) : (altFlat || pts.map(() => 0));
  const lift = span * 0.0025;
  let line = null, curtain = null, shadow = null;
  const lineMat = new LineMaterial({ linewidth: 4, vertexColors: true, worldUnits: false });
  const values = {
    alt: alt, speed: s.velocity_smooth ? s.velocity_smooth.map(v => PACE ? (v > minV ? v : null) : v) : null,
    hr: s.heartrate, watts: s.watts, grade: s.grade_smooth, none: null,
  };
  const groupColor = new THREE.Color(getComputedStyle(document.documentElement).getPropertyValue('--g-' + (a.sport_group || 'autre')).trim() || '#338ced');
  let colors = [];
  function computeColors(mode) {
    const v = values[mode];
    if (!v) { colors = pts.map(() => groupColor.clone()); legend.innerHTML = ''; return; }
    const lo = quantile(v, 0.02), hi = quantile(v, 0.98);
    colors = v.map(x => x == null ? new THREE.Color('#666') : heatColor((x - lo) / ((hi - lo) || 1)));
    const f = { alt: x => nf(0).format(x) + ' m', speed: x => PACE ? paceS(paceM / x) + paceU : nf(1).format(x * 3.6) + ' km/h',
      hr: x => nf(0).format(x) + ' bpm', watts: x => nf(0).format(x) + ' W', grade: x => nf(1).format(x) + ' %' }[mode];
    legend.innerHTML = `<span>${f(lo)}</span><i style="background:linear-gradient(90deg,${HEAT.map(c => '#' + c.getHexString()).join(',')})"></i><span>${f(hi)}</span>`;
  }
  function buildTrack() {
    const ex = +$('.v3d-ex').value;
    for (const o of [line, curtain, shadow]) if (o) { scene.remove(o); o.geometry.dispose(); }
    const P = [], C = [];
    pts.forEach((p, i) => { P.push(p[0], trackY[i] * ex + lift, p[1]); C.push(colors[i].r, colors[i].g, colors[i].b); });
    const g = new LineGeometry();
    g.setPositions(P); g.setColors(C);
    line = new Line2(g, lineMat);
    line.computeLineDistances();
    scene.add(line);
    if (!terrainOK) {
      // rideau : du sol à la trace, dégradé vers le transparent
      const pos = [], col = [], idx = [];
      pts.forEach((p, i) => {
        const y = trackY[i] * ex, c = colors[i];
        pos.push(p[0], y, p[1], p[0], 0, p[1]);
        col.push(c.r, c.g, c.b, 0.55, c.r, c.g, c.b, 0.02);
        if (i) { const k = i * 2; idx.push(k - 2, k - 1, k, k - 1, k + 1, k); }
      });
      const cg = new THREE.BufferGeometry();
      cg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      cg.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
      cg.setIndex(idx);
      curtain = new THREE.Mesh(cg, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, side: THREE.DoubleSide, depthWrite: false }));
      scene.add(curtain);
      const sg = new THREE.BufferGeometry().setFromPoints(pts.map(p => new THREE.Vector3(p[0], 0.02, p[1])));
      shadow = new THREE.Line(sg, new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.6 }));
      scene.add(shadow);
    }
    if (terrain) terrain.scale.y = ex;
    placeMarkers();
  }

  // ---------- repères départ / arrivée / curseur
  const sph = (color, r) => new THREE.Mesh(new THREE.SphereGeometry(r, 20, 14), new THREE.MeshBasicMaterial({ color }));
  const startM = sph(0x0aac23, span * 0.006), endM = sph(0xeb6263, span * 0.006), cur = sph(0xffffff, span * 0.0065);
  const stem = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
    new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5 }));
  scene.add(startM, endM, cur, stem);
  let idx = 0;
  const posOf = i => new THREE.Vector3(pts[i][0], trackY[i] * +$('.v3d-ex').value + lift, pts[i][1]);
  function placeMarkers() {
    startM.position.copy(posOf(0)); endM.position.copy(posOf(n - 1));
    setCursor(idx);
  }
  function setCursor(i) {
    idx = Math.max(0, Math.min(n - 1, Math.round(i)));
    const p = posOf(idx);
    cur.position.copy(p);
    const top = p.clone(); top.y += span * 0.04;
    stem.geometry.setFromPoints([p, top]);
    cur.position.copy(top);
    $('.v3d-pos').value = idx;
    const L = [];
    if (s.distance) L.push(`<b>${nf(2).format(s.distance[idx] / 1000)} km</b>`);
    if (s.time) { const t = s.time[idx]; L.push(`${Math.floor(t / 3600)}:${String(Math.floor(t % 3600 / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`); }
    if (alt) L.push(`⛰ ${nf(0).format(alt[idx])} m`);
    if (s.velocity_smooth) { const v = s.velocity_smooth[idx]; L.push(PACE ? `${v > minV ? paceS(paceM / v) : '–'}${paceU}` : `${nf(1).format(v * 3.6)} km/h`); }
    if (s.heartrate && s.heartrate[idx]) L.push(`♥ ${s.heartrate[idx]} bpm`);
    if (s.watts && s.watts[idx] != null) L.push(`${s.watts[idx]} W`);
    if (s.grade_smooth) L.push(`${nf(1).format(s.grade_smooth[idx])} %`);
    info.innerHTML = L.join('<br>');
  }

  // ---------- fond
  function applyBase(mode) {
    if (!terrain) return;
    const m = terrain.material;
    m.map = mode === 'relief' ? null : (mode === 'light' ? imgLight : imgDark);
    m.color.set(m.map ? 0xffffff : 0x8a8a8a);
    m.needsUpdate = true;
  }
  if (!terrainOK) $('.v3d-base').closest('label').style.display = 'none';
  else if (!imgDark) { $('.v3d-base').value = 'relief'; $('.v3d-base').disabled = true; }

  // ---------- événements
  const colorSel = $('.v3d-color');
  computeColors(colorSel.value);
  applyBase($('.v3d-base').value);
  buildTrack();
  colorSel.onchange = () => { computeColors(colorSel.value); buildTrack(); };
  $('.v3d-base').onchange = e => applyBase(e.target.value);
  $('.v3d-ex').oninput = e => { $('.v3d-exv').textContent = nf(2).format(+e.target.value); buildTrack(); };
  $('.v3d-rot').onchange = e => { controls.autoRotate = e.target.checked; };
  $('.v3d-reset').onclick = resetCam;
  $('.v3d-pos').oninput = e => setCursor(+e.target.value);
  let playing = false, last = 0, acc = 0;
  const playBtn = $('.v3d-play');
  playBtn.onclick = () => {
    playing = !playing;
    playBtn.textContent = playing ? '❚❚' : '▶';
    if (playing && idx >= n - 1) setCursor(0);
    last = performance.now();
  };

  // ---------- rendu
  function resize() {
    const w = stage.clientWidth, h = stage.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
    lineMat.resolution.set(w, h);
  }
  new ResizeObserver(resize).observe(stage);
  resize();
  let visible = true;
  new IntersectionObserver(es => { visible = es[0].isIntersecting; }).observe(stage);
  (function loop(now) {
    requestAnimationFrame(loop);
    if (!visible) return;
    if (playing) {
      const dur = +$('.v3d-speed').value * 1000;     // durée totale de lecture (ms)
      acc += (now - last) / dur * (n - 1); last = now;
      if (acc >= 1) { const step = Math.floor(acc); acc -= step; setCursor(idx + step); }
      if (idx >= n - 1) { playing = false; playBtn.textContent = '▶'; }
      if ($('.v3d-follow').checked) controls.target.lerp(cur.position, 0.08);
    }
    controls.update();
    renderer.render(scene, camera);
  })(performance.now());
  return true;
}

window.View3D = { mount };
window.dispatchEvent(new Event('view3d-ready'));
