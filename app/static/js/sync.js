/* Bouton « Synchroniser » de l'en-tête : lance sync.py sur le serveur et affiche son avancement */
(() => {
  const btn = document.getElementById('sync-btn'), panel = document.getElementById('sync-panel');
  const title = panel.querySelector('.sync-head b'), log = panel.querySelector('pre'), acts = panel.querySelector('.sync-acts');
  let timer = null, watching = false, stopped = false;
  panel.querySelector('.ibtn').onclick = () => { panel.hidden = true; };

  const call = method => fetch('/api/sync', { method, headers: { 'X-Site': '1' } }).then(r => { if (r.status === 401) location = '/login'; if (!r.ok) throw new Error(r.status); return r.json(); });

  function show(s) {
    btn.classList.toggle('busy', s.running);
    btn.querySelector('span').textContent = s.running ? 'Synchro en cours' : 'Synchroniser';
    if (!s.running && !watching) return;   // fin déjà affichée
    log.textContent = s.lines.join('\n');
    acts.replaceChildren();
    if (s.running) {
      watching = true;
      title.textContent = 'Synchro en cours…';
      acts.append(el('button', { class: 'btn', onclick: () => { stopped = true; call('DELETE').then(poll).catch(fail); } }, 'Arrêter'));
      clearTimeout(timer);
      timer = setTimeout(poll, 1200);
    } else if (watching) {
      watching = false;
      const ok = s.code === 0 && !s.lines.some(l => l.startsWith('Erreur'));
      title.textContent = stopped ? 'Synchro arrêtée' : ok ? 'Synchro terminée' : 'La synchro a échoué';
      markChanged();
      acts.append(el('button', { class: 'btn primary', onclick: () => location.reload() }, 'Actualiser la page'));
      panel.hidden = false;
    }
  }
  function fail(e) {
    clearTimeout(timer);
    btn.classList.remove('busy');
    btn.querySelector('span').textContent = 'Synchroniser';
    title.textContent = 'Le site ne répond pas';
    log.textContent = `Vérifie ta connexion (ou relance lancer_site.bat en local) puis réessaie (${e.message}).`;
    panel.hidden = false;
  }
  function poll() { call('GET').then(show).catch(fail); }

  btn.onclick = () => {
    panel.hidden = false;
    if (btn.classList.contains('busy')) return;
    stopped = false; watching = true;
    title.textContent = 'Démarrage…'; log.textContent = '';
    call('POST').then(show).catch(fail);
  };
  // synchro lancée depuis une autre page : on reprend le suivi
  whenActive(() => call('GET').then(s => { if (s.running) show(s); }).catch(() => {}));
})();
