/* Page de suivi : tout est déchiffré dans le navigateur, la clé est dans le fragment de l'URL (#id.clé), jamais envoyée. */
(function () {
  var TOPIC = 'ridenct/fr-moto/v4/suivi/';
  var BROKERS = window.SUIVI_BROKERS || [
    { url: 'wss://m12e6219.ala.eu-central-1.emqxsl.com:8084/mqtt', user: 'ridenct-app', pass: 'GTXRF360p*22360*22*2002*' },
    { url: 'wss://broker.emqx.io:8084/mqtt' }
  ];
  var $ = function (i) { return document.getElementById(i); };
  var ARROW = '<svg viewBox="0 0 24 24"><path d="M3 11l19-9-9 19-2-8z"/></svg>';
  var ICON = { warn: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>', ok: '<path d="M5 12l5 5 9-10"/>', nav: '<path d="M3 11l19-9-9 19-2-8z"/>' };
  var state = { al: '', alAt: 0, okUntil: 0, last: null, ended: false, trail: [], key: null, follow: true, eta0: null };
  var map = null, marker = null, mkArrow = null, mkLab = null, flag = null, mapReady = false, fitted = false;

  function unb64u(s) { s = String(s).replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; var b = atob(s), o = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) o[i] = b.charCodeAt(i); return o; }
  function mode(m) { var c = document.body.classList; ['wait','live','lost','ended'].forEach(function (x) { c.remove(x); }); c.add(m); }
  function empty(h, p, dots) { mode('wait'); $('eh').textContent = h; $('ep').textContent = p; document.querySelector('.dots').style.display = dots ? '' : 'none'; $('chipt').textContent = h.length > 14 ? 'En attente' : h; }
  function invalid() { empty('Lien invalide', 'Demande un nouveau lien à la personne qui te l’a envoyé.', false); $('chipt').textContent = 'Invalide'; }

  var parts = location.hash.replace(/^#/, '').split('.');
  if (parts.length !== 2 || !/^[\w-]{6,20}$/.test(parts[0]) || !/^[\w-]{20,24}$/.test(parts[1]) || !window.crypto || !crypto.subtle) { invalid(); return; }
  var id = parts[0];

  function riderName() { var n = state.last && state.last.n; n = n && n !== 'Pilote inconnu' ? String(n).trim() : ''; return n; }

  /* ---------- carte ---------- */
  function initMap() {
    if (map || typeof maplibregl === 'undefined') return;
    try {
      map = new maplibregl.Map({ container: 'map', style: 'https://tiles.openfreemap.org/styles/positron', center: [2.35, 46.6], zoom: 4.5, attributionControl: false });
      map.on('load', function () {
        mapReady = true;
        map.addSource('trk', { type: 'geojson', data: { type: 'Feature', geometry: { type: 'LineString', coordinates: [] } } });
        map.addLayer({ id: 'trk-glow', type: 'line', source: 'trk', paint: { 'line-color': '#ff6a1a', 'line-width': 10, 'line-opacity': .25 }, layout: { 'line-cap': 'round', 'line-join': 'round' } });
        map.addLayer({ id: 'trk', type: 'line', source: 'trk', paint: { 'line-color': '#ff6a1a', 'line-width': 5 }, layout: { 'line-cap': 'round', 'line-join': 'round' } });
        drawTrail();
      });
      map.on('dragstart', function () { state.follow = false; $('fab').classList.add('off'); });
    } catch (e) { }
  }
  function drawTrail() {
    if (!mapReady) return;
    var c = state.trail.map(function (p) { return [p[1], p[0]]; });
    if (state.last && state.last.la != null) c.push([state.last.lo, state.last.la]);
    try { map.getSource('trk').setData({ type: 'Feature', geometry: { type: 'LineString', coordinates: c } }); } catch (e) { }
  }
  function place(p) {
    if (!map || p.la == null) return;
    var ll = [p.lo, p.la];
    if (!marker) {
      var el = document.createElement('div'); el.className = 'mk';
      el.innerHTML = '<div class="p"></div><div class="d">' + ARROW + '</div><div class="lab"></div>';
      mkArrow = el.querySelector('.d svg'); mkLab = el.querySelector('.lab');
      marker = new maplibregl.Marker({ element: el }).setLngLat(ll).addTo(map);
    } else marker.setLngLat(ll);
    if (mkArrow) mkArrow.style.transform = 'rotate(' + ((p.hd || 0) - 45) + 'deg)';
    var nm = riderName(); mkLab.textContent = nm || 'Motard'; mkLab.style.display = nm ? '' : 'none';
    if (state.ended) {
      marker.getElement().style.display = 'none';
      if (!flag) { var f = document.createElement('div'); f.className = 'flag'; f.innerHTML = '<svg viewBox="0 0 24 24"><path d="M5 21V4M5 4h13l-3 4 3 4H5"/></svg>'; flag = new maplibregl.Marker({ element: f }).setLngLat(ll).addTo(map); } else flag.setLngLat(ll);
    } else {
      marker.getElement().style.display = '';
      if (flag) { flag.remove(); flag = null; }
    }
    if (!fitted) { fitted = true; map.jumpTo({ center: ll, zoom: 14 }); }
    else if (state.follow && !state.ended) map.easeTo({ center: ll, duration: 1000 });
    drawTrail();
  }
  $('fab').addEventListener('click', function () {
    state.follow = true; $('fab').classList.remove('off');
    if (map && state.last && state.last.la != null) map.easeTo({ center: [state.last.lo, state.last.la], zoom: Math.max(map.getZoom(), 14), duration: 600 });
  });

  /* ---------- panneau ---------- */
  function ago(ts) { var s = Math.max(0, Math.round((Date.now() - ts) / 1000)); if (s < 60) return s + ' s'; var m = Math.round(s / 60); return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0'); }
  function hhmm(ms) { var d = new Date(ms); return d.getHours() + 'h' + String(d.getMinutes()).padStart(2, '0'); }
  function dur(ms) { var m = Math.max(1, Math.round(ms / 60000)); return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0'); }
  function note(kind, txt) { var n = $('note'); if (!txt) { n.hidden = true; return; } n.hidden = false; n.className = 'note' + (kind === 'warn' ? ' warn' : ''); $('noteI').innerHTML = ICON[kind] || ICON.nav; $('noteT').textContent = txt; }

  function render() {
    var p = state.last;
    if (!p) { if (!/invalide/i.test($('eh').textContent)) { empty('En attente', 'La carte s’affichera dès que la balade démarre. Tu peux laisser cette page ouverte.', true); } return; }
    var nm = riderName();
    $('name').textContent = nm || 'Le motard'; $('av').textContent = (nm || '🏍')[0].toUpperCase();
    var al = state.ended ? '' : (p.al || '');
    if (al) { state.al = al; state.alAt = p.at || p.ts; state.okUntil = 0; }
    else if (state.al) { state.okUntil = Date.now() + 60000; state.alWas = state.alAt; state.al = ''; }
    var okOn = !al && !state.ended && Date.now() < state.okUntil;
    var banner = al || (okOn ? 'ok' : '');
    var ab = $('alr'); ab.hidden = !banner; ab.className = banner;
    $('btns').hidden = al !== 'sos';
    var nn = nm || 'Le motard';
    if (banner === 'pre') { $('alrH').textContent = 'Chute détectée'; $('alrP').textContent = nn + ' a été prévenu et peut répondre. Si ça va, cette alerte disparaît toute seule.'; $('alrI').innerHTML = ICON.warn; }
    else if (banner === 'sos') { $('alrH').textContent = 'Possible accident'; $('alrP').textContent = nn + ' n’a pas répondu à l’alerte. Essaie de le joindre. Sans réponse, appelle les secours.'; $('alrI').innerHTML = ICON.warn; }
    else if (banner === 'ok') { $('alrH').textContent = 'Tout va bien'; $('alrP').textContent = nn + ' a annulé l’alerte de ' + hhmm(state.alWas) + '. La balade continue.'; $('alrI').innerHTML = ICON.ok; }
    document.body.classList.toggle('alert', !!al);
    document.body.classList.toggle('apre', al === 'pre');
    if (marker) marker.getElement().classList.toggle('red', !!al);
    if (al === 'sos') {
      var ios = /iPad|iPhone|iPod|Macintosh/.test(navigator.userAgent) && 'ontouchend' in document;
      $('mapBtn').href = ios ? 'https://maps.apple.com/?ll=' + p.la + ',' + p.lo + '&q=' + encodeURIComponent(nn) : 'geo:' + p.la + ',' + p.lo + '?q=' + p.la + ',' + p.lo;
      $('mapBtnT').textContent = ios ? 'Ouvrir sa position dans Plans' : 'Ouvrir sa position';
      $('coords').textContent = 'Donne aux secours sa position exacte : ' + p.la.toFixed(4) + ', ' + p.lo.toFixed(4) + '. Elle continue de se mettre à jour.';
      $('upd').textContent = 'Alerte à ' + hhmm(state.alAt) + ' · position il y a ' + ago(p.ts);
    }
    var stale = !state.ended && Date.now() - p.ts > 90000;
    var m = state.ended ? 'ended' : stale ? 'lost' : 'live';
    mode(m);
    $('chipt').textContent = { live: 'En direct', lost: 'Signal perdu', ended: 'Terminée' }[m];
    var hasEta = m === 'live' && p.eta && p.eta > Date.now() - 60000;
    $('etaRow').hidden = $('bar').hidden = !hasEta; $('dest').hidden = !(hasEta && p.dn);
    if (m === 'ended') {
      $('upd').textContent = 'Balade terminée à ' + hhmm(p.ts);
      note('ok', (nm || 'Le motard') + ' a terminé sa balade. Le partage est arrêté.');
    } else if (m === 'lost') {
      $('upd').textContent = 'Dernière position il y a ' + ago(p.ts);
      note('warn', 'Peut-être un tunnel ou une zone sans réseau. La position reviendra toute seule.');
    } else {
      if (al !== 'sos') $('upd').textContent = 'Mis à jour il y a ' + ago(p.ts);
      if (al === 'pre') { $('etaRow').hidden = $('bar').hidden = $('dest').hidden = true; note('warn', 'En attente de sa réponse…'); }
      else if (al === 'sos') { $('etaRow').hidden = $('bar').hidden = $('dest').hidden = true; note(null, ''); }
      else if (hasEta) {
        if (!state.eta0) state.eta0 = { at: Date.now(), total: Math.max(60000, p.eta - Date.now()) };
        var left = Math.max(0, p.eta - Date.now());
        $('etaAt').textContent = hhmm(p.eta); $('etaIn').textContent = Math.max(1, Math.round(left / 60000));
        $('destT').textContent = p.dn || '';
        $('barI').style.width = Math.min(100, Math.max(2, (1 - left / Math.max(state.eta0.total, left)) * 100)) + '%';
        note(null, '');
      } else { state.eta0 = null; note('nav', 'Balade en cours' + (p.t0 ? ' · depuis ' + dur(Date.now() - p.t0) : '')); }
    }
    $('fab').style.setProperty('--fb', ($('sheet').offsetHeight + 16) + 'px');
    $('fab').style.display = m === 'ended' ? 'none' : '';
  }

  /* ---------- réception ---------- */
  crypto.subtle.importKey('raw', unb64u(parts[1]), 'AES-GCM', false, ['decrypt']).then(function (k) {
    state.key = k; initMap(); render(); setInterval(render, 1000);
    var cl = new MiniMQTT(BROKERS, 'rn-view-' + Math.random().toString(36).slice(2, 10), {
      connect: function () { cl.subscribe(TOPIC + id); cl.subscribe(TOPIC + id + '/t'); },
      message: function (t, payload) { onMsg(t, payload); },
      status: function () { }
    });
    cl.start();
    document.addEventListener('visibilitychange', function () { if (!document.hidden) cl.reconnectNow(); });
  }).catch(invalid);

  function onMsg(topic, payload) {
    var raw; try { raw = unb64u(payload); } catch (e) { return; }
    if (raw.length < 29) return;
    crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.slice(0, 12) }, state.key, raw.slice(12)).then(function (buf) {
      var o; try { o = JSON.parse(new TextDecoder().decode(buf)); } catch (e) { return; }
      if (!o || typeof o !== 'object') return;
      if (topic === TOPIC + id + '/t') { if (o.t === 'trk' && Array.isArray(o.pts)) { state.trail = o.pts.filter(function (p) { return p && isFinite(p[0]) && isFinite(p[1]); }); drawTrail(); } return; }
      if (state.last && o.ts < state.last.ts) return;
      if (o.t === 'end') { state.ended = true; state.last = Object.assign({}, state.last || {}, o); if (state.last.la != null) { initMap(); place(state.last); } render(); }
      else if (o.t === 'pos' && isFinite(o.la) && isFinite(o.lo)) { state.ended = false; state.last = o; mode('live'); initMap(); place(o); render(); }
    }).catch(function () { });
  }
})();
