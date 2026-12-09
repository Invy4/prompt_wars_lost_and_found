import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DetectiveWorkflow, toPublicItem, toPublicMatch } from './agents/detectiveWorkflow.js';
import { getConfig } from './config.js';
import { GeminiDetectiveService } from './services/geminiService.js';
import { StorageService } from './services/storageService.js';
import { HttpError } from './utils/errors.js';
import { sanitizeText, validateReportPayload } from './utils/validation.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '../public');

function extractHeaderApiKey(req) {
  const raw = req.get('x-gemini-api-key');
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  return trimmed.length >= 10 && trimmed.length <= 200 ? trimmed : '';
}

const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/**
 * Builds the Express application with security headers, REST routes, SSE stream, and cached static UI.
 * @param {{ config?: object, storage?: StorageService, gemini?: GeminiDetectiveService }} [overrides]
 */
export function createApp(overrides = {}) {
  const config = overrides.config || getConfig();
  const storage = overrides.storage || new StorageService();
  const gemini = overrides.gemini || new GeminiDetectiveService(config);
  const workflow = new DetectiveWorkflow({
    storage,
    gemini,
    maxVerificationAttempts: config.maxVerificationAttempts
  });

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '6mb' }));

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=()');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'"
    );
    next();
  });

  app.get(
    '/healthz',
    asyncHandler(async (_req, res) => {
      await storage.init();
      res.json({
        status: 'ok',
        service: 'lost-found-detective',
        geminiConfigured: Boolean(config.geminiApiKey),
        visionModel: config.visionModel,
        itemsCount: storage.getItems().length,
        matchesCount: storage.getMatches().length
      });
    })
  );

  app.get(
    '/api/dashboard',
    asyncHandler(async (_req, res) => {
      await storage.init();
      res.json({
        geminiConfigured: Boolean(config.geminiApiKey),
        items: storage.getItems().map(toPublicItem),
        matches: storage.getMatches().map(toPublicMatch),
        notifications: storage.getNotifications(),
        traces: storage.getTraces()
      });
    })
  );

  app.get(
    '/api/items',
    asyncHandler(async (req, res) => {
      await storage.init();
      const typeFilter = req.query.type === 'lost' || req.query.type === 'found' ? req.query.type : null;
      const query = sanitizeText(req.query.q || '', 80).toLowerCase();

      const items = storage
        .getItems()
        .filter((item) => !typeFilter || item.type === typeFilter)
        .filter((item) => {
          if (!query) return true;
          return (
            item.title.toLowerCase().includes(query) ||
            item.description.toLowerCase().includes(query) ||
            item.locationName.toLowerCase().includes(query) ||
            (item.vision?.publicTags || []).some((t) => t.toLowerCase().includes(query))
          );
        })
        .map(toPublicItem);

      res.json({ items });
    })
  );

  app.post(
    '/api/items',
    asyncHandler(async (req, res) => {
      const check = validateReportPayload(req.body, config.maxImageBytes);
      if (!check.ok) throw new HttpError(400, check.error);
      const result = await workflow.submitReport(check.data, extractHeaderApiKey(req));
      res.status(201).json(result);
    })
  );

  app.post(
    '/api/items/:id/match',
    asyncHandler(async (req, res) => {
      const id = sanitizeText(req.params.id, 64);
      const matches = await workflow.findMatchesForItem(id, extractHeaderApiKey(req));
      res.json({ matches: matches.map(toPublicMatch) });
    })
  );

  app.post(
    '/api/search',
    asyncHandler(async (req, res) => {
      const check = validateReportPayload({ ...req.body, type: 'lost' }, config.maxImageBytes);
      if (!check.ok) throw new HttpError(400, check.error);
      const searchResult = await workflow.searchFoundItems(check.data, extractHeaderApiKey(req));
      res.json(searchResult);
    })
  );

  app.post(
    '/api/found/:id/claim',
    asyncHandler(async (req, res) => {
      const foundId = sanitizeText(req.params.id, 64);
      const details = {
        claimantName: sanitizeText(req.body?.claimantName || 'Owner Claimant', 60),
        claimDescription: sanitizeText(req.body?.claimDescription || '', 300),
        lat: Number(req.body?.lat),
        lng: Number(req.body?.lng),
        eventTime: sanitizeText(req.body?.eventTime || '', 40)
      };
      const match = await workflow.initiateClaimForFoundItem(foundId, details, extractHeaderApiKey(req));
      res.json({ match });
    })
  );

  app.post(
    '/api/matches/:id/verify/start',
    asyncHandler(async (req, res) => {
      const id = sanitizeText(req.params.id, 64);
      const match = await workflow.startVerification(id, extractHeaderApiKey(req));
      res.json({ match });
    })
  );

  app.post(
    '/api/matches/:id/verify/submit',
    asyncHandler(async (req, res) => {
      const id = sanitizeText(req.params.id, 64);
      const rawAnswers = Array.isArray(req.body?.answers) ? req.body.answers : null;
      if (!rawAnswers || rawAnswers.length === 0) {
        throw new HttpError(400, 'Answers array is required.');
      }
      const answers = rawAnswers.slice(0, 5).map((a) => sanitizeText(a, 300));
      const match = await workflow.submitVerification(id, answers, extractHeaderApiKey(req));
      res.json({ match });
    })
  );

  app.post(
    '/api/matches/:id/recover',
    asyncHandler(async (req, res) => {
      const id = sanitizeText(req.params.id, 64);
      const claimCode = sanitizeText(req.body?.claimCode, 12);
      const match = await workflow.confirmRecovery(id, claimCode);
      res.json({ match });
    })
  );

  app.post(
    '/api/demo/reset',
    asyncHandler(async (_req, res) => {
      await storage.resetToDemo();
      await workflow.notify('Demo Workspace Reset', 'Sample Lost & Found cases restored.', 'info');
      res.json({ ok: true });
    })
  );

  app.get('/api/notifications/stream', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const onNotification = (note) => res.write(`event: notification\ndata: ${JSON.stringify(note)}\n\n`);
    const onTrace = (trace) => res.write(`event: trace\ndata: ${JSON.stringify(trace)}\n\n`);

    workflow.events.on('notification', onNotification);
    workflow.events.on('trace', onTrace);

    const heartbeat = setInterval(() => res.write(': keepalive\n\n'), 25000);
    heartbeat.unref?.();

    req.on('close', () => {
      clearInterval(heartbeat);
      workflow.events.off('notification', onNotification);
      workflow.events.off('trace', onTrace);
    });
  });

  app.use(express.static(PUBLIC_DIR, { maxAge: '1h', etag: true }));

  app.use((req, res) => {
    if (req.path.startsWith('/api/')) {
      return res.status(404).json({ error: 'API route not found.' });
    }
    return res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
  });

  app.use((err, _req, res, _next) => {
    if (err instanceof HttpError) {
      return res.status(err.statusCode).json({ error: err.message });
    }
    if (err?.type === 'entity.too.large') {
      return res.status(413).json({ error: 'Payload too large. Keep images under 4 MB.' });
    }
    console.error('Unhandled request error:', err?.message || err);
    return res.status(500).json({ error: 'Internal server error.' });
  });

  return { app, storage, workflow, config };
}

const { app } = createApp();
export default app;
