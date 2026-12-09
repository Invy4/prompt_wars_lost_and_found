import 'dotenv/config';

/**
 * Loads runtime configuration from environment variables without exposing secrets.
 * @returns {object} Normalized application configuration.
 */
export function getConfig() {
  const port = Number.parseInt(process.env.PORT || '8080', 10);
  return {
    port: Number.isFinite(port) && port > 0 ? port : 8080,
    geminiApiKey: (process.env.GEMINI_API_KEY || '').trim(),
    visionModel: (process.env.GEMINI_VISION_MODEL || 'gemini-2.5-flash').trim(),
    embedModel: (process.env.GEMINI_EMBED_MODEL || 'gemini-embedding-001').trim(),
    useFirestore: process.env.USE_FIRESTORE === 'true',
    firestoreCollection: (process.env.FIRESTORE_COLLECTION || 'lost_found_items').trim(),
    maxImageBytes: 4 * 1024 * 1024, // 4 MB decoded limit
    maxVerificationAttempts: 3
  };
}
