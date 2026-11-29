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

module.exports = Object.freeze({
  serviceName: 'notification-service',
  env,
  port: Number(process.env.NOTIFICATION_SERVICE_PORT || 8004),
  mongo: {
    uri: required('MONGO_URI'),
    dbName: process.env.NOTIFICATION_DB_NAME || 'bookly_notifications',
  },
  redisUrl: resolveRedisUrl('NOTIFICATION_REDIS_URL', 4),
  bookingEventsChannel: process.env.BOOKING_EVENTS_CHANNEL || 'bookly.bookings',
  bookingEventsStream: process.env.BOOKING_EVENTS_STREAM || 'bookly.bookings.stream',
  consumerGroup: process.env.NOTIFICATION_CONSUMER_GROUP || 'notification-workers',
  claimMinIdleMs: Number(process.env.NOTIFICATION_CLAIM_IDLE_MS || 30000),
  internalGatewaySecret,
});
