import { computeLocationScore, computeTimeScore, haversineKm } from './geoTime.js';

const STOP_WORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'in', 'on', 'at', 'near', 'with', 'for', 'to', 'of', 'my', 'i', 'lost', 'found', 'item'
]);

/**
 * Tokenizes text into normalized keywords for fast lexical comparison.
 * @param {string} text
 * @returns {Set<string>}
 */
export function tokenize(text) {
  const words = String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOP_WORDS.has(w));
  return new Set(words);
}

/**
 * Computes Jaccard similarity between two sets of tokens in [0, 1].
 * @param {Set<string>} setA
 * @param {Set<string>} setB
 * @returns {number}
 */
export function jaccardSimilarity(setA, setB) {
  if (setA.size === 0 && setB.size === 0) return 0;
  let intersection = 0;
  for (const item of setA) {
    if (setB.has(item)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : Number((intersection / union).toFixed(4));
}

/**
 * Computes cosine similarity between two numeric embedding vectors.
 * Returns normalized score in [0, 1].
 * @param {number[] | null | undefined} vecA
 * @param {number[] | null | undefined} vecB
 * @returns {number | null}
 */
export function cosineSimilarity(vecA, vecB) {
  if (!Array.isArray(vecA) || !Array.isArray(vecB) || vecA.length === 0 || vecA.length !== vecB.length) {
    return null;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < vecA.length; i += 1) {
    dot += vecA[i] * vecB[i];
    normA += vecA[i] * vecA[i];
    normB += vecB[i] * vecB[i];
  }
  if (normA === 0 || normB === 0) return 0;
  const raw = dot / (Math.sqrt(normA) * Math.sqrt(normB));
  return Number(Math.max(0, Math.min(1, raw)).toFixed(4));
}

/**
 * Scores attribute overlap (category, brand, colors, tags) extracted by Vision Intake.
 * @param {object} itemA
 * @param {object} itemB
 * @returns {number}
 */
export function computeAttributeScore(itemA, itemB) {
  const visionA = itemA.vision || {};
  const visionB = itemB.vision || {};

  let score = 0;
  let weight = 0;

  if (visionA.category && visionB.category) {
    weight += 0.45;
    if (visionA.category.toLowerCase() === visionB.category.toLowerCase()) score += 0.45;
  }

  if (visionA.brand && visionB.brand) {
    weight += 0.2;
    if (visionA.brand.toLowerCase() === visionB.brand.toLowerCase()) score += 0.2;
  }

  const colorsA = new Set((visionA.colors || []).map((c) => c.toLowerCase()));
  const colorsB = new Set((visionB.colors || []).map((c) => c.toLowerCase()));
  if (colorsA.size > 0 && colorsB.size > 0) {
    weight += 0.2;
    score += 0.2 * jaccardSimilarity(colorsA, colorsB);
  }

  const tagsA = new Set((visionA.publicTags || []).map((t) => t.toLowerCase()));
  const tagsB = new Set((visionB.publicTags || []).map((t) => t.toLowerCase()));
  if (tagsA.size > 0 && tagsB.size > 0) {
    weight += 0.15;
    score += 0.15 * jaccardSimilarity(tagsA, tagsB);
  }

  return weight > 0 ? Number((score / weight).toFixed(4)) : 0.3;
}

/**
 * Fast Stage-1 pre-filter scoring across description, attributes, time, and location.
 * Avoids sending N*M images to Gemini so only top-K candidates need multimodal judging.
 * @param {object} sourceItem
 * @param {object[]} candidates
 * @param {number} topK
 * @returns {Array<object>}
 */
export function rankCandidates(sourceItem, candidates, topK = 3) {
  const sourceTokens = tokenize(
    `${sourceItem.title} ${sourceItem.description} ${(sourceItem.vision?.publicTags || []).join(' ')}`
  );

  const scored = candidates
    .filter((candidate) => candidate.id !== sourceItem.id && candidate.type !== sourceItem.type)
    .filter((candidate) => candidate.status !== 'RECOVERED')
    .map((candidate) => {
      const lostItem = sourceItem.type === 'lost' ? sourceItem : candidate;
      const foundItem = sourceItem.type === 'found' ? sourceItem : candidate;

      const candTokens = tokenize(
        `${candidate.title} ${candidate.description} ${(candidate.vision?.publicTags || []).join(' ')}`
      );
      const lexicalScore = jaccardSimilarity(sourceTokens, candTokens);
      const embedSim = cosineSimilarity(sourceItem.embedding, candidate.embedding);
      const descriptionScore = embedSim !== null ? Number((0.65 * embedSim + 0.35 * lexicalScore).toFixed(4)) : lexicalScore;

      const attributeScore = computeAttributeScore(sourceItem, candidate);
      const distanceKm = Number(haversineKm(lostItem.lat, lostItem.lng, foundItem.lat, foundItem.lng).toFixed(2));
      const locationScore = computeLocationScore(distanceKm);
      const timeMeta = computeTimeScore(lostItem.eventTime, foundItem.eventTime);

      const preFilterScore = Number(
        (0.35 * descriptionScore + 0.30 * attributeScore + 0.20 * locationScore + 0.15 * timeMeta.score).toFixed(4)
      );

      return {
        candidate,
        lostItem,
        foundItem,
        distanceKm,
        timeMeta,
        signals: {
          descriptionScore,
          attributeScore,
          locationScore,
          timeScore: timeMeta.score
        },
        preFilterScore
      };
    })
    .sort((a, b) => b.preFilterScore - a.preFilterScore);

  return scored.slice(0, topK);
}
