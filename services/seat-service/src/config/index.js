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

module.exports = Object.freeze({
  serviceName: 'seat-service',
  env,
  port: Number(process.env.SEAT_SERVICE_PORT || 50051),
  internalGatewaySecret,
  protoPath: resolveProtoPath(),
  mongo: {
    uri: required('MONGO_URI'),
    dbName: process.env.SEAT_DB_NAME || 'bookly_seats',
  },
  redisUrl: resolveRedisUrl('SEAT_REDIS_URL', 2),
  lockTtlSeconds: Number(process.env.SEAT_LOCK_TTL_SECONDS || 300),
  maxSeatsPerRequest: 20,
});
