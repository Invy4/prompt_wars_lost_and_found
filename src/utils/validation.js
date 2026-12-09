import crypto from 'node:crypto';

const ALLOWED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']);
const MAX_TEXT_LENGTH = 600;
const MAX_TITLE_LENGTH = 100;

/**
 * Escapes HTML special characters to prevent XSS in rendered contexts.
 * @param {string} value
 * @returns {string}
 */
export function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/**
 * Sanitizes and bounds a single-line or multi-line user string.
 * @param {unknown} input
 * @param {number} maxLen
 * @returns {string}
 */
export function sanitizeText(input, maxLen = MAX_TEXT_LENGTH) {
  if (typeof input !== 'string') return '';
  return input
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLen);
}

/**
 * Validates binary image magic bytes against the declared MIME type.
 * Prevents spoofed uploads (e.g., HTML/script disguised as PNG/JPEG).
 * @param {Buffer} buffer
 * @param {string} mimeType
 * @returns {boolean}
 */
export function matchesImageMagicBytes(buffer, mimeType) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) return false;
  if (mimeType === 'image/png') {
    return buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  }
  if (mimeType === 'image/jpeg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mimeType === 'image/webp') {
    return (
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  if (mimeType === 'image/svg+xml') {
    const head = buffer.subarray(0, 256).toString('utf8').toLowerCase();
    return head.includes('<svg') && !head.includes('<script') && !head.includes('onload=');
  }
  return false;
}

/**
 * Parses and validates a base64 image Data URL.
 * @param {unknown} dataUrl
 * @param {number} maxBytes
 * @returns {{ ok: true, mimeType: string, base64: string, byteLength: number } | { ok: false, error: string }}
 */
export function validateImageDataUrl(dataUrl, maxBytes = 4 * 1024 * 1024) {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) {
    return { ok: false, error: 'Image must be a valid base64 data URL.' };
  }

  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) {
    return { ok: false, error: 'Malformed image data URL.' };
  }

  const header = dataUrl.slice(5, commaIdx);
  const base64 = dataUrl.slice(commaIdx + 1).trim();
  const [mimeType, encoding] = header.split(';');

  if (!ALLOWED_IMAGE_MIMES.has(mimeType) || encoding !== 'base64') {
    return { ok: false, error: 'Only PNG, JPEG, WEBP, or safe SVG base64 images are allowed.' };
  }

  if (!/^[A-Za-z0-9+/=]+$/.test(base64)) {
    return { ok: false, error: 'Image payload contains invalid base64 characters.' };
  }

  const buffer = Buffer.from(base64, 'base64');
  if (buffer.length === 0 || buffer.length > maxBytes) {
    return { ok: false, error: `Image size must be between 1 byte and ${Math.round(maxBytes / (1024 * 1024))} MB.` };
  }

  if (!matchesImageMagicBytes(buffer, mimeType)) {
    return { ok: false, error: 'Image file header does not match its declared MIME type.' };
  }

  return { ok: true, mimeType, base64, byteLength: buffer.length };
}

/**
 * Validates and normalizes an incoming Lost or Found item report payload.
 * @param {Record<string, unknown>} body
 * @param {number} maxImageBytes
 * @returns {{ ok: true, data: object } | { ok: false, error: string }}
 */
export function validateReportPayload(body, maxImageBytes = 4 * 1024 * 1024) {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Request body must be a JSON object.' };
  }

  const type = body.type === 'lost' || body.type === 'found' ? body.type : null;
  if (!type) {
    return { ok: false, error: 'Item type must be "lost" or "found".' };
  }

  const title = sanitizeText(body.title, MAX_TITLE_LENGTH);
  if (title.length < 3) {
    return { ok: false, error: 'Title must be at least 3 characters.' };
  }

  const description = sanitizeText(body.description, MAX_TEXT_LENGTH);
  if (description.length < 5) {
    return { ok: false, error: 'Description must be at least 5 characters.' };
  }

  const locationName = sanitizeText(body.locationName, 120);
  if (locationName.length < 2) {
    return { ok: false, error: 'Location name is required.' };
  }

  const lat = Number(body.lat);
  const lng = Number(body.lng);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
    return { ok: false, error: 'Valid latitude (-90..90) and longitude (-180..180) are required.' };
  }

  const parsedDate = new Date(String(body.eventTime || ''));
  if (Number.isNaN(parsedDate.getTime())) {
    return { ok: false, error: 'Valid ISO eventTime timestamp is required.' };
  }

  const reporterName = sanitizeText(body.reporterName || 'Anonymous User', 60) || 'Anonymous User';
  const contactHint = sanitizeText(body.contactHint || 'In-app Claim Pass', 100) || 'In-app Claim Pass';
  const secretHint = sanitizeText(body.secretHint || '', 240);

  let image = null;
  if (body.imageDataUrl) {
    const imgCheck = validateImageDataUrl(body.imageDataUrl, maxImageBytes);
    if (!imgCheck.ok) {
      return { ok: false, error: imgCheck.error };
    }
    image = {
      mimeType: imgCheck.mimeType,
      base64: imgCheck.base64,
      dataUrl: `data:${imgCheck.mimeType};base64,${imgCheck.base64}`,
      byteLength: imgCheck.byteLength
    };
  }

  return {
    ok: true,
    data: {
      type,
      title,
      description,
      locationName,
      lat,
      lng,
      eventTime: parsedDate.toISOString(),
      reporterName,
      contactHint,
      secretHint,
      image
    }
  };
}

/**
 * Generates a short cryptographically random identifier with an optional prefix.
 * @param {string} prefix
 * @returns {string}
 */
export function createId(prefix = 'id') {
  return `${prefix}_${crypto.randomBytes(5).toString('hex')}`;
}

/**
 * Generates a 6-digit numeric claim code using CSPRNG.
 * @returns {string}
 */
export function createClaimCode() {
  return String(crypto.randomInt(100000, 1000000));
}
