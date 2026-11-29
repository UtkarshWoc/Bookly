const bcrypt = require('bcryptjs');
const config = require('../config');
const redis = require('../config/redis');
const User = require('../models/user.model');
const ApiError = require('../utils/ApiError');
const logger = require('../utils/logger');
const tokenService = require('./token.service');

const failKey = (email) => `auth:fail:${email}`;

async function register({ name, email, password }) {
  if (await User.exists({ email })) throw ApiError.conflict('An account with this email already exists');
  const passwordHash = await User.hashPassword(password, config.bcryptRounds);
  const user = await User.create({ name, email, passwordHash });
  return { user: user.toJSON(), ...tokenService.issue(user) };
}

// Compared against when the email is unknown, so response time does not reveal which accounts exist.
const DUMMY_HASH = bcrypt.hashSync('timing-equalizer', config.bcryptRounds);

async function login({ email, password }) {
  const key = failKey(email);
  const failures = Number((await redis.get(key)) || 0);
  if (failures >= config.loginLockout.maxAttempts) {
    throw ApiError.tooManyRequests('Too many failed login attempts. Please try again later.');
  }

  const user = await User.findOne({ email }).select('+passwordHash');
  const valid = user
    ? await user.comparePassword(password)
    : await bcrypt.compare(password, DUMMY_HASH).then(() => false);
  if (!valid) {
    const count = await redis.incr(key);
    if (count === 1) await redis.expire(key, config.loginLockout.windowSeconds);
    throw ApiError.unauthorized('Invalid email or password');
  }
  await redis.del(key);
  return { user: user.toJSON(), ...tokenService.issue(user) };
}

async function getProfile(userId) {
  const user = await User.findById(userId);
  if (!user) throw ApiError.notFound('User not found');
  return user.toJSON();
}

// Creates the bootstrap admin account from .env if it does not exist yet.
async function ensureAdminUser() {
  const { name, email, password } = config.admin;
  if (!email || !password) return;
  if (password === 'Admin@12345') {
    if (config.requireStrongAdminPassword) {
      throw new Error('Default ADMIN_PASSWORD cannot be used when REQUIRE_STRONG_ADMIN_PASSWORD=true');
    }
    if (config.env === 'production') {
      logger.warn('SECURITY WARNING: Default ADMIN_PASSWORD is in use in production. Change it before public exposure.');
    }
  }
  if (await User.exists({ email: email.toLowerCase() })) return;
  const passwordHash = await User.hashPassword(password, config.bcryptRounds);
  await User.create({ name, email, passwordHash, role: 'admin' });
  logger.info(`Bootstrap admin created: ${email}`);
}

module.exports = { register, login, getProfile, ensureAdminUser };
