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
