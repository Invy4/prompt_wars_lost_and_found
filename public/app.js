const state = {
  geminiConfigured: false,
  items: [],
  matches: [],
  notifications: [],
  traces: [],
  activeTab: 'matches',
  searchQuery: '',
  pendingImageDataUrl: null,
  cameraStream: null
};

const el = {
  geminiPill: document.getElementById('gemini-status-pill'),
  toast: document.getElementById('live-toast'),
  form: document.getElementById('report-form'),
  preset: document.getElementById('item-preset'),
  location: document.getElementById('item-location'),
  lat: document.getElementById('item-lat'),
  lng: document.getElementById('item-lng'),
  time: document.getElementById('item-time'),
  photoInput: document.getElementById('item-photo'),
  photoPreviewWrap: document.getElementById('photo-preview-wrap'),
  photoPreview: document.getElementById('photo-preview'),
  searchInput: document.getElementById('search-items'),
  panelMatches: document.getElementById('panel-matches'),
  panelItems: document.getElementById('panel-items'),
  panelNotifications: document.getElementById('panel-notifications'),
  traceList: document.getElementById('trace-list'),
  badgeMatches: document.getElementById('badge-matches'),
  badgeItems: document.getElementById('badge-items'),
  badgeNotifications: document.getElementById('badge-notifications'),
  verifyDialog: document.getElementById('verify-dialog'),
  verifyBody: document.getElementById('verify-body'),
  cameraDialog: document.getElementById('camera-dialog'),
  cameraVideo: document.getElementById('camera-video'),
  cameraCanvas: document.getElementById('camera-canvas'),
  settingsDialog: document.getElementById('settings-dialog'),
  sessionApiKey: document.getElementById('session-api-key')
};

function escapeText(value) {
  const div = document.createElement('div');
  div.textContent = String(value ?? '');
  return div.innerHTML;
}

function getHeaders() {
  const headers = { 'Content-Type': 'application/json' };
  const sessionKey = sessionStorage.getItem('gemini_api_key');
  if (sessionKey) headers['x-gemini-api-key'] = sessionKey;
  return headers;
}

function showToast(message, level = 'info') {
  const node = document.createElement('div');
  node.className = `toast ${level}`;
  node.textContent = message;
  el.toast.prepend(node);
  setTimeout(() => node.remove(), 6000);
}

