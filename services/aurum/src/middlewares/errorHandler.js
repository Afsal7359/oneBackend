/**
 * Global error handler: operational errors (HttpError) return their message,
 * everything else returns a generic message so internals never leak.
 */
function errorHandler(err, req, res, _next) {
  // Malformed JSON body
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ success: false, error: 'Malformed JSON body.' });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ success: false, error: 'Request body too large.' });
  }
  // Mongo duplicate key (e.g. product slug or coupon code already used)
  if (err.code === 11000) {
    const field = Object.keys(err.keyPattern || err.keyValue || {})[0] || 'value';
    return res.status(409).json({ success: false, error: `That ${field} is already in use.` });
  }
  if (err.name === 'ValidationError') {
    return res.status(400).json({ success: false, error: err.message });
  }

  const statusCode = err.statusCode || 500;
  if (statusCode >= 500) {
    console.error(`[aurum] ${req.method} ${req.originalUrl} failed:`, err);
  }
  res.status(statusCode).json({
    success: false,
    error: err.isOperational ? err.message : 'Something went wrong on our side. Please try again.',
  });
}

function notFoundHandler(req, res) {
  res.status(404).json({ success: false, error: `Endpoint not found: ${req.method} ${req.path}` });
}

module.exports = { errorHandler, notFoundHandler };
