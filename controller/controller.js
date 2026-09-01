(function () {
  const $ = (id) => document.getElementById(id);
  let isLive = true;

  // ---------- Preview scaling ----------
  function fitPreview() {
    const frame = document.querySelector('.preview-frame');
    const scale = frame.clientWidth / 1920;
    frame.style.setProperty('--scale', scale.toFixed(4));
  }
  window.addEventListener('resize', fitPreview);

  let previewBaseUrl = '';
  let editLayoutActive = false;
  $('btnEditLayout').addEventListener('click', () => {
    editLayoutActive = !editLayoutActive;
    $('btnEditLayout').textContent = editLayoutActive ? '✓ Editing — Click to Exit' : '✏ Edit Broadcast Layout';
    $('btnEditLayout').classList.toggle('primary', !editLayoutActive);
    $('previewIframe').src = editLayoutActive ? previewBaseUrl + '?edit=1' : previewBaseUrl;
  });

  async function initPreview() {
    const info = await window.relay.graphicsInfo();
    previewBaseUrl = info.url;
    $('previewUrl').textContent = info.url;
    $('previewIframe').src = info.url;
    fitPreview();
  }

  // ---------- ON AIR toggle ----------
  $('btnOnAir').addEventListener('click', async () => {
    isLive = !isLive;
    $('btnOnAir').textContent = isLive ? 'ON AIR' : 'STANDBY';
    $('btnOnAir').classList.toggle('off', !isLive);
    $('tally').style.background = isLive ? 'var(--red)' : 'var(--steel-2)';
    await window.relay.updateOnAir({ isLive });
  });

  // ---------- Location / weather ----------
  $('btnLookup').addEventListener('click', async () => {
    const query = $('locationInput').value.trim();
    if (!query) return;
    $('locationStatus').textContent = 'Looking up location and fetching NWS data…';
    try {
      const bundle = await window.relay.lookupWeather({ query });
      $('locationStatus').textContent = `Data source: api.weather.gov (NOAA/NWS) · Updated ${new Date(bundle.fetchedAt).toLocaleTimeString()}`;
      $('weatherSummary').style.display = 'flex';
      $('sumTemp').textContent = bundle.current && bundle.current.temperatureF != null ? `${bundle.current.temperatureF}°` : '--°';
      $('sumDesc').textContent = bundle.current ? bundle.current.textDescription : 'No current obs available';
      $('sumLoc').textContent = bundle.location.label;
      if (bundle.alerts && bundle.alerts.length) {
        $('inTicker').value = bundle.alerts.map((a) => `${a.event}: ${a.headline}`).join('\n');
      } else {
        $('inTicker').value = bundle.forecast.slice(0, 3).map((f) => `${f.name}: ${f.shortForecast}, ${f.temperature}°`).join('\n');
      }
    } catch (err) {
      $('locationStatus').textContent = `Error: ${err.message}`;
    }
  });

  // ---------- Apply chyron/ticker ----------
  $('btnApply').addEventListener('click', async () => {
    const tickerItems = $('inTicker').value.split('\n').map((s) => s.trim()).filter(Boolean);
    const patch = {
      headline: $('inHeadline').value,
      subhead: $('inSub').value,
      sponsor: $('inSponsor').value,
      tickerItems,
    };
    await sendOnAirPatch(patch);
  });

  $('btnBreaking').addEventListener('click', () => sendBreaking());

  // ---------- OBS ----------
  function setObsStatus(kind, text) {
    const dot = $('obsStatusDot');
    dot.classList.remove('on', 'err');
    if (kind === 'connected') dot.classList.add('on');
    if (kind === 'error') dot.classList.add('err');
    $('obsStatusText').textContent = text;
  }

  window.relay.onObsStatus(({ status, message }) => {
    if (status === 'connected') setObsStatus('connected', 'Connected');
    else if (status === 'error') setObsStatus('error', message);
    else if (status === 'disconnected') setObsStatus('idle', 'Disconnected');
    else setObsStatus('idle', message);
  });

  $('btnObsConnect').addEventListener('click', async () => {
    const host = $('obsHost').value.trim() || 'localhost';
    const port = Number($('obsPort').value) || 4455;
    const password = $('obsPassword').value;
    setObsStatus('idle', 'Connecting…');
    try {
      await window.relay.obsConnect({ host, port, password });
      const scenes = await window.relay.obsScenes();
      const select = $('sceneSelect');
      select.innerHTML = scenes.map((s) => `<option value="${s}">${s}</option>`).join('');
    } catch (err) {
      setObsStatus('error', err.message);
    }
  });

  $('btnEnsureSource').addEventListener('click', async () => {
    const sceneName = $('sceneSelect').value;
    const sourceName = $('sourceName').value.trim() || 'Weather Graphic';
    try {
      const res = await window.relay.obsEnsureSource({ sceneName, sourceName });
      setObsStatus('connected', res.created ? 'Source created' : 'Source updated');
    } catch (err) {
      setObsStatus('error', err.message);
    }
  });

  $('btnSwitchScene').addEventListener('click', async () => {
    const sceneName = $('sceneSelect').value;
    try {
      await window.relay.obsSetScene(sceneName);
      setObsStatus('connected', `Switched to "${sceneName}"`);
    } catch (err) {
      setObsStatus('error', err.message);
    }
  });

  $('btnRefreshSource').addEventListener('click', async () => {
    const sourceName = $('sourceName').value.trim() || 'Weather Graphic';
    try {
      await window.relay.obsRefreshSource(sourceName);
      setObsStatus('connected', 'Source refreshed');
    } catch (err) {
      setObsStatus('error', err.message);
    }
  });

  // ---------- Broadcast target routing (My Broadcast vs a co-run peer) ----------
  async function sendOnAirPatch(patch) {
    const target = $('broadcastTarget').value;
    if (target === '__self__') {
      await window.relay.updateOnAir(patch);
    } else {
      await window.relay.corunCommand(target, { type: 'onair-update', patch });
    }
  }
  async function sendBreaking() {
    const target = $('broadcastTarget').value;
    if (target === '__self__') {
      await window.relay.triggerBreaking();
    } else {
      await window.relay.corunCommand(target, { type: 'trigger-breaking' });
    }
  }

  // ---------- Networking panel ----------
  let myEmail = null;
  let activeChatTarget = null;

  function addChatLine(who, body, mine) {
    const log = $('chatLog');
    const div = document.createElement('div');
    div.className = 'chat-msg ' + (mine ? 'mine' : 'theirs');
    div.innerHTML = `<span class="who">${who}</span>${body.replace(/</g, '&lt;')}`;
    log.appendChild(div);
    log.scrollTop = log.scrollHeight;
  }

  function refreshBroadcastTargets(peers) {
    const select = $('broadcastTarget');
    const current = select.value;
    select.innerHTML = '<option value="__self__">My Broadcast</option>' +
      peers.map((p) => `<option value="${p}">${p}'s Broadcast</option>`).join('');
    if ([...select.options].some((o) => o.value === current)) select.value = current;
  }

  async function loadIdentity() {
    const profile = await window.relay.getProfile();
    if (profile) {
      myEmail = profile.email;
      $('networkSignedOut').style.display = 'none';
      $('networkSignedIn').style.display = 'block';
      $('idAvatar').textContent = profile.email[0].toUpperCase();
      $('idEmail').textContent = profile.email;
      const peers = await window.relay.corunPeers();
      refreshBroadcastTargets(peers);
    } else {
      $('networkSignedOut').style.display = 'block';
      $('networkSignedIn').style.display = 'none';
    }
  }

  $('btnGoSignIn').addEventListener('click', async () => {
    const email = $('signInEmail').value.trim();
    const password = $('signInPassword').value;
    if (!email || !password) return;
    try {
      await window.relay.login(email, password);
      await loadIdentity();
    } catch (err) {
      alert(err.message);
    }
  });

  $('btnGoRegister').addEventListener('click', async () => {
    const email = $('signInEmail').value.trim();
    const password = $('signInPassword').value;
    if (!email || !password) return alert('Enter an email and password first.');
    try {
      await window.relay.register(email, password);
      await loadIdentity();
    } catch (err) {
      alert(err.message);
    }
  });

  $('btnLogout').addEventListener('click', () => window.relay.logout());

  $('btnOpenChat').addEventListener('click', () => {
    const target = $('chatTarget').value.trim().toLowerCase();
    if (!target) return;
    activeChatTarget = target;
    $('chatLog').innerHTML = '';
    addChatLine('system', `Chat opened with ${target}`, false);
  });

  $('btnSendChat').addEventListener('click', sendChatNow);
  $('chatInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') sendChatNow(); });
  async function sendChatNow() {
    const body = $('chatInput').value.trim();
    const target = activeChatTarget || $('chatTarget').value.trim().toLowerCase();
    if (!body || !target) return;
    activeChatTarget = target;
    await window.relay.sendChat(target, body);
    addChatLine('you', body, true);
    $('chatInput').value = '';
  }

  $('btnRequestCorun').addEventListener('click', async () => {
    const target = $('chatTarget').value.trim().toLowerCase();
    if (!target) return alert('Enter their networking address (email) first.');
    await window.relay.corunRequest(target);
    addChatLine('system', `Co-run request sent to ${target}`, false);
  });

  let incomingCorunFrom = null;
  $('btnCorunAccept').addEventListener('click', async () => {
    if (!incomingCorunFrom) return;
    await window.relay.corunRespond(incomingCorunFrom, true);
    $('corunIncoming').style.display = 'none';
    incomingCorunFrom = null;
  });
  $('btnCorunDeny').addEventListener('click', async () => {
    if (!incomingCorunFrom) return;
    await window.relay.corunRespond(incomingCorunFrom, false);
    $('corunIncoming').style.display = 'none';
    incomingCorunFrom = null;
  });
  $('btnCorunEnd').addEventListener('click', async () => {
    const target = $('broadcastTarget').value;
    if (target === '__self__') return;
    await window.relay.corunEnd(target);
    $('broadcastTarget').value = '__self__';
    $('corunActiveBanner').style.display = 'none';
  });

  window.relay.onNetworkEvent(async (evt) => {
    const dot = $('netStatusDot');
    if (evt.type === 'status') {
      dot.classList.toggle('on', evt.connected);
    } else if (evt.type === 'chat') {
      addChatLine(evt.from, evt.body, false);
    } else if (evt.type === 'corun-request') {
      incomingCorunFrom = evt.from;
      $('corunIncomingText').textContent = `${evt.from} wants co-run control of your broadcast.`;
      $('corunIncoming').style.display = 'flex';
    } else if (evt.type === 'corun-response') {
      addChatLine('system', `${evt.from} ${evt.accepted ? 'accepted' : 'declined'} your co-run request.`, false);
      if (evt.accepted) {
        const peers = await window.relay.corunPeers();
        refreshBroadcastTargets(peers);
      }
    } else if (evt.type === 'corun-end') {
      addChatLine('system', `Co-run session with ${evt.from} ended.`, false);
      const peers = await window.relay.corunPeers();
      refreshBroadcastTargets(peers);
    } else if (evt.type === 'error') {
      addChatLine('system', `Error: ${evt.message}`, false);
    }
  });

  $('broadcastTarget').addEventListener('change', () => {
    const target = $('broadcastTarget').value;
    if (target === '__self__') {
      $('corunActiveBanner').style.display = 'none';
    } else {
      $('corunActiveText').textContent = `You are controlling ${target}'s broadcast.`;
      $('corunActiveBanner').style.display = 'flex';
    }
  });

  // ---------- Network setup ----------
  async function loadNetworkSetup() {
    const cfg = await window.relay.getNetworkSetup();
    $('setupWorkerUrl').value = cfg.workerUrl || '';
  }
  $('btnSaveSetup').addEventListener('click', async () => {
    await window.relay.setNetworkSetup({
      workerUrl: $('setupWorkerUrl').value.trim(),
    });
    alert('Saved.');
  });

  // ---------- Software update flow ----------
  const updateBackdrop = $('updateModalBackdrop');
  const updateDesc = $('updateModalDesc');
  const btnYes = $('btnUpdateYes');
  const btnNo = $('btnUpdateNo');
  const phaseOverlay = $('updatePhaseOverlay');

  function showUpdateModal({ changelog, isLive }) {
    updateDesc.textContent = `It looks like there is a New Software Update! New Changes are ${changelog}, If you are Willing at this Moment, Consider Updating the Software for Important Security, Coverage, and Versatility Updates!`;
    btnYes.classList.toggle('um-green', !isLive);
    btnYes.classList.toggle('um-orange', isLive);
    btnYes.textContent = isLive ? 'Hold on! Wait until my Live is Over!' : 'Sure! Update Away!';
    btnYes.dataset.live = isLive ? '1' : '0';
    updateBackdrop.classList.add('show');
  }

  btnNo.addEventListener('click', () => {
    updateBackdrop.classList.remove('show');
    window.relay.respondToUpdate('later');
  });
  btnYes.addEventListener('click', () => {
    updateBackdrop.classList.remove('show');
    window.relay.respondToUpdate(btnYes.dataset.live === '1' ? 'wait-for-live' : 'now');
  });

  function setPhase(phase, data) {
    phaseOverlay.classList.add('show');
    document.querySelectorAll('.phase-bg').forEach((el) => el.classList.remove('active'));
    document.querySelectorAll('.phase-text').forEach((el) => el.classList.remove('active'));

    if (phase === 'connecting') {
      $('phaseBgConnecting').classList.add('active');
      $('phaseTextConnecting').classList.add('active');
    } else if (phase === 'updating') {
      $('phaseBgConnecting').classList.add('active');
      $('phaseTextUpdating').classList.add('active');
    } else if (phase === 'done') {
      $('phaseBgDone').classList.add('active');
      $('phaseTextDone').classList.add('active');
      let seconds = data && data.seconds ? data.seconds : 5;
      $('restartSeconds').textContent = seconds;
      const timer = setInterval(() => {
        seconds -= 1;
        $('restartSeconds').textContent = Math.max(seconds, 0);
        if (seconds <= 0) {
          clearInterval(timer);
          window.relay.proceedInstall();
        }
      }, 1000);
    } else if (phase === 'error') {
      phaseOverlay.classList.remove('show');
      alert('Update failed: ' + (data && data.message ? data.message : 'unknown error'));
    }
  }

  window.relay.onUpdateAvailable(showUpdateModal);
  window.relay.onUpdatePhase((data) => setPhase(data.phase, data));
  window.relay.onUpdateProgress(() => {}); // reserved for future progress UI

  // ---------- Update source settings ----------
  async function loadUpdateSourceConfig() {
    const cfg = await window.relay.getUpdateSourceConfig();
    $('updOwner').value = cfg.owner || '';
    $('updRepo').value = cfg.repo || '';
    $('updBranch').value = cfg.branch || 'main';
    $('updTokenHint').textContent = cfg.hasToken
      ? 'A token is currently saved. Leave the field blank to keep it.'
      : 'No token saved — fine for a public repo.';
  }
  $('btnSaveUpdateSource').addEventListener('click', async () => {
    await window.relay.setUpdateSourceConfig({
      owner: $('updOwner').value.trim(),
      repo: $('updRepo').value.trim(),
      branch: $('updBranch').value.trim() || 'main',
      token: $('updToken').value.trim(),
    });
    $('updToken').value = '';
    await loadUpdateSourceConfig();
    alert('Saved. The next update check will use this source.');
  });

  // ---------- Init ----------
  (async function init() {
    const cfg = await window.relay.getConfig();
    if (cfg.obsHost) $('obsHost').value = cfg.obsHost;
    if (cfg.obsPort) $('obsPort').value = cfg.obsPort;
    if (cfg.lastLocation) $('locationInput').value = cfg.lastLocation;
    await initPreview();
    await loadIdentity();
    await loadNetworkSetup();
    await loadUpdateSourceConfig();
  })();
})();
