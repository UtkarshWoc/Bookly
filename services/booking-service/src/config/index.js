const fs = require('fs');
const path = require('path');

// Single root-level .env. In Docker the variables are injected by compose,
// so a missing file here is expected and harmless.
require('dotenv').config({ path: path.resolve(__dirname, '../../../../.env'), quiet: true });

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

function resolveRedisUrl(specificVar, db) {
  if (process.env[specificVar]) return process.env[specificVar];
  const base = process.env.REDIS_URL;
  if (!base) throw new Error(`Missing required environment variable: ${specificVar}`);
  return `${base.replace(/\/\d+$/, '')}/${db}`;
}

const env = process.env.NODE_ENV || 'development';
const internalGatewaySecret = process.env.INTERNAL_GATEWAY_SECRET || '';
if (env === 'production' && internalGatewaySecret.length < 16) {
  throw new Error('INTERNAL_GATEWAY_SECRET must be at least 16 characters in production');
}

// The proto is copied to /app/proto in the image; locally it lives at the repo root.
function resolveProtoPath() {
  const candidates = [
    process.env.SEAT_PROTO_PATH,
    path.resolve(__dirname, '../../proto/seat.proto'),
    path.resolve(__dirname, '../../../../proto/seat.proto'),
  ].filter(Boolean);
  const found = candidates.find((p) => fs.existsSync(p));
  if (!found) throw new Error(`seat.proto not found (looked in: ${candidates.join(', ')})`);
  return found;
}

const paymentProviderEnv = (process.env.PAYMENT_PROVIDER || 'auto').toLowerCase();
const razorpayKeyId = (process.env.RAZORPAY_KEY_ID || '').trim();
const razorpayKeySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim();
const razorpayWebhookSecret = (process.env.RAZORPAY_WEBHOOK_SECRET || '').trim();

function resolvePaymentProvider() {
  if (!['auto', 'mock', 'razorpay'].includes(paymentProviderEnv)) {
    throw new Error(`Invalid PAYMENT_PROVIDER: ${paymentProviderEnv} (expected auto, mock, or razorpay)`);
  }
  const hasRazorpayKeys = Boolean(razorpayKeyId && razorpayKeySecret);
  if (paymentProviderEnv === 'razorpay' && !hasRazorpayKeys) {
    throw new Error('PAYMENT_PROVIDER=razorpay requires RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET');
  }
  if (paymentProviderEnv === 'mock') return 'mock';
  return hasRazorpayKeys ? 'razorpay' : 'mock';
}

const activePaymentProvider = resolvePaymentProvider();

module.exports = Object.freeze({
  serviceName: 'booking-service',
  env,
  port: Number(process.env.BOOKING_SERVICE_PORT || 8003),
  internalGatewaySecret,
  mongo: {
    uri: required('MONGO_URI'),
    dbName: process.env.BOOKING_DB_NAME || 'bookly_bookings',
  },
  redisUrl: resolveRedisUrl('BOOKING_REDIS_URL', 3),
  seatService: {
    address: required('SEAT_SERVICE_ADDR'),
    protoPath: resolveProtoPath(),
    deadlineMs: Number(process.env.GRPC_DEADLINE_MS || 2000),
    maxRetries: Number(process.env.GRPC_MAX_RETRIES || 2),
  },
  eventService: {
    url: required('EVENT_SERVICE_URL'),
    timeoutMs: Number(process.env.EVENT_SERVICE_TIMEOUT_MS || 2000),
  },
  idempotencyTtlSeconds: Number(process.env.IDEMPOTENCY_TTL_SECONDS || 86400),
  maxSeatsPerBooking: Number(process.env.MAX_SEATS_PER_BOOKING || 8),
  maxActiveHolds: Number(process.env.MAX_ACTIVE_HOLDS_PER_USER || 3),
  payment: {
    provider: activePaymentProvider,
    mode: paymentProviderEnv,
    latencyMs: Number(process.env.PAYMENT_LATENCY_MS || 700),
    declineCard: process.env.PAYMENT_DECLINE_CARD || '4000000000000002',
    razorpay: {
      keyId: razorpayKeyId,
      keySecret: razorpayKeySecret,
      webhookSecret: razorpayWebhookSecret,
      apiBaseUrl: (process.env.RAZORPAY_API_BASE_URL || 'https://api.razorpay.com/v1').replace(/\/+$/, ''),
      timeoutMs: Number(process.env.RAZORPAY_TIMEOUT_MS || 10000),
    },
  },
  bookingEventsChannel: process.env.BOOKING_EVENTS_CHANNEL || 'bookly.bookings',
  bookingEventsStream: process.env.BOOKING_EVENTS_STREAM || 'bookly.bookings.stream',
  bookingEventsRedisUrl:
    process.env.BOOKING_EVENTS_REDIS_URL || process.env.NOTIFICATION_REDIS_URL || resolveRedisUrl('BOOKING_REDIS_URL', 4),
});
