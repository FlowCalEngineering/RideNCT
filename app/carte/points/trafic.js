// ====================================================================
//  TRAFIC : événements Bison Futé (fonction serveur « trafic ») + bouchons signalés par les motards (map_reports.subtype = 'traffic')
//  - pastilles sur la carte (même style que les dangers), tronçon touché tracé sur la route
//  - « Sur ton itinéraire » : liste triée par distance, alertes voix / pastille pendant la navigation
//  Tout s'affiche toujours sur la carte (pas de bouton) ; le résumé du trajet est dans le panneau Itinéraire (ligne « Trafic »).
// ====================================================================
Object.assign(ModuleGPS, {
    TF_MIN_ZOOM: 7,           // on charge dès la vue « région » ; les événements mineurs n'apparaissent qu'en zoomant (voir tfVisible)
    TF_ON_ROUTE_M: 120,       // un événement est « sur l'itinéraire » s'il est à moins de 120 m du tracé
    TF_KINDS: {
        closure:  { label: 'Route coupée',         say: 'Route coupée',         color: '#ff453a', icon: '<circle cx="12" cy="12" r="9"/><line x1="7" y1="12" x2="17" y2="12"/>' },
        accident: { label: 'Accident',             say: 'Accident',             color: '#ff453a', icon: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>' },
        alternate:{ label: 'Circulation alternée', say: 'Circulation alternée', color: '#ff9f0a', icon: '<path d="M7 4v16M7 4 4 7M7 4l3 3M17 20V4M17 20l-3-3M17 20l3-3"/>' },
        lanes:    { label: 'Voie réduite',         say: 'Voie réduite',         color: '#ff9f0a', icon: '<path d="M4 20 9 4M20 20 15 4M12 6v3M12 12v3"/>' },
        works:    { label: 'Travaux',              say: 'Travaux',              color: '#ff9f0a', icon: '<path d="M4 21h16M6 21l2.5-14h7L18 21M8 12h8M7.2 16.5h9.6"/>' },
        obstacle: { label: 'Obstacle',             say: 'Obstacle sur la route', color: '#ffd60a', icon: '<circle cx="12" cy="12" r="9"/><line x1="12" y1="8" x2="12" y2="12.5"/><line x1="12" y1="16" x2="12.01" y2="16"/>' },
        jam:      { label: 'Bouchon',              say: 'Bouchon',              color: '#ff453a', icon: '<g stroke-width="1.7"><path d="M8.5 7.5V5.5L9.5 3h5l1 2.5v2z"/><path d="M4 21v-5l2-4h12l2 4v5z"/><path d="M7.5 12l1.2-3h6.6l1.2 3"/><path d="M7 17h2.5M14.5 17h2.5"/></g>' },
        slow:     { label: 'Ralentissements',      say: 'Ralentissements',      color: '#ff9f0a', icon: '<g stroke-width="1.7"><path d="M8.5 7.5V5.5L9.5 3h5l1 2.5v2z"/><path d="M4 21v-5l2-4h12l2 4v5z"/><path d="M7.5 12l1.2-3h6.6l1.2 3"/><path d="M7 17h2.5M14.5 17h2.5"/><path d="M2 8h-1M22 8h1M2.5 4.5l-1.2-.6M21.5 4.5l1.2-.6" stroke-dasharray="0.1 2.4"/></g>' },
        hazard:   { label: 'Danger',               say: 'Danger',               color: '#bf5af2', icon: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>' }
    },
    TF_ICON_JAM: '<g stroke-width="1.7"><path d="M8.5 7.5V5.5L9.5 3h5l1 2.5v2z"/><path d="M4 21v-5l2-4h12l2 4v5z"/><path d="M7.5 12l1.2-3h6.6l1.2 3"/><path d="M7 17h2.5M14.5 17h2.5"/></g>',
    tfSvg(ic) { return `<svg viewBox="0 0 24 24">${ic}</svg>`; },

    trafficInit() {
        const s = this.state; s.tf = { events: [], at: null, markers: new Map(), key: '', route: null, onRoute: [], busy: false };
        s.trafficAlerts = [];
        let tries = 0;
        const wait = setInterval(() => {
            if (s.map) {
                clearInterval(wait);
                let deb; s.map.on('moveend', () => { clearTimeout(deb); deb = setTimeout(() => this.trafficFetch(), 300); });
                s.map.on('zoomend', () => { try { this.tfRender(); } catch (e) {} });
                let di; s.map.on('idle', () => { clearTimeout(di); di = setTimeout(() => { try { this.tfLinesPush(); } catch (e) {} }, 300); });
                s.map.on('style.load', () => setTimeout(() => { try { this.tfLinesPush(); } catch (e) {} }, 500));
                this.trafficFetch();
            } else if (++tries > 120) clearInterval(wait);
        }, 500);
        setInterval(() => { if (!document.hidden) this.trafficFetch(true); }, 180000);
        // l'itinéraire change (calcul, recalcul, effacement) : on recalcule ce qui est « sur la route »
        setInterval(() => {
            try {
                const g = s.routeGeo && s.routeGeo.coordinates, key = g ? g.length + ':' + g[0] + ':' + g[g.length - 1] : '';
                if (key !== s.tf.route) { s.tf.route = key; this.trafficFetch(true); }
                this.tfLinesPush();
                if (s.isTracking && s.tf.events.length && Date.now() - (s.tf._mt || 0) > 4000) { this.tfMatch(); this.tfRender(); }
                else if (!s.isTracking && s.tf.bub) { s.tf.bub.marker.remove(); s.tf.bub = null; }
            } catch (e) {}
        }, 3000);
    },

    // Zone à interroger : l'itinéraire (avec marge) s'il existe, sinon la carte visible
    tfBbox() {
        const s = this.state, g = s.routeGeo && s.routeGeo.coordinates, m = s.map;
        let view = null, route = null;
        if (m && m.getZoom() >= this.TF_MIN_ZOOM) { const b = m.getBounds(), pw = (b.getEast() - b.getWest()) * 0.35, ph = (b.getNorth() - b.getSouth()) * 0.35; view = [b.getWest() - pw, b.getSouth() - ph, b.getEast() + pw, b.getNorth() + ph]; }
        if (g && g.length > 1) {
            let w = 180, S = 90, e = -180, n = -90;
            for (const c of g) { if (c[0] < w) w = c[0]; if (c[0] > e) e = c[0]; if (c[1] < S) S = c[1]; if (c[1] > n) n = c[1]; }
            route = [w - 0.03, S - 0.03, e + 0.03, n + 0.03];
            if (route[2] - route[0] > 7.5 || route[3] - route[1] > 7.5) route = null;
        }
        const ok = (b) => b && b[2] - b[0] <= 7.5 && b[3] - b[1] <= 7.5;
        if (route && view) { const u = [Math.min(route[0], view[0]), Math.min(route[1], view[1]), Math.max(route[2], view[2]), Math.max(route[3], view[3])]; if (ok(u)) return { fetch: u, need: u }; }
        if (route) return { fetch: route, need: route };
        if (ok(view)) return { fetch: view, need: m ? (() => { const b = m.getBounds(); return [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]; })() : view };
        return null;
    },
    // Charge (ou rafraîchit) les événements ; pas de nouvel appel tant que la vue reste dans la zone déjà chargée (la zone chargée déborde de 35 % de chaque côté)
    async trafficFetch(force) {
        const s = this.state; if (!s.tf || s.tf.busy) return;
        const bb = this.tfBbox(); if (!bb) { this.tfMatch(); this.tfRender(); return; }
        const cv = s.tf.cover, inside = cv && bb.need[0] >= cv[0] && bb.need[1] >= cv[1] && bb.need[2] <= cv[2] && bb.need[3] <= cv[3];
        if (!force && inside && Date.now() - (s.tf.coverT || 0) < 120000) return;
        s.tf.busy = true;
        try {
            const q = bb.fetch.map(v => v.toFixed(3)).join(',');
            const r = await fetchT(`${this.SB_URL}/functions/v1/trafic?bbox=${q}`, { headers: { apikey: this.SB_KEY, Authorization: 'Bearer ' + this.SB_KEY } }, 12000);
            if (!r.ok) throw new Error('HTTP ' + r.status);
            const d = await r.json();
            s.tf.events = Array.isArray(d.events) ? d.events : []; s.tf.at = d.at || null; s.tf.cover = bb.fetch; s.tf.coverT = Date.now();
        } catch (e) { /* hors ligne ou source indisponible : on garde l'affichage actuel */ }
        finally { s.tf.busy = false; }
        this.tfMatch(); this.tfRender();
    },

    // Rapproche chaque événement de l'itinéraire : distance au tracé, position le long du tracé (m), tronçon à surligner
    tfMatch() {
        const s = this.state, tf = s.tf; tf._mt = Date.now();
        const g = s.routeGeo && s.routeGeo.coordinates, ok = !!(g && g.length > 1);
        const cum = ok ? this.routeCumOf(g) : null;
        const near = (pt) => {   // projection du point sur le tracé : { d, i, pr, at }
            let best = { d: Infinity }; const dLat = 0.004;
            for (let i = 0; i < g.length - 1; i++) {
                const a = g[i], b = g[i + 1];
                if (pt[1] < Math.min(a[1], b[1]) - dLat || pt[1] > Math.max(a[1], b[1]) + dLat) continue;
                const pr = this.projectPointOnSegment(pt, a, b), d = this.calculateDistance(pt, pr);
                if (d < best.d) best = { d, i, pr, at: cum[i] + this.calculateDistance(a, pr) };
            }
            return best;
        };
        let me = null;
        if (ok && s.isTracking && s.lastKnownCoords) { const p = near(s.lastKnownCoords); if (p.d < 400) me = p.at; }
        tf.me = me;
        tf.items = [];
        const push = (it) => { it.ahead = me != null && it.at != null ? it.at - me : null; tf.items.push(it); };
        (tf.events || []).forEach(ev => {
            const k = this.TF_KINDS[ev.k] || this.TF_KINDS.hazard, p0 = [ev.lng, ev.lat], p1 = ev.to ? [ev.to[1], ev.to[0]] : null;
            const it = { src: 'bf', id: 'bf' + ev.id, ev, k, pos: p0, color: k.color, icon: k.icon, label: ev.txt || k.label, sub: ev.loc || '', onRoute: false, at: null, line: null };
            if (ok && ev.geoms) {   // tronçons réels (Nantes / Rennes) : « sur l'itinéraire » seulement s'ils longent le tracé, dans le même sens (Rennes) ; un axe qui croise le trajet ne compte pas
                let lo = Infinity, hi = -1, loPt = null;
                const bearing = (a, b) => Math.atan2((b[0] - a[0]) * Math.cos(a[1] * Math.PI / 180), b[1] - a[1]);
                const aligned = (gm, k, ri) => { let d = Math.abs(bearing(gm[k], gm[k + 1]) - bearing(g[ri], g[ri + 1])) % (2 * Math.PI); if (d > Math.PI) d = 2 * Math.PI - d; return ev.src === 'nm' ? (d < 0.9 || d > Math.PI - 0.9) : d < 0.9; };   // ±50° (Nantes : les deux sens, géométrie sans sens fiable)
                ev.geoms.forEach(gm => {
                    if (!gm.some(pt => near(pt).d <= this.TF_ON_ROUTE_M)) return;       // loin du tracé : rien à calculer
                    for (let k = 0; k < gm.length - 1; k++) {
                        const n = Math.max(1, Math.ceil(this.calculateDistance(gm[k], gm[k + 1]) / 20));
                        for (let q = 0; q <= n; q++) {
                            const f = q / n, pt = [gm[k][0] + (gm[k + 1][0] - gm[k][0]) * f, gm[k][1] + (gm[k + 1][1] - gm[k][1]) * f], r = near(pt);
                            if (r.d <= 35 && aligned(gm, k, Math.min(r.i, g.length - 2))) { if (r.at < lo) { lo = r.at; loPt = pt; } if (r.at > hi) hi = r.at; }
                        }
                    }
                });
                if (loPt) { it.onRoute = true; it.at = lo; it.pos = loPt; it.ext = [Math.max(0, lo - 50), hi + 50]; }
            } else if (ok) {
                const a = near(p0), b = p1 ? near(p1) : null;
                const best = b && b.d < a.d ? b : a;
                if (best.d <= this.TF_ON_ROUTE_M) {
                    it.onRoute = true; it.at = Math.min(a.d <= this.TF_ON_ROUTE_M ? a.at : Infinity, b && b.d <= this.TF_ON_ROUTE_M ? b.at : Infinity);
                    if (a.d <= this.TF_ON_ROUTE_M && b && b.d <= this.TF_ON_ROUTE_M && Math.abs(a.at - b.at) > 30) {
                        const lo = a.at < b.at ? a : b, hi = a.at < b.at ? b : a;
                        it.line = [lo.pr, ...g.slice(lo.i + 1, hi.i + 1), hi.pr];
                    } else it.line = this.rpSlice(g, best.pr, (ev.k === 'jam' || ev.k === 'slow') ? Math.min(8000, ev.len || 600) : 300);
                    it.pos = best === b ? p1 : p0;
                    if (ev.k === 'jam' || ev.k === 'slow') it.ext = [it.at, it.at + (a.d <= this.TF_ON_ROUTE_M && b && b.d <= this.TF_ON_ROUTE_M ? Math.max(200, Math.abs(a.at - b.at)) : Math.min(8000, ev.len || 600))];
                }
            }
            if (!it.line && p1 && this.calculateDistance(p0, p1) <= 250) it.line = [p0, p1];   // trait droit seulement si très court ; sinon la géométrie de la route est cherchée à l'affichage (tfRoadLines)
            if (it.line && it.line.length > 1 && it.src === 'bf') it.pos = this.tfMid(it.line);
            push(it);
        });
        // Bouchons et dangers signalés par les motards, sur l'itinéraire
        const rep = [];
        if (ok) s.reports.forEach(v => {
            const r = v.data; if (!r || r.kind !== 'danger') return;
            const pt = [r.lng, r.lat], a = near(pt); if (a.d > 60) return;
            const t = this.RP_TYPES[r.subtype] || this.RP_TYPES.other;
            rep.push({ src: 'rp', id: 'rp' + r.id, rid: r.id, r, k: t, pos: pt, color: t.color, icon: t.icon, label: r.subtype === 'traffic' ? 'Bouchon' : t.label,
                sub: `Signalé par ${r.confirms} motard${r.confirms > 1 ? 's' : ''} · ${this.rpAge(r.created_at)}`, onRoute: true, at: a.at, line: null });
        });
        rep.forEach(push);
        tf.onRoute = tf.items.filter(i => i.onRoute && (i.ahead == null || i.ahead > -50 || (i.ext && me != null && i.ext[1] > me))).sort((a, b) => (a.at || 0) - (b.at || 0));
        // Alertes voix / pastille en navigation (voir updateRoadInfo) : uniquement Bison Futé ici, les signalements motards ont déjà les leurs
        s.trafficAlerts = tf.onRoute.filter(i => i.src === 'bf' && i.ev.sev >= 2 && !(i.ext && me != null && me >= i.ext[0] - 30 && me <= i.ext[1])).map(i => ({ id: i.id, pos: i.pos, label: i.label, say: i.k.say }));
        this.tfPlanner();
        try { this.tfBubble(ok ? g : null, cum, me); } catch (e) {}
        try { if (typeof this.tfDetourUpdate === 'function') this.tfDetourUpdate(g, cum, me, ok); } catch (e) { console.warn('[contournement] erreur', e); }
    },

    // Bulle « +N min » sur le bouchon qui est devant (navigation) ; dans le bouchon : temps restant
    tfPointAt(g, cum, d) {
        let i = 0; while (i < g.length - 2 && cum[i + 1] < d) i++;
        const seg = cum[i + 1] - cum[i], f = seg > 0 ? Math.min(1, Math.max(0, (d - cum[i]) / seg)) : 0;
        return [g[i][0] + (g[i + 1][0] - g[i][0]) * f, g[i][1] + (g[i + 1][1] - g[i][1]) * f];
    },
    tfBubble(g, cum, me) {
        const s = this.state, tf = s.tf, m = s.map; if (!m) return;
        const kill = () => { if (tf.bub) { tf.bub.marker.remove(); tf.bub = null; } };
        if (!g || !s.isTracking || me == null) return kill();
        let best = null;
        tf.onRoute.forEach(i => { if (!i.ext || i.ext[1] <= me || i.ext[0] - me > 10000) return; if (!best || i.ext[0] < best.ext[0]) best = i; });
        if (!best) return kill();
        const ev = best.ev, vm = /vitesse(?: moyenne)? (\d+) km\/h/.exec(ev.loc || ''), v = Math.max(3, vm ? Number(vm[1]) : (ev.k === 'jam' ? 10 : 25));
        const vf = ev.src === 'nm' || ev.src === 'rm' ? 50 : 80, a0 = best.ext[0], a1 = Math.max(best.ext[1], a0 + 200), L = a1 - a0;
        const inJam = me >= a0 - 30;
        let big, small, d;
        if (inJam) { big = '~' + Math.max(1, Math.round((a1 - me) / 1000 / v * 60)) + ' MIN'; small = 'Dans le bouchon · ' + this.tfDist(Math.max(50, a1 - me)); d = Math.min(a1, me + 250); }
        else {
            const extra = L / 1000 / v * 60 - L / 1000 / vf * 60; if (extra < 0.5) return kill();
            big = '+' + Math.max(1, Math.round(extra)) + ' MIN'; small = this.tfDist(L) + ' · ' + Math.round(v) + ' km/h'; d = a0;
        }
        const col = best.color, pos = this.tfPointAt(g, cum, d), key = big + small + col;
        if (!tf.bub) {
            const el = document.createElement('div'); el.className = 'tf-bub'; el.innerHTML = '<div class="tf-bb"><b></b><span></span></div><i></i>';
            tf.bub = { el, marker: new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat(pos).addTo(m), key: '' };
        }
        tf.bub.marker.setLngLat(pos);
        if (tf.bub.key !== key) { tf.bub.key = key; const el = tf.bub.el; el.style.setProperty('--c', col); el.querySelector('b').textContent = big; el.querySelector('span').textContent = small; }
    },

    // Toujours affiché : tout ce que la fonction renvoie pour la zone (dès le zoom des signalements), plus ce qui est sur l'itinéraire
    // Milieu d'une polyligne (en distance)
    tfMid(line) {
        let tot = 0; for (let i = 0; i < line.length - 1; i++) tot += this.calculateDistance(line[i], line[i + 1]);
        let left = tot / 2;
        for (let i = 0; i < line.length - 1; i++) { const d = this.calculateDistance(line[i], line[i + 1]); if (d >= left) { const f = left / (d || 1); return [line[i][0] + (line[i + 1][0] - line[i][0]) * f, line[i][1] + (line[i + 1][1] - line[i][1]) * f]; } left -= d; }
        return line[0];
    },
    tfVisible() {
        const tf = this.state.tf; if (!tf || !tf.items) return [];
        const zoom = this.state.map ? this.state.map.getZoom() : 0;
        const all = tf.items.filter(i => i.src === 'bf' && (i.onRoute ? (i.ahead == null || i.ahead > -50) : zoom >= this.TF_MIN_ZOOM && i.ev.sev >= (zoom >= 10 ? 1 : (zoom >= 8.5 ? 2 : 3))));
        // un seul pictogramme par type et par secteur (~150 m) : les doublons (deux sens, annonces répétées) ne s'empilent plus
        const cell = zoom >= 14 ? 0.0004 : 0.0015, seen = new Map();
        all.forEach(i => { const k = i.ev.k + ':' + Math.round(i.pos[0] / cell) + ':' + Math.round(i.pos[1] / cell), o = seen.get(k); if (!o || (i.onRoute && !o.onRoute) || i.ev.sev > o.ev.sev) seen.set(k, i); });
        return [...seen.values()];
    },

    // Ligne « Trafic » du panneau Itinéraire : résumé des événements sur le trajet créé ; un appui ouvre la liste
    tfPlanner() {
        const s = this.state, tf = s.tf, anchor = document.getElementById('route-info-display'); if (!anchor || !tf) return;
        let row = document.getElementById('route-traffic');
        const hasRoute = !!(s.routeGeo && s.routeGeo.coordinates && s.routeGeo.coordinates.length > 1);
        if (!hasRoute) { if (row) row.style.display = 'none'; return; }
        if (!row) {
            row = document.createElement('button'); row.type = 'button'; row.id = 'route-traffic'; row.className = 'tf-plan';
            row.innerHTML = '<i></i><div class="tf-tx"><b></b><span></span></div><em>›</em>';
            row.addEventListener('click', () => this.trafficOpenSheet());
            anchor.parentNode.insertBefore(row, anchor.nextSibling);
        }
        const list = (tf.onRoute || []), n = list.length, worst = list.reduce((m, i) => Math.max(m, i.src === 'rp' ? 2 : i.ev.sev), 0);
        const c = !n ? '#30d158' : (worst >= 3 ? '#ff453a' : '#ff9f0a');
        row.style.setProperty('--c', c); row.style.display = 'flex';
        row.querySelector('i').innerHTML = this.tfSvg(n ? this.TF_KINDS.accident.icon : '<path d="M20 6 9 17l-5-5"/>');
        row.querySelector('b').textContent = n ? `${n} événement${n > 1 ? 's' : ''} sur ton trajet` : 'Trafic : rien à signaler';
        row.querySelector('span').textContent = n ? list.slice(0, 3).map(i => i.label.split(' · ')[0]).join(' · ') : 'Bison Futé · bouchons signalés';
    },

    tfRender() {
        const s = this.state, tf = s.tf; if (!s.map || !tf) return;
        const list = this.tfVisible(), ids = new Set(list.map(i => i.id));
        tf.markers.forEach((m, id) => { if (!ids.has(id)) { m.marker.remove(); tf.markers.delete(id); } });
        list.forEach(it => {
            const sp = this.tfSnap(it), ex = tf.markers.get(it.id); if (ex) { ex.item = it; ex.marker.setLngLat(sp); return; }
            const el = document.createElement('div'); el.className = 'rp-mk danger tf-mk'; el.style.setProperty('--c', it.color); el.innerHTML = this.tfSvg(it.icon);
            el.addEventListener('click', (ev) => { ev.stopPropagation(); this.tfPopup(it.id); });
            const marker = new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat(sp).addTo(s.map);
            tf.markers.set(it.id, { marker, item: it });
        });
        const small = s.map.getZoom() < 11;
        tf.markers.forEach(m => m.marker.getElement().classList.toggle('sm', small));
        this.tfLinesPush();
    },

    tfLinesEnsure() {
        const m = this.state.map; if (!m || !m.getStyle || !m.getStyle()) return false;
        try {
            if (!m.getSource('tf-line')) m.addSource('tf-line', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
            const before = undefined;   // au-dessus du tracé : le tronçon touché apparaît en couleur sur l'itinéraire
            if (!m.getLayer('tf-line-casing')) m.addLayer({ id: 'tf-line-casing', type: 'line', source: 'tf-line', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#000', 'line-opacity': 0.4, 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 9, 14, 17, 18, 26] } }, before);
            if (!m.getLayer('tf-line')) m.addLayer({ id: 'tf-line', type: 'line', source: 'tf-line', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'c'], 'line-opacity': 0.95, 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 5.5, 14, 11, 18, 18] } }, before);
            return true;
        } catch (e) { return false; }
    },
    // Les positions des sources (PR Bison Futé, centre des tronçons des métropoles) tombent souvent à côté de la route : on recolle sur la route dessinée sur la carte
    tfSnap(it) {
        const s = this.state, m = s.map, tf = s.tf; if (!m || it.onRoute) return it.pos;
        tf.snap = tf.snap || new Map(); const z = m.getZoom(), c = tf.snap.get(it.id);
        if (c && (c.z >= 14 || z < c.z + 0.9) && (c.p || z < 13)) return c.p || it.pos;
        let best = null;
        try {
            if (z >= 11) {
                const px = m.project(it.pos), ids = this.rpRoadLayerIds();
                if (ids.length && px.x > -50 && px.y > -50 && px.x < m.getContainer().clientWidth + 50 && px.y < m.getContainer().clientHeight + 50) {
                    let feats = m.queryRenderedFeatures([[px.x - 24, px.y - 24], [px.x + 24, px.y + 24]], { layers: ids }), bd = Infinity;
                    feats.forEach(f => {
                        const cls = f.properties && f.properties.class; if (cls && this.RP_ROAD_CLASS.indexOf(cls) < 0) return;
                        const lines = f.geometry.type === 'MultiLineString' ? f.geometry.coordinates : (f.geometry.type === 'LineString' ? [f.geometry.coordinates] : []);
                        lines.forEach(l => { for (let i = 0; i < l.length - 1; i++) { const q = this.projectPointOnSegment(it.pos, l[i], l[i + 1]), d = this.calculateDistance(it.pos, q); if (d < bd) { bd = d; best = q; } } });
                    });
                    if (bd > 90) best = null;
                }
            }
        } catch (e) { best = null; }
        if (best || z >= 11) tf.snap.set(it.id, { p: best, z });
        return best || it.pos;
    },
    // Tronçons hors itinéraire : on suit la route dessinée sur la carte (jamais un trait droit) ; recalculé en zoomant car les tuiles simplifient les routes de loin
    tfRoadLines() {
        const s = this.state, tf = s.tf, m = s.map; if (!m || m.getZoom() < 11) return;
        tf.geo = tf.geo || new Map(); const z = m.getZoom();
        this.tfVisible().forEach(i => {
            const pt = i.ev.k === 'jam' || i.ev.k === 'slow';   // mesure sur un point : on trace ~600 m de route autour
            if (i.onRoute || (!i.ev.to && !pt) || i.line) return;
            const c = tf.geo.get(i.id);
            if (c && (c.z >= 14 || z < c.z + 0.9)) { if (c.g) i.line = c.g; return; }
            const p1 = i.ev.to ? [i.ev.to[1], i.ev.to[0]] : [i.ev.lng, i.ev.lat];
            let d = i.ev.to ? this.calculateDistance(i.pos, p1) : (i.ev.len || 600);
            if (i.ev.geoms) { d = 0; i.ev.geoms.forEach(gm => { for (let k = 0; k < gm.length - 1; k++) d += this.calculateDistance(gm[k], gm[k + 1]); }); }
            const sp = i.ev.geoms ? this.tfSnap(i) : null, mid = sp ? { lng: sp[0], lat: sp[1] } : { lng: (i.ev.lng + p1[0]) / 2, lat: (i.ev.lat + p1[1]) / 2 };
            let g = null; try { g = this.rpRoadGeometry(mid, Math.min(8000, Math.max(150, d))); } catch (e) {}
            if (g) { tf.geo.set(i.id, { g, z }); i.line = g; } else if (!c) tf.geo.set(i.id, { g: null, z: z - 1 });
        });
    },
    tfLinesPush() {
        const m = this.state.map; if (!m || !this.tfLinesEnsure()) return;
        this.tfRoadLines();
        const feats = this.tfVisible().filter(i => i.line).map(i => ({ type: 'Feature', properties: { c: i.color }, geometry: { type: 'LineString', coordinates: i.line } }));
        this.tfVisible().forEach(i => { if (i.ev.geoms && !i.line) i.ev.geoms.forEach(gm => feats.push({ type: 'Feature', properties: { c: i.color }, geometry: { type: 'LineString', coordinates: gm } })); });
        // bouchons signalés par les motards : leur zone (calculée par le module signalements) est tracée ici, au-dessus de l'itinéraire
        const st = this.state; (st.rpDangers || []).forEach(r => { const g = r.subtype === 'traffic' && st.rpGeom && st.rpGeom.get(r.id); if (g) feats.push({ type: 'Feature', properties: { c: this.RP_TYPES.traffic.color }, geometry: { type: 'LineString', coordinates: g } }); });
        const src = m.getSource('tf-line'); if (src) src.setData({ type: 'FeatureCollection', features: feats });
    },

    tfDist(m) { return m >= 1000 ? (m / 1000).toFixed(m >= 10000 ? 0 : 1).replace('.', ',') + ' km' : Math.max(10, Math.round(m / 10) * 10) + ' m'; },
    tfWhen(ev) {
        const f = (iso) => new Date(iso).toLocaleString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
        const a = ev.from && Date.parse(ev.from) > Date.now() ? 'À partir du ' + f(ev.from) : '', u = ev.until ? 'jusqu\'au ' + f(ev.until) : '';
        return a ? a + (u ? ' · ' + u : '') : (u ? u.charAt(0).toUpperCase() + u.slice(1) : 'En cours');
    },

    tfPopup(id) {
        const s = this.state, it = s.tf.items.find(x => x.id === id); if (!it) return; const ev = it.ev;
        if (s.poiPopup) { s.poiPopup.remove(); s.poiPopup = null; }
        const box = document.createElement('div');
        const add = (cls, txt) => { const d = document.createElement('div'); d.className = cls; d.textContent = txt; box.appendChild(d); return d; };
        const head = document.createElement('div'); head.className = 'rp-ph'; head.style.setProperty('--c', it.color);
        const ic = document.createElement('i'); ic.className = 'rp-ic'; ic.innerHTML = this.tfSvg(it.icon); head.appendChild(ic);
        const hw = document.createElement('div'); hw.className = 'rp-pt'; head.appendChild(hw); box.appendChild(head);
        const hadd = (cls, txt) => { const d = document.createElement('div'); d.className = cls; d.textContent = txt; hw.appendChild(d); };
        hadd('pp-name', it.k.label + (ev.road ? ' · ' + ev.road : '')); hadd('pp-type', it.onRoute ? 'Sur ton itinéraire' : 'Événement routier');
        if (ev.loc) add('pp-line', ev.loc);
        add('pp-line', this.tfWhen(ev));
        if (it.ahead != null && it.ahead > 0) add('pp-line', 'Dans ' + this.tfDist(it.ahead));
        add('rp-age', ev.src === 'nm' ? 'Source : Nantes Métropole' : ev.src === 'rm' ? 'Source : Rennes Métropole' : (ev.k === 'jam' || ev.k === 'slow') && /^q/.test(ev.id) ? 'Source : Bison Futé (mesures)' : 'Source : Bison Futé');
        s.poiPopup = new maplibregl.Popup({ className: 'poi-pop', offset: 22, closeButton: true, maxWidth: '240px' }).setLngLat(it.pos).setDOMContent(box).addTo(s.map);
    },

    // ----- Feuille « Trafic » : Sur ton itinéraire / Autour -----
    trafficOpenSheet() {
        const s = this.state, tf = s.tf; if (!tf) return;
        const old = document.getElementById('tf-overlay'); if (old) old.remove();
        this.tfMatch();
        const ov = document.createElement('div'); ov.id = 'tf-overlay'; ov.className = 'rp-overlay';
        const hasRoute = !!(s.routeGeo && s.routeGeo.coordinates && s.routeGeo.coordinates.length > 1);
        let tab = hasRoute ? 'route' : 'around';
        const close = () => ov.remove();
        const cur = () => {
            if (tab === 'route') return tf.onRoute;
            const c = s.lastKnownCoords || (s.map ? [s.map.getCenter().lng, s.map.getCenter().lat] : null);
            const list = tf.items.filter(i => i.src === 'bf').map(i => ({ i, d: c ? this.calculateDistance(c, i.pos) : null })).filter(x => x.d == null || x.d < 40000).sort((a, b) => (a.d || 0) - (b.d || 0)).slice(0, 40);
            return list.map(x => Object.assign({}, x.i, { _d: x.d }));
        };
        const draw = () => {
            const items = cur(), nR = tf.onRoute.length, nA = tf.items.filter(i => i.src === 'bf').length;
            const rows = items.length ? items.map(i => {
                const right = tab === 'route' ? (i.ahead != null ? 'dans ' + this.tfDist(Math.max(0, i.ahead)) : (i.at != null ? 'km ' + Math.round(i.at / 1000) : '')) : (i._d != null ? this.tfDist(i._d) : '');
                return `<button type="button" class="tf-row"><i style="--c:${i.color}">${this.tfSvg(i.icon)}</i><div class="tf-tx"><b data-t></b><span data-s></span></div><em>${right}</em></button>`;
            }).join('') : `<div class="tf-empty">${tab === 'route' ? 'Rien à signaler sur ton itinéraire.' : 'Aucun événement routier à proximité.'}</div>`;
            ov.innerHTML = `<div class="rp-sheet"><div class="rp-top">${hasRoute ? `<button type="button" class="rp-tab${tab === 'route' ? ' on' : ''}" data-t="route">Sur ton itinéraire · ${nR}</button>` : ''}<button type="button" class="rp-tab${tab === 'around' ? ' on' : ''}" data-t="around">Autour · ${nA}</button><button type="button" class="rp-x" aria-label="Fermer">✕</button></div>
                <div class="rp-where">Bison Futé${tf.at ? ' · mis à jour ' + this.rpAge(tf.at) : ''} · bouchons signalés par les motards</div>
                <div class="tf-list">${rows}</div>
                </div>`;
            ov.querySelectorAll('.tf-row').forEach((r, n) => {   // textes externes injectés en textContent
                const i = items[n];
                r.querySelector('[data-t]').textContent = i.label; r.querySelector('[data-s]').textContent = i.src === 'rp' ? i.sub : [i.ev.loc, this.tfWhen(i.ev)].filter(Boolean).join(' · ');
                r.addEventListener('click', () => { close(); if (!s.map) return; s.map.flyTo({ center: i.pos, zoom: Math.max(s.map.getZoom(), 13), duration: 700 }); setTimeout(() => { if (i.src === 'bf') { this.tfRender(); this.tfPopup(i.id); } else this.rpPopup(i.rid); }, 800); });
            });
            ov.querySelectorAll('.rp-tab').forEach(b => b.addEventListener('click', () => { tab = b.dataset.t; draw(); }));
            ov.querySelector('.rp-x').addEventListener('click', close);
        };
        ov.addEventListener('click', (e) => { if (e.target === ov) close(); });
        document.body.appendChild(ov); draw();
        this.trafficFetch(true);   // rafraîchit en arrière-plan ; la liste se met à jour à la réouverture
    }
});
