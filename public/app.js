const state = {
  geminiConfigured: false,
  items: [],
  matches: [],
  notifications: [],
  traces: [],
  activeTab: 'find',
  sideFilter: 'found',
  sideQuery: '',
  searchResults: null,
  lostPhotoDataUrl: null,
  foundPhotoDataUrl: null,
  cameraTarget: 'found',
  cameraStream: null
};

const TAB_META = {
  find: {
    title: 'Find Your Lost Item',
    subtitle: 'Describe what you lost or upload a reference photo—AI matches it against turned-in items.'
  },
  'report-found': {
    title: 'Report a Found Item',
    subtitle: 'Share item details and one hidden verification clue to prevent false claims.'
  },
  matches: {
    title: 'Matches & Claims',
    subtitle: 'Review AI-paired candidates, verify ownership, and get your 6-digit Claim Pass.'
  },
  notifications: {
    title: 'Notifications',
    subtitle: 'Real-time match alerts, security checks, and Claim Pass updates.'
  },
  traces: {
    title: 'AI Detective Log',
    subtitle: 'Live multi-agent reasoning trace (Vision Intake, Matching, Verification, Recovery).'
  }
};

const el = {
  geminiPill: document.getElementById('gemini-status-pill'),
  toast: document.getElementById('live-toast'),
  viewTitle: document.getElementById('view-title'),
  viewSubtitle: document.getElementById('view-subtitle'),
  badgeMatches: document.getElementById('badge-matches'),
  badgeNotifications: document.getElementById('badge-notifications'),
  badgeTraces: document.getElementById('badge-traces'),
  countFound: document.getElementById('count-found'),
  countLost: document.getElementById('count-lost'),
  panelFind: document.getElementById('panel-find'),
  panelReportFound: document.getElementById('panel-report-found'),
  panelMatches: document.getElementById('panel-matches'),
  panelNotifications: document.getElementById('panel-notifications'),
  panelTraces: document.getElementById('panel-traces'),
  lostForm: document.getElementById('lost-search-form'),
  lostPreset: document.getElementById('lost-preset'),
  lostLocation: document.getElementById('lost-location'),
  lostLat: document.getElementById('lost-lat'),
  lostLng: document.getElementById('lost-lng'),
  lostTime: document.getElementById('lost-time'),
  lostPhoto: document.getElementById('lost-photo'),
  lostPreviewWrap: document.getElementById('lost-preview-wrap'),
  lostPreview: document.getElementById('lost-preview'),
  searchResultsRegion: document.getElementById('search-results-region'),
  foundForm: document.getElementById('found-report-form'),
  foundPreset: document.getElementById('found-preset'),
  foundLocation: document.getElementById('found-location'),
  foundLat: document.getElementById('found-lat'),
  foundLng: document.getElementById('found-lng'),
  foundTime: document.getElementById('found-time'),
  foundPhoto: document.getElementById('found-photo'),
  foundPreviewWrap: document.getElementById('found-preview-wrap'),
  foundPreview: document.getElementById('found-preview'),
  sideHeading: document.getElementById('side-feed-heading'),
  sideSub: document.getElementById('side-feed-sub'),
  sideSearch: document.getElementById('side-search'),
  sideFeedList: document.getElementById('side-feed-list'),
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

function signalBar(label, val) {
  const pct = Math.round((val || 0) * 100);
  return `
    <div class="signal-box">
      <div>${escapeText(label)}: <strong>${pct}%</strong></div>
      <div class="progress-track" aria-hidden="true"><div class="progress-fill" style="width:${pct}%"></div></div>
    </div>`;
}

function updateCountsAndStatus() {
  const hasSessionKey = Boolean(sessionStorage.getItem('gemini_api_key'));
  if (state.geminiConfigured || hasSessionKey) {
    el.geminiPill.textContent = hasSessionKey ? 'Gemini Live (Session Key)' : 'Gemini Live (Cloud Run)';
    el.geminiPill.classList.add('live');
  } else {
    el.geminiPill.textContent = 'Demo Heuristic Mode';
    el.geminiPill.classList.remove('live');
  }

  el.badgeMatches.textContent = String(state.matches.length);
  el.badgeNotifications.textContent = String(state.notifications.length);
  el.badgeTraces.textContent = String(state.traces.length);
  el.countFound.textContent = String(state.items.filter((i) => i.type === 'found').length);
  el.countLost.textContent = String(state.items.filter((i) => i.type === 'lost').length);
}

function renderSideFeed() {
  const isFound = state.sideFilter === 'found';
  el.sideHeading.textContent = isFound ? 'Recently Found' : 'Active Lost Alerts';
  el.sideSub.textContent = isFound
    ? 'Turned-in items ready for owner verification.'
    : 'Owners looking for these missing items.';

  document.getElementById('side-filter-found').classList.toggle('active', isFound);
  document.getElementById('side-filter-lost').classList.toggle('active', !isFound);

  const q = state.sideQuery.trim().toLowerCase();
  const filtered = state.items
    .filter((i) => i.type === state.sideFilter)
    .filter((i) => {
      if (!q) return true;
      return (
        i.title.toLowerCase().includes(q) ||
        i.description.toLowerCase().includes(q) ||
        i.locationName.toLowerCase().includes(q)
      );
    });

  if (filtered.length === 0) {
    el.sideFeedList.innerHTML = '<p class="muted">No items in this list match your filter.</p>';
    return;
  }

  el.sideFeedList.innerHTML = filtered
    .map((item) => {
      const thumb = item.imageDataUrl
        ? `<img class="side-thumb" src="${escapeText(item.imageDataUrl)}" alt="${escapeText(item.vision?.altText || item.title)}">`
        : '';
      const actionBtn =
        item.type === 'found' && item.status !== 'RECOVERED'
          ? `<button type="button" class="btn btn-primary btn-sm" data-action="claim-found" data-id="${escapeText(item.id)}">Claim This Item</button>`
          : `<button type="button" class="btn btn-secondary btn-sm" data-action="match-item" data-id="${escapeText(item.id)}">Scan Matches</button>`;

      return `
        <article class="side-item">
          <div class="side-item-top">
            ${thumb}
            <div>
              <h3 class="side-item-title">${escapeText(item.title)}</h3>
              <div class="muted">${escapeText(item.locationName)}</div>
            </div>
          </div>
          <div class="badge-row">
            <span class="tag">${escapeText(item.status)}</span>
            ${item.vision?.piiDetected ? '<span class="badge badge-shield">PII Masked</span>' : ''}
          </div>
          ${actionBtn}
        </article>`;
    })
    .join('');
}

function renderSearchResults() {
  if (!state.searchResults) {
    el.searchResultsRegion.innerHTML = '';
    return;
  }

  const { results } = state.searchResults;
  if (!results || results.length === 0) {
    el.searchResultsRegion.innerHTML = `
      <div class="card">
        <h3>No Matching Found Items Yet</h3>
        <p class="muted">Click <strong>Post Lost Alert</strong> above to save your report—our autonomous agent will notify you as soon as a finder turns it in.</p>
      </div>`;
    return;
  }

  el.searchResultsRegion.innerHTML = `
    <h3>Top AI-Matched Found Items (${results.length})</h3>
    ${results
      .map((r) => {
        const item = r.foundItem;
        const pct = Math.round((r.confidence || 0) * 100);
        const thumb = item.imageDataUrl
          ? `<img class="result-thumb" src="${escapeText(item.imageDataUrl)}" alt="${escapeText(item.vision?.altText || item.title)}">`
          : '';
        return `
          <article class="result-card">
            <div class="result-head">
              ${thumb}
              <div style="flex:1">
                <div class="row-between">
                  <strong>${escapeText(item.title)}</strong>
                  <span class="badge badge-found">${pct}% Match</span>
                </div>
                <div class="muted">${escapeText(item.locationName)} · ${escapeText(r.distanceKm)} km away</div>
              </div>
            </div>
            <div class="signal-grid">
              ${signalBar('Visual', r.signals?.visual)}
              ${signalBar('Text', r.signals?.description)}
              ${signalBar('Location', r.signals?.location)}
              ${signalBar('Time', r.signals?.time)}
            </div>
            <p class="muted">${escapeText(r.reasoning)}</p>
            <div class="row-between">
              <span class="tag">Mode: ${escapeText(r.mode)}</span>
              <button type="button" class="btn btn-primary btn-sm" data-action="claim-found" data-id="${escapeText(item.id)}">
                Claim &amp; Verify Ownership
              </button>
            </div>
          </article>`;
      })
      .join('')}`;
}

function renderMatches() {
  if (state.matches.length === 0) {
    el.panelMatches.innerHTML = `
      <div class="card">
        <h3>No Active Matches or Claims</h3>
        <p class="muted">Search for a lost item, claim a turned-in item on the right, or click <strong>Run Demo Match</strong> in the sidebar.</p>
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
            <div class="badge-row">
              <a class="btn btn-secondary btn-sm" href="${escapeText(m.handoff.mapsUrl)}" target="_blank" rel="noopener noreferrer">Open Google Maps</a>
              <button type="button" class="btn btn-primary btn-sm" data-action="confirm-recovery" data-id="${escapeText(m.id)}" data-code="${escapeText(m.handoff.claimCode)}">Confirm Recovered</button>
            </div>
          </div>`;
      } else if (m.status === 'RECOVERED') {
        actionHtml = '<div class="handoff-box"><strong>Case Closed: RECOVERED</strong> · Item returned to owner.</div>';
      } else if (m.lockedOut) {
        actionHtml = `<div class="toast error">Verification locked after ${m.attemptsUsed} failed attempts. Escalated to review.</div>`;
      } else {
        actionHtml = `
          <button type="button" class="btn btn-primary" data-action="open-verify" data-id="${escapeText(m.id)}">
            ${m.questions?.length ? 'Continue Verification' : 'Verify Ownership to Claim'}
          </button>`;
      }

      return `
        <article class="match-card">
          <div class="row-between">
            <strong>Match Confidence: ${pct}% <span class="tag">${escapeText(m.status)}</span></strong>
            <span class="tag">${escapeText(m.distanceKm)} km · Δ${escapeText(m.deltaHours)}h</span>
          </div>
          <div class="match-pair">
            <div class="pair-box">
              <div><span class="badge badge-lost">Lost / Claim</span></div>
              <strong>${escapeText(lost?.title || m.lostItemId)}</strong>
              <span class="muted">${escapeText(lost?.locationName || '')}</span>
            </div>
            <div class="pair-box">
              <div><span class="badge badge-found">Found</span></div>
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

function renderNotifications() {
  if (state.notifications.length === 0) {
    el.panelNotifications.innerHTML =
      '<div class="card"><p class="muted">No notifications yet. Match alerts and Claim Passes appear here in real time.</p></div>';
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

function renderTraces() {
  if (state.traces.length === 0) {
    el.panelTraces.innerHTML =
      '<div class="card"><p class="muted">No agent actions logged yet. Run a search, report an item, or click Run Demo Match.</p></div>';
    return;
  }
  el.panelTraces.innerHTML = `<ol class="trace-list">${state.traces
    .map(
      (t) => `
      <li class="trace-item">
        <div class="row-between">
          <span class="trace-agent">${escapeText(t.agent)}</span>
          <span class="tag">${escapeText(t.mode)} · ${new Date(t.timestamp).toLocaleTimeString()}</span>
        </div>
        <strong>${escapeText(t.action)}</strong>
        <p class="muted">${escapeText(t.detail)}</p>
      </li>`
    )
    .join('')}</ol>`;
}

function renderAll() {
  updateCountsAndStatus();
  renderSideFeed();
  renderSearchResults();
  renderMatches();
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

function switchTab(tabName) {
  state.activeTab = tabName;
  const meta = TAB_META[tabName] || TAB_META.find;
  el.viewTitle.textContent = meta.title;
  el.viewSubtitle.textContent = meta.subtitle;

  const map = [
    ['find', 'tab-find', el.panelFind],
    ['report-found', 'tab-report-found', el.panelReportFound],
    ['matches', 'tab-matches', el.panelMatches],
    ['notifications', 'tab-notifications', el.panelNotifications],
    ['traces', 'tab-traces', el.panelTraces]
  ];

  for (const [name, btnId, panel] of map) {
    const active = name === tabName;
    const btn = document.getElementById(btnId);
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
    panel.hidden = !active;
  }

  // Context-aware side feed: owners see Found items; finders see Lost alerts
  if (tabName === 'report-found') {
    state.sideFilter = 'lost';
  } else if (tabName === 'find') {
    state.sideFilter = 'found';
  }
  renderSideFeed();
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
      <p class="muted">Attempts used: ${match.attemptsUsed}/${match.maxAttempts}. Answer accurately to unlock the pickup pass.</p>
      ${match.verificationFeedback ? `<div class="toast warning">${escapeText(match.verificationFeedback)}</div>` : ''}
      <form id="verify-form" class="form-stack">
        ${questionsHtml}
        <button type="submit" class="btn btn-primary btn-full">Submit Ownership Answers</button>
      </form>`;

    document.getElementById('verify-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const answers = (match.questions || []).map((_, idx) => document.getElementById(`verify-q-${idx}`).value.trim());
      try {
        const res = await apiFetch(`/api/matches/${encodeURIComponent(matchId)}/verify/submit`, {
          method: 'POST',
          body: JSON.stringify({ answers })
        });
        await refreshDashboard();
        if (res.match.status === 'HANDOFF_SCHEDULED') {
          showToast(`Ownership verified! Claim Code #${res.match.handoff.claimCode} ready.`, 'success');
          el.verifyDialog.close();
          switchTab('matches');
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

function setDefaultTimestamps() {
  const now = new Date();
  now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
  const localIso = now.toISOString().slice(0, 16);
  el.lostTime.value = localIso;
  el.foundTime.value = localIso;
}

function setupPhotoInput(inputEl, previewWrap, previewImg, clearBtn, targetKey) {
  inputEl.addEventListener('change', () => {
    const file = inputEl.files?.[0];
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) {
      showToast('Please select an image under 4 MB.', 'error');
      inputEl.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      state[targetKey] = String(reader.result);
      previewImg.src = state[targetKey];
      previewWrap.hidden = false;
    };
    reader.readAsDataURL(file);
  });

  clearBtn.addEventListener('click', () => {
    state[targetKey] = null;
    inputEl.value = '';
    previewWrap.hidden = true;
  });
}

function getLostPayload() {
  const fd = new FormData(el.lostForm);
  return {
    type: 'lost',
    title: fd.get('title'),
    description: fd.get('description'),
    locationName: fd.get('locationName'),
    lat: Number(fd.get('lat')),
    lng: Number(fd.get('lng')),
    eventTime: new Date(String(fd.get('eventTime'))).toISOString(),
    reporterName: 'Owner',
    imageDataUrl: state.lostPhotoDataUrl
  };
}

function wireEvents() {
  document.getElementById('tab-find').addEventListener('click', () => switchTab('find'));
  document.getElementById('tab-report-found').addEventListener('click', () => switchTab('report-found'));
  document.getElementById('tab-matches').addEventListener('click', () => switchTab('matches'));
  document.getElementById('tab-notifications').addEventListener('click', () => switchTab('notifications'));
  document.getElementById('tab-traces').addEventListener('click', () => switchTab('traces'));

  document.getElementById('side-filter-found').addEventListener('click', () => {
    state.sideFilter = 'found';
    renderSideFeed();
  });
  document.getElementById('side-filter-lost').addEventListener('click', () => {
    state.sideFilter = 'lost';
    renderSideFeed();
  });
  el.sideSearch.addEventListener('input', () => {
    state.sideQuery = el.sideSearch.value;
    renderSideFeed();
  });

  el.lostPreset.addEventListener('change', () => {
    const [lat, lng, name] = el.lostPreset.value.split(',');
    el.lostLat.value = lat;
    el.lostLng.value = lng;
    el.lostLocation.value = name;
  });

  el.foundPreset.addEventListener('change', () => {
    const [lat, lng, name] = el.foundPreset.value.split(',');
    el.foundLat.value = lat;
    el.foundLng.value = lng;
    el.foundLocation.value = name;
  });

  setupPhotoInput(el.lostPhoto, el.lostPreviewWrap, el.lostPreview, document.getElementById('lost-clear-photo'), 'lostPhotoDataUrl');
  setupPhotoInput(el.foundPhoto, el.foundPreviewWrap, el.foundPreview, document.getElementById('found-clear-photo'), 'foundPhotoDataUrl');

  // Owner Flow 1: Instant AI Search across Found items
  el.lostForm.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const btn = document.getElementById('btn-search-lost');
    try {
      btn.disabled = true;
      btn.textContent = 'Searching Found Items…';
      state.searchResults = await apiFetch('/api/search', {
        method: 'POST',
        body: JSON.stringify(getLostPayload())
      });
      await refreshDashboard();
      showToast(`Found ${state.searchResults.results.length} candidate(s).`, 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Search Matching Found Items';
    }
  });

  // Owner Flow 2: Post Lost Alert if item isn't found yet
  document.getElementById('btn-post-lost-alert').addEventListener('click', async () => {
    try {
      const res = await apiFetch('/api/items', {
        method: 'POST',
        body: JSON.stringify(getLostPayload())
      });
      showToast(
        res.matches?.length
          ? `Lost Alert posted & ${res.matches.length} automatic match(es) found!`
          : 'Lost Alert posted. You will be notified if a matching item is turned in.',
        'success'
      );
      el.lostForm.reset();
      setDefaultTimestamps();
      state.lostPhotoDataUrl = null;
      el.lostPreviewWrap.hidden = true;
      await refreshDashboard();
      if (res.matches?.length) switchTab('matches');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Finder Flow: Detailed Found Report + Confidential Traits
  el.foundForm.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const fd = new FormData(el.foundForm);
    const payload = {
      type: 'found',
      title: fd.get('title'),
      description: fd.get('description'),
      locationName: fd.get('locationName'),
      lat: Number(fd.get('lat')),
      lng: Number(fd.get('lng')),
      eventTime: new Date(String(fd.get('eventTime'))).toISOString(),
      reporterName: fd.get('reporterName'),
      contactHint: fd.get('contactHint'),
      secretHint: fd.get('secretHint'),
      imageDataUrl: state.foundPhotoDataUrl
    };

    const btn = document.getElementById('btn-submit-found');
    try {
      btn.disabled = true;
      btn.textContent = 'Analyzing & Matching…';
      const res = await apiFetch('/api/items', { method: 'POST', body: JSON.stringify(payload) });
      showToast(
        res.matches?.length
          ? `Found item logged & matched with ${res.matches.length} Lost Alert(s)!`
          : 'Found item logged! Confidential details are protected for owner verification.',
        'success'
      );
      el.foundForm.reset();
      setDefaultTimestamps();
      state.foundPhotoDataUrl = null;
      el.foundPreviewWrap.hidden = true;
      await refreshDashboard();
      if (res.matches?.length) switchTab('matches');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Submit Found Report & Auto-Match';
    }
  });

  document.getElementById('btn-run-demo-match').addEventListener('click', async () => {
    try {
      const target = state.items.find((i) => i.type === 'lost') || state.items[0];
      if (!target) return showToast('No items available.', 'warning');
      const res = await apiFetch(`/api/items/${encodeURIComponent(target.id)}/match`, { method: 'POST', body: '{}' });
      await refreshDashboard();
      switchTab('matches');
      showToast(`Demo scan complete: ${res.matches.length} match(es) paired.`, 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('btn-reset-demo').addEventListener('click', async () => {
    state.searchResults = null;
    await apiFetch('/api/demo/reset', { method: 'POST', body: '{}' });
    await refreshDashboard();
    showToast('Demo data restored.', 'info');
  });

  document.addEventListener('click', async (ev) => {
    const camBtn = ev.target.closest('button[data-camera-target]');
    if (camBtn) {
      state.cameraTarget = camBtn.dataset.cameraTarget;
      try {
        state.cameraStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        el.cameraVideo.srcObject = state.cameraStream;
        el.cameraDialog.showModal();
      } catch {
        showToast('Camera unavailable or permission denied.', 'warning');
      }
      return;
    }

    const btn = ev.target.closest('button[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;
    const id = btn.dataset.id;

    if (action === 'claim-found') {
      try {
        const res = await apiFetch(`/api/found/${encodeURIComponent(id)}/claim`, {
          method: 'POST',
          body: JSON.stringify({
            claimDescription: document.getElementById('lost-description')?.value || ''
          })
        });
        await refreshDashboard();
        await openVerificationModal(res.match.id);
      } catch (err) {
        showToast(err.message, 'error');
      }
    } else if (action === 'match-item') {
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
    updateCountsAndStatus();
    showToast('Session Gemini API key saved.', 'success');
  });
  document.getElementById('btn-clear-key').addEventListener('click', () => {
    sessionStorage.removeItem('gemini_api_key');
    el.sessionApiKey.value = '';
    el.settingsDialog.close();
    updateCountsAndStatus();
    showToast('Session API key cleared.', 'info');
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
    const dataUrl = el.cameraCanvas.toDataURL('image/jpeg', 0.85);
    if (state.cameraTarget === 'lost') {
      state.lostPhotoDataUrl = dataUrl;
      el.lostPreview.src = dataUrl;
      el.lostPreviewWrap.hidden = false;
    } else {
      state.foundPhotoDataUrl = dataUrl;
      el.foundPreview.src = dataUrl;
      el.foundPreviewWrap.hidden = false;
    }
    stopCamera();
  });
}

function connectNotificationStream() {
  const evtSource = new EventSource('/api/notifications/stream');
  evtSource.addEventListener('notification', (ev) => {
    const note = JSON.parse(ev.data);
    state.notifications.unshift(note);
    updateCountsAndStatus();
    renderNotifications();
  });
  evtSource.addEventListener('trace', (ev) => {
    const trace = JSON.parse(ev.data);
    state.traces.unshift(trace);
    updateCountsAndStatus();
    renderTraces();
  });
}

setDefaultTimestamps();
wireEvents();
refreshDashboard().catch((err) => showToast(err.message, 'error'));
connectNotificationStream();
