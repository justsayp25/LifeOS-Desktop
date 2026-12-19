/* LifeOS bottom dock (phone pages): ONE copy for every *Phone.dc.html page.
   Draws the island (Home, Areas, Knowledge, Performance), the long-press menus
   (Home, Areas, Knowledge) and the sliding active pill. Plain DOM outside the page
   engine, so a page redraw cannot touch it. support.js handles the menu's touch release. */
(function () {
  'use strict';
  if (window.__lifeosDock) return;
  const file = (location.pathname.split('/').pop() || '').replace(/\?.*$/, '');
  if (!/Phone\.dc\.html$/.test(file)) return;
  window.__lifeosDock = 1;

  const S = (d) => '<svg width="SZ" height="SZ" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
  const IC = {
    Home: '<path d="m3 9 9-7 9 7"></path><path d="M5 10v10a1 1 0 0 0 1 1h3v-6h6v6h3a1 1 0 0 0 1-1V10"></path>',
    Areas: '<rect x="3" y="3" width="7" height="7" rx="1.5"></rect><rect x="14" y="3" width="7" height="7" rx="1.5"></rect><rect x="3" y="14" width="7" height="7" rx="1.5"></rect><rect x="14" y="14" width="7" height="7" rx="1.5"></rect>',
    Knowledge: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"></path><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z"></path>',
    Performance: '<line x1="12" y1="20" x2="12" y2="10"></line><line x1="18" y1="20" x2="18" y2="4"></line><line x1="6" y1="20" x2="6" y2="16"></line>',
    Tasks: '<path d="m9 11 3 3L22 4"></path><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"></path>',
    Calendar: '<rect x="3" y="4" width="18" height="18" rx="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line><path d="M8 14h.01"></path><path d="M12 14h.01"></path><path d="M16 14h.01"></path><path d="M8 18h.01"></path><path d="M12 18h.01"></path>',
    Projects: '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2Z"></path>',
    Health: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"></path>',
    MMA: '<path d="M9 11V8.3a2.3 2.3 0 0 1 4.6 0V10"></path><path d="M13.6 9.8a2.3 2.3 0 0 1 4.4.9V15a5.5 5.5 0 0 1-5.5 5.5h-1A5.5 5.5 0 0 1 6 15v-2.7c0-1.1.9-1.8 1.8-1.8H9"></path><rect x="7.5" y="16" width="9" height="4.2" rx="1.6"></rect>',
    Spiritual: '<path d="M12 2v20"></path><path d="M6 8h12"></path>',
    Finances: '<rect x="2" y="5" width="20" height="14" rx="2"></rect><line x1="2" y1="10" x2="22" y2="10"></line>',
    Journal: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20 M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z"></path>',
    College: '<path d="m22 10-10-5-10 5 10 5 10-5Z M6 12v5c3 3 9 3 12 0v-5"></path>',
    Languages: '<path d="m5 8 6 6 M4 14l6-6 2-3 M2 5h12 M7 2h1 m22 22-5-10-5 10 M14 18h6"></path>',
    'Self-Study': '<path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5 M9 18h6 M10 22h4"></path>',
    Resources: '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2Z"></path>',
    People: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M22 21v-2a4 4 0 0 0-3-3.9 M16 3.1a4 4 0 0 1 0 7.8"></path>',
    Places: '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z M12 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6"></path>'
  };
  const icon = (k, sz) => S(IC[k]).replace(/SZ/g, String(sz));

  const K = 'KnowledgePhone.dc.html?sec=';
  const MENUS = {
    HOME: [['Tasks', 'TasksPhone.dc.html'], ['Calendar', 'CalendarPhone.dc.html'], ['Projects', 'ProjectsPhone.dc.html']],
    AREAS: [['Health', 'HealthPhone.dc.html'], ['MMA', 'MmaPhone.dc.html'], ['Spiritual', 'SpiritualPhone.dc.html'], ['Finances', 'FinancesPhone.dc.html']],
    KNOWLEDGE: ['Journal', 'College', 'Languages', 'Self-Study', 'Resources', 'People', 'Places'].map((n) => [n, K + n])
  };
  const SLOTS = [
    { name: 'Home', href: 'Phone.dc.html', menu: 'HOME' },
    { name: 'Areas', href: 'AreasPhone.dc.html', menu: 'AREAS' },
    null,
    { name: 'Knowledge', href: 'KnowledgePhone.dc.html', menu: 'KNOWLEDGE' },
    { name: 'Performance', href: 'PerformancePhone.dc.html', menu: '' }
  ];
  const ACTIVE = {
    'Phone.dc.html': 'Home', 'TasksPhone.dc.html': 'Home', 'CalendarPhone.dc.html': 'Home', 'ProjectsPhone.dc.html': 'Home',
    'AreasPhone.dc.html': 'Areas', 'HealthPhone.dc.html': 'Areas', 'MmaPhone.dc.html': 'Areas', 'SpiritualPhone.dc.html': 'Areas', 'FinancesPhone.dc.html': 'Areas', 'WorkPhone.dc.html': 'Areas',
    'KnowledgePhone.dc.html': 'Knowledge', 'PerformancePhone.dc.html': 'Performance'
  };
  const here = ACTIVE[file] || '';

  const css = document.createElement('style');
  css.textContent =
    '@keyframes lgFade{from{opacity:0}to{opacity:1}}' +
    '@keyframes lgIn{0%{opacity:0;transform:translateY(22px) scale(0.82);filter:blur(10px)}55%{opacity:1;transform:translateY(-3px) scale(1.025);filter:blur(0)}100%{opacity:1;transform:none;filter:blur(0)}}' +
    '@keyframes lgItem{0%{opacity:0;transform:translateY(10px) scale(0.5);filter:blur(6px)}65%{opacity:1;transform:scale(1.1);filter:blur(0)}100%{opacity:1;transform:none;filter:blur(0)}}' +
    '#lifeos-dock a{-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}' +
    '#lifeos-menu .lg-item{transition:transform .18s cubic-bezier(.34,1.56,.64,1),background .18s;text-decoration:none}' +
    '#lifeos-menu .lg-item:active{transform:scale(.88);background:rgba(255,255,255,.14)}' +
    '@media (prefers-reduced-motion:reduce){#lifeos-menu *{animation:none!important;transition:none!important}}';
  document.head.appendChild(css);

  const el = (t, st, at) => { const e = document.createElement(t); if (st) e.style.cssText = st; if (at) for (const k in at) e.setAttribute(k, at[k]); return e; };

  let menuRoot = null, longT = 0, wasLong = false;
  const closeMenu = () => { if (menuRoot) { menuRoot.remove(); menuRoot = null; } };
  const openMenu = (key) => {
    closeMenu();
    const items = MENUS[key]; if (!items) return;
    menuRoot = el('div', 'position:fixed;inset:0;z-index:60;', { id: 'lifeos-menu' });
    const back = el('button', 'position:absolute;inset:0;width:100%;height:100%;padding:0;border:0;background:rgba(0,0,0,0.35);-webkit-backdrop-filter:blur(3px);backdrop-filter:blur(3px);cursor:default;animation:lgFade 0.22s ease-out backwards;', { type: 'button', 'aria-label': 'Close menu' });
    back.addEventListener('click', closeMenu);
    const nav = el('nav', 'position:absolute;z-index:41;left:16px;right:16px;bottom:92px;height:64px;box-sizing:border-box;padding:0 8px;border-radius:32px;display:flex;align-items:center;justify-content:space-around;background:rgba(46,46,46,0.55);-webkit-backdrop-filter:blur(24px) saturate(170%);backdrop-filter:blur(24px) saturate(170%);border:1px solid rgba(255,255,255,0.14);box-shadow:inset 0 1px 0 rgba(255,255,255,0.22),inset 0 -1px 0 rgba(255,255,255,0.05),0 16px 40px rgba(0,0,0,0.5);transform-origin:50% 100%;animation:lgIn 0.46s cubic-bezier(0.34,1.4,0.64,1) backwards;', { 'aria-label': key });
    items.forEach(([t, href], i) => {
      const a = el('a', 'flex:1 0 44px;min-width:44px;height:48px;box-sizing:border-box;display:flex;align-items:center;justify-content:center;border-radius:24px;color:#EDEDED;animation:lgItem 0.5s cubic-bezier(0.34,1.56,0.64,1) ' + (70 + i * 45) + 'ms backwards;', { href, 'aria-label': t, class: 'lg-item' });
      a.innerHTML = icon(t, 24);
      a.addEventListener('click', closeMenu);
      nav.appendChild(a);
    });
    menuRoot.appendChild(back); menuRoot.appendChild(nav);
    document.body.appendChild(menuRoot);
  };

  const build = () => {
    if (document.getElementById('lifeos-dock')) return;
    const nav = el('nav', 'position:fixed;z-index:25;left:16px;right:16px;bottom:16px;height:64px;box-sizing:border-box;padding:0 14px;border-radius:32px;display:flex;align-items:center;justify-content:space-around;background:#1E1E1E;border:1px solid #2E2E2E;box-shadow:0 10px 28px rgba(0,0,0,0.55);', { id: 'lifeos-dock', 'aria-label': 'Main' });
    SLOTS.forEach((s) => {
      if (!s) { nav.appendChild(el('span', 'width:60px;flex:0 0 60px;', { 'aria-hidden': 'true' })); return; }
      const on = s.name === here;
      const a = el('a', 'width:56px;height:48px;border-radius:24px;display:flex;align-items:center;justify-content:center;background:' + (on ? '#2C2C2C' : 'transparent') + ';color:' + (on ? '#F5F5F5' : '#9A9A9A') + ';', { href: s.href, 'aria-label': s.name });
      if (on) a.setAttribute('aria-current', 'page');
      a.innerHTML = icon(s.name, 22);
      if (s.menu) {
        a.addEventListener('pointerdown', () => { wasLong = false; clearTimeout(longT); longT = setTimeout(() => { wasLong = true; openMenu(s.menu); }, 300); });
        const up = () => clearTimeout(longT);
        a.addEventListener('pointerup', up); a.addEventListener('pointercancel', up); a.addEventListener('pointerleave', up);
        a.addEventListener('contextmenu', (e) => e.preventDefault());
        a.addEventListener('click', (e) => { if (wasLong) { e.preventDefault(); wasLong = false; } });
      }
      nav.appendChild(a);
    });
    document.body.appendChild(nav);
    slide(nav);
  };

  // slide the active pill from the previous section to this one
  const slide = (nav) => {
    try {
      const cur = nav.querySelector('a[aria-current]');
      if (!cur || !cur.animate) return;
      const name = cur.getAttribute('aria-label');
      let prev = '';
      try { prev = sessionStorage.getItem('lifeos-island') || ''; sessionStorage.setItem('lifeos-island', name); } catch (e) {}
      if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const old = prev && prev !== name ? nav.querySelector('a[aria-label="' + prev + '"]') : null;
      const ease = 'cubic-bezier(0.34, 1.56, 0.64, 1)';
      if (old) {
        const a = old.getBoundingClientRect(), b = cur.getBoundingClientRect();
        const dx = (a.left + a.width / 2) - (b.left + b.width / 2);
        cur.animate([{ transform: 'translateX(' + dx + 'px) scale(1,1)' }, { transform: 'translateX(' + dx * 0.45 + 'px) scale(1.5,0.9)', offset: 0.42 }, { transform: 'translateX(0) scale(1,1)' }], { duration: 620, easing: ease });
      } else {
        cur.animate([{ transform: 'scale(0.6)', opacity: 0.4 }, { transform: 'scale(1.1)', opacity: 1, offset: 0.6 }, { transform: 'scale(1)', opacity: 1 }], { duration: 480, easing: ease });
      }
    } catch (e) {}
  };

  // the page engine may rebuild <body> children on first draw: make sure the dock stays
  const mount = () => { if (document.body) build(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
  [300, 1200, 3000].forEach((ms) => setTimeout(mount, ms));
  window.lifeosDock = { close: closeMenu };
})();
