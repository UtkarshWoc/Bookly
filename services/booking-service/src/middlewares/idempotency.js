const crypto = require('crypto');
const config = require('../config');
const redis = require('../config/redis');
const ApiError = require('../utils/ApiError');

const KEY_PATTERN = /^[A-Za-z0-9_-]{8,100}$/;
const PROCESSING_TTL_SECONDS = 30;

// Card numbers have too little entropy to hash safely, so card data never feeds
// the fingerprint that is stored in Redis (only the last 4 digits do).
function redactForFingerprint(body = {}) {
  const { cardNumber, cvc, ...rest } = body ?? {};
  return cardNumber ? { ...rest, cardLast4: String(cardNumber).slice(-4) } : rest;
}

/**
 * Makes a mutating endpoint safe to retry via the `Idempotency-Key` header.
 *
 *  - First request claims the key in Redis (SET NX) and runs normally; a
 *    definitive response (2xx or 402) is stored for IDEMPOTENCY_TTL_SECONDS.
 *  - A retry with the same key replays the stored response instead of
 *    creating a duplicate booking or charging twice.
 *  - A retry while the first is still running gets 409.
 *  - Reusing a key with a different payload gets 422.
 *
 * Keys are scoped per user + route and shared across all booking-service replicas.
 */
function idempotency(req, res, next) {
  const key = req.get('Idempotency-Key');
  if (!key) return next();
  if (!KEY_PATTERN.test(key)) {
    return next(ApiError.badRequest('Idempotency-Key must be 8-100 characters of [A-Za-z0-9_-]'));
  }

  const redisKey = `idem:${req.user.id}:${req.method}:${req.baseUrl}${req.path}:${key}`;
  const fingerprint = crypto.createHash('sha256').update(JSON.stringify(redactForFingerprint(req.body))).digest('hex');
  const ttl = config.idempotencyTtlSeconds;

  (async () => {
    const claimed = await redis.set(
      redisKey,
      JSON.stringify({ state: 'processing', fingerprint }),
      'EX',
      PROCESSING_TTL_SECONDS,
      'NX',
    );

    if (!claimed) {
      let record = null;
      try {
        record = JSON.parse((await redis.get(redisKey)) || 'null');
      } catch {
        record = null;
      }
      if (!record) return next(ApiError.conflict('Idempotency key expired mid-flight, please retry'));
      if (record.fingerprint !== fingerprint) {
        return next(new ApiError(422, 'Idempotency-Key was already used with a different request body'));
      }
      if (record.state === 'processing') {
        return next(ApiError.conflict('A request with this Idempotency-Key is still being processed'));
      }
      res.set('Idempotent-Replayed', 'true');
      return res.status(record.status).json(record.body);
    }

    // Persist the outcome before flushing bytes so an immediate client retry never
    // observes the in-flight 'processing' state.
    const originalJson = res.json.bind(res);
    res.json = (body) => {
      // Only definitive outcomes are replayed (success, or a declined payment).
      // Validation errors, conflicts and server errors free the key so a retry runs for real.
      const definitive = res.statusCode < 400 || res.statusCode === 402;
      const write = definitive
        ? redis.set(redisKey, JSON.stringify({ state: 'done', fingerprint, status: res.statusCode, body }), 'EX', ttl)
        : redis.del(redisKey);
      write.catch(() => {}).finally(() => originalJson(body));
      return res;
    };
    next();
  })().catch(next);
}

module.exports = idempotency;