async function apiFetch(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: { ...getHeaders(), ...(options.headers || {}) }
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

function updateStatusPill() {
  const hasSessionKey = Boolean(sessionStorage.getItem('gemini_api_key'));
  if (state.geminiConfigured || hasSessionKey) {
    el.geminiPill.textContent = hasSessionKey ? 'Gemini Live (Session Key)' : 'Gemini Live (Cloud Run Env)';
    el.geminiPill.classList.add('live');
  } else {
    el.geminiPill.textContent = 'Heuristic Demo Mode (Add AI Key)';
    el.geminiPill.classList.remove('live');
  }
}

function renderTraces() {
  if (state.traces.length === 0) {
    el.traceList.innerHTML = '<li class="trace-item muted">No agent actions yet. Click "Run Demo Match" or submit a report.</li>';
    return;
  }
  el.traceList.innerHTML = state.traces
    .map(
      (t) => `
      <li class="trace-item">
        <div class="trace-agent">${escapeText(t.agent)} <span class="tag">${escapeText(t.mode)}</span></div>
        <div><strong>${escapeText(t.action)}</strong></div>
        <div class="muted">${escapeText(t.detail)}</div>
      </li>`
    )
    .join('');
}

function renderNotifications() {
  el.badgeNotifications.textContent = String(state.notifications.length);
  if (state.notifications.length === 0) {
    el.panelNotifications.innerHTML = '<p class="muted">No notifications yet. Matches and claim passes appear here in real time.</p>';
    return;
  }
  el.panelNotifications.innerHTML = state.notifications
    .map(
      (n) => `
      <article class="match-card">
        <div class="row-between">
          <strong>${escapeText(n.title)}</strong>
          <span class="tag">${new Date(n.timestamp).toLocaleTimeString()}</span>
        </div>
        <p class="muted">${escapeText(n.message)}</p>
      </article>`
    )
    .join('');
}

function renderItems() {
  const q = state.searchQuery.trim().toLowerCase();
  const filtered = state.items.filter((item) => {
    if (!q) return true;
    return (
      item.title.toLowerCase().includes(q) ||
      item.description.toLowerCase().includes(q) ||
      item.locationName.toLowerCase().includes(q) ||
      (item.vision?.publicTags || []).some((t) => t.toLowerCase().includes(q))
    );
  });

  el.badgeItems.textContent = String(state.items.length);

  if (filtered.length === 0) {
    el.panelItems.innerHTML = '<p class="muted">No matching items found.</p>';
    return;
  }

  el.panelItems.innerHTML = `<div class="cards-grid">${filtered
    .map((item) => {
      const tags = (item.vision?.publicTags || []).map((t) => `<span class="tag">${escapeText(t)}</span>`).join('');
      const img = item.imageDataUrl
        ? `<img class="card-img" src="${escapeText(item.imageDataUrl)}" alt="${escapeText(item.vision?.altText || item.title)}">`
        : '';
      return `
        <article class="card">
          ${img}
          <div class="badge-row">
            <span class="badge ${item.type === 'lost' ? 'badge-lost' : 'badge-found'}">${escapeText(item.type)}</span>
            <span class="tag">${escapeText(item.status)}</span>
            ${item.vision?.piiDetected ? '<span class="badge badge-shield">PII Masked</span>' : ''}
            ${item.vision?.hiddenTraitCount ? `<span class="badge badge-shield">${item.vision.hiddenTraitCount} Hidden Traits</span>` : ''}
          </div>
          <h3>${escapeText(item.title)}</h3>
          <p class="muted">${escapeText(item.description)}</p>
          <div class="muted">📍 ${escapeText(item.locationName)} · 🕒 ${new Date(item.eventTime).toLocaleString()}</div>
          <div class="badge-row">${tags}</div>
          <button type="button" class="btn btn-secondary" data-action="match-item" data-id="${escapeText(item.id)}">
            Scan for Matches
          </button>
        </article>`;
    })
    .join('')}</div>`;
}

function signalBar(label, val) {
  const pct = Math.round((val || 0) * 100);
  return `
    <div class="signal-box">
      <div>${escapeText(label)}: <strong>${pct}%</strong></div>
      <div class="progress-track" aria-hidden="true"><div class="progress-fill" style="width:${pct}%"></div></div>
    </div>`;
}

function renderMatches() {
  el.badgeMatches.textContent = String(state.matches.length);
  if (state.matches.length === 0) {
    el.panelMatches.innerHTML = `
      <div class="card">
        <h3>No Autonomous Matches Run Yet</h3>
        <p class="muted">Click <strong>Run Demo Match</strong> in the header to watch the 2-stage matching engine pair the sample lost &amp; found items, or submit a new report on the left.</p>
      </div>`;
    return;
  }

  const byId = new Map(state.items.map((i) => [i.id, i]));
  el.panelMatches.innerHTML = state.matches
    .map((m) => {
      const lost = byId.get(m.lostItemId);
      const found = byId.get(m.foundItemId);
      const pct = Math.round((m.confidence || 0) * 100);

      let actionHtml = '';
      if (m.status === 'HANDOFF_SCHEDULED' && m.handoff) {
        actionHtml = `
          <div class="handoff-box">
            <div><strong>Claim Pass Ready</strong> — Present code at <strong>${escapeText(m.handoff.pickupLocation)}</strong></div>
            <div class="claim-code">#${escapeText(m.handoff.claimCode)}</div>
            <div class="badge-row" style="margin-top:8px;">
              <a class="btn btn-secondary" href="${escapeText(m.handoff.mapsUrl)}" target="_blank" rel="noopener noreferrer">Open Google Maps Handoff</a>
              <button type="button" class="btn btn-primary" data-action="confirm-recovery" data-id="${escapeText(m.id)}" data-code="${escapeText(m.handoff.claimCode)}">Confirm Item Recovered</button>
            </div>
          </div>`;
      } else if (m.status === 'RECOVERED') {
        actionHtml = `<div class="handoff-box"><strong>Case Closed: RECOVERED</strong> · Returned safely.</div>`;
      } else if (m.lockedOut) {
        actionHtml = `<div class="toast error">Verification locked after ${m.attemptsUsed} failed attempts. Escalated to human review.</div>`;
      } else {
        actionHtml = `
          <button type="button" class="btn btn-primary" data-action="open-verify" data-id="${escapeText(m.id)}">
            ${m.questions?.length ? 'Continue Ownership Verification' : 'Verify Ownership to Claim'}
          </button>`;
      }

      return `
        <article class="match-card">
          <div class="row-between">
            <strong>Match Confidence: ${pct}% <span class="tag">${escapeText(m.status)}</span></strong>
            <span class="tag">${escapeText(m.distanceKm)} km · Δ${escapeText(m.deltaHours)}h</span>
          </div>
          <div class="match-pair">
            <div class="card">
              <span class="badge badge-lost">Lost</span>
              <strong>${escapeText(lost?.title || m.lostItemId)}</strong>
              <span class="muted">${escapeText(lost?.locationName || '')}</span>
            </div>
            <div class="card">
              <span class="badge badge-found">Found</span>
              <strong>${escapeText(found?.title || m.foundItemId)}</strong>
              <span class="muted">${escapeText(found?.locationName || '')}</span>
            </div>
          </div>
          <div class="signal-grid">
            ${signalBar('Visual', m.signals?.visual)}
            ${signalBar('Text', m.signals?.description)}
            ${signalBar('Location', m.signals?.location)}
            ${signalBar('Time', m.signals?.time)}
          </div>
          <p class="muted">${escapeText(m.reasoning)}</p>
          ${actionHtml}
        </article>`;
    })
    .join('');
}

function renderAll() {
  updateStatusPill();
  renderMatches();
  renderItems();
  renderNotifications();
  renderTraces();
}

async function refreshDashboard() {
  const data = await apiFetch('/api/dashboard');
  state.geminiConfigured = Boolean(data.geminiConfigured);
  state.items = data.items || [];
  state.matches = data.matches || [];
  state.notifications = data.notifications || [];
  state.traces = data.traces || [];
  renderAll();
}

async function openVerificationModal(matchId) {
  try {
    const { match } = await apiFetch(`/api/matches/${encodeURIComponent(matchId)}/verify/start`, {
      method: 'POST',
      body: '{}'
    });

    const questionsHtml = (match.questions || [])
      .map(
        (q, i) => `
        <div class="field">
          <label for="verify-q-${i}">Q${i + 1}: ${escapeText(q)}</label>
          <input id="verify-q-${i}" name="answer_${i}" type="text" required placeholder="Enter your specific answer">
        </div>`
      )
      .join('');

    el.verifyBody.innerHTML = `
      <p class="muted">Attempts used: ${match.attemptsUsed}/${match.maxAttempts}. Answer accurately based on your item's hidden traits.</p>
      ${match.verificationFeedback ? `<div class="toast warning">${escapeText(match.verificationFeedback)}</div>` : ''}
      <form id="verify-form" class="report-form">
        ${questionsHtml}
        <button type="submit" class="btn btn-primary">Submit Ownership Answers</button>
      </form>`;

    const verifyForm = document.getElementById('verify-form');
    verifyForm.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const answers = (match.questions || []).map((_, idx) => document.getElementById(`verify-q-${idx}`).value.trim());
      try {
        const res = await apiFetch(`/api/matches/${encodeURIComponent(matchId)}/verify/submit`, {
          method: 'POST',
          body: JSON.stringify({ answers })
        });
        await refreshDashboard();
        if (res.match.status === 'HANDOFF_SCHEDULED') {
          showToast(`Verified! Claim Code #${res.match.handoff.claimCode} issued.`, 'success');
          el.verifyDialog.close();
        } else {
          showToast(res.match.verificationFeedback || 'Verification failed.', 'warning');
          await openVerificationModal(matchId);
        }
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    if (!el.verifyDialog.open) el.verifyDialog.showModal();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function switchTab(tabName) {
  state.activeTab = tabName;
  const tabs = [
    ['matches', 'tab-matches', el.panelMatches],
    ['items', 'tab-items', el.panelItems],
    ['notifications', 'tab-notifications', el.panelNotifications]
  ];
  for (const [name, btnId, panel] of tabs) {
    const active = name === tabName;
    document.getElementById(btnId).classList.toggle('active', active);
    document.getElementById(btnId).setAttribute('aria-selected', String(active));
    panel.hidden = !active;
  }
}

function setDefaultTimestamp() {
  const now = new Date();
  now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
  el.time.value = now.toISOString().slice(0, 16);
}

function wireEvents() {
  el.preset.addEventListener('change', () => {
    const [lat, lng, name] = el.preset.value.split(',');
    el.lat.value = lat;
    el.lng.value = lng;
    el.location.value = name;
  });

  el.searchInput.addEventListener('input', () => {
    state.searchQuery = el.searchInput.value;
    renderItems();
  });

  document.getElementById('tab-matches').addEventListener('click', () => switchTab('matches'));
  document.getElementById('tab-items').addEventListener('click', () => switchTab('items'));
  document.getElementById('tab-notifications').addEventListener('click', () => switchTab('notifications'));

  el.photoInput.addEventListener('change', () => {
    const file = el.photoInput.files?.[0];
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) {
      showToast('Please select an image under 4 MB.', 'error');
      el.photoInput.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      state.pendingImageDataUrl = String(reader.result);
      el.photoPreview.src = state.pendingImageDataUrl;
      el.photoPreviewWrap.hidden = false;
    };
    reader.readAsDataURL(file);
  });

  document.getElementById('btn-clear-photo').addEventListener('click', () => {
    state.pendingImageDataUrl = null;
    el.photoInput.value = '';
    el.photoPreviewWrap.hidden = true;
  });

  el.form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const formData = new FormData(el.form);
    const payload = {
      type: formData.get('type'),
      title: formData.get('title'),
      description: formData.get('description'),
      locationName: formData.get('locationName'),
      lat: Number(formData.get('lat')),
      lng: Number(formData.get('lng')),
      eventTime: new Date(String(formData.get('eventTime'))).toISOString(),
      reporterName: formData.get('reporterName'),
      secretHint: formData.get('secretHint'),
      imageDataUrl: state.pendingImageDataUrl
    };

    try {
      const btn = document.getElementById('btn-submit-report');
      btn.disabled = true;
      btn.textContent = 'Analyzing with Agents…';
      const result = await apiFetch('/api/items', { method: 'POST', body: JSON.stringify(payload) });
      showToast(
        result.matches?.length
          ? `Report saved and ${result.matches.length} potential match(es) detected!`
          : 'Report saved & indexed by Vision Intake Agent.',
        'success'
      );
      el.form.reset();
      setDefaultTimestamp();
      state.pendingImageDataUrl = null;
      el.photoPreviewWrap.hidden = true;
      await refreshDashboard();
      switchTab(result.matches?.length ? 'matches' : 'items');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      const btn = document.getElementById('btn-submit-report');
      btn.disabled = false;
      btn.textContent = 'Submit & Run Autonomous Match';
    }
  });

  document.getElementById('btn-run-demo-match').addEventListener('click', async () => {
    try {
      const target = state.items.find((i) => i.type === 'lost') || state.items[0];
      if (!target) return showToast('No items available to match.', 'warning');
      const res = await apiFetch(`/api/items/${encodeURIComponent(target.id)}/match`, { method: 'POST', body: '{}' });
      await refreshDashboard();
      switchTab('matches');
      showToast(`Autonomous Detective found ${res.matches.length} match(es)!`, 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('btn-reset-demo').addEventListener('click', async () => {
    await apiFetch('/api/demo/reset', { method: 'POST', body: '{}' });
    await refreshDashboard();
    showToast('Demo workspace restored.', 'info');
  });

  document.addEventListener('click', async (ev) => {
    const btn = ev.target.closest('button[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;
    const id = btn.dataset.id;

    if (action === 'match-item') {
      try {
        const res = await apiFetch(`/api/items/${encodeURIComponent(id)}/match`, { method: 'POST', body: '{}' });
        await refreshDashboard();
        switchTab('matches');
        showToast(`Scan complete: ${res.matches.length} match(es) found.`, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    } else if (action === 'open-verify') {
      await openVerificationModal(id);
    } else if (action === 'confirm-recovery') {
      try {
        await apiFetch(`/api/matches/${encodeURIComponent(id)}/recover`, {
          method: 'POST',
          body: JSON.stringify({ claimCode: btn.dataset.code })
        });
        await refreshDashboard();
        showToast('Recovery confirmed! Case marked RECOVERED.', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    }
  });

  document.getElementById('btn-close-verify').addEventListener('click', () => el.verifyDialog.close());
  document.getElementById('btn-open-settings').addEventListener('click', () => {
    el.sessionApiKey.value = sessionStorage.getItem('gemini_api_key') || '';
    el.settingsDialog.showModal();
  });
  document.getElementById('btn-close-settings').addEventListener('click', () => el.settingsDialog.close());
  document.getElementById('btn-save-key').addEventListener('click', () => {
    const val = el.sessionApiKey.value.trim();
    if (val) sessionStorage.setItem('gemini_api_key', val);
    el.settingsDialog.close();
    updateStatusPill();
    showToast('Session Gemini API key saved.', 'success');
  });
  document.getElementById('btn-clear-key').addEventListener('click', () => {
    sessionStorage.removeItem('gemini_api_key');
    el.sessionApiKey.value = '';
    el.settingsDialog.close();
    updateStatusPill();
    showToast('Session API key cleared.', 'info');
  });

  document.getElementById('btn-open-camera').addEventListener('click', async () => {
    try {
      state.cameraStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      el.cameraVideo.srcObject = state.cameraStream;
      el.cameraDialog.showModal();
    } catch {
      showToast('Camera unavailable or permission denied.', 'warning');
    }
  });

  const stopCamera = () => {
    state.cameraStream?.getTracks().forEach((t) => t.stop());
    state.cameraStream = null;
    el.cameraDialog.close();
  };

  document.getElementById('btn-close-camera').addEventListener('click', stopCamera);
  document.getElementById('btn-snap-photo').addEventListener('click', () => {
    const w = el.cameraVideo.videoWidth || 640;
    const h = el.cameraVideo.videoHeight || 480;
    el.cameraCanvas.width = w;
    el.cameraCanvas.height = h;
    el.cameraCanvas.getContext('2d').drawImage(el.cameraVideo, 0, 0, w, h);
    state.pendingImageDataUrl = el.cameraCanvas.toDataURL('image/jpeg', 0.85);
    el.photoPreview.src = state.pendingImageDataUrl;
    el.photoPreviewWrap.hidden = false;
    stopCamera();
  });
}

function connectNotificationStream() {
  const evtSource = new EventSource('/api/notifications/stream');
  evtSource.addEventListener('notification', (ev) => {
    const note = JSON.parse(ev.data);
    state.notifications.unshift(note);
    renderNotifications();
  });
  evtSource.addEventListener('trace', (ev) => {
    const trace = JSON.parse(ev.data);
    state.traces.unshift(trace);
    renderTraces();
  });
}

setDefaultTimestamp();
wireEvents();
refreshDashboard().catch((err) => showToast(err.message, 'error'));
connectNotificationStream();
