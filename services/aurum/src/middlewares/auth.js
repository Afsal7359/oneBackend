const jwt = require('../config/jwt');
const { AdminUser, Customer } = require('../models');

function bearer(req) {
  const header = req.headers.authorization || '';
  return header.startsWith('Bearer ') ? header.slice(7).trim() : null;
}

function decode(req, scope) {
  const token = bearer(req);
  if (!token) return null;
  try {
    const decoded = jwt.verify(token);
    return decoded.scope === scope ? decoded : null;
  } catch {
    return null;
  }
}

async function requireAdmin(req, res, next) {
  try {
    const decoded = decode(req, 'admin');
    if (!decoded) {
      return res.status(401).json({ success: false, error: 'Admin session required.' });
    }
    const admin = await AdminUser.findById(decoded.sub).lean();
    if (!admin || admin.role !== 'admin' || (admin.token_version || 0) !== (decoded.tv || 0)) {
      return res.status(401).json({ success: false, error: 'Session expired. Please sign in again.' });
    }
    req.admin = { id: String(admin._id), email: admin.email, role: admin.role };
    next();
  } catch (err) {
    next(err);
  }
}

/** Resolves the customer for a token, or null if the session is no longer valid. */
async function resolveCustomer(decoded) {
  if (!decoded) return null;
  const customer = await Customer.findOne({ id: decoded.sub }).lean();
  if (!customer) return null;
  // Post-checkout (unverified) sessions are tied to the epoch they were issued in.
  if (!decoded.vf && (customer.guest_epoch || 0) !== (decoded.ep || 0)) return null;
  return customer;
}

async function requireCustomer(req, res, next) {
  try {
    const decoded = decode(req, 'customer');
    const customer = await resolveCustomer(decoded);
    if (!customer) {
      return res.status(401).json({ success: false, error: 'Please sign in to continue.' });
    }
    req.customer = customer;
    req.customerSession = decoded;
    next();
  } catch (err) {
    next(err);
  }
}

/** Attaches req.customer when a valid customer token is present; never rejects. */
async function optionalCustomer(req, _res, next) {
  try {
    const decoded = decode(req, 'customer');
    const customer = await resolveCustomer(decoded);
    if (customer) {
      req.customer = customer;
      req.customerSession = decoded;
    }
    next();
  } catch (err) {
    next(err);
  }
}

function issueCustomerToken(customer, { verified }) {
  return jwt.sign(
    {
      sub: customer.id,
      email: customer.email,
      scope: 'customer',
      vf: Boolean(verified),
      ep: customer.guest_epoch || 0,
    },
    { expiresIn: verified ? '30d' : '7d' }
  );
}

module.exports = { requireAdmin, requireCustomer, optionalCustomer, issueCustomerToken };
