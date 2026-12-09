import { EventEmitter } from 'node:events';
import { buildGoogleMapsLink } from '../utils/geoTime.js';
import { rankCandidates } from '../utils/similarity.js';
import { createClaimCode, createId } from '../utils/validation.js';

/**
 * Strips confidential verification attributes before returning an item to public API consumers.
 * @param {object} item
 * @returns {object}
 */
export function toPublicItem(item) {
  const vision = item.vision || {};
  return {
    id: item.id,
    type: item.type,
    title: item.title,
    description: item.description,
    locationName: item.locationName,
    lat: item.lat,
    lng: item.lng,
    eventTime: item.eventTime,
    reporterName: item.reporterName,
    status: item.status,
    imageDataUrl: item.image?.dataUrl || null,
    vision: {
      mode: vision.mode || 'seed',
      category: vision.category || 'personal_item',
      brand: vision.brand || '',
      colors: vision.colors || [],
      publicTags: vision.publicTags || [],
      altText: vision.altText || item.title,
      piiDetected: Boolean(vision.piiDetected),
      hiddenTraitCount: Array.isArray(vision.hiddenTraits) ? vision.hiddenTraits.length : 0
    },
    createdAt: item.createdAt
  };
}

/**
 * Strips confidential verification ground-truth from match payloads when needed.
 * @param {object} match
 * @returns {object}
 */
export function toPublicMatch(match) {
  return {
    id: match.id,
    lostItemId: match.lostItemId,
    foundItemId: match.foundItemId,
    status: match.status,
    confidence: match.confidence,
    distanceKm: match.distanceKm,
    deltaHours: match.deltaHours,
    signals: match.signals,
    reasoning: match.reasoning,
    sharedFeatures: match.sharedFeatures,
    mode: match.mode,
    questions: match.questions || [],
    attemptsUsed: match.attemptsUsed || 0,
    maxAttempts: match.maxAttempts || 3,
    lockedOut: Boolean(match.lockedOut),
    verificationFeedback: match.verificationFeedback || null,
    handoff: match.handoff || null,
    createdAt: match.createdAt,
    updatedAt: match.updatedAt
  };
}

/**
 * Orchestrates the 4-Agent Lost & Found Detective pipeline:
 * 1) Vision Intake Agent
 * 2) Autonomous Matching Agent (2-stage pre-filter + Gemini multimodal judge)
 * 3) Ownership Verification Agent (hidden-trait Q&A + brute-force lockout)
 * 4) Recovery & Notification Agent
 */
export class DetectiveWorkflow {
  /**
   * @param {{ storage: import('../services/storageService.js').StorageService, gemini: import('../services/geminiService.js').GeminiDetectiveService, maxVerificationAttempts?: number }} deps
   */
  constructor({ storage, gemini, maxVerificationAttempts = 3 }) {
    this.storage = storage;
    this.gemini = gemini;
    this.maxVerificationAttempts = maxVerificationAttempts;
    this.events = new EventEmitter();
  }

  async logTrace(agent, action, detail, mode = 'system') {
    const trace = {
      id: createId('tr'),
      agent,
      action,
      detail,
      mode,
      timestamp: new Date().toISOString()
    };
    await this.storage.addTrace(trace);
    this.events.emit('trace', trace);
    return trace;
  }

  async notify(title, message, level = 'info', relatedMatchId = null) {
    const note = {
      id: createId('ntf'),
      title,
      message,
      level,
      relatedMatchId,
      timestamp: new Date().toISOString()
    };
    await this.storage.addNotification(note);
    this.events.emit('notification', note);
    return note;
  }

  /**
   * Agent 1 + Agent 2: Ingests a new report, extracts vision traits, and autonomously scans for matches.
   * @param {object} reportData
   * @param {string} [apiKeyOverride]
   */
  async submitReport(reportData, apiKeyOverride) {
    await this.storage.init();

    const item = {
      id: createId('item'),
      ...reportData,
      status: 'REPORTED',
      vision: null,
      embedding: null,
      createdAt: new Date().toISOString()
    };

    const vision = await this.gemini.analyzeItemIntake(item, apiKeyOverride);
    item.vision = vision;

    const embedText = `${item.title}. ${item.description}. Tags: ${vision.publicTags.join(', ')}`;
    item.embedding = await this.gemini.embedItemText(embedText, apiKeyOverride);

    await this.storage.addItem(item);
    await this.logTrace(
      'Vision Intake Agent',
      `Analyzed ${item.type.toUpperCase()} "${item.title}"`,
      `Category: ${vision.category}; Tags: ${vision.publicTags.join(', ')}; Hidden verification traits protected: ${vision.hiddenTraits.length}; PII flagged: ${vision.piiDetected}`,
      vision.mode
    );

    if (vision.piiDetected) {
      await this.notify(
        'Privacy Shield Triggered',
        `Potential sensitive info detected in "${item.title}". Sensitive details were kept confidential for verification.`,
        'warning'
      );
    }

    const matches = await this.findMatchesForItem(item.id, apiKeyOverride);
    return { item: toPublicItem(item), matches: matches.map(toPublicMatch) };
  }

