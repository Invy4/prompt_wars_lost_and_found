import { GoogleGenAI } from '@google/genai';
import { jaccardSimilarity, tokenize } from '../utils/similarity.js';

const RASTER_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_CLIENT_CACHE = 8;
const MAX_EMBED_CACHE = 200;

const CATEGORY_KEYWORDS = {
  electronics: ['phone', 'iphone', 'laptop', 'macbook', 'earbuds', 'airpods', 'headphones', 'charger', 'watch', 'tablet', 'camera'],
  wallet_id: ['wallet', 'purse', 'card', 'passport', 'id', 'license', 'badge'],
  keys: ['key', 'keys', 'keychain', 'fob', 'lanyard'],
  bag: ['backpack', 'bag', 'tote', 'luggage', 'suitcase', 'pouch'],
  accessories: ['glasses', 'sunglasses', 'bottle', 'flask', 'umbrella', 'jacket', 'hoodie', 'ring']
};

const COLOR_WORDS = ['black', 'white', 'silver', 'gray', 'grey', 'blue', 'navy', 'red', 'green', 'yellow', 'gold', 'pink', 'purple', 'brown', 'orange'];

function inferCategory(text) {
  const lower = text.toLowerCase();
  for (const [category, words] of Object.entries(CATEGORY_KEYWORDS)) {
    if (words.some((w) => lower.includes(w))) return category;
  }
  return 'personal_item';
}

function inferColors(text) {
  const lower = text.toLowerCase();
  return COLOR_WORDS.filter((c) => lower.includes(c));
}

