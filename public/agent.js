// R.E.N.E.E. agent panel, ONE copy for every page (phone and desktop). Before v1.9.126 each of the 24 pages carried its own copy of the
// panel and its logic, and only Home had the full one (conversation mode, attachments, confirm cards), so everywhere else it was a
// text-only box that said it "can't read your vault yet". Pure DOM, outside the page engine (a page redraw cannot touch it).
// Loaded by support.js on every page. Uses window.vault (support.js) for chat/upload/confirm and window.reneeVoice (voice.js, loaded on demand).
(function () {
  'use strict';
  if (window.__lifeosAgent) return;
  window.__lifeosAgent = true;
  const phone = /Phone\.dc\.html$/.test(location.pathname) || (window.innerWidth < 760 && !/\.dc\.html$/.test(location.pathname));
  const V = () => window.vault;
  const RV = () => window.reneeVoice;
  const S = { open: false, msgs: [], draft: '', atts: [], attachOpen: false, talk: '', talkText: '', note: '', dict: false };
  let root = null, rec = null, longT = 0, longHit = false, pend = null, propose = null, emptyN = 0, warmAt = 0;
  const $ = (id) => document.getElementById('lifeos-ag-' + id);
  const esc = (t) => String(t == null ? '' : t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const ic = (d, w) => '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + (w || 2) + '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
  const ICON = {
    plus: ic('<path d="M12 5v14M5 12h14"></path>'), mic: ic('<rect x="9" y="3" width="6" height="11" rx="3"></rect><path d="M5 11a7 7 0 0 0 14 0M12 18v3"></path>'),
    send: ic('<path d="M12 19V5M5 12l7-7 7 7"></path>', 2.2), wave: ic('<path d="M4 10v4M8 6v12M12 3v18M16 7v10M20 10v4"></path>'),
    cam: ic('<path d="M4 8h3l2-3h6l2 3h3v11H4z"></path><circle cx="12" cy="13" r="3.5"></circle>'), pic: ic('<rect x="3" y="4" width="18" height="16" rx="2"></rect><circle cx="9" cy="10" r="1.5"></circle><path d="M21 16l-5-5-8 9"></path>'),
    file: ic('<path d="M20 12l-8 8a5 5 0 0 1-7-7l9-9a3.5 3.5 0 0 1 5 5l-9 9a2 2 0 0 1-3-3l8-8"></path>'), x: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"></path></svg>',
  };
  const TALK = { listening: ['Listening', '', 'Done speaking'], thinking: ['Working', '', 'Working'], speaking: ['Speaking', '', 'Interrupt'] };

  // ---- keep the conversation when the page changes (this tab only; the server keeps the Claude session) ----
  const KEY = 'lifeos.agentMsgs';
  const save = () => { try { sessionStorage.setItem(KEY, JSON.stringify(S.msgs.filter((m) => !m.pending).slice(-30).map((m) => ({ ...m, proposed: (m.proposed || []).map((p) => (p.state === 'working' ? { ...p, state: 'pending' } : p)) })))); } catch (e) {} };
  const load = () => { try { const j = JSON.parse(sessionStorage.getItem(KEY) || '[]'); if (Array.isArray(j)) S.msgs = j; } catch (e) {} };

  // ---- voice.js is only loaded when conversation mode or dictation is used ----
  let voiceP = null;
  const loadVoice = () => {
    if (RV()) return Promise.resolve(RV());
    if (!voiceP) voiceP = new Promise((res) => { const s = document.createElement('script'); s.src = '/voice.js'; s.onload = () => res(RV() || null); s.onerror = () => res(null); document.head.appendChild(s); });
    return voiceP;
  };
  const warm = () => { const t = Date.now(); if (t - warmAt < 300000) return; warmAt = t; try { const r = V() && V().post('/api/chat/warm', {}); if (r && r.catch) r.catch(() => {}); } catch (e) {} };

  // ---- the orb: one drawing routine for the header, the empty state and conversation mode. Hex colours only (light mode maps them). ----
  const orbs = [];   // {cv, size, mode:'idle'|'listening'|'thinking'|'speaking', lv}
  let raf = 0, lvl = 0;
  const orbState = () => (S.talk ? S.talk : S.msgs.some((m) => m.pending) ? 'thinking' : 'idle');
  const blob = (g, c, r, t, amp, seed, sp) => {
    g.beginPath();
    for (let i = 0; i <= 90; i++) { const th = i / 90 * 6.2832, w = Math.sin(th * 2 + t * sp + seed) * 0.5 + Math.sin(th * 3 - t * sp * 1.3 + seed * 2) * 0.32 + Math.sin(th * 5 + t * sp * 0.7 - seed) * 0.18; const rr = r * (1 + amp * w); const x = c + Math.cos(th) * rr, y = c + Math.sin(th) * rr; i ? g.lineTo(x, y) : g.moveTo(x, y); }
    g.closePath();
  };
  const drawOrb = (o, t, target) => {
    const cv = o.cv; if (!cv.isConnected) return false;
    const dpr = Math.min(2, window.devicePixelRatio || 1), px = Math.round(o.size * dpr);
    if (cv.width !== px) { cv.width = px; cv.height = px; }
    const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, o.size, o.size);
    const st = o.big ? orbState() : (S.msgs.some((m) => m.pending) || S.talk ? orbState() : 'idle');
    o.lv = Math.max(target, (o.lv || 0) * 0.88);
    const lv = st === 'listening' || st === 'speaking' ? o.lv : 0, c = o.size / 2;
    const sec = t / 1000, speed = st === 'thinking' ? 1.6 : st === 'idle' ? 0.5 : 0.9;
    const R = o.size * 0.19 * (1 + Math.sin(sec * 1.1) * (st === 'idle' ? 0.03 : 0.015) + lv * 0.14) * (st === 'thinking' ? 0.94 : 1);
    const amp = st === 'idle' ? 0.05 : st === 'thinking' ? 0.07 : 0.06 + lv * 0.3;
    // outer glow
    const gl = Math.min(R * 2.5, o.size * 0.5); let gr = g.createRadialGradient(c, c, R * 0.5, c, c, gl); gr.addColorStop(0, 'rgba(245,245,245,' + (0.2 + lv * 0.25) + ')'); gr.addColorStop(1, 'rgba(245,245,245,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(c, c, gl, 0, 6.2832); g.fill();
    // two soft halo layers drifting around the body
    for (let k = 0; k < 2; k++) { blob(g, c, R * (1.18 + k * 0.14 + lv * 0.1), sec, amp * (1.6 + k * 0.4), k * 2.1, speed * (k ? -0.8 : 1)); g.fillStyle = 'rgba(245,245,245,' + (0.1 - k * 0.03 + lv * 0.05) + ')'; g.fill(); }
    // body: a lit sphere, brightest where the highlight sits
    const hx = c + Math.cos(sec * speed * 0.6) * R * 0.28, hy = c - R * 0.3 + Math.sin(sec * speed * 0.6) * R * 0.18;
    gr = g.createRadialGradient(hx, hy, R * 0.05, c, c, R * 1.15); gr.addColorStop(0, 'rgba(245,245,245,1)'); gr.addColorStop(0.45, 'rgba(170,170,170,1)'); gr.addColorStop(1, 'rgba(34,34,34,1)');
    blob(g, c, R, sec, amp, 0.7, speed); g.fillStyle = gr; g.fill();
    // thin rim light
    g.lineWidth = Math.max(1, o.size * 0.005); g.strokeStyle = 'rgba(245,245,245,0.45)'; g.stroke();
    if (st === 'thinking') { g.strokeStyle = 'rgba(245,245,245,0.9)'; g.lineCap = 'round'; g.lineWidth = Math.max(1.5, o.size * 0.012); const a0 = sec * 2.2; g.beginPath(); g.arc(c, c, R * 1.32, a0, a0 + 1.2); g.stroke(); }
    return true;
  };
  const frame = (t) => {
    raf = 0; if (!orbs.length) return;
    let target = 0; try { if (S.talk && RV() && RV().level) target = RV().level() || 0; } catch (e) {}
    for (let i = orbs.length - 1; i >= 0; i--) if (!drawOrb(orbs[i], t, target)) orbs.splice(i, 1);
    if (orbs.length && !document.hidden && !matchMedia('(prefers-reduced-motion: reduce)').matches) raf = requestAnimationFrame(frame);
  };
  const addOrb = (cv, size, big) => { if (!cv) return; const k = orbs.findIndex((o) => o.cv === cv); if (k < 0) orbs.push({ cv, size, big: !!big, lv: 0 }); if (!raf) raf = requestAnimationFrame(frame); if (matchMedia('(prefers-reduced-motion: reduce)').matches) drawOrb(orbs[orbs.length - 1], 0, 0); };
  const orbCanvas = (id, size) => '<canvas ' + (id ? 'id="' + id + '" ' : '') + 'width="' + size + '" height="' + size + '" style="width:' + size + 'px;height:' + size + 'px;display:block;" aria-hidden="true"></canvas>';

  // ---- drawing ----
  const css = () => {
    if (document.getElementById('lifeos-ag-css')) return;
    const st = document.createElement('style'); st.id = 'lifeos-ag-css';
    st.textContent = '@keyframes lifeosAgIn{0%{opacity:0;transform:translateY(24px) scale(.97)}100%{opacity:1;transform:none}}@keyframes lifeosAgShim{0%{background-position:200% 0}100%{background-position:-200% 0}}@keyframes lifeosAgPulse{0%,100%{opacity:.35;transform:scale(.8)}50%{opacity:1;transform:scale(1)}}@keyframes lifeosAgMsg{0%{opacity:0;transform:translateY(6px)}100%{opacity:1;transform:none}}@media (prefers-reduced-motion:reduce){#lifeos-ag-panel,.lifeos-ag-m{animation:none!important}}#lifeos-ag-panel button,#lifeos-ag-btn{font-family:inherit}#lifeos-ag-panel button:active{transform:scale(.96)}#lifeos-ag-input::placeholder{color:#8A8A8A}#lifeos-ag-input:focus{outline:none}.lifeos-ag-shim{background:linear-gradient(90deg,#8A8A8A 30%,#F5F5F5 50%,#8A8A8A 70%);background-size:200% 100%;-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;color:transparent;animation:lifeosAgShim 1.8s linear infinite}.lifeos-ag-md p{margin:0 0 8px}.lifeos-ag-md p:last-child{margin:0}.lifeos-ag-md ul{margin:0 0 8px;padding-left:20px}.lifeos-ag-md code{padding:1px 5px;border-radius:5px;background:#222222;font-size:.92em}';
    document.head.appendChild(st);
  };
  const MODES = [['ask', 'Ask', 'Proposes changes; you say Yes or No each time'], ['plan', 'Plan', 'Describes what she would do; changes nothing'], ['auto', 'Auto', 'Safe additions happen at once; the rest still asks']];
  const AUTO_OK = ['add_task', 'add_capture', 'tick_habit', 'add_reflection', 'add_event', 'add_project_log', 'add_rough_note', 'add_chapter'];
  const getMode = () => { try { const m = localStorage.getItem('lifeos.agentMode'); return MODES.some((x) => x[0] === m) ? m : 'ask'; } catch (e) { return 'ask'; } };
  const setMode = (m) => { try { localStorage.setItem('lifeos.agentMode', m); } catch (e) {} drawMode(); };
  const drawMode = () => { const b = $('mode'); if (b) { const m = MODES.find((x) => x[0] === getMode()); b.textContent = m[1]; } const sh = $('modes'); if (sh) { sh.style.display = S.modeOpen ? 'block' : 'none'; sh.querySelectorAll('[data-mode]').forEach((x) => { x.style.background = x.dataset.mode === getMode() ? '#2A2A2A' : 'none'; }); } if (b) b.setAttribute('aria-expanded', String(!!S.modeOpen)); };
  const BTN = 'width:40px;height:40px;flex:0 0 40px;border-radius:50%;display:flex;align-items:center;justify-content:center;cursor:pointer;background:none;border:0;color:#B5B5B5;padding:0;';
  const PILL = 'min-height:44px;padding:0 18px;border-radius:999px;background:#1A1A1A;border:1px solid #2E2E2E;cursor:pointer;font-size:14px;color:#D0D0D0;text-align:left;';
  const choice = () => 'renee'; // Renee is the only agent
  const syncLabel = () => { const b = document.getElementById('lifeos-ag-btn'); if (b) b.setAttribute('aria-label', 'Open agent (hold to talk)'); };
  const mkButton = () => {
    const b = document.createElement('button'); b.type = 'button'; b.id = 'lifeos-ag-btn'; b.setAttribute('aria-label', 'Open agent (hold to talk)'); b.setAttribute('aria-expanded', 'false');
    b.style.cssText = 'position:fixed;' + (phone ? 'left:50%;margin-left:-26px;bottom:22px;' : 'right:28px;bottom:28px;') + 'width:52px;height:52px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:#000000;border:1.5px solid #3A3A3A;cursor:pointer;touch-action:none;user-select:none;-webkit-user-select:none;box-shadow:0 6px 18px rgba(0,0,0,0.6);z-index:30;padding:0;';
    b.innerHTML = '<span style="width:12px;height:12px;border-radius:50%;background:#F5F5F5;"></span>';
    b.addEventListener('contextmenu', (e) => e.preventDefault());
    b.addEventListener('pointerdown', () => { longHit = false; clearTimeout(longT); longT = setTimeout(() => { longHit = true; startDictation(); }, 550); });
    const up = () => { clearTimeout(longT); if (longHit) stopDictation(); };
    b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up);
    b.addEventListener('click', () => { if (longHit) { longHit = false; return; } S.open ? close() : open(); });
    b.setAttribute('aria-label', 'Open agent (hold to talk)');
    return b;
  };
  // Full screen, like the Claude app: a slim top bar, the conversation in a centred column, a rounded composer at the bottom.
  const COL = 'width:100%;max-width:760px;margin:0 auto;box-sizing:border-box;';
  const mkPanel = () => {
    const p = document.createElement('section'); p.id = 'lifeos-ag-panel'; p.setAttribute('aria-label', 'Agent'); p.setAttribute('role', 'dialog');
    p.style.cssText = 'position:fixed;inset:0;z-index:70;display:flex;flex-direction:column;box-sizing:border-box;background:#121212;color:#F5F5F5;animation:lifeosAgIn .32s cubic-bezier(.2,.8,.2,1) backwards;overflow:hidden;font-family:inherit;padding-top:env(safe-area-inset-top,0px);';
    p.innerHTML =
      '<div style="flex:0 0 auto;"><div style="' + COL + 'display:flex;align-items:center;justify-content:space-between;padding:6px 8px;height:52px;">' +
      '<button type="button" id="lifeos-ag-close" aria-label="Close agent" style="' + BTN + 'width:44px;height:44px;flex-basis:44px;color:#D0D0D0;"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"></path></svg></button>' +
      '<span style="display:flex;align-items:center;gap:6px;font-family:\'Space Grotesk\',sans-serif;font-weight:600;font-size:15px;color:#F5F5F5;">' + orbCanvas('lifeos-ag-hd', 30) + 'R.E.N.E.E.</span>' +
      '<button type="button" id="lifeos-ag-new" aria-label="New chat" style="' + BTN + 'width:44px;height:44px;flex-basis:44px;color:#D0D0D0;"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"></path><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"></path></svg></button></div></div>' +
      '<div id="lifeos-ag-msgs" style="flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;"></div>' +
      '<div style="flex:0 0 auto;position:relative;padding:0 12px calc(12px + env(safe-area-inset-bottom,0px));">' +
      '<div style="' + COL + 'position:relative;">' +
      '<p id="lifeos-ag-note" style="padding:0 8px 8px;margin:0;font-size:12.5px;color:#B5B5B5;display:none;"></p>' +
      '<div id="lifeos-ag-menu" role="menu" aria-label="Attach" style="position:absolute;left:0;bottom:72px;z-index:3;min-width:200px;padding:6px 0;border-radius:16px;background:#1E1E1E;border:1px solid #333;box-shadow:0 12px 32px rgba(0,0,0,0.6);display:none;">' +
      [['cam', 'Take photo', 'image/*', ' capture="environment"'], ['pic', 'Photos', 'image/*', ''], ['file', 'Files', '', '']].map((r) => '<label style="display:flex;align-items:center;gap:12px;min-height:46px;padding:0 16px;cursor:pointer;font-size:14.5px;color:#E0E0E0;">' + ICON[r[0]] + r[1] + '<input type="file" ' + (r[2] ? 'accept="' + r[2] + '"' : '') + r[3] + ' style="display:none;"></label>').join('') + '</div>' +
      '<div id="lifeos-ag-modes" role="menu" aria-label="Select mode" style="position:absolute;left:0;right:0;bottom:72px;z-index:3;padding:8px;border-radius:20px;background:#1E1E1E;border:1px solid #333;box-shadow:0 12px 32px rgba(0,0,0,0.6);display:none;">' +
      '<div style="padding:8px 12px 6px;font-size:12px;letter-spacing:.08em;color:#8A8A8A;">SELECT MODE</div>' +
      MODES.map((m) => '<button type="button" role="menuitemradio" data-mode="' + m[0] + '" style="display:flex;flex-direction:column;align-items:flex-start;gap:2px;width:100%;box-sizing:border-box;min-height:56px;padding:8px 12px;border-radius:14px;border:0;background:none;color:#F0F0F0;font-family:inherit;text-align:left;cursor:pointer;"><span style="font-size:15px;font-weight:600;">' + m[1] + '</span><span style="font-size:12.5px;color:#9A9A9A;">' + m[2] + '</span></button>').join('') + '</div>' +
      '<div style="border-radius:28px;background:#1A1A1A;border:1px solid #2E2E2E;box-shadow:0 4px 18px rgba(0,0,0,0.35);">' +
      '<div id="lifeos-ag-atts" style="display:none;flex-wrap:wrap;gap:6px;padding:10px 12px 0;"></div>' +
      '<div style="display:flex;align-items:center;gap:2px;padding:6px;">' +
      '<button type="button" id="lifeos-ag-plus" aria-label="Attach photo or file" aria-expanded="false" style="' + BTN + '">' + ICON.plus + '</button>' +
      '<button type="button" id="lifeos-ag-mode" aria-label="Select mode" aria-expanded="false" style="height:32px;padding:0 10px;border-radius:999px;border:1px solid #333;background:none;color:#B5B5B5;font-size:12.5px;font-family:inherit;cursor:pointer;flex:0 0 auto;"></button>' +
      '<input type="text" id="lifeos-ag-input" aria-label="Message the agent" placeholder="Ask R.E.N.E.E." autocomplete="off" style="flex:1;min-width:0;height:44px;box-sizing:border-box;padding:0 6px;background:none;border:0;color:#F5F5F5;font-size:16px;font-family:inherit;">' +
      '<button type="button" id="lifeos-ag-mic" aria-label="Voice input" aria-pressed="false" style="' + BTN + '">' + ICON.mic + '</button>' +
      '<button type="button" id="lifeos-ag-go" aria-label="Conversation mode" style="width:44px;height:44px;flex:0 0 44px;border-radius:50%;display:flex;align-items:center;justify-content:center;cursor:pointer;background:#F5F5F5;border:0;color:#121212;padding:0;">' + ICON.wave + '</button></div></div></div></div>' +
      '<div id="lifeos-ag-talk" style="display:none;position:absolute;inset:0;z-index:4;flex-direction:column;align-items:center;justify-content:space-between;padding:calc(18px + env(safe-area-inset-top,0px)) 24px calc(28px + env(safe-area-inset-bottom,0px));background:#0B0B0B;box-sizing:border-box;">' +
      '<span id="lifeos-ag-tlabel" style="font-family:\'Space Grotesk\',sans-serif;font-weight:600;font-size:15px;letter-spacing:.04em;color:#B5B5B5;">&nbsp;</span>' +
      '<div style="flex:1;min-height:0;width:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;">' +
      '<button type="button" id="lifeos-ag-orb" style="width:min(78vw,340px);height:min(78vw,340px);max-height:42vh;max-width:42vh;display:flex;align-items:center;justify-content:center;cursor:pointer;background:none;border:0;padding:0;flex:0 1 auto;"><canvas id="lifeos-ag-cv" width="340" height="340" style="width:100%;height:100%;display:block;" aria-hidden="true"></canvas></button>' +
      '<span id="lifeos-ag-tcap" style="max-width:520px;max-height:22vh;overflow-y:auto;text-align:center;font-size:17px;line-height:1.5;color:#E6E6E6;"></span>' +
      '<span id="lifeos-ag-tnote" style="font-size:12.5px;color:#B5B5B5;text-align:center;"></span></div>' +
      '<div id="lifeos-ag-tin" style="display:none;width:100%;max-width:520px;gap:8px;align-items:center;padding:6px 6px 6px 18px;border-radius:999px;background:#1A1A1A;border:1px solid #2E2E2E;box-sizing:border-box;margin-bottom:12px;"><input type="text" id="lifeos-ag-tinput" aria-label="Type to R.E.N.E.E." placeholder="Type, she answers out loud" autocomplete="off" style="flex:1;min-width:0;height:42px;background:none;border:0;color:#F5F5F5;font-size:16px;font-family:inherit;outline:none;"><button type="button" id="lifeos-ag-tsend" aria-label="Send" style="width:42px;height:42px;flex:0 0 42px;border-radius:50%;display:flex;align-items:center;justify-content:center;cursor:pointer;background:#F5F5F5;border:0;color:#121212;padding:0;">' + ICON.send + '</button></div>' +
      '<div style="display:flex;gap:10px;"><button type="button" id="lifeos-ag-typeb" style="min-height:48px;padding:0 22px;border-radius:999px;background:#1A1A1A;border:1px solid #2E2E2E;cursor:pointer;font-size:14px;color:#D0D0D0;">Type instead</button>' +
      '<button type="button" id="lifeos-ag-end" style="min-height:48px;padding:0 26px;border-radius:999px;background:#F5F5F5;border:0;cursor:pointer;font-size:14px;font-weight:700;color:#121212;">End</button></div></div>';
    return p;
  };
  // tiny, safe Markdown: **bold**, `code`, "- " lists, blank line = new paragraph. Everything is escaped first.
  const md = (t) => {
    const inl = (s) => esc(s).replace(/`([^`\n]+)`/g, '<code>$1</code>').replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
    const out = []; let list = false, para = [];
    const flushP = () => { if (para.length) { out.push('<p>' + para.map(inl).join('<br>') + '</p>'); para = []; } };
    String(t || '').split('\n').forEach((ln) => {
      const m = /^\s*(?:[-*•]|\d+[.)])\s+(.*)$/.exec(ln);
      if (m) { flushP(); if (!list) { out.push('<ul>'); list = true; } out.push('<li>' + inl(m[1]) + '</li>'); }
      else { if (list) { out.push('</ul>'); list = false; } if (!ln.trim()) flushP(); else para.push(ln); }
    });
    flushP(); if (list) out.push('</ul>'); return out.join('');
  };
  const bubble = (m) => {
    if (m.role === 'user') return '<div class="lifeos-ag-m" style="align-self:flex-end;max-width:84%;padding:10px 16px;border-radius:20px 20px 6px 20px;font-size:15px;line-height:1.5;background:#242424;color:#F5F5F5;white-space:pre-wrap;overflow-wrap:anywhere;animation:lifeosAgMsg .25s ease backwards;">' + esc(m.text) + '</div>';
    if (m.pending && m.status) return '<div style="display:flex;align-items:center;gap:10px;padding:4px 0;"><span style="width:8px;height:8px;border-radius:50%;background:#F5F5F5;animation:lifeosAgPulse 1.2s ease-in-out infinite;flex:0 0 8px;"></span><span class="lifeos-ag-shim" style="font-size:14.5px;">' + esc(m.text) + '</span></div>';
    return '<div class="lifeos-ag-m lifeos-ag-md" style="align-self:stretch;font-size:15.5px;line-height:1.62;color:#E6E6E6;overflow-wrap:anywhere;animation:lifeosAgMsg .25s ease backwards;">' + md(m.text) + '</div>';
  };
  const gmailUrl = (a) => 'https://mail.google.com/mail/?view=cm&fs=1&to=' + encodeURIComponent(a.to || '') + (a.cc ? '&cc=' + encodeURIComponent(a.cc) : '') + '&su=' + encodeURIComponent(a.subject || '') + '&body=' + encodeURIComponent(a.body || '');
  const draftCard = (mi, pi, p) => {
    const a = p.args || {}; const gone = p.state !== 'pending';
    return '<div role="group" aria-label="Email draft" class="lifeos-ag-m" style="align-self:flex-start;max-width:min(100%,460px);box-sizing:border-box;padding:14px 16px;border-radius:18px;background:#1A1A1A;border:1px solid #2E2E2E;display:flex;flex-direction:column;gap:8px;animation:lifeosAgMsg .25s ease backwards;"><span style="font-size:12px;letter-spacing:.08em;color:#8A8A8A;">EMAIL DRAFT · NOT SENT</span><span style="font-size:14px;color:#F0F0F0;overflow-wrap:anywhere;">To: ' + esc(a.to) + (a.cc ? '<br>Cc: ' + esc(a.cc) : '') + (a.subject ? '<br>Subject: ' + esc(a.subject) : '') + '</span><span style="font-size:14.5px;line-height:1.45;color:#D8D8D8;white-space:pre-wrap;overflow-wrap:anywhere;max-height:220px;overflow:auto;">' + esc(a.body) + '</span>' + (p.untrusted ? '<span style="font-size:12.5px;line-height:1.4;color:#E0A800;">This came from web, file or account content. Read it before you send.</span>' : '') +
      (gone ? '<span style="font-size:13px;color:#8A8A8A;">Dismissed.</span>' : '<div style="display:flex;gap:8px;"><a href="' + esc(gmailUrl(a)) + '" target="_blank" rel="noopener" style="min-height:42px;box-sizing:border-box;display:inline-flex;align-items:center;padding:0 20px;border-radius:999px;background:#F5F5F5;color:#121212;font-size:14.5px;font-weight:700;text-decoration:none;">Open in Gmail</a><button type="button" data-no="' + mi + ',' + pi + '" style="min-height:42px;padding:0 20px;border-radius:999px;background:none;border:1px solid #3A3A3A;color:#D0D0D0;font-size:14.5px;cursor:pointer;">Dismiss</button></div>') + '</div>';
  };
  const card = (mi, pi, p) => {
    if (p.type === 'draft_email') return draftCard(mi, pi, p);
    const res = p.state === 'working' ? 'Working…' : p.state === 'done' ? 'Done.' : p.state === 'declined' ? 'Not done.' : (p.note || "That didn't work.");
    return '<div role="group" aria-label="Proposed change" class="lifeos-ag-m" style="align-self:flex-start;max-width:min(100%,460px);box-sizing:border-box;padding:14px 16px;border-radius:18px;background:#1A1A1A;border:1px solid #2E2E2E;display:flex;flex-direction:column;gap:10px;animation:lifeosAgMsg .25s ease backwards;"><span style="font-size:14.5px;line-height:1.45;color:#F0F0F0;overflow-wrap:anywhere;">' + esc(p.label) + '</span>' + (p.untrusted && p.state === 'pending' ? '<span style="font-size:12.5px;line-height:1.4;color:#E0A800;">This came from web, file or account content, not only from you. Check it before you say Yes.</span>' : '') +
      (p.state === 'pending' ? '<div style="display:flex;gap:8px;"><button type="button" data-yes="' + mi + ',' + pi + '" style="min-height:42px;min-width:84px;padding:0 20px;border-radius:999px;border:0;background:#F5F5F5;color:#121212;font-size:14.5px;font-weight:700;cursor:pointer;">Yes</button><button type="button" data-no="' + mi + ',' + pi + '" style="min-height:42px;min-width:84px;padding:0 20px;border-radius:999px;background:none;border:1px solid #3A3A3A;color:#D0D0D0;font-size:14.5px;cursor:pointer;">No</button></div>'
        : '<span style="font-size:13px;color:#8A8A8A;">' + esc(res) + '</span>') + '</div>';
  };
  // Options for a briefing: nothing is asked until one is tapped
  const BRIEFS = [['Brief me on today', 'Brief me on today: what is on my calendar, what is due, and anything I should not forget. Keep it short.'], ['Brief me on this week', 'Brief me on this week: events, deadlines, and what needs attention. Keep it short.'], ['Check my inbox', 'Check my email: anything important or unread that needs a reply. Keep it short.'], ['Where my projects stand', 'Brief me on my active projects: where each stands and the next step. Keep it short.']];
  const greeting = () => { const h = new Date().getHours(); return h < 5 ? 'Still up?' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'; };
  const drawMsgs = () => {
    const box = $('msgs'); if (!box) return;
    const atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
    let h = '';
    if (!S.msgs.length) {
      h = '<div style="' + COL + 'min-height:100%;box-sizing:border-box;display:flex;flex-direction:column;align-items:center;justify-content:safe center;gap:10px;padding:16px;text-align:center;">' + orbCanvas('lifeos-ag-em', 132) +
        '<p style="margin:6px 0 0;font-family:\'Space Grotesk\',sans-serif;font-weight:600;font-size:24px;color:#F5F5F5;">' + greeting() + '</p>' + (S.nudges && S.nudges.length ? '<div style="width:100%;max-width:340px;margin-top:10px;padding:14px 16px;border-radius:18px;background:#1A1A1A;border:1px solid #2E2E2E;text-align:left;"><div style="font-family:\'IBM Plex Mono\',monospace;font-size:11px;letter-spacing:.08em;color:#8A8A8A;margin-bottom:8px;">NEEDS A LOOK</div>' + S.nudges.map((n) => '<div style="display:flex;gap:10px;align-items:flex-start;padding:6px 0;"><div style="flex:1;font-size:14px;line-height:1.45;color:#E0E0E0;">' + esc(n.text) + '</div><button type="button" data-nd="' + esc(n.id) + '" aria-label="Dismiss" style="flex:none;width:32px;height:32px;margin:-4px -6px 0 0;border:0;background:none;color:#8A8A8A;font-size:20px;cursor:pointer;">\u00d7</button></div>').join('') + '</div>' : '') + (S.brief ? '<div style="width:100%;max-width:340px;margin-top:10px;padding:14px 16px;border-radius:18px;background:#1A1A1A;border:1px solid #2E2E2E;text-align:left;"><div style="font-family:\'IBM Plex Mono\',monospace;font-size:11px;letter-spacing:.08em;color:#8A8A8A;margin-bottom:8px;">MORNING BRIEF</div><div class="lifeos-ag-md" style="font-size:14.5px;line-height:1.5;color:#E0E0E0;">' + md(S.brief) + '</div></div>' : '') + '<div style="display:flex;flex-direction:column;gap:8px;width:100%;max-width:340px;margin-top:14px;">' + BRIEFS.map((q) => '<button type="button" data-brief="' + esc(q[1]) + '" style="' + PILL + '">' + esc(q[0]) + '</button>').join('') + '</div></div>';
    } else {
      h = '<div style="' + COL + 'display:flex;flex-direction:column;gap:16px;padding:12px 16px 20px;">';
      S.msgs.forEach((m, mi) => { h += bubble(m); (m.proposed || []).forEach((p, pi) => { h += card(mi, pi, p); }); });
      h += '</div>';
    }
    box.innerHTML = h;
    addOrb(document.getElementById('lifeos-ag-em'), 132);
    if (atEnd || S.msgs.some((m) => m.pending)) box.scrollTop = box.scrollHeight;
  };
  const drawBar = () => {
    if (!root) return;
    const hasDraft = !!S.draft.trim() || S.atts.length > 0;
    const go = $('go'); go.innerHTML = hasDraft ? ICON.send : ICON.wave; go.setAttribute('aria-label', hasDraft ? 'Send' : 'Conversation mode');
    const mic = $('mic'); mic.style.background = S.dict ? '#F5F5F5' : 'none'; mic.style.color = S.dict ? '#121212' : '#B5B5B5'; mic.setAttribute('aria-pressed', String(S.dict));
    $('input').placeholder = S.dict ? 'Listening…' : 'Ask R.E.N.E.E.';
    $('menu').style.display = S.attachOpen ? 'block' : 'none'; $('plus').setAttribute('aria-expanded', String(S.attachOpen));
    const ab = $('atts'); ab.style.display = S.atts.length ? 'flex' : 'none';
    ab.innerHTML = S.atts.map((a, i) => '<span style="display:inline-flex;align-items:center;gap:4px;max-width:100%;min-height:32px;padding:0 4px 0 12px;border-radius:999px;background:#242424;font-size:12.5px;color:#D0D0D0;"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + esc(a.name) + '</span><button type="button" data-rm="' + i + '" aria-label="Remove attachment" style="width:28px;height:28px;display:flex;align-items:center;justify-content:center;background:none;border:0;cursor:pointer;color:#9A9A9A;padding:0;">' + ICON.x.replace('width="16" height="16"', 'width="12" height="12"') + '</button></span>').join('');
    const n = $('note'); n.textContent = S.note; n.style.display = S.note && !S.talk ? 'block' : 'none';
    const t = $('talk'); t.style.display = S.talk ? 'flex' : 'none';
    if (S.talk) {
      const tv = TALK[S.talk] || TALK.listening, orb = $('orb');
      orb.setAttribute('aria-label', tv[2]); addOrb($('cv'), 340, true);
      $('tlabel').textContent = tv[0]; $('tcap').textContent = (S.talkText || '').trim() || tv[1]; $('tnote').textContent = S.note;
    }
    addOrb($('hd'), 30);
    const b = document.getElementById('lifeos-ag-btn');
    if (b) { b.style.borderColor = S.dict ? '#F5F5F5' : '#3A3A3A'; b.setAttribute('aria-expanded', String(S.open)); }
  };
  const set = (o) => { Object.assign(S, o); drawBar(); };

  // ---- chat ----
  const runAsk = (text, opts, after) => {
    if (S.msgs.some((m) => m.pending)) return false;
    const prompt = 'My LifeOS vault is attached. Before anything else, read AGENTS.md at its root and follow it. Then read whatever else you need from the vault. Never invent data. My request: ' + text;
    const names = (opts.atts || []).map((a) => a.name);
    S.msgs.push({ role: 'user', text: text + (names.length ? '\n[' + names.join(', ') + ']' : '') }, { role: 'agent', text: 'Thinking…', pending: true, status: true });
    S.draft = ''; S.atts = []; S.attachOpen = false; const inp = $('input'); if (inp) inp.value = '';
    drawMsgs(); drawBar();
    const done = (reply, proposed) => {
      const k = S.msgs.findIndex((m) => m.pending); const msg = { role: 'agent', text: reply, proposed: (proposed || []).map((p) => ({ ...p, state: 'pending' })) };
      if (k >= 0) S.msgs[k] = msg; else S.msgs.push(msg);
      save(); drawMsgs(); if (after) after(reply, proposed || []);
      if (getMode() === 'auto' && !S.talk) {
        const mi = k >= 0 ? k : S.msgs.length - 1;
        (async () => { for (let pi = 0; pi < (msg.proposed || []).length; pi++) { const p = msg.proposed[pi]; if (!p || p.untrusted || !AUTO_OK.includes(p.type)) continue; await cardYes(mi, pi); } })();
      }
    };
    const live = (t, status) => { const k = S.msgs.findIndex((m) => m.pending); if (k < 0) return; const nt = t || (status ? status + '…' : ''); if (!nt || S.msgs[k].text === nt) return; S.msgs[k] = { ...S.msgs[k], text: nt, status: !t }; drawMsgs(); };
    if (V() && V().ask) V().ask(text, prompt, done, { onText: live, files: (opts.atts || []).map((a) => a.path), model: opts.model || '' });
    else done('The vault is not connected, so I cannot read it. Start the LifeOS server and refresh.');
    return true;
  };
  const sendMsg = () => { const text = S.draft.trim(); if (!text && !S.atts.length) return; runAsk(text || 'Look at the attached file(s).', { atts: S.atts, model: '' }); };
  const setCard = (mi, pi, patch) => { const m = S.msgs[mi]; if (!m || !m.proposed) return; m.proposed[pi] = { ...m.proposed[pi], ...patch }; save(); drawMsgs(); };
  const cardAt = (mi, pi) => { const m = S.msgs[mi]; const p = m && m.proposed && m.proposed[pi]; return p && p.state === 'pending' ? p : null; };
  const cardYes = async (mi, pi) => { const p = cardAt(mi, pi); if (!p) return; setCard(mi, pi, { state: 'working' }); const r = await V().confirmAction(p); setCard(mi, pi, r.ok ? { state: 'done' } : { state: 'error', note: r.message }); };
  const cardNo = (mi, pi) => { const p = cardAt(mi, pi); if (!p) return; V().declineAction(p); setCard(mi, pi, { state: 'declined' }); };
  const addFiles = async (e) => {
    const fs = Array.from((e && e.target && e.target.files) || []);
    try { e.target.value = ''; } catch (err) {}
    if (!fs.length) return;
    set({ attachOpen: false, note: '' });
    for (const f of fs) {
      try { const r = await V().upload(f); S.atts.push({ name: r.file.name, path: r.file.path }); drawBar(); }
      catch (err) { set({ note: (err && err.message) || "Couldn't add that file." }); }
    }
  };

  // ---- dictation (mic button, or hold the round button): speech into the text box ----
  const startDictation = () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!S.open) open();
    if (!SR) { set({ note: "Voice input isn't available in this view." }); return; }
    try {
      const r = new SR(); r.interimResults = true; r.continuous = true;
      r.onresult = (e) => { let t = ''; for (let i = 0; i < e.results.length; i++) t += e.results[i][0].transcript; S.draft = t; const inp = $('input'); if (inp) inp.value = t; drawBar(); };
      r.onend = () => set({ dict: false });
      r.onerror = () => set({ dict: false, note: "Couldn't use the microphone here." });
      rec = r; r.start(); set({ dict: true, note: '' });
    } catch (err) { set({ dict: false, note: "Couldn't use the microphone here." }); }
  };
  const stopDictation = () => { try { if (rec) rec.stop(); } catch (e) {} set({ dict: false }); };

  // ---- conversation mode (the same flow as before, now on every page) ----
  const rankedVoices = () => { try { const sc = (v) => (/natural|neural/i.test(v.name) ? 6 : 0) + (/online/i.test(v.name) ? 3 : 0) + (/google/i.test(v.name) ? 2 : 0) + (/en[-_]US/i.test(v.lang) ? 1 : 0) + (v.localService ? 0 : 1); return (window.speechSynthesis.getVoices() || []).filter((v) => /^en/i.test(v.lang)).sort((a, b) => sc(b) - sc(a)); } catch (e) { return []; } };
  const speak = (text, onend) => {
    try { if (RV() && !RV().tts.failed && RV().speak(text, onend)) return; } catch (e) {}
    try { const u = new SpeechSynthesisUtterance(text); const cv = rankedVoices()[0]; if (cv) u.voice = cv; u.rate = 1.03; u.onend = onend; u.onerror = onend; window.speechSynthesis.cancel(); window.speechSynthesis.speak(u); } catch (e) { console.warn('speech failed', e && e.message); onend(); }
  };
  const talkStop = () => {
    pend = null; propose = null; // ending the conversation drops anything still waiting for a yes
    try { RV() && RV().stopListen(); RV() && RV().stopSpeak(); } catch (e) {}
    try { if (rec) { const r = rec; rec = null; r.onend = null; r.onerror = null; r.stop(); } } catch (e) {}
    try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (e) {}
  };
  const live = () => !!S.talk;
  const talkSay = (line, then) => { if (!live()) return; set({ talk: 'speaking', talkText: line }); speak(line, () => { if (S.talk === 'speaking') then(); }); };
  const afterSpoken = () => {
    const pr = propose; propose = null;
    if (pr && pr.length) { pend = pr; talkSay((pr.some((p) => p.untrusted) ? 'This came from web or file content, so check it. ' : '') + pr.map((p) => p.say || p.label).join('. ') + '. Say yes or no.', () => talkListen()); } else talkListen();
  };
  const talkConfirm = async (list) => {
    let failed = '';
    for (const p of list) { const r = await V().confirmAction(p); if (!r.ok && !failed) failed = r.message; }
    if (!live()) return;
    talkSay(failed ? "That didn't work. " + failed : 'Done.', () => talkListen());
  };
  const talkAskSlow = (text) => {
    const ok = runAsk(text, { atts: [], model: 'haiku' }, (reply, proposed) => {
      if (!live()) return;
      propose = proposed && proposed.length ? proposed : null;
      set({ talk: 'speaking', talkText: reply }); speak(reply, () => { if (S.talk === 'speaking') afterSpoken(); });
    });
    if (!ok) set({ talk: '', note: 'Still answering the last question.' });
  };
  const talkAsk = (text) => {
    // a change is waiting for Yes or No: this answer is for that. Anything else drops it and is treated as a new question.
    if (pend && pend.length) {
      const list = pend; pend = null; const yn = V().yesNo(text);
      if (yn === true) { set({ talk: 'thinking', talkText: text }); talkConfirm(list); return; }
      list.forEach((p) => V().declineAction(p));
      if (yn === false) { talkSay('Okay, nothing was changed.', () => talkListen()); return; }
    }
    set({ talk: 'thinking', talkText: text });
    const R = RV();
    if (!R || !R.ask) { talkAskSlow(text); return; }
    R.ask(text, {
      text: (t) => { if (live()) set({ talk: 'speaking', talkText: t }); },
      done: (t, proposed) => { propose = proposed && proposed.length ? proposed : null; }, // spoken conversation is not added to the chat list (it is still saved as a transcript in the vault)
      spoken: () => { if (S.talk === 'speaking') afterSpoken(); },
      timing: () => {},
      error: (msg) => { if (live()) set({ talk: '', talkText: '', note: msg }); },
      fallback: () => { if (live()) talkAskSlow(text); },
    });
  };
  const talkListenBrowser = () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { set({ talk: 'listening', talkText: '', note: "Voice isn't available in this browser. Try Chrome." }); return; }
    let heard = ''; const r = new SR(); r.lang = 'en-US'; r.interimResults = true; r.continuous = false;
    r.onresult = (e) => { heard = Array.from(e.results).map((x) => x[0].transcript).join(''); set({ talkText: heard }); };
    r.onerror = (e) => { if (rec !== r) return; rec = null; set({ talk: '', note: e.error === 'not-allowed' ? 'The microphone is blocked. Allow it in the browser.' : e.error === 'no-speech' ? '' : "Couldn't hear that." }); };
    r.onend = () => { if (rec !== r) return; rec = null; const t = heard.trim(); if (!t) { set({ talk: '' }); return; } talkAsk(t); };
    rec = r; set({ talk: 'listening', talkText: '', note: '' });
    try { r.start(); } catch (e) { rec = null; set({ talk: '', note: "Couldn't start the microphone." }); }
  };
  const talkListen = () => {
    const R = RV();
    if (!R || (R.stt.failed && !(R.nativeOn && R.nativeOn()))) { talkListenBrowser(); return; }
    set({ talk: 'listening', talkText: '', note: '' });
    R.listen({
      status: (st, p) => {
        if (!live()) return;
        if (st === 'loading') set({ note: p && p < 100 ? 'Downloading voice, first time only (' + p + '%)...' : 'Setting up voice on your graphics card, up to a minute, first time only...' });
        else if (st === 'starting') set({ note: 'Getting ready, one second...' });
        else if (st === 'listening') set({ note: '', talkText: '' });
        else if (st === 'hearing' || st === 'thinking') set({ talkText: '' });
      },
      partial: (t) => { if (live()) set({ talkText: String(t || '') }); }, // your words as you say them (the phone's own listening)
      text: (t) => {
        if (!live()) return; t = (t || '').trim();
        if (!t) { emptyN++; if (emptyN < 3) { talkListen(); return; } emptyN = 0; set({ talk: '', note: "Didn't hear anything. Tap the orb to start again." }); return; }
        emptyN = 0; talkAsk(t);
      },
      error: (code) => {
        if (!live()) return;
        if (code === 'blocked') set({ talk: '', note: 'The microphone is blocked. Allow it in the browser.' });
        else if (code === 'no-mic') set({ talk: '', note: 'No microphone found.' });
        else if (code === 'phone-stt') set({ talk: '', note: "The phone's listening didn't work. Tap the orb to try again." });
        else talkListenBrowser();
      },
    });
  };
  const toggleTalk = async () => {
    stopDictation(); talkStop();
    if (S.talk) { set({ talk: '' }); return; }
    set({ attachOpen: false, talk: 'listening', talkText: '', note: 'Getting ready, one second...' });
    const R = await loadVoice(); // voice.js is loaded the first time it is needed
    if (!S.talk) return;
    try { R && R.preload(); } catch (e) {}
    talkListen();
  };

  // ---- open / close ----
  const dotBrief = (on) => { const b = document.getElementById('lifeos-ag-btn'); if (!b) return; let d = document.getElementById('lifeos-ag-dot'); if (on && !d) { d = document.createElement('span'); d.id = 'lifeos-ag-dot'; d.style.cssText = 'position:absolute;top:2px;right:2px;width:11px;height:11px;border-radius:50%;background:#F5F5F5;border:2px solid #000000;'; b.style.position = 'fixed'; b.appendChild(d); } else if (!on && d) d.remove(); };
  const nKey = () => (S.nudges || []).map((n) => n.id).join('|');
  const refreshDot = () => dotBrief((!!S.brief && !S.briefSeen) || (!!nKey() && nKey() !== S.nudgeSeen));
  const loadNudges = () => { try { fetch('/api/nudges').then((r) => r.json()).then((j) => { S.nudges = (j && j.nudges) || []; refreshDot(); if (S.open && !S.msgs.length) drawMsgs(); }).catch(() => {}); } catch (e) {} };
  const loadBrief = () => { try { fetch('/api/brief').then((r) => r.json()).then((j) => { S.brief = j && j.today ? j.text : ''; S.briefSeen = !!(j && j.seen); refreshDot(); if (S.open && !S.msgs.length) drawMsgs(); }).catch(() => {}); } catch (e) {} };
  const open = () => {
    if (S.open) return; css(); if (S.brief && !S.briefSeen) { S.briefSeen = true; try { fetch('/api/brief/seen', { method: 'POST' }); } catch (e) {} } loadNudges(); S.nudgeSeen = nKey(); refreshDot();
    root = mkPanel(); document.body.appendChild(root); S.open = true;
    drawMsgs(); drawBar(); wire(); warm();
    loadVoice().then((R) => { try { R && R.preload(); } catch (e) {} });
  };
  const close = () => {
    stopDictation(); talkStop();
    if (root) { root.remove(); root = null; }
    orbs.length = 0;
    S.open = false; S.talk = ''; S.attachOpen = false; S.note = '';
    const b = document.getElementById('lifeos-ag-btn'); if (b) b.setAttribute('aria-expanded', 'false');
    const bb = document.getElementById('lifeos-ag-btn'); if (bb) bb.style.borderColor = '#3A3A3A';
  };
  const wire = () => {
    $('close').addEventListener('click', close);
    $('plus').addEventListener('click', () => { S.modeOpen = false; set({ attachOpen: !S.attachOpen }); drawMode(); });
    $('mode').addEventListener('click', () => { S.modeOpen = !S.modeOpen; set({ attachOpen: false }); drawMode(); });
    $('modes').addEventListener('click', (e) => { const t = e.target.closest && e.target.closest('[data-mode]'); if (!t) return; S.modeOpen = false; setMode(t.dataset.mode); });
    drawMode();
    $('menu').querySelectorAll('input').forEach((i) => i.addEventListener('change', addFiles));
    const inp = $('input'); inp.value = S.draft;
    inp.addEventListener('input', () => { S.draft = inp.value; drawBar(); });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') sendMsg(); });
    $('mic').addEventListener('click', () => (S.dict ? stopDictation() : startDictation()));
    $('go').addEventListener('click', () => (S.draft.trim() || S.atts.length ? sendMsg() : toggleTalk()));
    $('end').addEventListener('click', () => { talkStop(); set({ talk: '', note: '' }); });
    // Type while she is listening or speaking: it stops her, answers your text out loud, then she listens again
    const sendTyped = () => { const ti = $('tinput'); const t = (ti.value || '').trim(); if (!t) return; ti.value = ''; $('tin').style.display = 'none'; talkStop(); emptyN = 0; talkAsk(t); };
    $('typeb').addEventListener('click', () => { const row = $('tin'); const show = row.style.display === 'none'; row.style.display = show ? 'flex' : 'none'; if (show) $('tinput').focus(); });
    $('tsend').addEventListener('click', sendTyped);
    $('tinput').addEventListener('keydown', (e) => { if (e.key === 'Enter') sendTyped(); });
    $('new').addEventListener('click', () => { if (S.msgs.some((m) => m.pending)) return; S.msgs = []; save(); try { V() && V().newChat && V().newChat(); } catch (e) {} drawMsgs(); drawBar(); });
    $('orb').addEventListener('click', () => {
      if (S.talk === 'listening') { try { if (rec) rec.stop(); else if (RV()) RV().finishListen(); } catch (e) {} }
      else if (S.talk === 'speaking') { talkStop(); talkListen(); }
    });
    $('msgs').addEventListener('click', (e) => {
      const t = e.target.closest('button'); if (!t) return;
      if (t.dataset.nd) { const id = t.dataset.nd; S.nudges = (S.nudges || []).filter((n) => n.id !== id); try { fetch('/api/nudges/dismiss', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id }) }); } catch (e) {} drawMsgs(); return; }
      if (t.dataset.brief) { runAsk(t.dataset.brief, { atts: [], model: '' }); return; }
      if (t.dataset.q) { S.draft = t.dataset.q; $('input').value = S.draft; drawBar(); $('input').focus(); return; }
      if (t.dataset.yes) { const [a, b] = t.dataset.yes.split(',').map(Number); cardYes(a, b); return; }
      if (t.dataset.no) { const [a, b] = t.dataset.no.split(',').map(Number); cardNo(a, b); }
    });
    $('atts').addEventListener('click', (e) => { const t = e.target.closest('button[data-rm]'); if (t) { S.atts.splice(Number(t.dataset.rm), 1); drawBar(); } });
  };

  // ---- mount: the round button on every page (re-added if a page redraw ever removes it) ----
  const mount = () => {
    try {
      if (/^\/(?:index|login)/.test(location.pathname)) return;
      css();
      if (!document.getElementById('lifeos-ag-btn')) { document.body.appendChild(mkButton()); loadBrief(); loadNudges(); setInterval(loadNudges, 5 * 60 * 1000); }
    } catch (e) { console.error(e); }
  };
  window.lifeosAgent = { open: () => { mount(); open(); }, close, state: S, choice, syncLabel };
  load();
  const later = () => { mount(); setTimeout(mount, 800); setTimeout(mount, 2500); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', later); else later();
})();
