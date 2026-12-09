import test from 'node:test';
import assert from 'node:assert/strict';
import { DetectiveWorkflow, toPublicItem } from '../src/agents/detectiveWorkflow.js';
import { GeminiDetectiveService } from '../src/services/geminiService.js';
import { StorageService } from '../src/services/storageService.js';

test('end-to-end 4-agent workflow: intake redaction, match, verification, lockout, and recovery', async () => {
  const storage = new StorageService({ persistPath: null, seedDemo: false });
  const gemini = new GeminiDetectiveService({ geminiApiKey: '', visionModel: 'gemini-2.5-flash', embedModel: 'gemini-embedding-001' });
  const workflow = new DetectiveWorkflow({ storage, gemini, maxVerificationAttempts: 2 });

  const foundResult = await workflow.submitReport({
    type: 'found',
    title: 'Silver MacBook Air 13-inch',
    description: 'Found silver MacBook Air in study hall with a green leaf sticker near trackpad.',
    locationName: 'NIAT Study Hall',
    lat: 17.4436,
    lng: 78.3773,
    eventTime: '2026-12-09T10:00:00.000Z',
    reporterName: 'Finder A',
    contactHint: 'Security Desk',
    secretHint: 'Green leaf sticker on palm rest and serial ends in 9X2',
    image: null
  });

  // Public item view must NEVER leak hiddenTraits
  const publicFound = toPublicItem(storage.getItemById(foundResult.item.id));
  assert.equal(publicFound.vision.hiddenTraits, undefined);
  assert.ok(publicFound.vision.hiddenTraitCount >= 1);

  const lostResult = await workflow.submitReport({
    type: 'lost',
    title: 'Silver MacBook Air Laptop',
    description: 'Lost my silver MacBook Air 13-inch in the study hall around morning.',
    locationName: 'NIAT Study Hall',
    lat: 17.4435,
    lng: 78.3772,
    eventTime: '2026-12-09T08:30:00.000Z',
    reporterName: 'Owner B',
    contactHint: 'In-app',
    secretHint: '',
    image: null
  });

  assert.ok(lostResult.matches.length >= 1, 'Expected autonomous match between lost and found laptops');
  const matchId = lostResult.matches[0].id;

  const started = await workflow.startVerification(matchId);
  assert.equal(started.questions.length, 3);

  // Wrong answer fails attempt 1
  const failAttempt = await workflow.submitVerification(matchId, ['red umbrella', 'yesterday', 'no']);
  assert.equal(failAttempt.status, 'VERIFICATION_PENDING');
  assert.equal(failAttempt.attemptsUsed, 1);

  // Accurate answer passes verification and issues 6-digit claim code
  const passAttempt = await workflow.submitVerification(matchId, [
    'Green leaf sticker on the palm rest and serial ending in 9X2',
    'NIAT Study Hall around morning',
    'Silver MacBook Air 13-inch'
  ]);
  assert.equal(passAttempt.status, 'HANDOFF_SCHEDULED');
  assert.match(passAttempt.handoff.claimCode, /^\d{6}$/);

  const recovered = await workflow.confirmRecovery(matchId, passAttempt.handoff.claimCode);
  assert.equal(recovered.status, 'RECOVERED');
});

test('verification locks out after exceeding maxVerificationAttempts', async () => {
  const storage = new StorageService({ persistPath: null, seedDemo: true });
  const gemini = new GeminiDetectiveService({ geminiApiKey: '', visionModel: 'gemini-2.5-flash', embedModel: 'gemini-embedding-001' });
  const workflow = new DetectiveWorkflow({ storage, gemini, maxVerificationAttempts: 2 });

  const matches = await workflow.findMatchesForItem('item_demo_lost_earbuds');
  assert.ok(matches.length >= 1);
  const matchId = matches[0].id;

  await workflow.startVerification(matchId);
  await workflow.submitVerification(matchId, ['wrong', 'nope', 'blank']);
  const secondFail = await workflow.submitVerification(matchId, ['wrong again', 'nope', 'blank']);

  assert.equal(secondFail.lockedOut, true);
  assert.equal(secondFail.status, 'LOCKED_OUT');
  await assert.rejects(() => workflow.submitVerification(matchId, ['silver star sticker', 'library', 'sony']), /locked/);
});
