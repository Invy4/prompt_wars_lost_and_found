import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { GeminiDetectiveService } from '../src/services/geminiService.js';
import { StorageService } from '../src/services/storageService.js';
import { cosineSimilarity, rankCandidates } from '../src/utils/similarity.js';

test('StorageService maintains O(1) indexes and coalesces disk writes cleanly', async () => {
  const tmpFile = path.join(os.tmpdir(), `lf-test-${Date.now()}.json`);
  try {
    const storage = new StorageService({ persistPath: tmpFile, seedDemo: false });
    await storage.init();

    await storage.addItem({ id: 'i1', type: 'lost', title: 'Keys', description: 'House keys', locationName: 'Lab', lat: 17.44, lng: 78.37, eventTime: '2026-12-09T09:00:00Z' });
    await storage.addItem({ id: 'i2', type: 'found', title: 'Keys', description: 'Found keys', locationName: 'Lab', lat: 17.44, lng: 78.37, eventTime: '2026-12-09T10:00:00Z' });
    await storage.upsertMatch({ id: 'm1', lostItemId: 'i1', foundItemId: 'i2', status: 'MATCH_FOUND' });
    await storage.flush();

    assert.equal(storage.getItemById('i1')?.title, 'Keys');
    assert.equal(storage.getMatchByPair('i1', 'i2')?.id, 'm1');

    const persisted = JSON.parse(await fs.readFile(tmpFile, 'utf8'));
    assert.equal(persisted.items.length, 2);
    assert.equal(persisted.matches.length, 1);
  } finally {
    await fs.rm(tmpFile, { force: true });
  }
});

test('GeminiDetectiveService caches clients per API key and handles missing key safely', async () => {
  const gemini = new GeminiDetectiveService({
    geminiApiKey: '',
    visionModel: 'gemini-2.5-flash',
    embedModel: 'gemini-embedding-001'
  });

  assert.equal(gemini.getClient(), null);
  const clientA = gemini.getClient('AIzaFakeTestKey123456');
  const clientB = gemini.getClient('AIzaFakeTestKey123456');
  assert.ok(clientA);
  assert.strictEqual(clientA, clientB);
});

test('cosineSimilarity and rankCandidates rank best opposite-type candidate first', () => {
  assert.equal(cosineSimilarity([1, 0], [1, 0]), 1);
  assert.equal(cosineSimilarity([1, 0], [0, 1]), 0);
  assert.equal(cosineSimilarity([1, 0], [1]), null);

  const lost = {
    id: 'l1',
    type: 'lost',
    title: 'Black Water Bottle',
    description: 'Black steel flask with mountain sticker',
    lat: 17.445,
    lng: 78.379,
    eventTime: '2026-12-09T08:00:00.000Z',
    vision: { category: 'accessories', colors: ['black'], publicTags: ['bottle', 'flask'] },
    embedding: [0.9, 0.1]
  };

  const candidates = [
    {
      id: 'f_far',
      type: 'found',
      status: 'REPORTED',
      title: 'Red Umbrella',
      description: 'Foldable red umbrella',
      lat: 17.55,
      lng: 78.5,
      eventTime: '2026-12-09T11:00:00.000Z',
      vision: { category: 'accessories', colors: ['red'], publicTags: ['umbrella'] },
      embedding: [0.1, 0.9]
    },
    {
      id: 'f_match',
      type: 'found',
      status: 'REPORTED',
      title: 'Black Steel Flask',
      description: 'Black insulated bottle with decal',
      lat: 17.4451,
      lng: 78.3791,
      eventTime: '2026-12-09T09:30:00.000Z',
      vision: { category: 'accessories', colors: ['black'], publicTags: ['bottle', 'flask'] },
      embedding: [0.88, 0.12]
    }
  ];

  const ranked = rankCandidates(lost, candidates, 2);
  assert.equal(ranked.length, 2);
  assert.equal(ranked[0].candidate.id, 'f_match');
  assert.ok(ranked[0].preFilterScore > ranked[1].preFilterScore);
});
