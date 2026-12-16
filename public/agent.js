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
  const TALK = { listening: ['Listening', "Speak when you're ready.", '3px solid #F5F5F5', 'rgba(245,245,245,0.14)', '34px', 'Done speaking'], thinking: ['Working', 'Working on it.', '1.5px solid #6A6A6A', 'rgba(245,245,245,0.05)', '14px', 'Working'], speaking: ['Speaking', 'Tap Interrupt to stop her.', '3px solid #B5B5B5', 'rgba(245,245,245,0.1)', '24px', 'Interrupt'] };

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

  // ---- drawing ----
  const css = () => {
    if (document.getElementById('lifeos-ag-css')) return;
    const st = document.createElement('style'); st.id = 'lifeos-ag-css';
    st.textContent = '@keyframes lifeosAgIn{0%{opacity:0;transform:translateY(28px) scale(.8);filter:blur(10px)}60%{opacity:1;transform:translateY(-4px) scale(1.015);filter:blur(0)}100%{opacity:1;transform:none;filter:none}}@media (prefers-reduced-motion:reduce){#lifeos-ag-panel{animation:none!important}}#lifeos-ag-panel button,#lifeos-ag-btn{font-family:inherit}#lifeos-ag-input::placeholder{color:#8A8A8A}';
    document.head.appendChild(st);
  };
  const BTN = 'width:44px;height:44px;flex:0 0 44px;border-radius:12px;display:flex;align-items:center;justify-content:center;cursor:pointer;background:#222222;border:1px solid #333;color:#D0D0D0;';
  const PILL = 'min-height:36px;padding:0 14px;border-radius:999px;background:#222222;border:1px solid #333;cursor:pointer;font-size:13px;color:#D0D0D0;';
  // Which agent the round button opens: Renee (our panel) or Claude Duet (the Claude app). Chosen in Settings, kept on this device.
  const choice = () => { try { return localStorage.getItem('lifeos.agent') === 'duet' ? 'duet' : 'renee'; } catch (e) { return 'renee'; } };
  const openDuet = () => {
    const web = 'https://claude.ai/';
    if (window.__LIFEOS_APP === 'android' && window.ReactNativeWebView) location.href = 'intent://#Intent;package=com.anthropic.claude;S.browser_fallback_url=' + encodeURIComponent(web) + ';end';
    else window.open(web, '_blank', 'noopener');
  };
  const syncLabel = () => { const b = document.getElementById('lifeos-ag-btn'); if (b) b.setAttribute('aria-label', choice() === 'duet' ? 'Open Claude Duet' : 'Open agent (hold to talk)'); };
  const mkButton = () => {
    const b = document.createElement('button'); b.type = 'button'; b.id = 'lifeos-ag-btn'; b.setAttribute('aria-label', 'Open agent (hold to talk)'); b.setAttribute('aria-expanded', 'false');
    b.style.cssText = 'position:fixed;' + (phone ? 'left:50%;margin-left:-26px;bottom:22px;' : 'right:28px;bottom:28px;') + 'width:52px;height:52px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:#000000;border:1.5px solid #3A3A3A;cursor:pointer;touch-action:none;user-select:none;-webkit-user-select:none;box-shadow:0 6px 18px rgba(0,0,0,0.6);z-index:30;padding:0;';
    b.innerHTML = '<span style="width:12px;height:12px;border-radius:50%;background:#F5F5F5;"></span>';
    b.addEventListener('contextmenu', (e) => e.preventDefault());
    b.addEventListener('pointerdown', () => { longHit = false; if (choice() === 'duet') return; clearTimeout(longT); longT = setTimeout(() => { longHit = true; startDictation(); }, 550); });
    const up = () => { clearTimeout(longT); if (longHit) stopDictation(); };
    b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up);
    b.addEventListener('click', () => { if (choice() === 'duet') { openDuet(); return; } if (longHit) { longHit = false; return; } S.open ? close() : open(); });
    b.setAttribute('aria-label', choice() === 'duet' ? 'Open Claude Duet' : 'Open agent (hold to talk)');
    return b;
  };
  const mkPanel = () => {
    const p = document.createElement('section'); p.id = 'lifeos-ag-panel'; p.setAttribute('aria-label', 'Agent');
    p.style.cssText = 'position:fixed;' + (phone ? 'left:12px;right:12px;top:56px;bottom:96px;transform-origin:50% 100%;' : 'right:28px;bottom:96px;width:420px;height:560px;max-height:calc(100vh - 128px);transform-origin:100% 100%;') + 'animation:lifeosAgIn .5s cubic-bezier(.34,1.4,.64,1) backwards;display:flex;flex-direction:column;box-sizing:border-box;border-radius:20px;background:#1A1A1A;border:1px solid #2E2E2E;box-shadow:0 16px 48px rgba(0,0,0,0.6);z-index:45;overflow:hidden;font-family:inherit;';
    p.innerHTML =
      '<div style="display:flex;align-items:center;justify-content:space-between;padding:6px 8px 6px 16px;border-bottom:1px solid #262626;"><span style="display:flex;align-items:center;gap:10px;font-family:\'Space Grotesk\',sans-serif;font-weight:600;font-size:15px;color:#F5F5F5;"><span style="width:8px;height:8px;border-radius:50%;background:#F5F5F5;"></span>R.E.N.E.E.</span>' +
      '<button type="button" id="lifeos-ag-close" aria-label="Close agent" style="width:44px;height:44px;display:flex;align-items:center;justify-content:center;background:none;border:0;cursor:pointer;color:#B5B5B5;">' + ICON.x + '</button></div>' +
      '<div id="lifeos-ag-msgs" style="flex:1;min-height:0;overflow-y:auto;padding:14px 16px;display:flex;flex-direction:column;gap:10px;"></div>' +
      '<p id="lifeos-ag-note" style="padding:0 16px 8px;margin:0;font-size:12.5px;color:#B5B5B5;display:none;"></p>' +
      '<div id="lifeos-ag-menu" role="menu" aria-label="Attach" style="position:absolute;left:12px;bottom:64px;z-index:3;min-width:190px;padding:6px 0;border-radius:14px;background:#222222;border:1px solid #333;box-shadow:0 10px 30px rgba(0,0,0,0.6);display:none;">' +
      [['cam', 'Take photo', 'image/*', ' capture="environment"'], ['pic', 'Photos', 'image/*', ''], ['file', 'Files', '', '']].map((r) => '<label style="display:flex;align-items:center;gap:12px;min-height:44px;padding:0 14px;cursor:pointer;font-size:14px;color:#E0E0E0;">' + ICON[r[0]] + r[1] + '<input type="file" ' + (r[2] ? 'accept="' + r[2] + '"' : '') + r[3] + ' style="display:none;"></label>').join('') + '</div>' +
      '<div id="lifeos-ag-atts" style="display:none;flex-wrap:wrap;gap:6px;padding:8px 12px 0;border-top:1px solid #262626;"></div>' +
      '<div style="display:flex;align-items:center;gap:8px;padding:10px 12px 12px;border-top:1px solid #262626;">' +
      '<button type="button" id="lifeos-ag-plus" aria-label="Attach photo or file" aria-expanded="false" style="' + BTN + '">' + ICON.plus + '</button>' +
      '<input type="text" id="lifeos-ag-input" aria-label="Message the agent" placeholder="Ask R.E.N.E.E." autocomplete="off" style="flex:1;min-width:0;height:44px;box-sizing:border-box;padding:0 14px;border-radius:12px;background:#222222;border:1px solid #333;color:#F5F5F5;font-size:16px;font-family:inherit;">' +
      '<button type="button" id="lifeos-ag-mic" aria-label="Voice input" aria-pressed="false" style="' + BTN + '">' + ICON.mic + '</button>' +
      '<button type="button" id="lifeos-ag-go" aria-label="Conversation mode" style="width:44px;height:44px;flex:0 0 44px;border-radius:12px;display:flex;align-items:center;justify-content:center;cursor:pointer;background:#EDEDED;border:0;color:#121212;">' + ICON.wave + '</button></div>' +
      '<div id="lifeos-ag-talk" style="display:none;position:absolute;left:0;right:0;top:57px;bottom:0;z-index:4;flex-direction:column;align-items:center;justify-content:center;gap:18px;padding:24px;background:#1A1A1A;box-sizing:border-box;">' +
      '<button type="button" id="lifeos-ag-orb" style="width:112px;height:112px;border-radius:50%;display:flex;align-items:center;justify-content:center;cursor:pointer;background:#000000;padding:0;"><span id="lifeos-ag-dot" style="border-radius:50%;background:#F5F5F5;"></span></button>' +
      '<span id="lifeos-ag-tlabel" style="font-family:\'Space Grotesk\',sans-serif;font-weight:600;font-size:17px;color:#F5F5F5;"></span>' +
      '<span id="lifeos-ag-tcap" style="max-width:300px;max-height:110px;overflow-y:auto;text-align:center;font-size:13.5px;line-height:1.45;color:#A8A8A8;"></span>' +
      '<span id="lifeos-ag-tnote" style="font-size:12.5px;color:#B5B5B5;text-align:center;"></span>' +
      '<button type="button" id="lifeos-ag-end" style="min-height:44px;padding:0 22px;border-radius:999px;background:#222222;border:1px solid #333;cursor:pointer;font-size:14px;color:#E0E0E0;">End</button></div>';
    return p;
  };
  const bubble = (m) => {
    const u = m.role === 'user';
    return '<div style="align-self:' + (u ? 'flex-end' : 'flex-start') + ';max-width:85%;padding:9px 13px;border-radius:14px;font-size:14px;line-height:1.45;background:' + (u ? '#EDEDED' : '#222222') + ';color:' + (u ? '#121212' : '#B5B5B5') + ';white-space:pre-wrap;overflow-wrap:anywhere;">' + esc(m.text) + '</div>';
  };
  const card = (mi, pi, p) => {
    const res = p.state === 'working' ? 'Working…' : p.state === 'done' ? 'Done.' : p.state === 'declined' ? 'Not done.' : (p.note || "That didn't work.");
    return '<div role="group" aria-label="Proposed change" style="align-self:flex-start;max-width:85%;box-sizing:border-box;padding:11px 13px;border-radius:14px;background:#1A1A1A;border:1px solid #333;display:flex;flex-direction:column;gap:9px;"><span style="font-size:13.5px;line-height:1.45;color:#E6E6E6;overflow-wrap:anywhere;">' + esc(p.label) + '</span>' + (p.untrusted && p.state === 'pending' ? '<span style="font-size:12px;line-height:1.4;color:#E0A800;">This came from web or file content, not only from you. Check it before you say Yes.</span>' : '') +
      (p.state === 'pending' ? '<div style="display:flex;gap:8px;"><button type="button" data-yes="' + mi + ',' + pi + '" style="min-height:40px;min-width:76px;padding:0 18px;border-radius:999px;border:0;background:#F5F5F5;color:#121212;font-size:14px;font-weight:700;cursor:pointer;">Yes</button><button type="button" data-no="' + mi + ',' + pi + '" style="min-height:40px;min-width:76px;padding:0 18px;border-radius:999px;background:#222222;border:1px solid #333;color:#D0D0D0;font-size:14px;cursor:pointer;">No</button></div>'
        : '<span style="font-size:12.5px;color:#8A8A8A;">' + esc(res) + '</span>') + '</div>';
  };
  const drawMsgs = () => {
    const box = $('msgs'); if (!box) return;
    const atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
    let h = '';
    if (!S.msgs.length) {
      h = '<div style="margin:auto 0;display:flex;flex-direction:column;gap:12px;"><p style="margin:0;font-size:14px;line-height:1.5;color:#A8A8A8;">Ask about your vault, or have it search the web. Add photos and files with +.</p><div style="display:flex;flex-wrap:wrap;gap:8px;">' +
        ["What's due today?", 'Plan my day', 'Summarize this week'].map((q) => '<button type="button" data-q="' + esc(q) + '" style="' + PILL + '">' + esc(q) + '</button>').join('') + '</div></div>';
    } else S.msgs.forEach((m, mi) => { h += bubble(m); (m.proposed || []).forEach((p, pi) => { h += card(mi, pi, p); }); });
    box.innerHTML = h;
    if (atEnd || S.msgs.some((m) => m.pending)) box.scrollTop = box.scrollHeight;
  };
  const drawBar = () => {
    if (!root) return;
    const hasDraft = !!S.draft.trim() || S.atts.length > 0;
    const go = $('go'); go.innerHTML = hasDraft ? ICON.send : ICON.wave; go.setAttribute('aria-label', hasDraft ? 'Send' : 'Conversation mode');
    const mic = $('mic'); mic.style.background = S.dict ? '#EDEDED' : '#222222'; mic.style.color = S.dict ? '#121212' : '#D0D0D0'; mic.setAttribute('aria-pressed', String(S.dict));
    $('input').placeholder = S.dict ? 'Listening…' : 'Ask R.E.N.E.E.';
    $('menu').style.display = S.attachOpen ? 'block' : 'none'; $('plus').setAttribute('aria-expanded', String(S.attachOpen));
    const ab = $('atts'); ab.style.display = S.atts.length ? 'flex' : 'none';
    ab.innerHTML = S.atts.map((a, i) => '<span style="display:inline-flex;align-items:center;gap:4px;max-width:100%;min-height:32px;padding:0 4px 0 12px;border-radius:999px;background:#222222;border:1px solid #333;font-size:12.5px;color:#D0D0D0;"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + esc(a.name) + '</span><button type="button" data-rm="' + i + '" aria-label="Remove attachment" style="width:28px;height:28px;display:flex;align-items:center;justify-content:center;background:none;border:0;cursor:pointer;color:#9A9A9A;padding:0;">' + ICON.x.replace('width="16" height="16"', 'width="12" height="12"') + '</button></span>').join('');
    const n = $('note'); n.textContent = S.note; n.style.display = S.note && !S.talk ? 'block' : 'none';
    const t = $('talk'); t.style.display = S.talk ? 'flex' : 'none';
    if (S.talk) {
      const tv = TALK[S.talk] || TALK.listening, orb = $('orb');
      orb.style.border = tv[2]; orb.style.boxShadow = '0 0 0 8px ' + tv[3]; orb.setAttribute('aria-label', tv[5]);
      $('dot').style.width = tv[4]; $('dot').style.height = tv[4];
      $('tlabel').textContent = tv[0]; $('tcap').textContent = (S.talkText || '').trim() || tv[1]; $('tnote').textContent = S.note;
    }
    const b = $('btn') || document.getElementById('lifeos-ag-btn');
    if (b) { b.style.borderColor = S.dict ? '#F5F5F5' : '#3A3A3A'; b.setAttribute('aria-expanded', String(S.open)); }
  };
  const set = (o) => { Object.assign(S, o); drawBar(); };

  // ---- chat ----
  const runAsk = (text, opts, after) => {
    if (S.msgs.some((m) => m.pending)) return false;
    const prompt = 'My LifeOS vault is attached. Before anything else, read AGENTS.md at its root and follow it. Then read whatever else you need from the vault. Never invent data. My request: ' + text;
    const names = (opts.atts || []).map((a) => a.name);
    S.msgs.push({ role: 'user', text: text + (names.length ? '\n[' + names.join(', ') + ']' : '') }, { role: 'agent', text: 'Reading your vault…', pending: true });
    S.draft = ''; S.atts = []; S.attachOpen = false; const inp = $('input'); if (inp) inp.value = '';
    drawMsgs(); drawBar();
    const done = (reply, proposed) => {
      const k = S.msgs.findIndex((m) => m.pending); const msg = { role: 'agent', text: reply, proposed: (proposed || []).map((p) => ({ ...p, state: 'pending' })) };
      if (k >= 0) S.msgs[k] = msg; else S.msgs.push(msg);
      save(); drawMsgs(); if (after) after(reply, proposed || []);
    };
    const live = (t, status) => { const k = S.msgs.findIndex((m) => m.pending); if (k < 0) return; const nt = t || (status ? status + '…' : ''); if (!nt || S.msgs[k].text === nt) return; S.msgs[k] = { ...S.msgs[k], text: nt }; drawMsgs(); };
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
  const open = () => {
    if (S.open) return; css();
    root = mkPanel(); document.body.appendChild(root); S.open = true;
    drawMsgs(); drawBar(); wire(); warm();
    loadVoice().then((R) => { try { R && R.preload(); } catch (e) {} });
  };
  const close = () => {
    stopDictation(); talkStop();
    if (root) { root.remove(); root = null; }
    S.open = false; S.talk = ''; S.attachOpen = false; S.note = '';
    const b = document.getElementById('lifeos-ag-btn'); if (b) b.setAttribute('aria-expanded', 'false');
    const bb = document.getElementById('lifeos-ag-btn'); if (bb) bb.style.borderColor = '#3A3A3A';
  };
  const wire = () => {
    $('close').addEventListener('click', close);
    $('plus').addEventListener('click', () => set({ attachOpen: !S.attachOpen }));
    $('menu').querySelectorAll('input').forEach((i) => i.addEventListener('change', addFiles));
    const inp = $('input'); inp.value = S.draft;
    inp.addEventListener('input', () => { S.draft = inp.value; drawBar(); });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') sendMsg(); });
    $('mic').addEventListener('click', () => (S.dict ? stopDictation() : startDictation()));
    $('go').addEventListener('click', () => (S.draft.trim() || S.atts.length ? sendMsg() : toggleTalk()));
    $('end').addEventListener('click', () => { talkStop(); set({ talk: '', note: '' }); });
    $('orb').addEventListener('click', () => {
      if (S.talk === 'listening') { try { if (rec) rec.stop(); else if (RV()) RV().finishListen(); } catch (e) {} }
      else if (S.talk === 'speaking') { talkStop(); talkListen(); }
    });
    $('msgs').addEventListener('click', (e) => {
      const t = e.target.closest('button'); if (!t) return;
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
      if (!document.getElementById('lifeos-ag-btn')) document.body.appendChild(mkButton());
    } catch (e) { console.error(e); }
  };
  window.lifeosAgent = { open: () => { mount(); if (choice() === 'duet') openDuet(); else open(); }, close, state: S, choice, syncLabel };
  load();
  const later = () => { mount(); setTimeout(mount, 800); setTimeout(mount, 2500); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', later); else later();
})();
