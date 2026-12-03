/* Suivi en direct : un proche suit la balade depuis un lien (page web ridenct.fr/suivi/).
   - Au départ (après le choix de la moto), un popup propose de partager la balade.
   - La position est publiée en MQTT (broker du groupe), chiffrée AES-GCM : la clé n'existe que dans le lien (#id.clé),
     elle n'est jamais envoyée au serveur.
   - Le partage s'arrête quand la balade s'arrête (ModuleDashboard.stopRide).
   Les numéros des proches restent dans le localStorage du téléphone. */
const ModuleSuivi = {
    LS: 'ridenct_suivi_v1',
    LS_ACTIVE: 'ridenct_suivi_active',
    PAGE: 'https://ridenct.fr/suivi/',
    TOPIC: 'ridenct/fr-moto/v4/suivi/',
    EVERY_MS: 5000,
    TRAIL_EVERY_MS: 30000,
    MAX_MS: 12 * 3600 * 1000,
    cur: null,           // session active : {id, key, cryptoKey, client, timers, trail, lastSent}
    brokersOverride: null,

    /* ---------- stockage ---------- */
    data() {
        if (this._d) return this._d;
        let d = null;
        try { d = JSON.parse(localStorage.getItem(this.LS)); } catch (e) { }
        if (!d || typeof d !== 'object') d = {};
        d.contacts = Array.isArray(d.contacts) ? d.contacts.filter((c) => c && c.tel) : [];
        d.ask = d.ask !== false;
        d.sel = Array.isArray(d.sel) ? d.sel : null;
        return (this._d = d);
    },
    save() { try { localStorage.setItem(this.LS, JSON.stringify(this.data())); } catch (e) { } },
    contacts() { return this.data().contacts; },
    cleanTel(t) { return String(t || '').replace(/[^\d+]/g, '').replace(/(?!^)\+/g, '').slice(0, 16); },
    add(name, tel) {
        tel = this.cleanTel(tel); name = String(name || '').trim().slice(0, 24);
        if (tel.replace(/\D/g, '').length < 6) return false;
        const d = this.data();
        if (d.contacts.some((c) => c.tel === tel)) return false;
        d.contacts.push({ id: 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), name: name || tel, tel });
        this.save(); return true;
    },
    remove(id) { const d = this.data(); d.contacts = d.contacts.filter((c) => c.id !== id); if (d.sel) d.sel = d.sel.filter((x) => x !== id); this.save(); },
    setAsk(v) { this.data().ask = !!v; this.save(); },

    /* ---------- chiffrement ---------- */
    b64u(buf) { let s = ''; new Uint8Array(buf).forEach((b) => s += String.fromCharCode(b)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); },
    unb64u(s) { s = String(s).replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; const b = atob(s), o = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) o[i] = b.charCodeAt(i); return o; },
    async seal(obj) {
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, this.cur.cryptoKey, new TextEncoder().encode(JSON.stringify(obj))));
        const out = new Uint8Array(12 + ct.length); out.set(iv, 0); out.set(ct, 12);
        return this.b64u(out);
    },

    /* ---------- alerte accident / SOS (système Sécurité de l'appli) ---------- */
    alertInfo() {
        try {
            const S = ModuleSecurity, a = S.alert;
            if (a && !a.test) return { al: (a.kind === 'manual' || a.smsDone) ? 'sos' : 'pre', at: a.t0 };
            if (!a && S.pre && S.pre.kind !== 'test') return { al: 'pre', at: Date.now() };
        } catch (e) { }
        return null;
    },
    /* ---------- état de la balade ---------- */
    riderName() { try { return (ModuleProfile.accountName() || ModuleProfile.state.name || '').toString().slice(0, 24); } catch (e) { return ''; } },
    snapshot() {
        let g; try { g = ModuleGPS.state; } catch (e) { return null; }
        const c = g && g.lastKnownCoords; if (!c || !isFinite(c[0]) || !isFinite(c[1])) return null;
        const al = this.alertInfo();
        const o = { t: 'pos', la: +c[1].toFixed(5), lo: +c[0].toFixed(5), hd: Math.round(g.lastKnownHeading || 0), ts: Date.now(), n: this.riderName() };
        if (al) { o.al = al.al; o.at = al.at; }
        // arrivée prévue : seulement si un itinéraire est suivi
        try {
            const geo = g.currentGeoJSON && g.currentGeoJSON.coordinates;
            if (g.isTracking && geo && geo.length >= 2 && g.routeCum) {
                const bar = document.getElementById('nav-trip-bar');
                if (!bar || !bar.classList.contains('no-route')) {
                    const r = Math.min(g.passedRouteIndex || 0, geo.length - 2), total = g.routeCum[geo.length - 1];
                    const rest = Math.max(0, total - g.routeCum[r + 1] + ModuleGPS.calculateDistance(c, geo[r + 1]));
                    const v = g.routeDistM > 0 && g.routeDurSec > 0 ? g.routeDistM / g.routeDurSec : 50 / 3.6;
                    o.eta = Date.now() + Math.round(rest / v) * 1000;
                    const inp = document.getElementById('input-wp-dest');
                    let dn = inp ? String(inp.value || '') : '';
                    dn = dn.replace(/^[^\p{L}\p{N}]+/u, '').trim();
                    if (dn) o.dn = dn.slice(0, 70);
                }
            }
        } catch (e) { }
        return o;
    },

    /* ---------- MQTT ---------- */
    brokers() { try { return this.brokersOverride || ModuleCommunity.config.brokers; } catch (e) { return [{ url: 'wss://broker.emqx.io:8084/mqtt' }]; } },
    connect(cb) {
        const cl = new MiniMQTT(this.brokers(), 'rn-suivi-' + Math.random().toString(36).slice(2, 10), {
            connect: () => cb && cb(),
            status: () => { }
        });
        cl.start(); return cl;
    },

    /* ---------- démarrer / arrêter le partage ---------- */
    async begin(tels) {
        if (this.cur) await this.end(true);
        const id = this.b64u(crypto.getRandomValues(new Uint8Array(9))), raw = crypto.getRandomValues(new Uint8Array(16));
        const cryptoKey = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt']);
        const s = { id, key: this.b64u(raw), cryptoKey, trail: [], lastSent: 0, lastTrail: 0, t0: Date.now(), tels: tels || [] };
        s.link = this.PAGE + '#' + id + '.' + s.key;
        this.cur = s;
        try { localStorage.setItem(this.LS_ACTIVE, JSON.stringify({ id, t0: s.t0 })); } catch (e) { }
        s.client = this.connect(() => this.tick(true));
        s.timer = setInterval(() => this.tick(false), this.EVERY_MS);
        s.alKey = '';
        s.watch = setInterval(() => { const a = this.alertInfo(), k = a ? a.al : ''; if (k !== s.alKey) { s.alKey = k; this.tick(true); } }, 1000);
        s.stop = setTimeout(() => this.end(), this.MAX_MS);
        this.paintPill();
        return s;
    },
    async tick(force) {
        const s = this.cur; if (!s || !s.client || !s.client.connected) return;
        const p = this.snapshot(); if (!p) return; p.t0 = s.t0;
        const moved = !s.last || Math.abs(p.la - s.last.la) > 0.00004 || Math.abs(p.lo - s.last.lo) > 0.00004;
        const alChg = (p.al || '') !== ((s.last && s.last.al) || '');
        if (!force && !moved && !alChg && Date.now() - s.lastSent < 30000) return;
        s.last = p; s.lastSent = Date.now();
        const pt = s.trail[s.trail.length - 1];
        if (!pt || Math.abs(pt[0] - p.la) > 0.0003 || Math.abs(pt[1] - p.lo) > 0.0003) { s.trail.push([p.la, p.lo]); if (s.trail.length > 400) s.trail.splice(1, 1); }
        try { s.client.publish(this.TOPIC + s.id, await this.seal(p), true); } catch (e) { }
        if (force || Date.now() - s.lastTrail > this.TRAIL_EVERY_MS) {
            s.lastTrail = Date.now();
            try { s.client.publish(this.TOPIC + s.id + '/t', await this.seal({ t: 'trk', pts: s.trail, ts: p.ts }), true); } catch (e) { }
        }
    },
    async end(quiet) {
        const s = this.cur; if (!s) return;
        this.cur = null; clearInterval(s.timer); clearInterval(s.watch); clearTimeout(s.stop);
        try { localStorage.removeItem(this.LS_ACTIVE); } catch (e) { }
        this.paintPill();
        this.cur = s; // seal() a besoin de la clé
        try {
            if (s.client && s.client.connected) {
                const last = s.last || {};
                s.client.publish(this.TOPIC + s.id, await this.seal({ t: 'end', la: last.la, lo: last.lo, ts: Date.now(), n: last.n || '' }), true);
            }
        } catch (e) { }
        this.cur = null;
        setTimeout(() => { try { s.client.stop(); } catch (e) { } }, quiet ? 100 : 1500);
    },
    /* après un rechargement de la page : on ne laisse pas un partage « actif » fantôme */
    async clearStale() {
        let a = null; try { a = JSON.parse(localStorage.getItem(this.LS_ACTIVE)); } catch (e) { }
        if (!a || !a.id) return;
        try { localStorage.removeItem(this.LS_ACTIVE); } catch (e) { }
        // la clé n'est pas conservée : on ne peut pas publier « fin » chiffrée ; la page de suivi affiche « signal perdu ».
    },

    /* ---------- Messages ---------- */
    openMessages(link, tels) {
        const body = 'Suis ma balade en direct sur RideNCT 🏍️\n' + link;
        tels = (tels || []).filter(Boolean);
        const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
        const android = /Android/i.test(navigator.userAgent);
        if (!ios && !android) {
            // ordinateur : pas de SMS, on passe par le partage du navigateur ou on copie le lien
            if (navigator.share) { navigator.share({ text: body }).catch(() => { }); return 'share'; }
            try { navigator.clipboard.writeText(link); AppDialog.toast('Lien copié'); } catch (e) { }
            return 'copy';
        }
        // plusieurs destinataires = un seul message de groupe : iOS veut « sms:/open?addresses=a,b&body= », Android « sms:a,b?body= »
        const to = tels.join(',');
        window.location.href = ios ? 'sms:/open?addresses=' + encodeURIComponent(to) + '&body=' + encodeURIComponent(body) : 'sms:' + to + '?body=' + encodeURIComponent(body);
        return 'sms';
    },

    /* ---------- popup au départ ---------- */
    ask() {
        return new Promise((resolve) => {
            const d = this.data();
            if (!d.ask || this.cur || document.getElementById('sv-pop')) return resolve(null);
            const cs = this.contacts(), sel = new Set(d.sel ? d.sel.filter((id) => cs.some((c) => c.id === id)) : cs.map((c) => c.id));
            const ov = document.createElement('div'); ov.id = 'sv-pop'; ov.className = 'ad-overlay show';
            const esc = (t) => String(t).replace(/[&<>"]/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]));
            const rows = cs.map((c) => `<button type="button" class="sv-ct${sel.has(c.id) ? ' on' : ''}" data-id="${c.id}"><span class="sv-av">${esc((c.name[0] || '?').toUpperCase())}</span><span class="sv-tx"><b>${esc(c.name)}</b><small>${esc(c.tel)}</small></span><i class="sv-ck"></i></button>`).join('');
            ov.innerHTML = '<div class="ad-card sv-card" role="dialog" aria-label="Partager ta balade ?"><div class="ad-title">Partager ta balade ?</div>'
                + '<div class="ad-msg">' + (cs.length ? 'Choisis qui reçoit le lien de suivi. Le partage s’arrête quand tu termines la balade.' : 'Un proche te suit en direct depuis un lien. Tu choisiras le contact dans Messages. Le partage s’arrête quand tu termines la balade.') + '</div>'
                + (cs.length ? '<div class="sv-list">' + rows + '</div>' : '')
                + '<div class="ad-actions ad-col"><button type="button" class="ad-btn ad-primary" data-a="yes">Partager et démarrer</button><button type="button" class="ad-btn ad-ghost" data-a="no">Démarrer sans partager</button></div></div>';
            const done = (v) => { ov.remove(); resolve(v); };
            ov.addEventListener('click', (e) => {
                const ct = e.target.closest('.sv-ct');
                if (ct) { const id = ct.dataset.id; sel.has(id) ? sel.delete(id) : sel.add(id); ct.classList.toggle('on', sel.has(id)); return; }
                const b = e.target.closest('[data-a]'); if (!b) return;
                if (b.dataset.a === 'no') return done(null);
                const ids = [...sel]; if (cs.length) { this.data().sel = ids; this.save(); }
                // Messages doit s'ouvrir dans le geste de l'utilisateur : on prépare la session puis on ouvre aussitôt
                done({ tels: cs.filter((c) => sel.has(c.id)).map((c) => c.tel) });
            });
            document.body.appendChild(ov);
        });
    },
    async onStart(cb, moto) {
        let r = null;
        try { r = await this.ask(); } catch (e) { }
        if (!r) return cb(moto);
        let s = null;
        try { s = await this.begin(r.tels); } catch (e) { console.warn('Suivi :', e); }
        cb(moto);                                  // la balade démarre d'abord
        if (s) { try { this.openMessages(s.link, s.tels); } catch (e) { } }
    },

    /* ---------- pastille « suivi actif » ---------- */
    paintPill() {
        let p = document.getElementById('sv-pill');
        if (!this.cur) { if (p) p.remove(); return; }
        if (!p) {
            p = document.createElement('button'); p.type = 'button'; p.id = 'sv-pill';
            p.innerHTML = '<i></i><span>Suivi en direct actif · Renvoyer</span>';
            p.addEventListener('click', () => { if (this.cur) this.openMessages(this.cur.link, this.cur.tels); });
            document.body.appendChild(p);
        }
    },

    /* ---------- Réglages ---------- */
    esc(t) { return String(t).replace(/[&<>"]/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m])); },
    paintSettings() {
        const list = document.getElementById('sv-list'); if (!list) return;
        const cs = this.contacts();
        const html = cs.length ? cs.map((c) => `<div class="sv-row"><span class="sv-av">${this.esc((c.name[0] || '?').toUpperCase())}</span><span class="sv-tx"><b>${this.esc(c.name)}</b><small>${this.esc(c.tel)}</small></span><button type="button" class="sv-x" data-id="${c.id}" aria-label="Supprimer ${this.esc(c.name)}">✕</button></div>`).join('')
            : '<div class="sv-empty">Aucun proche enregistré. Ajoute un numéro pour l’avoir déjà rempli dans Messages.</div>';
        if (list.dataset.h !== html) { list.dataset.h = html; list.innerHTML = html; }
        const sw = document.getElementById('sv-ask'); if (sw) sw.classList.toggle('on', this.data().ask);
        const s = document.getElementById('set-s-suivi');
        if (s) { const t = cs.length ? cs.length + (cs.length > 1 ? ' proches enregistrés' : ' proche enregistré') : 'Aucun proche enregistré'; if (s.textContent !== t) s.textContent = t; }
    },
    async addFlow() {
        const name = await AppDialog.prompt('Nom du proche', '', { placeholder: 'Camille', okText: 'Suivant', maxLength: 24 });
        if (name === null) return;
        const tel = await AppDialog.prompt('Numéro de téléphone', '', { placeholder: '06 12 34 56 78', okText: 'Ajouter', maxLength: 20, message: 'Il ne quitte jamais ton téléphone.' });
        if (tel === null) return;
        if (!this.add(name, tel)) { try { await AppDialog.alert('Numéro invalide ou déjà enregistré.', { title: 'Suivi en direct' }); } catch (e) { } return; }
        this.paintSettings();
    },
    initSettings() {
        const list = document.getElementById('sv-list'); if (!list) return;
        list.addEventListener('click', async (e) => {
            const x = e.target.closest('.sv-x'); if (!x) return;
            const c = this.contacts().find((k) => k.id === x.dataset.id); if (!c) return;
            let ok = true; try { ok = await AppDialog.confirm('Supprimer ' + c.name + ' ?', { title: 'Suivi en direct', okText: 'Supprimer', cancelText: 'Garder', danger: true }); } catch (err) { }
            if (ok) { this.remove(c.id); this.paintSettings(); }
        });
        const add = document.getElementById('sv-add'); if (add) add.addEventListener('click', () => this.addFlow());
        const sw = document.getElementById('sv-ask-row'); if (sw) sw.addEventListener('click', () => { this.setAsk(!this.data().ask); this.paintSettings(); });
        this.paintSettings();
        document.addEventListener('visibilitychange', () => this.paintSettings());
        const home = document.getElementById('set-sub-home'); if (home) new MutationObserver(() => this.paintSettings()).observe(home, { attributes: true, attributeFilter: ['class'] });
        const sub = document.getElementById('set-sub-suivi'); if (sub) new MutationObserver(() => this.paintSettings()).observe(sub, { attributes: true, attributeFilter: ['class'] });
    },

    /* ---------- branchement sur le départ / l'arrêt de la balade ---------- */
    hook() {
        try {
            if (typeof ModuleProfile !== 'undefined' && !ModuleProfile._svHook) {
                const o = ModuleProfile.promptMotoSelection.bind(ModuleProfile);
                ModuleProfile.promptMotoSelection = (cb) => o((moto) => { if (moto === false) return cb(moto); this.onStart(cb, moto); });
                ModuleProfile._svHook = true;
            }
            if (typeof ModuleDashboard !== 'undefined' && !ModuleDashboard._svHook) {
                const o = ModuleDashboard.stopRide.bind(ModuleDashboard);
                ModuleDashboard.stopRide = function () { const r = o.apply(null, arguments); try { ModuleSuivi.end(); } catch (e) { } return r; };
                ModuleDashboard._svHook = true;
            }
        } catch (e) { console.warn('Suivi hook :', e); }
    },
    init() { this.clearStale(); this.hook(); this.initSettings(); }
};
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => ModuleSuivi.init()); else ModuleSuivi.init();
