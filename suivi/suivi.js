/* Page de suivi : tout est déchiffré dans le navigateur, la clé est dans le fragment de l'URL (#id.clé), jamais envoyée. */
(function () {
  var TOPIC = 'ridenct/fr-moto/v4/suivi/';
  var BROKERS = window.SUIVI_BROKERS || [
    { url: 'wss://m12e6219.ala.eu-central-1.emqxsl.com:8084/mqtt', user: 'ridenct-app', pass: 'GTXRF360p*22360*22*2002*' },
    { url: 'wss://broker.emqx.io:8084/mqtt' }
  ];
  var $ = function (i) { return document.getElementById(i); };
  var card = $('card'), main = $('main'), sub = $('sub'), eta = $('eta'), who = $('who');
  var state = { last: null, ended: false, trail: [], key: null }, map = null, marker = null, mapReady = false, fitted = false;

  function unb64u(s) { s = String(s).replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; var b = atob(s), o = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) o[i] = b.charCodeAt(i); return o; }
  function setMode(m) { card.className = 'card ' + m; }
  function invalid() { setMode('ended'); main.textContent = 'Lien invalide'; sub.textContent = 'Demande un nouveau lien à la personne qui te l’a envoyé.'; eta.hidden = true; }

  var h = location.hash.replace(/^#/, ''), parts = h.split('.');
  if (parts.length !== 2 || !/^[\w-]{6,20}$/.test(parts[0]) || !/^[\w-]{20,24}$/.test(parts[1]) || !window.crypto || !crypto.subtle) { invalid(); return; }
  var id = parts[0];

  function initMap() {
    if (map || typeof maplibregl === 'undefined') return;
    try {
      map = new maplibregl.Map({ container: 'map', style: 'https://tiles.openfreemap.org/styles/positron', center: [2.35, 46.6], zoom: 4.5, attributionControl: { compact: true } });
      map.on('load', function () {
        mapReady = true;
        map.addSource('trk', { type: 'geojson', data: { type: 'Feature', geometry: { type: 'LineString', coordinates: [] } } });
        map.addLayer({ id: 'trk', type: 'line', source: 'trk', paint: { 'line-color': '#ff6a1a', 'line-width': 4, 'line-opacity': .85 }, layout: { 'line-cap': 'round', 'line-join': 'round' } });
        drawTrail();
      });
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
    if (!marker) { var el = document.createElement('div'); el.className = 'mk'; marker = new maplibregl.Marker({ element: el }).setLngLat(ll).addTo(map); } else marker.setLngLat(ll);
    if (!fitted) { fitted = true; map.jumpTo({ center: ll, zoom: 14 }); } else if (!state.ended) map.easeTo({ center: ll, duration: 1000 });
    drawTrail();
  }

  function ago(ts) { var s = Math.max(0, Math.round((Date.now() - ts) / 1000)); if (s < 60) return s + ' s'; var m = Math.round(s / 60); return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0'); }
  function hhmm(ms) { var d = new Date(ms); return d.getHours() + 'h' + String(d.getMinutes()).padStart(2, '0'); }
  function render() {
    var p = state.last;
    if (p && p.n) who.textContent = p.n + ' · en direct'; else who.textContent = 'Suivi en direct';
    if (state.ended) {
      setMode('ended'); main.textContent = 'Balade terminée'; sub.textContent = p && p.ts ? 'Dernière position il y a ' + ago(p.ts) : ''; eta.hidden = true; return;
    }
    if (!p) { setMode('wait'); main.textContent = 'En attente de la balade…'; sub.textContent = 'La position apparaîtra dès que la balade démarre.'; eta.hidden = true; return; }
    var stale = Date.now() - p.ts > 90000;
    setMode(stale ? 'lost' : 'live');
    main.textContent = stale ? 'Signal perdu' : 'En balade';
    sub.textContent = 'Dernière position il y a ' + ago(p.ts);
    if (p.eta && p.eta > Date.now() - 60000) {
      var min = Math.max(1, Math.round((p.eta - Date.now()) / 60000));
      eta.hidden = false;
      eta.innerHTML = 'Arrivée prévue dans <b></b> min (à <b></b>)' + (p.dn ? '<small></small>' : '');
      var bs = eta.querySelectorAll('b'); bs[0].textContent = min; bs[1].textContent = hhmm(p.eta);
      if (p.dn) eta.querySelector('small').textContent = p.dn;
    } else eta.hidden = true;
  }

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
      if (o.t === 'end') { state.ended = true; state.last = Object.assign({}, state.last || {}, o); if (o.la != null) place(state.last); render(); }
      else if (o.t === 'pos' && isFinite(o.la) && isFinite(o.lo)) { state.ended = false; state.last = o; place(o); render(); }
    }).catch(function () { });
  }
})();