  /**
   * Agent 2: Runs 2-stage hybrid matching for a target item against opposite-type reports.
   * @param {string} itemId
   * @param {string} [apiKeyOverride]
   */
  async findMatchesForItem(itemId, apiKeyOverride) {
    await this.storage.init();
    const sourceItem = this.storage.getItemById(itemId);
    if (!sourceItem) {
      throw new Error('Item not found.');
    }

    const topCandidates = rankCandidates(sourceItem, this.storage.getItems(), 3);
    await this.logTrace(
      'Autonomous Matcher (Stage 1)',
      `Pre-filtered candidates for "${sourceItem.title}"`,
      `Selected top ${topCandidates.length} candidates by geo, time, and semantic overlap (avoiding O(N^2) vision calls).`,
      'algorithm'
    );

    const createdMatches = [];

    for (const candidateEntry of topCandidates) {
      const { lostItem, foundItem, distanceKm, timeMeta, signals } = candidateEntry;
      const judge = await this.gemini.judgeVisualMatch(lostItem, foundItem, signals, apiKeyOverride);

      const combinedConfidence = Number(
        (
          0.42 * judge.visualScore +
          0.23 * signals.descriptionScore +
          0.20 * signals.locationScore +
          0.15 * signals.timeScore
        ).toFixed(4)
      );

      if (combinedConfidence < 0.42) {
        continue;
      }

      const existing = this.storage
        .getMatches()
        .find((m) => m.lostItemId === lostItem.id && m.foundItemId === foundItem.id);

      const matchRecord = existing || {
        id: createId('match'),
        lostItemId: lostItem.id,
        foundItemId: foundItem.id,
        status: 'MATCH_FOUND',
        questions: [],
        attemptsUsed: 0,
        maxAttempts: this.maxVerificationAttempts,
        lockedOut: false,
        verificationFeedback: null,
        handoff: null,
        createdAt: new Date().toISOString()
      };

      matchRecord.confidence = combinedConfidence;
      matchRecord.distanceKm = distanceKm;
      matchRecord.deltaHours = timeMeta.deltaHours;
      matchRecord.signals = {
        visual: judge.visualScore,
        description: signals.descriptionScore,
        location: signals.locationScore,
        time: signals.timeScore
      };
      matchRecord.reasoning = judge.reasoning;
      matchRecord.sharedFeatures = judge.sharedFeatures;
      matchRecord.mode = judge.mode;
      matchRecord.updatedAt = new Date().toISOString();

      await this.storage.upsertMatch(matchRecord);
      await this.storage.updateItem(lostItem.id, { status: 'MATCH_FOUND' });
      await this.storage.updateItem(foundItem.id, { status: 'MATCH_FOUND' });

      createdMatches.push(matchRecord);

      await this.logTrace(
        'Multimodal Match Judge (Stage 2)',
        `Match ${Math.round(combinedConfidence * 100)}% between "${lostItem.title}" & "${foundItem.title}"`,
        `${judge.reasoning} (Distance: ${distanceKm} km, Time delta: ${timeMeta.deltaHours}h)`,
        judge.mode
      );

      await this.notify(
        `Potential Match (${Math.round(combinedConfidence * 100)}%)`,
        `"${lostItem.title}" matched with "${foundItem.title}" (${distanceKm} km apart). Ready for ownership verification.`,
        'success',
        matchRecord.id
      );
    }

    return createdMatches;
  }

  /**
   * Agent 3a: Generates challenge questions from hidden traits of the found item.
   * @param {string} matchId
   * @param {string} [apiKeyOverride]
   */
  async startVerification(matchId, apiKeyOverride) {
    await this.storage.init();
    const match = this.storage.getMatchById(matchId);
    if (!match) throw new Error('Match not found.');
    if (match.lockedOut) throw new Error('Verification locked due to too many failed attempts.');

    const foundItem = this.storage.getItemById(match.foundItemId);
    if (!foundItem) throw new Error('Found item missing.');

    if (!match.questions || match.questions.length === 0) {
      const generated = await this.gemini.generateVerificationQuestions(foundItem, apiKeyOverride);
      await this.storage.updateMatch(match.id, {
        questions: generated.questions,
        status: 'VERIFICATION_PENDING',
        updatedAt: new Date().toISOString()
      });
      await this.storage.updateItem(match.lostItemId, { status: 'VERIFICATION_PENDING' });
      await this.storage.updateItem(match.foundItemId, { status: 'VERIFICATION_PENDING' });

      await this.logTrace(
        'Ownership Verification Agent',
        `Generated ${generated.questions.length} anti-spoofing questions`,
        `Challenge derived from confidential found-item traits for match ${match.id}.`,
        generated.mode
      );
    }

    return toPublicMatch(this.storage.getMatchById(match.id));
  }

