const ApiError = require('../utils/ApiError');
const logger = require('../utils/logger');

function notFound(req, _res, next) {
  next(ApiError.notFound(`Route ${req.method} ${req.originalUrl} not found`));
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, _req, res, _next) {
  let status = err instanceof ApiError ? err.status : err.status || 500;
  let message = err instanceof ApiError ? err.message : 'Internal server error';
  if (!(err instanceof ApiError)) {
    if (err.type === 'entity.parse.failed') {
      status = 400;
      message = 'Invalid JSON request body';
    } else if (err.type === 'entity.too.large') {
      status = 413;
      message = 'Request payload too large';
    } else if (status < 500) {
      message = 'Bad request';
    }
  }
  if (status >= 500) logger.error(err.stack || err.message);
  res.status(status).json({
    error: {
      status,
      message,
      ...(err.details && { details: err.details }),
    },
  });
}

module.exports = { notFound, errorHandler };
