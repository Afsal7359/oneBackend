/**
 * Global Error Handler Middleware
 * Mask internal server errors and prevent information leakage
 */
const env = require('../config/env');

function errorHandler(err, req, res, next) {
  console.error('[Unhandled Server Error]', err);

  const statusCode = err.statusCode || 500;
  const response = {
    success: false,
    error: err.isOperational
      ? err.message
      : 'An unexpected security or server error occurred. Please try again.',
  };

  // Only expose detail in development mode if explicitly helpful
  if (env.NODE_ENV === 'development' && err.isOperational) {
    response.details = err.message;
  }

  res.status(statusCode).json(response);
}

function notFoundHandler(req, res) {
  res.status(404).json({
    success: false,
    error: `Endpoint not found: ${req.method} ${req.originalUrl}`,
  });
}

module.exports = {
  errorHandler,
  notFoundHandler,
};
