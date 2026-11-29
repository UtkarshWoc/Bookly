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
  serviceName: 'event-service',
  env,
  port: Number(process.env.EVENT_SERVICE_PORT || 8002),
  mongo: {
    uri: required('MONGO_URI'),
    dbName: process.env.EVENT_DB_NAME || 'bookly_events',
  },
  redisUrl: resolveRedisUrl('EVENT_REDIS_URL', 1),
  cacheTtlSeconds: Number(process.env.EVENT_CACHE_TTL_SECONDS || 60),
  seedEvents: process.env.SEED_EVENTS === 'true',
  internalGatewaySecret,
});
