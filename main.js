/* ===========================================================
   Socketsuii - WebSocket Playground
   =========================================================== */

document.addEventListener('DOMContentLoaded', () => {
  const state = {
    ws: null,
    lastSendTime: null,
    lastHeartbeat: null,
    hbTimer: null,
    hbChecker: null,
    dropCount: 0,
    lastCloseCode: null,
    logStore: [],           // {ts,type,text,meta}
    templates: [],          // current active templates (profile-scoped)
    sim: {
      clients: [],
      running: false,
      stats: { connected:0, failed:0, sent:0, active:0 }
    },
    profiles: JSON.parse(localStorage.getItem('ws_profiles') || '[]'),
    activeProfileIndex: null
  };


  const DOM = {};
  function initDOM() {
    // left controls
    DOM.url = document.getElementById('url');
    DOM.protocols = document.getElementById('protocols');
    DOM.autoReconnect = document.getElementById('autoReconnect');
    DOM.connectBtn = document.getElementById('connectBtn');
    DOM.disconnectBtn = document.getElementById('disconnectBtn');
    DOM.sendBtn = document.getElementById('sendBtn');
    DOM.sendJsonBtn = document.getElementById('sendJsonBtn');
    DOM.message = document.getElementById('message');
    DOM.clearLogsBtn = document.getElementById('clearLogsBtn');

    // simulator
    DOM.simClients = document.getElementById('simClients');
    DOM.simRamp = document.getElementById('simRamp');
    DOM.simMsgs = document.getElementById('simMsgs');
    DOM.simInterval = document.getElementById('simInterval');
    DOM.simStart = document.getElementById('simStart');
    DOM.simStop = document.getElementById('simStop');
    DOM.simConnected = document.getElementById('simConnected');
    DOM.simFailed = document.getElementById('simFailed');
    DOM.simSent = document.getElementById('simSent');
    DOM.simActive = document.getElementById('simActive');

    // logs & stats
    DOM.logs = document.getElementById('logs');
    DOM.autoScroll = document.getElementById('autoScroll');
    DOM.protoOut = document.getElementById('protoOut');
    DOM.latOut = document.getElementById('latOut');
    DOM.closeOut = document.getElementById('closeOut');
    DOM.dropOut = document.getElementById('dropOut');

    // templates
    DOM.tpls = document.getElementById('tpls');
    DOM.newTpl = document.getElementById('newTpl');
    DOM.addTpl = document.getElementById('addTpl');

    // downloads
    DOM.downloadJson = document.getElementById('downloadJson');
    DOM.downloadTxt = document.getElementById('downloadTxt');

    // sidebar
    DOM.sidebarToggle = document.getElementById('sidebarToggle');
    DOM.sidebar = document.getElementById('sidebar');
    DOM.sidebarClose = document.getElementById('sidebarClose');
    DOM.profileList = document.getElementById('profileList');
    DOM.pName = document.getElementById('pName');
    DOM.pUrl = document.getElementById('pUrl');
    DOM.pProt = document.getElementById('pProt');
    DOM.pAuto = document.getElementById('pAuto');
    DOM.pMsg = document.getElementById('pMsg');
    DOM.saveProfile = document.getElementById('saveProfile');

    // debug
    DOM.dbg = document.getElementById('debug');
    DOM.dbgConn = document.getElementById('dbgConn');
    DOM.dbgProto = document.getElementById('dbgProto');
    DOM.dbgLat = document.getElementById('dbgLat');
    DOM.dbgClose = document.getElementById('dbgClose');
  }

  /* ============================
     Utilities: logging and UI
     ============================ */
function addLog(type, text, meta = {}) {
  const ts = Date.now();
  const entry = { ts, type, text: String(text), meta };
  state.logStore.push(entry);

  const MAX_LEN = 700;
  const isLong = text.length > MAX_LEN;
  const shortText = isLong ? text.slice(0, MAX_LEN) + "..." : text;

  const line = document.createElement("div");
  line.className = "log-line";

  // Badge
  const badge = document.createElement("div");
  badge.className =
    "badge " +
    (type === "sent"
      ? "info"
      : type === "recv"
      ? "ok"
      : type === "err"
      ? "err"
      : "info");
  badge.textContent = type.toUpperCase();

  // Meta text
  const metaSpan = document.createElement("div");
  metaSpan.className = "small muted";
  metaSpan.style.marginTop = "6px";
  metaSpan.textContent =
    `[${new Date(ts).toLocaleTimeString()}] ` + (meta.note || "");

  // CONTENT wrapper (scrollable when expanded)
  const contentWrapper = document.createElement("div");
  contentWrapper.style.marginTop = "6px";
  contentWrapper.style.position = "relative";

  // PRE element
  const content = document.createElement("pre");
  content.style.margin = "0";
  content.style.whiteSpace = "pre-wrap";
  content.style.wordBreak = "break-word";
  content.textContent = shortText;

  contentWrapper.appendChild(content);

  // --- SHOW MORE / SCROLLABLE FULL CONTENT (the best thing about this tool :P) ---
  if (isLong) {
    const btn = document.createElement("span");
    btn.textContent = "  Show more";
    btn.style.color = "#0b84ff";
    btn.style.cursor = "pointer";
    btn.style.fontWeight = "bold";
    btn.style.marginLeft = "6px";

    let expanded = false;

    btn.onclick = () => {
      expanded = !expanded;

      if (expanded) {
        // expand + add scroll
        content.textContent = text;
        contentWrapper.style.maxHeight = "190px";
        contentWrapper.style.overflowY = "auto";
        btn.textContent = "  Show less";
      } else {
        // collapse
        content.textContent = shortText;
        contentWrapper.style.maxHeight = "none";
        contentWrapper.style.overflowY = "visible";
        btn.textContent = "  Show more";
      }
    };

    contentWrapper.appendChild(btn);
  }

  line.appendChild(badge);
  line.appendChild(metaSpan);
  line.appendChild(contentWrapper);

  DOM.logs.appendChild(line);

  if (DOM.autoScroll.checked) {
    DOM.logs.scrollTop = DOM.logs.scrollHeight;
  }
}

  function clearLogs() {
    DOM.logs.innerHTML = '';
    state.logStore = [];
  }

  function setConnectionBadge(connected) {
    const connBadge = document.getElementById('connBadge');
    const dbgConn = DOM.dbgConn;
    if (connected) {
      connBadge.textContent = 'CONNECTED';
      connBadge.className = 'badge ok';
      if (dbgConn) dbgConn.textContent = 'CONNECTED';
    } else {
      connBadge.textContent = 'DISCONNECTED';
      connBadge.className = 'badge info';
      if (dbgConn) dbgConn.textContent = 'DISCONNECTED';
    }
  }

  function updateStatsUI(latency = null) {
    DOM.latOut.textContent = latency ? latency + 'ms' : '-';
    DOM.dbgLat && (DOM.dbgLat.textContent = latency ? latency + 'ms' : '-');
    DOM.protoOut.textContent = (state.ws && state.ws.protocol) ? state.ws.protocol : '-';
    DOM.dbgProto && (DOM.dbgProto.textContent = (state.ws && state.ws.protocol) ? state.ws.protocol : '-');
    DOM.closeOut.textContent = state.lastCloseCode ?? '-';
    DOM.dropOut.textContent = state.dropCount;
  }

  /* ============================
     Main WebSocket Connection
     ============================ */
  function initMainConnection() {
    DOM.connectBtn.addEventListener('click', connectMain);
    DOM.disconnectBtn.addEventListener('click', disconnectMain);
    DOM.sendBtn.addEventListener('click', sendMain);
    DOM.sendJsonBtn.addEventListener('click', () => {
      try {
        DOM.message.value = JSON.stringify(JSON.parse(DOM.message.value), null, 2);
      } catch (e) {}
      sendMain();
    });

    DOM.clearLogsBtn.addEventListener('click', clearLogs);
  }

  function connectMain() {
    if (state.ws && (state.ws.readyState === 0 || state.ws.readyState === 1)) {
      addLog('warn', 'Already connected or connecting');
      return;
    }
    const url = DOM.url.value.trim();
    if (!url) { addLog('err', 'URL empty'); return; }
    const requested = DOM.protocols.value.split(',').map(s => s.trim()).filter(Boolean);

    try {
      state.ws = new WebSocket(url, requested);
    } catch (e) {
      addLog('err', 'WebSocket constructor error: ' + e.message);
      return;
    }

    addLog('info', 'Connecting to ' + url);
    state.ws.onopen = () => {
      addLog('info', 'Connected');
      setConnectionBadge(true);
      DOM.sendBtn.disabled = false;
      DOM.sendJsonBtn.disabled = false;
      DOM.disconnectBtn.disabled = false;
      DOM.connectBtn.disabled = true;

      state.lastCloseCode = null;

      // update stats/protocol immediately
      updateStatsUI(0);
      DOM.protoOut.textContent = state.ws.protocol || '-';
      if (DOM.dbgProto) DOM.dbgProto.textContent = state.ws.protocol || '-';

      if (requested.length && !requested.includes(state.ws.protocol)) {
        addLog('warn', `Server selected unexpected protocol: "${state.ws.protocol || 'none'}"`);
      } else {
        addLog('info', `Protocol: ${state.ws.protocol || 'none'}`);
      }
      state.lastHeartbeat = Date.now();
      initHeartbeat(); // start heartbeat monitor for main connection
    };

    state.ws.onmessage = (ev) => {
      const data = (typeof ev.data === 'string') ? ev.data : '[binary]';
      state.lastHeartbeat = Date.now();

      let latency = null;
      if (ev.data !== '__ws_tester_ping__' && state.lastSendTime) {
        latency = Date.now() - state.lastSendTime;
        state.lastSendTime = null;
      }

      addLog('recv', data, { note: latency ? `latency ${latency}ms` : '' });
      updateStatsUI(latency);
    };

    state.ws.onerror = (err) => {
      addLog('err', 'WebSocket error (see console)');
      console.error('ws error', err);
    };

    state.ws.onclose = (ev) => {
      addLog('err', `Closed — code: ${ev.code}, reason: ${ev.reason || 'none'}`);
      state.lastCloseCode = ev.code;
      setConnectionBadge(false);
      DOM.sendBtn.disabled = true;
      DOM.sendJsonBtn.disabled = true;
      DOM.disconnectBtn.disabled = true;
      DOM.connectBtn.disabled = false;
      updateStatsUI(null);
      // autoreconnect
      if (DOM.autoReconnect.checked) {
        addLog('info', 'Auto-reconnect scheduled in 1.5s');
        setTimeout(() => connectMain(), 1500);
      }
    };
  }

  function disconnectMain() {
    if (!state.ws) return;
    try { state.ws.close(); } catch (e) {}
    clearInterval(state.hbTimer); clearInterval(state.hbChecker);
    setConnectionBadge(false);
  }

  function sendMain() {
    if (!state.ws || state.ws.readyState !== 1) { addLog('err', 'Not connected'); return; }
    let payload = DOM.message.value;
    try {
      payload = (typeof payload === 'string') ? payload : String(payload);
      state.ws.send(payload);
      state.lastSendTime = Date.now();
      addLog('sent', payload);
    } catch (e) {
      addLog('err', 'Send failed: ' + e.message);
    }
  }


  function initHeartbeat() {
    clearInterval(state.hbTimer); clearInterval(state.hbChecker);
    state.hbTimer = setInterval(() => {
      if (state.ws && state.ws.readyState === 1) {
        try { state.ws.send('__ws_tester_ping__'); } catch (e) {}
      }
    }, 10000);
    state.hbChecker = setInterval(() => {
      if (!state.lastHeartbeat) return;
      const age = Date.now() - state.lastHeartbeat;
      if (age > 20000) {
        state.dropCount++;
        addLog('warn', 'Network silence >20s: possible drop');
        updateStatsUI(null);
      }
    }, 4000);
  }


  function initTemplates() {
    DOM.addTpl.addEventListener('click', () => {
      const v = DOM.newTpl.value;
      if (!v || !v.trim()) return;
      // add to active templates
      state.templates.unshift(v);
      // persist to active profile if exists
      if (state.activeProfileIndex !== null && state.profiles[state.activeProfileIndex]) {
        state.profiles[state.activeProfileIndex].templates = state.templates;
        localStorage.setItem('ws_profiles', JSON.stringify(state.profiles));
      }
      DOM.newTpl.value = '';
      renderTemplates();
    });
    renderTemplates();
  }

  function renderTemplates() {
    DOM.tpls.innerHTML = '';
    if (!state.templates || state.templates.length === 0) {
      const hint = document.createElement('div');
      hint.className = 'small muted';
      hint.textContent = state.activeProfileIndex === null ? 'No active profile selected.' : 'No templates yet for this profile.';
      DOM.tpls.appendChild(hint);
      return;
    }

    state.templates.forEach((t, idx) => {
      const wrapper = document.createElement('div');
      wrapper.className = 'tpl-item';
      // left: content
      const content = document.createElement('pre');
      content.style.flex = '1';
      content.style.margin = '0';
      content.textContent = t;
      // actions
      const actions = document.createElement('div');
      actions.className = 'tpl-actions';
      const sendBtn = document.createElement('button');
      sendBtn.className = 'small';
      sendBtn.textContent = 'Send';
      sendBtn.onclick = () => { DOM.message.value = t; sendMain(); };
      const delBtn = document.createElement('button');
      delBtn.className = 'secondary small';
      delBtn.textContent = 'Del';
      delBtn.onclick = () => {
        if (!confirm('Delete this template?')) return;
        state.templates.splice(idx, 1);
        if (state.activeProfileIndex !== null && state.profiles[state.activeProfileIndex]) {
          state.profiles[state.activeProfileIndex].templates = state.templates;
          localStorage.setItem('ws_profiles', JSON.stringify(state.profiles));
        }
        renderTemplates();
      };
      actions.appendChild(sendBtn);
      actions.appendChild(delBtn);
      wrapper.appendChild(content);
      wrapper.appendChild(actions);
      DOM.tpls.appendChild(wrapper);
    });
  }

  /* ============================
     Simulator
     ============================ */
  function initSimulator() {
    DOM.simStart.addEventListener('click', simStart);
    DOM.simStop.addEventListener('click', simStop);
  }

  async function simStart() {
    if (state.sim.running) return;
    state.sim.running = true;
    DOM.simStart.disabled = true; DOM.simStop.disabled = false;
    state.sim.clients = [];
    state.sim.stats = { connected:0, failed:0, sent:0, active:0 };
    updateSimUi();

    const total = Math.max(1, parseInt(DOM.simClients.value || '10'));
    const ramp = Math.max(0, parseInt(DOM.simRamp.value || '50'));
    const msgsPerClient = Math.max(1, parseInt(DOM.simMsgs.value || '1'));
    const interval = Math.max(0, parseInt(DOM.simInterval.value || '200'));
    const url = DOM.url.value.trim();
    const prot = DOM.protocols.value.split(',').map(s=>s.trim()).filter(Boolean);

    addLog('info', `Simulator starting: ${total} clients, ${msgsPerClient} msgs/client, ramp ${ramp}ms`);

    for (let i=0; i<total && state.sim.running; i++) {
      await new Promise(res => setTimeout(res, ramp));

      const client = { id: i, ws: null, sent: 0, connected: false };
      state.sim.clients.push(client);
      state.sim.stats.active = state.sim.clients.length;
      updateSimUi();

      try {
        client.ws = new WebSocket(url, prot);
      } catch (e) {
        state.sim.stats.failed++; updateSimUi();
        addLog('err', `Sim client ${i} connect error: ${e.message}`);
        continue;
      }

      client.ws.onopen = () => {
        client.connected = true;
        state.sim.stats.connected++; updateSimUi();
        addLog('info', `Sim ${i} connected`);
        (async function sendLoop() {
          for (let m=0; m<msgsPerClient && state.sim.running; m++) {
            const payload = DOM.message.value || '{}';
            try {
              client.ws.send(payload);
              client.sent++;
              state.sim.stats.sent++;
              addLog('sent', `Sim ${i} -> ${payload}`);
              updateSimUi();
            } catch (e) {
              state.sim.stats.failed++; addLog('err', `Sim ${i} send error: ${e.message}`); updateSimUi();
            }
            await new Promise(res => setTimeout(res, interval));
          }
          try { client.ws.close(); } catch(e){}
        })();
      };

      client.ws.onmessage = (ev) => {
      };
      client.ws.onerror = () => {
        state.sim.stats.failed++; updateSimUi();
        addLog('err', `Sim ${i} error`);
      };
      client.ws.onclose = () => {
        client.connected = false;
        state.sim.stats.active = state.sim.clients.filter(c => c.connected).length;
        updateSimUi();
      };
    }

    addLog('info', 'Simulator ramp finished (or stopped)');
  }

  function simStop() {
    state.sim.running = false;
    DOM.simStart.disabled = false; DOM.simStop.disabled = true;
    state.sim.clients.forEach(c => { try { if (c.ws) c.ws.close(); } catch(e) {} });
    state.sim.clients = [];
    state.sim.stats.active = 0;
    updateSimUi();
    addLog('info', 'Simulator stopped');
  }

  function updateSimUi() {
    DOM.simConnected.textContent = state.sim.stats.connected;
    DOM.simFailed.textContent = state.sim.stats.failed;
    DOM.simSent.textContent = state.sim.stats.sent;
    DOM.simActive.textContent = state.sim.clients.filter(c => c.connected).length;
  }


  function initSidebar() {
    DOM.sidebarToggle.addEventListener('click', () => DOM.sidebar.classList.add('open'));
    DOM.sidebarClose.addEventListener('click', () => DOM.sidebar.classList.remove('open'));
    renderProfiles();

    DOM.saveProfile.addEventListener('click', () => {
      const p = {
        name: DOM.pName.value.trim(),
        url: DOM.pUrl.value.trim(),
        prot: DOM.pProt.value.trim(),
        auto: DOM.pAuto.checked,
        msg: DOM.pMsg.value.trim(),
        templates: []
      };
      if (!p.name || !p.url) { alert('Name and URL required'); return; }
      state.profiles.unshift(p);
      localStorage.setItem('ws_profiles', JSON.stringify(state.profiles));
      DOM.pName.value = ''; DOM.pUrl.value = ''; DOM.pProt.value = ''; DOM.pAuto.checked = false; DOM.pMsg.value = '';
      renderProfiles();
    });
  }

  function renderProfiles() {
    DOM.profileList.innerHTML = '';
    state.profiles.forEach((p, idx) => {
      const item = document.createElement('div');
      item.className = 'profile-item';
      item.innerHTML = `<strong>${escapeHtml(p.name)}</strong><br><span class="muted">${escapeHtml(p.url)}</span>`;
      const del = document.createElement('button');
      del.className = 'profile-delete';
      del.innerText = '✕';
      del.title = 'Delete';
      del.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (!confirm('Delete profile "' + p.name + '"?')) return;
        state.profiles.splice(idx, 1);
        if (state.activeProfileIndex === idx) state.activeProfileIndex = null;
        localStorage.setItem('ws_profiles', JSON.stringify(state.profiles));
        renderProfiles();
        // when profiles change, clear templates if active was removed
        state.templates = [];
        renderTemplates();
      });
      item.appendChild(del);

      item.addEventListener('click', () => {
        state.activeProfileIndex = idx;
        DOM.url.value = p.url;
        DOM.protocols.value = p.prot || '';
        DOM.message.value = p.msg || DOM.message.value;
        DOM.autoReconnect.checked = !!p.auto;
        // load templates for this profile
        state.templates = Array.isArray(p.templates) ? p.templates.slice() : [];
        renderTemplates();
        DOM.sidebar.classList.remove('open');
        addLog('info', `Profile "${p.name}" applied`);
      });

      DOM.profileList.appendChild(item);
    });
  }


  function initCollapsibles() {
    document.querySelectorAll('.collapse-header').forEach(header => {
      header.addEventListener('click', () => {
        const id = header.dataset.collapse;
        const target = document.getElementById(id);
        if (!target) return;
        target.classList.toggle('open');
        const arrow = header.querySelector('span');
        if (arrow) arrow.style.transform = target.classList.contains('open') ? 'rotate(180deg)' : 'rotate(0deg)';
      });
    });
  }


  function initDownloads() {
    if (DOM.downloadJson) {
      DOM.downloadJson.addEventListener('click', () => {
        const blob = new Blob([JSON.stringify(state.logStore, null, 2)], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `ws-logs-${new Date().toISOString().replace(/[:.]/g,'-')}.json`;
        a.click();
        URL.revokeObjectURL(a.href);
      });
    }
    if (DOM.downloadTxt) {
      DOM.downloadTxt.addEventListener('click', () => {
        const txt = state.logStore.map(e => `[${new Date(e.ts).toLocaleString()}] ${e.type.toUpperCase()} ${e.meta?.note || ''}\n${e.text}\n`).join('\n');
        const blob = new Blob([txt], { type: 'text/plain' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `ws-logs-${new Date().toISOString().replace(/[:.]/g,'-')}.txt`;
        a.click();
        URL.revokeObjectURL(a.href);
      });
    }
  }


  function initDebug() {
    let dragging = false, sx=0, sy=0, ox=0, oy=0;
    DOM.dbg.addEventListener('mousedown', (e) => {
      dragging = true; sx = e.clientX; sy = e.clientY;
      const r = DOM.dbg.getBoundingClientRect(); ox = r.left; oy = r.top;
      DOM.dbg.style.cursor = 'grabbing';
    });
    window.addEventListener('mousemove', (e) => {
      if (!dragging) return;
      const dx = e.clientX - sx, dy = e.clientY - sy;
      DOM.dbg.style.left = (ox + dx) + 'px';
      DOM.dbg.style.top = (oy + dy) + 'px';
      DOM.dbg.style.right = 'auto';
    });
    window.addEventListener('mouseup', () => { dragging = false; DOM.dbg.style.cursor = 'grab'; });
    DOM.dbgClose.addEventListener('click', () => { DOM.dbg.remove(); });
  }

  /* ============================
     Utilities
     ============================ */
  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (m) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
  }


  function startup() {
    initDOM();
    initMainConnection();
    initSimulator();
    initTemplates();
    initSidebar();
    initCollapsibles();
    initDebug();
    initDownloads();

    // initial UI state
    setConnectionBadge(false);
    updateStatsUI(null);
    renderTemplates();
    renderProfiles();
    document.querySelectorAll('.collapse-content').forEach(el => {
      if (window.innerWidth > 880) el.classList.add('open');
    });

    window.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') sendMain();
    });

    // stop simulator when leaving page
    window.addEventListener('beforeunload', () => { try { simStop(); } catch(e) {} });
  }

  startup();

}); 