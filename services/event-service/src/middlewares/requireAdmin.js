const crypto = require('crypto');
const config = require('../config');
const ApiError = require('../utils/ApiError');

function hasValidInternalSecret(req) {
  if (!config.internalGatewaySecret) return true;
  const provided = req.get('X-Internal-Secret') || '';
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(config.internalGatewaySecret, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Identity is established by the api-gateway (auth_request) and forwarded as headers
// alongside a shared internal secret so spoofed direct calls are rejected.
function requireAdmin(req, _res, next) {
  if (!hasValidInternalSecret(req)) return next(ApiError.unauthorized('Gateway authentication required'));
  const userId = req.get('X-User-Id');
  if (!userId) return next(ApiError.unauthorized('Authentication required'));
  if (req.get('X-User-Role') !== 'admin') return next(ApiError.forbidden('Admin role required'));
  req.user = { id: userId, role: 'admin' };
  next();
}

module.exports = requireAdmin;
