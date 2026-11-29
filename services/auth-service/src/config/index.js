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
const jwtSecret = required('JWT_SECRET');
if (env === 'production' && (jwtSecret === 'replace-me-with-a-long-random-string' || jwtSecret.length < 32)) {
  throw new Error('JWT_SECRET must be at least 32 characters and not the placeholder value in production');
}

module.exports = Object.freeze({
  serviceName: 'auth-service',
  env,
  port: Number(process.env.AUTH_SERVICE_PORT || 8001),
  mongo: {
    uri: required('MONGO_URI'),
    dbName: process.env.AUTH_DB_NAME || 'bookly_auth',
  },
  redisUrl: resolveRedisUrl('AUTH_REDIS_URL', 0),
  jwt: {
    secret: jwtSecret,
    expiresIn: process.env.JWT_EXPIRES_IN || '1h',
  },
  cookie: {
    tokenName: process.env.AUTH_COOKIE_NAME || 'bookly_token',
    csrfName: process.env.CSRF_COOKIE_NAME || 'bookly_csrf',
    sameSite: process.env.COOKIE_SAME_SITE || 'lax',
    secure: process.env.COOKIE_SECURE,
  },
  bcryptRounds: Number(process.env.BCRYPT_ROUNDS || 10),
  loginLockout: {
    maxAttempts: Number(process.env.LOGIN_MAX_FAILED_ATTEMPTS || 10),
    windowSeconds: Number(process.env.LOGIN_LOCKOUT_SECONDS || 900),
  },
  requireStrongAdminPassword: process.env.REQUIRE_STRONG_ADMIN_PASSWORD === 'true',
  admin: {
    name: process.env.ADMIN_NAME || 'Bookly Admin',
    email: process.env.ADMIN_EMAIL,
    password: process.env.ADMIN_PASSWORD,
  },
});