function safeParseJson(rawText) {
  if (!rawText || typeof rawText !== 'string') return null;
  const cleaned = rawText
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

function buildRasterPart(image) {
  if (!image || !RASTER_MIMES.has(image.mimeType)) return null;
  let base64 = image.base64 || '';
  if (!base64 && typeof image.dataUrl === 'string') {
    const commaIdx = image.dataUrl.indexOf(',');
    if (commaIdx !== -1) base64 = image.dataUrl.slice(commaIdx + 1);
  }
  return base64 ? { inlineData: { mimeType: image.mimeType, data: base64 } } : null;
}

/**
 * Service wrapping Google Gemini Multimodal & Embedding APIs with client/embedding caching
 * and a deterministic heuristic fallback.
 */
export class GeminiDetectiveService {
  /**
   * @param {{ geminiApiKey: string, visionModel: string, embedModel: string }} config
   */
  constructor(config) {
    this.config = config;
    this.clientCache = new Map();
    this.embedCache = new Map();
  }

  getClient(apiKeyOverride) {
    const key = (apiKeyOverride || this.config.geminiApiKey || '').trim();
    if (!key) return null;
    if (!this.clientCache.has(key)) {
      if (this.clientCache.size >= MAX_CLIENT_CACHE) {
        const oldestKey = this.clientCache.keys().next().value;
        this.clientCache.delete(oldestKey);
      }
      this.clientCache.set(key, new GoogleGenAI({ apiKey: key }));
    }
    return this.clientCache.get(key);
  }

  /**
   * Shared structured-JSON helper eliminating repeated try/catch/parse logic.
   * @param {Array<unknown>} contents
   * @param {number} temperature
   * @param {string} [apiKeyOverride]
   * @param {string} [label]
   */
  async requestStructuredJson(contents, temperature, apiKeyOverride, label = 'gemini') {
    const client = this.getClient(apiKeyOverride);
    if (!client) return null;
    try {
      const response = await client.models.generateContent({
        model: this.config.visionModel,
        contents,
        config: { responseMimeType: 'application/json', temperature }
      });
      return safeParseJson(response.text);
    } catch (err) {
      console.warn(`Gemini ${label} fallback triggered:`, err.message);
      return null;
    }
  }

  /**
   * Agent 1: Extracts public tags, accessible alt-text, PII warning, and hidden verification traits.
   * @param {object} item
   * @param {string} [apiKeyOverride]
   */
  async analyzeItemIntake(item, apiKeyOverride) {
    const rasterPart = buildRasterPart(item.image);
    const prompt = [
      'You are the Vision Intake Agent for a Lost & Found platform.',
      `Report type: ${item.type}. Title: "${item.title}". Description: "${item.description}".`,
      item.secretHint ? `Reporter private hint: "${item.secretHint}".` : '',
      'Return ONLY valid JSON with keys:',
      '{',
      '  "category": "short snake_case category like electronics, wallet_id, keys, bag, accessories",',
      '  "brand": "brand name or empty string",',
      '  "colors": ["list of visible primary colors"],',
      '  "publicTags": ["3-6 non-sensitive descriptive tags"],',
      '  "altText": "concise accessible image description for screen readers",',
      '  "piiDetected": boolean (true if ID number, phone, email, card digits, or personal screen text is visible),',
      '  "hiddenTraits": ["2-4 specific subtle visual traits suitable ONLY for verifying ownership without leaking publicly"]',
      '}'
    ].filter(Boolean).join('\n');

    const parsed = await this.requestStructuredJson(
      rasterPart ? [prompt, rasterPart] : [prompt],
      0.2,
      apiKeyOverride,
      'intake'
    );

    if (parsed && typeof parsed === 'object') {
      return {
        mode: 'gemini',
        category: String(parsed.category || inferCategory(`${item.title} ${item.description}`)),
        brand: String(parsed.brand || ''),
        colors: Array.isArray(parsed.colors) ? parsed.colors.map(String).slice(0, 5) : [],
        publicTags: Array.isArray(parsed.publicTags) ? parsed.publicTags.map(String).slice(0, 8) : [],
        altText: String(parsed.altText || `${item.type} item: ${item.title}`),
        piiDetected: Boolean(parsed.piiDetected),
        hiddenTraits: Array.isArray(parsed.hiddenTraits)
          ? parsed.hiddenTraits.map(String).filter(Boolean).slice(0, 5)
          : []
      };
    }

    const combined = `${item.title} ${item.description}`;
    const tokens = [...tokenize(combined)].slice(0, 6);
    const colors = inferColors(combined);
    const hiddenTraits = [];
    if (item.secretHint) hiddenTraits.push(item.secretHint);
    const markMatch = combined.match(/(sticker|scratch|engrav\w+|keychain|crack|initials|charm|case)\s*[^,.]*/i);
    if (markMatch) hiddenTraits.push(markMatch[0].trim());
    if (hiddenTraits.length === 0) {
      hiddenTraits.push(`Exact location & time around ${item.locationName}`);
    }

    return {
      mode: 'heuristic-fallback',
      category: inferCategory(combined),
      brand: '',
      colors,
      publicTags: [...new Set([...colors, ...tokens])].slice(0, 6),
      altText: `${item.type === 'lost' ? 'Lost' : 'Found'} item photo: ${item.title}`,
      piiDetected: /\b(\d{4}[\s-]?\d{4}|@\w+\.|passport|ssn|aadhaar)\b/i.test(combined),
      hiddenTraits
    };
  }

  /**
   * Generates cached 256-dim semantic embeddings using Gemini Embedding API.
   * @param {string} text
   * @param {string} [apiKeyOverride]
   * @returns {Promise<number[] | null>}
   */
  async embedItemText(text, apiKeyOverride) {
    const normalized = String(text || '').trim();
    if (!normalized) return null;
    if (this.embedCache.has(normalized)) {
      return this.embedCache.get(normalized);
    }

    const client = this.getClient(apiKeyOverride);
    if (!client) return null;

    try {
      const response = await client.models.embedContent({
        model: this.config.embedModel,
        contents: normalized,
        config: { outputDimensionality: 256 }
      });
      const values = response?.embeddings?.[0]?.values;
      if (!Array.isArray(values)) return null;

      if (this.embedCache.size >= MAX_EMBED_CACHE) {
        const oldest = this.embedCache.keys().next().value;
        this.embedCache.delete(oldest);
      }
      this.embedCache.set(normalized, values);
      return values;
    } catch (err) {
      console.warn('Gemini embedding fallback triggered:', err.message);
      return null;
    }
  }

  /**
   * Agent 2 (Stage 2): Multimodal comparison of a top-K Lost & Found pair.
   * @param {object} lostItem
   * @param {object} foundItem
   * @param {object} stage1Signals
   * @param {string} [apiKeyOverride]
   */
  async judgeVisualMatch(lostItem, foundItem, stage1Signals, apiKeyOverride) {
    const lostPart = buildRasterPart(lostItem.image);
    const foundPart = buildRasterPart(foundItem.image);
    const prompt = [
      'You are the Multimodal Match Judge for a Lost & Found system.',
      'Compare the LOST item and FOUND item below (images + metadata) and score visual & semantic likeness.',
      `LOST: "${lostItem.title}" — ${lostItem.description} (Tags: ${(lostItem.vision?.publicTags || []).join(', ')})`,
      `FOUND: "${foundItem.title}" — ${foundItem.description} (Tags: ${(foundItem.vision?.publicTags || []).join(', ')})`,
      'Return ONLY valid JSON:',
      '{',
      '  "visualScore": number between 0 and 1,',
      '  "reasoning": "1-2 concise sentences explaining why they match or differ",',
      '  "sharedFeatures": ["up to 4 matching visual/descriptive cues"]',
      '}'
    ].join('\n');

    const contents = [prompt];
    if (lostPart) contents.push('Lost item image:', lostPart);
    if (foundPart) contents.push('Found item image:', foundPart);

    const parsed = await this.requestStructuredJson(contents, 0.1, apiKeyOverride, 'visual-judge');
    if (parsed && typeof parsed.visualScore === 'number') {
      return {
        mode: 'gemini',
        visualScore: Number(Math.max(0, Math.min(1, parsed.visualScore)).toFixed(4)),
        reasoning: String(parsed.reasoning || 'Evaluated via Gemini multimodal comparison.'),
        sharedFeatures: Array.isArray(parsed.sharedFeatures) ? parsed.sharedFeatures.map(String).slice(0, 4) : []
      };
    }

    const fallbackVisual = Number(
      Math.min(0.95, 0.55 * stage1Signals.attributeScore + 0.45 * stage1Signals.descriptionScore).toFixed(4)
    );
    const foundTokens = tokenize(`${foundItem.title} ${foundItem.description}`);
    const shared = [...tokenize(`${lostItem.title} ${lostItem.description}`)].filter((t) => foundTokens.has(t));

    return {
      mode: 'heuristic-fallback',
      visualScore: fallbackVisual,
      reasoning:
        shared.length > 0
          ? `Matched on shared cues (${shared.slice(0, 4).join(', ')}) within plausible time and distance.`
          : 'Matched on category, proximity, and timestamp alignment.',
      sharedFeatures: shared.slice(0, 4)
    };
  }

  /**
   * Agent 3a: Generates 3 ownership verification questions without exposing hidden answers.
   * @param {object} foundItem
   * @param {string} [apiKeyOverride]
   */
  async generateVerificationQuestions(foundItem, apiKeyOverride) {
    const traits = foundItem.vision?.hiddenTraits || [];
    const rasterPart = buildRasterPart(foundItem.image);
    const prompt = [
      'You are an Ownership Verification Agent. Generate 3 specific, fair, non-leading questions to prove ownership of the FOUND item.',
      'Do NOT reveal the answer inside the question!',
      `Item: "${foundItem.title}" — "${foundItem.description}".`,
      `Hidden traits known only to the finder/AI: ${JSON.stringify(traits)}.`,
      foundItem.secretHint ? `Finder secret note: "${foundItem.secretHint}".` : '',
      'Return ONLY valid JSON: { "questions": ["q1", "q2", "q3"] }'
    ].filter(Boolean).join('\n');

    const parsed = await this.requestStructuredJson(
      rasterPart ? [prompt, rasterPart] : [prompt],
      0.2,
      apiKeyOverride,
      'question-gen'
    );

    if (parsed && Array.isArray(parsed.questions) && parsed.questions.length >= 2) {
      return {
        mode: 'gemini',
        questions: parsed.questions.map(String).slice(0, 3)
      };
    }

    return {
      mode: 'heuristic-fallback',
      questions: [
        `Describe any distinctive mark, sticker, engraving, or accessory on your ${foundItem.title}.`,
        'Approximately where and when did you last have this item?',
        foundItem.secretHint
          ? 'What specific unique detail or item was attached/inside that only the owner would know?'
          : `What brand, color, or protective case/sleeve does your ${foundItem.title} have?`
      ]
    };
  }

  /**
   * Agent 3b: Evaluates claimant answers against the found item's hidden traits.
   * @param {object} foundItem
   * @param {string[]} questions
   * @param {string[]} answers
   * @param {string} [apiKeyOverride]
   */
  async evaluateVerificationAnswers(foundItem, questions, answers, apiKeyOverride) {
    const groundTruth = [
      foundItem.title,
      foundItem.description,
      foundItem.locationName,
      foundItem.secretHint || '',
      ...(foundItem.vision?.hiddenTraits || [])
    ]
      .filter(Boolean)
      .join(' | ');

    const qaPairs = questions.map((q, idx) => `Q${idx + 1}: ${q}\nA${idx + 1}: ${answers[idx] || ''}`).join('\n\n');
    const prompt = [
      'You are an Ownership Verification Judge.',
      'Evaluate if the claimant answers semantically match the true hidden traits of the found item.',
      'Allow natural synonyms (e.g., "navy" ~ "dark blue", "floral sticker" ~ "flower decal"), but reject vague or wrong guesses.',
      `Ground truth traits (CONFIDENTIAL): ${groundTruth}`,
      `Claimant Q&A:\n${qaPairs}`,
      'Return ONLY valid JSON: { "verified": boolean, "confidence": number (0..1), "feedback": "short explanation without leaking secret details if failed" }'
    ].join('\n\n');

    const parsed = await this.requestStructuredJson([prompt], 0.1, apiKeyOverride, 'verification');
    if (parsed && typeof parsed.verified === 'boolean') {
      return {
        mode: 'gemini',
        verified: parsed.verified,
        confidence: Number(Math.max(0, Math.min(1, Number(parsed.confidence || 0))).toFixed(2)),
        feedback: String(parsed.feedback || (parsed.verified ? 'Ownership verified.' : 'Answers did not sufficiently match.'))
      };
    }

    const truthTokens = tokenize(groundTruth);
    const answerTokens = tokenize(answers.join(' '));

    if (answerTokens.size < 2) {
      return {
        mode: 'heuristic-fallback',
        verified: false,
        confidence: 0.15,
        feedback: 'Please provide specific details rather than single-word or empty answers.'
      };
    }

    let overlapCount = 0;
    for (const token of answerTokens) {
      if (truthTokens.has(token)) overlapCount += 1;
    }

    const jaccard = jaccardSimilarity(truthTokens, answerTokens);
    const recallScore = truthTokens.size > 0 ? overlapCount / Math.min(truthTokens.size, 6) : 0;
    const confidence = Number(Math.min(1, 0.65 * recallScore + 0.35 * jaccard).toFixed(2));
    const verified = overlapCount >= 2 || confidence >= 0.35;

    return {
      mode: 'heuristic-fallback',
      verified,
      confidence,
      feedback: verified
        ? 'Ownership details matched key item attributes.'
        : 'Details did not match enough distinguishing traits. Please double-check your description.'
    };
  }
}
