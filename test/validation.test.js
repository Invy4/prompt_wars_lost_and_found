import test from 'node:test';
import assert from 'node:assert/strict';
import { escapeHtml, validateImageDataUrl, validateReportPayload } from '../src/utils/validation.js';

const TINY_PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

test('escapeHtml neutralizes HTML injection characters', () => {
  assert.equal(escapeHtml('<script>alert("x")</script>'), '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
});

test('validateImageDataUrl accepts valid PNG and rejects spoofed MIME magic bytes', () => {
  const valid = validateImageDataUrl(`data:image/png;base64,${TINY_PNG_BASE64}`);
  assert.equal(valid.ok, true);
  assert.equal(valid.mimeType, 'image/png');

  const spoofedPayload = Buffer.from('<script>alert(1)</script>', 'utf8').toString('base64');
  const spoofed = validateImageDataUrl(`data:image/png;base64,${spoofedPayload}`);
  assert.equal(spoofed.ok, false);
});

test('validateReportPayload validates required fields, coordinates, and timestamps', () => {
  const invalid = validateReportPayload({ type: 'other', title: 'ab' });
  assert.equal(invalid.ok, false);

  const valid = validateReportPayload({
    type: 'lost',
    title: 'Blue Backpack',
    description: 'Canvas backpack with laptop sleeve',
    locationName: 'Main Library',
    lat: 17.4435,
    lng: 78.3772,
    eventTime: '2026-12-09T09:00:00.000Z',
    imageDataUrl: `data:image/png;base64,${TINY_PNG_BASE64}`
  });
  assert.equal(valid.ok, true);
  assert.equal(valid.data.type, 'lost');
  assert.equal(valid.data.image.mimeType, 'image/png');
});