  /**
   * Agent 3b + Agent 4: Evaluates claimant answers; if verified, issues Claim Pass & recovery plan.
   * @param {string} matchId
   * @param {string[]} answers
   * @param {string} [apiKeyOverride]
   */
  async submitVerification(matchId, answers, apiKeyOverride) {
    await this.storage.init();
    const match = this.storage.getMatchById(matchId);
    if (!match) throw new Error('Match not found.');
    if (match.lockedOut) throw new Error('Verification locked after exceeding maximum attempts.');
    if (match.status === 'VERIFIED' || match.status === 'HANDOFF_SCHEDULED' || match.status === 'RECOVERED') {
      return toPublicMatch(match);
    }

    const foundItem = this.storage.getItemById(match.foundItemId);
    const lostItem = this.storage.getItemById(match.lostItemId);
    if (!foundItem || !lostItem) throw new Error('Matched items not found.');

    if (!match.questions || match.questions.length === 0) {
      await this.startVerification(match.id, apiKeyOverride);
    }

    const latestMatch = this.storage.getMatchById(match.id);
    const evaluation = await this.gemini.evaluateVerificationAnswers(
      foundItem,
      latestMatch.questions,
      answers,
      apiKeyOverride
    );

    const attemptsUsed = (latestMatch.attemptsUsed || 0) + 1;

    if (evaluation.verified) {
      const claimCode = createClaimCode();
      const handoff = {
        claimCode,
        pickupLocation: `${foundItem.locationName} — Security / Front Desk`,
        mapsUrl: buildGoogleMapsLink(foundItem.lat, foundItem.lng),
        finderContactHint: foundItem.contactHint || 'Verified In-App Handoff',
        suggestedWindow: 'Today, within campus/public security desk hours (9:00 AM – 6:00 PM)',
        verifiedAt: new Date().toISOString()
      };

      const updated = await this.storage.updateMatch(match.id, {
        status: 'HANDOFF_SCHEDULED',
        attemptsUsed,
        verificationFeedback: evaluation.feedback,
        handoff,
        updatedAt: new Date().toISOString()
      });

      await this.storage.updateItem(lostItem.id, { status: 'HANDOFF_SCHEDULED' });
      await this.storage.updateItem(foundItem.id, { status: 'HANDOFF_SCHEDULED' });

      await this.logTrace(
        'Recovery & Handoff Agent',
        `Ownership verified (${Math.round(evaluation.confidence * 100)}%) — Claim Code issued`,
        `Scheduled safe handoff at "${handoff.pickupLocation}" with Claim Code #${claimCode}.`,
        evaluation.mode
      );

      await this.notify(
        'Ownership Verified! Claim Pass Ready',
        `Your claim for "${foundItem.title}" is approved. Use Claim Code #${claimCode} at ${handoff.pickupLocation}.`,
        'success',
        match.id
      );

      return toPublicMatch(updated);
    }

    const lockedOut = attemptsUsed >= this.maxVerificationAttempts;
    const updated = await this.storage.updateMatch(match.id, {
      attemptsUsed,
      lockedOut,
      status: lockedOut ? 'LOCKED_OUT' : 'VERIFICATION_PENDING',
      verificationFeedback: lockedOut
        ? 'Maximum verification attempts reached. Escalated for manual campus security review.'
        : evaluation.feedback,
      updatedAt: new Date().toISOString()
    });

    await this.logTrace(
      'Ownership Verification Agent',
      lockedOut ? 'Verification locked after failed attempts' : `Attempt ${attemptsUsed}/${this.maxVerificationAttempts} failed`,
      updated.verificationFeedback,
      evaluation.mode
    );

    if (lockedOut) {
      await this.notify(
        'Security Lockout Triggered',
        `Verification for match ${match.id} locked after ${attemptsUsed} unsuccessful attempts.`,
        'warning',
        match.id
      );
    }

    return toPublicMatch(updated);
  }

  /**
   * Agent 4: Marks the scheduled handoff as completed/recovered.
   * @param {string} matchId
   * @param {string} claimCode
   */
  async confirmRecovery(matchId, claimCode) {
    await this.storage.init();
    const match = this.storage.getMatchById(matchId);
    if (!match) throw new Error('Match not found.');
    if (!match.handoff || String(claimCode).trim() !== match.handoff.claimCode) {
      throw new Error('Invalid 6-digit claim code.');
    }

    const updated = await this.storage.updateMatch(match.id, {
      status: 'RECOVERED',
      handoff: { ...match.handoff, recoveredAt: new Date().toISOString() },
      updatedAt: new Date().toISOString()
    });

    await this.storage.updateItem(match.lostItemId, { status: 'RECOVERED' });
    await this.storage.updateItem(match.foundItemId, { status: 'RECOVERED' });

    await this.logTrace(
      'Recovery & Handoff Agent',
      `Item recovery confirmed for match ${match.id}`,
      'Claim code validated and case closed as RECOVERED.',
      'system'
    );

    await this.notify(
      'Case Closed: Item Recovered!',
      `Match ${match.id} has been verified and safely returned to its owner.`,
      'success',
      match.id
    );

    return toPublicMatch(updated);
  }
}
