import { escapeText } from './api.js';

function signalBar(label, val) {
  const pct = Math.round((val || 0) * 100);
  return `
    <div class="signal-box">
      <div>${escapeText(label)}: <strong>${pct}%</strong></div>
      <div class="progress-track" aria-hidden="true"><div class="progress-fill" style="width:${pct}%"></div></div>
    </div>`;
}

export function renderSideFeed(state, el) {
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

export function renderSearchResults(state, el) {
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

export function renderMatches(state, el) {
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
            <div><strong>Owner Claim Pass</strong> — Show this code at <strong>${escapeText(m.handoff.pickupLocation)}</strong></div>
            <div class="claim-code">#${escapeText(m.handoff.claimCode)}</div>
            <form class="handoff-verify-form" data-match-id="${escapeText(m.id)}">
              <label for="code-${escapeText(m.id)}" class="sr-only">Enter 6-digit claim code at desk</label>
              <input id="code-${escapeText(m.id)}" name="claimCode" type="text" inputmode="numeric" pattern="\\d{6}" maxlength="6" required placeholder="Finder/Desk: enter 6-digit code">
              <button type="submit" class="btn btn-primary btn-sm">Verify Handoff</button>
              <a class="btn btn-secondary btn-sm" href="${escapeText(m.handoff.mapsUrl)}" target="_blank" rel="noopener noreferrer">Google Maps</a>
            </form>
          </div>`;
      } else if (m.status === 'RECOVERED') {
        actionHtml = '<div class="handoff-box"><strong>Case Closed: RECOVERED</strong> · Claim code verified and item returned.</div>';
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

export function renderNotifications(state, el) {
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

export function renderTraces(state, el) {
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
