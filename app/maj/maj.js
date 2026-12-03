/* Réglages > Mises à jour : cherche et installe une nouvelle version depuis l'appli, sans repasser par l'écran de démarrage. */
const ModuleMaj = {
    busy: false, to: '', cur() { try { return localStorage.getItem('ridenct_ver') || ''; } catch (e) { return ''; } },
    sw() { return 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost') && !window.Capacitor; },
    $(id) { return document.getElementById(id); },
    paint(m, t, d, pct) {
        const box = this.$('mj-box'); if (!box) return;
        box.setAttribute('data-m', m);
        const set = (id, v) => { const n = this.$(id); if (n && n.textContent !== v) n.textContent = v; };
        set('mj-t', t || ''); set('mj-d', d || '');
        const b = this.$('mj-bar'); if (b) b.style.width = pct == null ? '' : pct + '%';
        const btn = this.$('mj-btn'); if (btn) { btn.disabled = m === 'busy' || m === 'check'; btn.textContent = m === 'done' ? 'Relancer maintenant' : 'Rechercher une mise à jour'; }
        const v = this.cur(); set('mj-v', v ? 'v' + v : '—'); set('set-s-maj', v ? 'Version v' + v : '');
    },
    relaunch() { location.reload(); },
    ready(v) {
        if (v) { try { localStorage.setItem('ridenct_ver', v); } catch (e) { } }
        this.busy = false; this.to = v || this.to;
        const rolling = (typeof ModuleGPS !== 'undefined' && ModuleGPS.state && ModuleGPS.state.isTracking);
        this.paint('done', (this.to ? 'v' + this.to + ' installée' : 'Mise à jour installée'), rolling ? 'Balade en cours : relance quand tu veux' : 'Relance automatique…', 100);
        if (!rolling) setTimeout(() => this.relaunch(), 1200);
    },
    async check() {
        if (this.busy) return; this.busy = true;
        if (!this.sw()) { this.busy = false; this.paint('ok', 'Version native', 'Les mises à jour de l’app passent par l’App Store ou TestFlight.'); return; }
        if (navigator.onLine === false) { this.busy = false; this.paint('err', 'Pas de réseau', 'Réessaie quand tu as du réseau.'); return; }
        this.paint('check', 'Recherche…', '', null);
        let updating = false, bc = null; const self = this;
        const start = (v, notes) => { updating = true; if (v) self.to = v; self.paint('busy', 'Téléchargement' + (self.to ? ' de v' + self.to : '') + '…', 'Ne ferme pas l’app', 0); const n = self.$('mj-n'); if (n) n.textContent = notes ? 'Nouveau : ' + notes : ''; };
        try { bc = new BroadcastChannel('ridenct-sw'); } catch (e) { }
        if (bc) bc.onmessage = (e) => {
            const m = e.data || {};
            if (m.t === 'start') start(m.v, m.notes);
            else if (m.t === 'prog' && m.total) { updating = true; const p = Math.min(99, Math.round(m.done * 100 / m.total)); self.paint('busy', 'Téléchargement' + (self.to ? ' de v' + self.to : '') + '…', p + ' % · ' + m.done + ' / ' + m.total + ' fichiers', p); }
            else if (m.t === 'ready' && updating) { try { bc.close(); } catch (e2) { } self.ready(m.v); }
        };
        const onCtl = () => { if (updating && this.busy) this.ready(this.to); };
        navigator.serviceWorker.addEventListener('controllerchange', onCtl, { once: true });
        try {
            const reg = await navigator.serviceWorker.getRegistration();
            if (!reg) throw new Error('noreg');
            reg.addEventListener('updatefound', () => { if (!updating) start('', ''); });
            await Promise.race([reg.update(), new Promise((_, rej) => setTimeout(() => rej(new Error('lent')), 12000))]);
            if (reg.installing || reg.waiting) { if (!updating) start('', ''); return; }   // la suite arrive par le canal du service worker
            const m = await (await fetch('version.json', { cache: 'no-store' })).json();
            if (m && m.v && this.cur() && m.v !== this.cur()) { this.to = m.v; this.busy = false; this.ready(m.v); return; }   // installée en arrière-plan, il ne reste qu'à relancer
            if (m && m.v) { try { localStorage.setItem('ridenct_ver', m.v); } catch (e) { } }
            this.busy = false; try { bc && bc.close(); } catch (e) { }
            this.paint('ok', 'Tu as la dernière version', m && m.v ? 'v' + m.v : '', null);
        } catch (e) {
            this.busy = false; try { bc && bc.close(); } catch (e2) { }
            this.paint('err', 'Recherche impossible', navigator.onLine === false ? 'Pas de réseau.' : 'Réessaie dans un instant.');
        }
    },
    init() {
        const btn = this.$('mj-btn'); if (!btn) return;
        btn.addEventListener('click', () => { if (btn.textContent === 'Relancer maintenant') this.relaunch(); else this.check(); });
        this.paint('idle', this.sw() ? 'Pas encore vérifié' : 'Version native', this.sw() ? '' : 'Les mises à jour de l’app passent par l’App Store ou TestFlight.', null);
        const sub = this.$('set-sub-maj'); if (sub) new MutationObserver(() => { if (!this.busy) this.paint(this.$('mj-box').getAttribute('data-m') || 'idle', this.$('mj-t').textContent, this.$('mj-d').textContent, null); }).observe(sub, { attributes: true, attributeFilter: ['class'] });
    }
};
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => ModuleMaj.init()); else ModuleMaj.init();
