import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/server.js';
import { GeminiDetectiveService } from '../src/services/geminiService.js';
import { StorageService } from '../src/services/storageService.js';

async function startTestServer() {
  const storage = new StorageService({ persistPath: null, seedDemo: true });
  const config = {
    port: 0,
    geminiApiKey: '',
    visionModel: 'gemini-2.5-flash',
    embedModel: 'gemini-embedding-001',
    maxImageBytes: 4 * 1024 * 1024,
    maxVerificationAttempts: 3
  };
  const gemini = new GeminiDetectiveService(config);
  const { app } = createApp({ config, storage, gemini });

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  return { server, baseUrl };
}

test('HTTP API healthz, dashboard, item creation, and security headers work', async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    const healthRes = await fetch(`${baseUrl}/healthz`);
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(healthRes.headers.get('x-frame-options'), 'DENY');
    const health = await healthRes.json();
    assert.equal(health.status, 'ok');

    const dashRes = await fetch(`${baseUrl}/api/dashboard`);
    assert.equal(dashRes.status, 200);
    const dash = await dashRes.json();
    assert.ok(dash.items.length >= 4);
    for (const item of dash.items) {
      assert.equal(item.vision.hiddenTraits, undefined, 'Public API must not expose confidential traits');
    }

    const badCreate = await fetch(`${baseUrl}/api/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'lost', title: 'x' })
    });
    assert.equal(badCreate.status, 400);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('HTTP owner search (/api/search) and direct found-item claim (/api/found/:id/claim) flow', async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    const searchRes = await fetch(`${baseUrl}/api/search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Navy Sony Earbuds Case',
        description: 'Wireless navy blue earbuds charging case lost in library',
        locationName: 'NIAT Library 2nd Floor',
        lat: 17.4435,
        lng: 78.3772,
        eventTime: new Date().toISOString()
      })
    });
    assert.equal(searchRes.status, 200);
    const searchData = await searchRes.json();
    assert.ok(searchData.results.length >= 1);
    assert.equal(searchData.results[0].foundItem.id, 'item_demo_found_earbuds');

    const claimRes = await fetch(`${baseUrl}/api/found/item_demo_found_earbuds/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ claimDescription: 'Lost my navy Sony earbuds with star sticker' })
    });
    assert.equal(claimRes.status, 200);
    const { match } = await claimRes.json();
    assert.equal(match.questions.length, 3);

    const verifyRes = await fetch(`${baseUrl}/api/matches/${match.id}/verify/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        answers: [
          'Silver star sticker on the top lid and scuff on bottom-left corner',
          'NIAT Library Study Carrels',
          'Navy Sony wireless earbuds case'
        ]
      })
    });
    assert.equal(verifyRes.status, 200);
    const verified = await verifyRes.json();
    assert.equal(verified.match.status, 'HANDOFF_SCHEDULED');
    assert.match(verified.match.handoff.claimCode, /^\d{6}$/);

    const badClaimCodeRes = await fetch(`${baseUrl}/api/matches/${match.id}/recover`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ claimCode: '000000' })
    });
    assert.equal(badClaimCodeRes.status, 400);

    const recoverRes = await fetch(`${baseUrl}/api/matches/${match.id}/recover`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ claimCode: verified.match.handoff.claimCode })
    });
    assert.equal(recoverRes.status, 200);
    const recovered = await recoverRes.json();
    assert.equal(recovered.match.status, 'RECOVERED');

    const missingItemClaim = await fetch(`${baseUrl}/api/found/nonexistent_id/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}'
    });
    assert.equal(missingItemClaim.status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

