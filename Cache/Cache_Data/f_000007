(function () {
  const params = new URLSearchParams(location.search);
  const editMode = params.get('edit') === '1';
  document.body.classList.toggle('edit-mode', editMode);

  const $ = (id) => document.getElementById(id);
  const modulesLayer = $('modulesLayer');
  let state = null;
  let ws = null;
  let radarMap = null, radarLayer = null;
  let openPopover = null;

  const MODULE_META = {
    topbar: { label: 'Top Bar' },
    alertBar: { label: 'Alert Bar' },
    chyron: { label: 'Chyron / Lower Third' },
    ticker: { label: 'Ticker' },
    current: { label: 'Current Conditions' },
    hourly: { label: 'Hourly Outlook' },
    extended: { label: '7-Day Forecast' },
    radar: { label: 'Live Radar' },
    spc: { label: 'SPC Outlook' },
    clock: { label: 'Clock' },
  };

  // ---------- Theme ----------
  function applyTheme(theme) {
    const r = document.documentElement.style;
    r.setProperty('--theme-bg-top', theme.bgTop);
    r.setProperty('--theme-bg-bottom', theme.bgBottom);
    r.setProperty('--theme-accent', theme.accent);
    r.setProperty('--theme-accent2', theme.accent2);
    r.setProperty('--theme-text', theme.textPrimary);
    r.setProperty('--theme-text-secondary', theme.textSecondary);
    r.setProperty('--card-radius', theme.cornerRadius + 'px');
    r.setProperty('--card-opacity', theme.cardOpacity);
    r.setProperty('--card-blur', theme.cardBlur + 'px');
    r.setProperty('--font-display', `'${theme.fontDisplay}', sans-serif`);
    r.setProperty('--font-body', `'${theme.fontBody}', sans-serif`);
    document.body.classList.remove('card-glass', 'card-solid', 'card-outline');
    document.body.classList.add('card-' + (theme.cardStyle || 'glass'));
    document.body.classList.toggle('fx-glow', !!theme.glow);
    document.body.classList.toggle('fx-shimmer', !!theme.shimmer);
  }

  function sendLayoutPatch(patch) {
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'layout-update', patch }));
  }
  function sendLayoutReset() {
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'layout-reset' }));
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  // ---------- Module content renderers ----------
  function renderTopbar() {
    return `<div class="mod-topbar">
      <img class="tb-logo" src="logo.png" alt="">
      <span class="tb-brand">KBWX</span>
      <span class="tb-pill">METFORGE</span>
      <div class="tb-divider"></div>
      <span class="tb-clock mono" id="tbClock">--:--:--</span>
      <span class="tb-sponsor">${escapeHtml(state.sponsor || 'KBWX MetForge Studio')}</span>
    </div>`;
  }

  function renderAlertBar() {
    const alerts = state.weather && state.weather.alerts;
    const a = alerts && alerts[0];
    return `<div class="mod-alertbar">
      <span class="strobe"></span>
      <span>${a ? escapeHtml(a.event) : 'NO ACTIVE ALERTS'}</span>
      <span class="alert-area">${a ? escapeHtml(a.areaDesc) : ''}</span>
    </div>`;
  }

  function renderChyron() {
    return `<div class="module-card">
      <div class="chyron-headline">${escapeHtml(state.headline || '')}</div>
      <div class="chyron-sub">${escapeHtml(state.subhead || '')}</div>
    </div>`;
  }

  function renderTicker(opts) {
    const items = (state.tickerItems && state.tickerItems.length) ? state.tickerItems : ['Standby for forecast update'];
    const spans = items.map((t) => `<span>${escapeHtml(t)}</span>`).join('') + items.map((t) => `<span>${escapeHtml(t)}</span>`).join('');
    return `<div class="mod-ticker">
      <div class="ticker-label">FORECAST</div>
      <div class="ticker-track-wrap"><div class="ticker-track" style="animation:scroll ${opts.speedSec || 34}s linear infinite;">${spans}</div></div>
    </div>
    <style>@keyframes scroll{0%{transform:translateX(0);}100%{transform:translateX(-100%);}}</style>`;
  }

  function renderCurrent(opts) {
    const w = state.weather;
    const c = w && w.current;
    const icon = (w && w.hourly && w.hourly[0] && w.hourly[0].icon) ? w.hourly[0].icon.replace('size=small', 'size=medium') : '';
    return `<div class="module-card">
      ${icon ? `<img class="cur-icon" src="${icon}" alt="">` : ''}
      <div>
        <div class="cur-temp">${c && c.temperatureF != null ? c.temperatureF + '°' : '--°'}</div>
        <div class="cur-desc">${c ? escapeHtml(c.textDescription || '') : 'Awaiting data'}</div>
        <div class="cur-loc">${w && w.location ? escapeHtml(w.location.label) : '—'}</div>
        ${opts.showStats ? `<div class="cur-stats">
          <div><div class="cur-stat-label">Wind</div><div class="cur-stat-val">${c && c.windSpeedMph != null ? c.windSpeedMph + ' mph' : '—'}</div></div>
          <div><div class="cur-stat-label">Humidity</div><div class="cur-stat-val">${c && c.relativeHumidity != null ? c.relativeHumidity + '%' : '—'}</div></div>
          <div><div class="cur-stat-label">Dewpoint</div><div class="cur-stat-val">${c && c.dewpointF != null ? c.dewpointF + '°' : '—'}</div></div>
        </div>` : ''}
      </div>
    </div>`;
  }

  function renderHourly(opts) {
    const hourly = state.weather && state.weather.hourly;
    if (!hourly) return `<div class="module-card"><div class="hour-card">Awaiting data</div></div>`;
    const n = opts.hoursShown || 8;
    const cards = hourly.slice(0, n).map((h) => {
      const t = new Date(h.startTime);
      const label = t.toLocaleTimeString('en-US', { hour: 'numeric' });
      return `<div class="hour-card">
        <div class="hour-time">${label}</div>
        <img class="hour-icon" src="${h.icon || ''}" alt="">
        <div class="hour-temp">${h.temperature}°</div>
        <div class="hour-desc">${escapeHtml(h.shortForecast)}</div>
      </div>`;
    }).join('');
    return `<div class="module-card">${cards}</div>`;
  }

  function renderExtended(opts) {
    const forecast = state.weather && state.weather.forecast;
    if (!forecast) return `<div class="module-card"><div class="day-card">Awaiting data</div></div>`;
    const n = opts.daysShown || 7;
    const days = [];
    for (let i = 0; i < forecast.length && days.length < n; i++) {
      const p = forecast[i];
      if (!p.isDaytime) continue;
      const next = forecast[i + 1];
      days.push({
        name: p.name.split(' ')[0].slice(0, 3).toUpperCase(),
        date: new Date(p.startTime),
        high: p.temperature,
        low: next && !next.isDaytime ? next.temperature : null,
        desc: p.shortForecast,
        icon: p.icon,
      });
    }
    let lastMonth = new Date().getMonth();
    const cards = days.map((d) => {
      const monthChanged = d.date.getMonth() !== lastMonth;
      lastMonth = d.date.getMonth();
      const badge = monthChanged ? `<div class="day-badge">${d.date.toLocaleDateString('en-US', { month: 'long' }).toUpperCase()}</div>` : '';
      return `<div class="day-card">
        <div class="day-name">${d.name}</div>
        <img class="day-icon" src="${d.icon || ''}" alt="">
        <div class="day-temps"><div class="day-high">${d.high}</div>${d.low != null ? `<div class="day-low">${d.low}</div>` : ''}</div>
        <div class="day-desc">${escapeHtml(d.desc)}</div>
        ${badge}
      </div>`;
    }).join('');
    return `<div class="module-card">${cards}</div>`;
  }

  function renderRadarShell() {
    const station = state.weather && state.weather.radarStation;
    return `<div class="module-card">
      <div class="radar-caption">LIVE RADAR${station ? `<span class="radar-station mono">STATION ${station}</span>` : ''}</div>
      <div id="radarMapEl" class="radar-map"></div>
    </div>`;
  }

  function renderSpc(opts) {
    const day = opts.day || 1;
    return `<div class="module-card">
      <div class="spc-caption">SPC Day ${day} Convective Outlook</div>
      <img class="spc-img" src="https://www.spc.noaa.gov/products/outlook/day${day}otlk.gif" alt="SPC Outlook">
    </div>`;
  }

  function renderClock() {
    return `<div class="module-card">
      <div><div class="clock-time" id="clockTime">--:--</div><div class="clock-date" id="clockDate">—</div></div>
    </div>`;
  }

  function renderModuleInner(id, m) {
    switch (id) {
      case 'topbar': return renderTopbar();
      case 'alertBar': return renderAlertBar();
      case 'chyron': return renderChyron();
      case 'ticker': return renderTicker(m.opts || {});
      case 'current': return renderCurrent(m.opts || {});
      case 'hourly': return renderHourly(m.opts || {});
      case 'extended': return renderExtended(m.opts || {});
      case 'radar': return renderRadarShell();
      case 'spc': return renderSpc(m.opts || {});
      case 'clock': return renderClock();
      default: return '';
    }
  }

  // ---------- Post-render live wiring (clock ticking, radar map, alert visibility) ----------
  function afterRender(layout) {
    if ($('tbClock')) tickTopbarClock();
    if ($('clockTime')) tickBigClock(layout.modules.clock.opts || {});

    const radarEl = $('radarMapEl');
    if (radarEl && state.weather && state.weather.location) initRadarMap(state.weather.location.lat, state.weather.location.lon);

    const alertBox = modulesLayer.querySelector('[data-id="alertBar"]');
    if (alertBox) {
      const opts = layout.modules.alertBar.opts || {};
      const hasAlert = !!(state.weather && state.weather.alerts && state.weather.alerts.length);
      if (opts.autoShow) alertBox.style.display = hasAlert ? '' : 'none';
    }
  }

  function tickTopbarClock() {
    clearInterval(window.__tbClockTimer);
    const update = () => { const el = $('tbClock'); if (el) el.textContent = new Date().toLocaleTimeString('en-US', { hour12: false }); };
    update();
    window.__tbClockTimer = setInterval(update, 1000);
  }

  function tickBigClock(opts) {
    clearInterval(window.__bigClockTimer);
    const update = () => {
      const t = $('clockTime'), d = $('clockDate');
      if (!t) return;
      const now = new Date();
      t.textContent = now.toLocaleTimeString('en-US', { hour12: !opts.format24h, hour: '2-digit', minute: '2-digit' });
      if (d) d.textContent = now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
    };
    update();
    window.__bigClockTimer = setInterval(update, 1000);
  }

  function initRadarMap(lat, lon) {
    if (!window.L) return;
    if (!radarMap) {
      radarMap = L.map('radarMapEl', { zoomControl: false, attributionControl: false, dragging: false, scrollWheelZoom: false });
      L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', { subdomains: 'abcd', maxZoom: 12 }).addTo(radarMap);
    }
    radarMap.setView([lat, lon], 7);
    if (radarLayer) radarMap.removeLayer(radarLayer);
    radarLayer = L.tileLayer.wms(
      'https://idpgis.ncep.noaa.gov/arcgis/services/radar/radar_base_reflectivity_time/ImageServer/WMSServer',
      { layers: '0', format: 'image/png', transparent: true, opacity: 0.85, version: '1.3.0' }
    ).addTo(radarMap);
    setTimeout(() => radarMap.invalidateSize(), 150);
  }

  // ---------- Main render ----------
  function render() {
    if (!state || !state.layout) return;
    applyTheme(state.layout.theme);
    modulesLayer.innerHTML = '';
    Object.entries(state.layout.modules).forEach(([id, m]) => {
      if (!m.visible) return;
      const box = document.createElement('div');
      box.className = 'module-box';
      box.dataset.id = id;
      box.style.left = m.x + 'px';
      box.style.top = m.y + 'px';
      box.style.width = m.w + 'px';
      box.style.height = m.h + 'px';
      box.style.zIndex = id === 'topbar' ? 10 : 2;

      const inner = document.createElement('div');
      inner.className = 'module-inner mod-' + id;
      inner.innerHTML = renderModuleInner(id, m);
      box.appendChild(inner);

      const gear = document.createElement('div');
      gear.className = 'gear-btn';
      gear.textContent = '⚙';
      box.appendChild(gear);

      const handle = document.createElement('div');
      handle.className = 'resize-handle';
      box.appendChild(handle);

      modulesLayer.appendChild(box);

      if (editMode) wireEditing(box, id, gear, handle);
    });
    afterRender(state.layout);
    $('loadingVeil').classList.add('hidden');
  }

  // ---------- Edit mode: drag, resize, popovers ----------
  function wireEditing(box, id, gear, handle) {
    let dragging = false, startX, startY, startLeft, startTop;

    box.addEventListener('pointerdown', (e) => {
      if (e.target === gear || e.target === handle) return;
      dragging = true;
      box.classList.add('dragging');
      startX = e.clientX; startY = e.clientY;
      startLeft = parseFloat(box.style.left); startTop = parseFloat(box.style.top);
      box.setPointerCapture(e.pointerId);
    });
    box.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const scale = box.getBoundingClientRect().width / box.offsetWidth || 1;
      const dx = (e.clientX - startX) / scale;
      const dy = (e.clientY - startY) / scale;
      box.style.left = Math.round(startLeft + dx) + 'px';
      box.style.top = Math.round(startTop + dy) + 'px';
    });
    box.addEventListener('pointerup', () => {
      if (!dragging) return;
      dragging = false;
      box.classList.remove('dragging');
      sendLayoutPatch({ modules: { [id]: { x: parseFloat(box.style.left), y: parseFloat(box.style.top) } } });
    });

    let resizing = false, rStartX, rStartY, rStartW, rStartH;
    handle.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      resizing = true;
      rStartX = e.clientX; rStartY = e.clientY;
      rStartW = box.offsetWidth; rStartH = box.offsetHeight;
      handle.setPointerCapture(e.pointerId);
    });
    handle.addEventListener('pointermove', (e) => {
      if (!resizing) return;
      const scale = box.getBoundingClientRect().width / box.offsetWidth || 1;
      const dw = (e.clientX - rStartX) / scale;
      const dh = (e.clientY - rStartY) / scale;
      box.style.width = Math.max(120, Math.round(rStartW + dw)) + 'px';
      box.style.height = Math.max(60, Math.round(rStartH + dh)) + 'px';
    });
    handle.addEventListener('pointerup', () => {
      if (!resizing) return;
      resizing = false;
      sendLayoutPatch({ modules: { [id]: { w: parseFloat(box.style.width), h: parseFloat(box.style.height) } } });
    });

    gear.addEventListener('pointerdown', (e) => e.stopPropagation());
    gear.addEventListener('click', (e) => {
      e.stopPropagation();
      openModulePopover(id, box);
    });
  }

  function openModulePopover(id, box) {
    if (openPopover) { openPopover.remove(); openPopover = null; }
    const m = state.layout.modules[id];
    const pop = document.createElement('div');
    pop.className = 'module-popover';
    pop.style.left = Math.min(parseFloat(box.style.left), 1650) + 'px';
    pop.style.top = Math.min(parseFloat(box.style.top), 850) + 'px';

    let optsHtml = '';
    if (id === 'alertBar') {
      optsHtml = `<div class="prow"><label>Auto-show on alert</label><input type="checkbox" id="popAutoShow" ${m.opts.autoShow ? 'checked' : ''}></div>`;
    } else if (id === 'ticker') {
      optsHtml = `<div class="prow"><label>Speed (sec)</label><input type="number" id="popSpeed" value="${m.opts.speedSec || 34}" min="8" max="90"></div>`;
    } else if (id === 'current') {
      optsHtml = `<div class="prow"><label>Show stats row</label><input type="checkbox" id="popShowStats" ${m.opts.showStats ? 'checked' : ''}></div>`;
    } else if (id === 'hourly') {
      optsHtml = `<div class="prow"><label>Hours shown</label><input type="number" id="popHours" value="${m.opts.hoursShown || 8}" min="4" max="12"></div>`;
    } else if (id === 'extended') {
      optsHtml = `<div class="prow"><label>Days shown</label><input type="number" id="popDays" value="${m.opts.daysShown || 7}" min="3" max="7"></div>`;
    } else if (id === 'spc') {
      optsHtml = `<div class="prow"><label>Outlook day</label><select id="popDay"><option value="1" ${m.opts.day === 1 ? 'selected' : ''}>Day 1</option><option value="2" ${m.opts.day === 2 ? 'selected' : ''}>Day 2</option><option value="3" ${m.opts.day === 3 ? 'selected' : ''}>Day 3</option></select></div>`;
    } else if (id === 'clock') {
      optsHtml = `<div class="prow"><label>24-hour format</label><input type="checkbox" id="popFormat24" ${m.opts.format24h ? 'checked' : ''}></div>`;
    }

    pop.innerHTML = `
      <div class="prow"><label>X</label><input type="number" id="popX" value="${m.x}"></div>
      <div class="prow"><label>Y</label><input type="number" id="popY" value="${m.y}"></div>
      <div class="prow"><label>W</label><input type="number" id="popW" value="${m.w}"></div>
      <div class="prow"><label>H</label><input type="number" id="popH" value="${m.h}"></div>
      ${optsHtml}
      <button class="popover-btn" id="popHide">Hide Module</button>
    `;
    document.body.appendChild(pop);
    openPopover = pop;

    function applyGeom() {
      sendLayoutPatch({ modules: { [id]: {
        x: Number(pop.querySelector('#popX').value),
        y: Number(pop.querySelector('#popY').value),
        w: Number(pop.querySelector('#popW').value),
        h: Number(pop.querySelector('#popH').value),
      } } });
    }
    ['popX', 'popY', 'popW', 'popH'].forEach((f) => pop.querySelector('#' + f).addEventListener('change', applyGeom));

    const optHandlers = {
      popAutoShow: () => sendLayoutPatch({ modules: { [id]: { opts: { autoShow: pop.querySelector('#popAutoShow').checked } } } }),
      popSpeed: () => sendLayoutPatch({ modules: { [id]: { opts: { speedSec: Number(pop.querySelector('#popSpeed').value) } } } }),
      popShowStats: () => sendLayoutPatch({ modules: { [id]: { opts: { showStats: pop.querySelector('#popShowStats').checked } } } }),
      popHours: () => sendLayoutPatch({ modules: { [id]: { opts: { hoursShown: Number(pop.querySelector('#popHours').value) } } } }),
      popDays: () => sendLayoutPatch({ modules: { [id]: { opts: { daysShown: Number(pop.querySelector('#popDays').value) } } } }),
      popDay: () => sendLayoutPatch({ modules: { [id]: { opts: { day: Number(pop.querySelector('#popDay').value) } } } }),
      popFormat24: () => sendLayoutPatch({ modules: { [id]: { opts: { format24h: pop.querySelector('#popFormat24').checked } } } }),
    };
    Object.keys(optHandlers).forEach((key) => {
      const el = pop.querySelector('#' + key);
      if (el) el.addEventListener((el.type === 'checkbox' || el.tagName === 'SELECT') ? 'change' : 'input', optHandlers[key]);
    });

    pop.querySelector('#popHide').addEventListener('click', () => {
      sendLayoutPatch({ modules: { [id]: { visible: false } } });
      pop.remove();
      openPopover = null;
    });

    setTimeout(() => {
      document.addEventListener('click', function outside(ev) {
        if (!pop.contains(ev.target)) { pop.remove(); if (openPopover === pop) openPopover = null; document.removeEventListener('click', outside); }
      });
    }, 10);
  }

  // ---------- Toolbar: add module, theme panel, reset ----------
  function setupToolbar() {
    if (!editMode) return;

    const addBtn = $('addModuleBtn');
    const dropdown = $('addModuleDropdown');
    addBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!state) return;
      dropdown.innerHTML = Object.entries(MODULE_META).map(([id, meta]) => {
        const visible = state.layout.modules[id].visible;
        return `<div class="dropdown-item" data-id="${id}">${visible ? '✓ ' : ''}${meta.label}</div>`;
      }).join('');
      dropdown.classList.toggle('open');
      dropdown.querySelectorAll('.dropdown-item').forEach((item) => {
        item.addEventListener('click', () => {
          const id = item.dataset.id;
          const currentlyVisible = state.layout.modules[id].visible;
          sendLayoutPatch({ modules: { [id]: { visible: !currentlyVisible } } });
          dropdown.classList.remove('open');
        });
      });
    });
    document.addEventListener('click', () => dropdown.classList.remove('open'));

    const themeBtn = $('themeBtn');
    const themePanel = $('themePanel');
    themeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!state) return;
      populateThemePanel();
      themePanel.style.left = '20px';
      themePanel.style.top = '60px';
      themePanel.classList.add('open');
    });
    $('themePanelClose').addEventListener('click', () => themePanel.classList.remove('open'));

    $('resetBtn').addEventListener('click', () => {
      if (confirm('Reset the entire layout and theme to defaults?')) sendLayoutReset();
    });
  }

  function populateThemePanel() {
    const t = state.layout.theme;
    $('thBgTop').value = t.bgTop; $('thBgBottom').value = t.bgBottom;
    $('thAccent').value = t.accent; $('thAccent2').value = t.accent2;
    $('thText').value = t.textPrimary;
    $('thCardStyle').value = t.cardStyle;
    $('thOpacity').value = t.cardOpacity;
    $('thBlur').value = t.cardBlur;
    $('thRadius').value = t.cornerRadius;
    $('thGlow').checked = !!t.glow;
    $('thShimmer').checked = !!t.shimmer;
    $('thFontDisplay').value = t.fontDisplay;
    $('thFontBody').value = t.fontBody;

    const bind = (id, key, transform) => {
      $(id).oninput = () => sendLayoutPatch({ theme: { [key]: transform ? transform($(id).value) : $(id).value } });
    };
    bind('thBgTop', 'bgTop'); bind('thBgBottom', 'bgBottom');
    bind('thAccent', 'accent'); bind('thAccent2', 'accent2'); bind('thText', 'textPrimary');
    bind('thCardStyle', 'cardStyle'); bind('thOpacity', 'cardOpacity', Number);
    bind('thBlur', 'cardBlur', Number); bind('thRadius', 'cornerRadius', Number);
    bind('thFontDisplay', 'fontDisplay'); bind('thFontBody', 'fontBody');
    $('thGlow').onchange = () => sendLayoutPatch({ theme: { glow: $('thGlow').checked } });
    $('thShimmer').onchange = () => sendLayoutPatch({ theme: { shimmer: $('thShimmer').checked } });
  }

  // ---------- Breaking flash pulse ----------
  function flashBreaking() {
    const alertBox = modulesLayer.querySelector('[data-id="alertBar"]');
    if (!alertBox) return;
    alertBox.style.display = '';
    setTimeout(() => {
      const opts = state.layout.modules.alertBar.opts || {};
      const hasAlert = !!(state.weather && state.weather.alerts && state.weather.alerts.length);
      if (opts.autoShow && !hasAlert) alertBox.style.display = 'none';
    }, 8000);
  }

  // ---------- Websocket connection ----------
  function connect() {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    ws = new WebSocket(`${proto}://${location.host}/live`);
    ws.onopen = () => $('offlineBadge').classList.remove('show');
    ws.onclose = () => { $('offlineBadge').classList.add('show'); setTimeout(connect, 2000); };
    ws.onerror = () => ws.close();
    ws.onmessage = (evt) => {
      const msg = JSON.parse(evt.data);
      if (msg.type === 'state') { state = msg.payload; render(); }
      if (msg.type === 'event' && msg.event === 'breaking-flash') flashBreaking();
    };
  }

  setupToolbar();
  connect();
})();
