/**
 * Transactional email: order confirmation (customer), new-order alert (admin,
 * ADMIN_NOTIFICATION_EMAIL) and sign-in codes.
 *
 * Order emails are sent from the stored order, never from data the browser
 * sends, and each one is sent at most once: the send is "claimed" by stamping
 * customer_email_sent_at / admin_email_sent_at atomically, and the stamp is
 * removed again if the SMTP server rejects the message so a later retry works.
 */
const nodemailer = require('nodemailer');
const env = require('../config/env');
const { Order } = require('../models');
const { escapeHtml: e } = require('../utils/validate');

const isSmtpConfigured = Boolean(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS);

const transporter = isSmtpConfigured
  ? nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_PORT === 465,
      auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
      pool: true,
      maxConnections: 3,
      connectionTimeout: 15000,
      greetingTimeout: 15000,
      socketTimeout: 30000,
    })
  : null;

async function deliver({ to, subject, html, text, replyTo }) {
  if (!to) throw new Error('No recipient address');
  if (!transporter) {
    if (env.isProduction) throw new Error('SMTP is not configured (SMTP_HOST / SMTP_USER / SMTP_PASS).');
    // Local development without SMTP: print instead of sending.
    console.log(`[email:dev] to=${to} subject="${subject}"\n${text || ''}`);
    return { messageId: `dev-${Date.now()}` };
  }
  try {
    return await transporter.sendMail({ from: env.SMTP_FROM, to, subject, html, text, replyTo });
  } catch (err) {
    throw new Error(explainSmtpError(err));
  }
}

// Turns low-level network errors into something the admin can act on.
function explainSmtpError(err) {
  const where = `${env.SMTP_HOST}:${env.SMTP_PORT}`;
  switch (err.code) {
    case 'EDNS':
    case 'ENOTFOUND':
    case 'EAI_AGAIN':
      return `Cannot find mail server "${env.SMTP_HOST}". Check SMTP_HOST in the server .env (for Gmail use smtp.gmail.com) and that the server has working DNS.`;
    case 'ETIMEDOUT':
    case 'ECONNREFUSED':
    case 'ESOCKET':
    case 'ECONNECTION':
      return `Cannot connect to ${where}. The hosting provider may block outgoing mail ports; try SMTP_PORT=465, or ask them to open port ${env.SMTP_PORT}.`;
    case 'EAUTH':
      return `Login to ${env.SMTP_HOST} failed for ${env.SMTP_USER}. For Gmail, SMTP_PASS must be a 16-letter App Password (Google Account → Security → App passwords), not the normal password.`;
    default:
      return err.message;
  }
}

async function verifySmtp() {
  if (!transporter) return { ok: false, error: 'SMTP not configured' };
  try {
    await transporter.verify();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: explainSmtpError(err) };
  }
}

const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

function formatAddress(addr = {}) {
  return [addr.street, addr.apartment, addr.city, addr.state, addr.pincode, addr.country].filter(Boolean).join(', ');
}

function buildCustomerHtml(order) {
  const itemsHtml = (order.items || [])
    .map(
      (item) => `
      <tr style="border-bottom:1px solid #1a3824;">
        <td style="padding:14px 12px;color:#f5f0e6;font-size:14px;">
          <strong style="color:#ecd897;">${e(item.name)}</strong><br>
          <span style="color:#92a899;font-size:12px;">${item.grade ? `Grade: ${e(item.grade)} · ` : ''}Pack size: ${e(item.size)}</span>
        </td>
        <td style="padding:14px 12px;text-align:center;color:#f5f0e6;font-size:14px;">${e(item.quantity)}</td>
        <td style="padding:14px 12px;text-align:right;color:#ecd897;font-weight:600;font-size:14px;">${inr(
          Number(item.price) * Number(item.quantity || 1)
        )}</td>
      </tr>`
    )
    .join('');

  const row = (label, value, color = '#f5f0e6') => `
    <tr>
      <td style="padding:4px 12px;font-size:13px;color:#92a899;">${label}</td>
      <td style="padding:4px 12px;font-size:13px;color:${color};text-align:right;">${value}</td>
    </tr>`;

  const accountUrl = `${env.FRONTEND_URL}/account`;

  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1.0">
<title>Order Confirmation - Keyaar Premium Spices</title></head>
<body style="margin:0;padding:0;background-color:#050d08;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#f5f0e6;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#050d08;padding:30px 15px;"><tr><td align="center">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:620px;background:#0a1f13;border-radius:20px;border:1px solid #20452d;overflow:hidden;">
  <tr><td style="background:#0d2a1a;padding:32px 30px;text-align:center;border-bottom:1px solid #244d32;">
    <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#d4af37;margin-bottom:8px;">Single-Origin Reserve Collection</div>
    <h1 style="margin:0;color:#ffffff;font-size:26px;font-weight:600;font-family:Georgia,serif;">KEYAAR PREMIUM SPICES</h1>
    <div style="margin-top:10px;"><span style="display:inline-block;background:rgba(212,175,55,0.15);border:1px solid rgba(212,175,55,0.4);color:#f3df9c;padding:4px 14px;border-radius:20px;font-size:12px;font-weight:600;">✓ ORDER CONFIRMED</span></div>
  </td></tr>
  <tr><td style="padding:28px 30px 10px;">
    <p style="margin:0 0 12px;font-size:16px;color:#ffffff;">Dear <strong>${e(order.customer_name || 'Valued Patron')}</strong>,</p>
    <p style="margin:0;font-size:14px;line-height:1.6;color:#a9bea8;">Thank you for your order. Your hand-graded spices are being selected from our estate vault, nitrogen-flushed and prepared for dispatch.</p>
  </td></tr>
  <tr><td style="padding:15px 30px;">
    <table width="100%" cellspacing="0" cellpadding="0" style="background:#0e2618;border:1px solid #224c30;border-radius:12px;padding:16px;">
      ${row('Order reference:', `<strong style="color:#ecd897;">#${e(order.id)}</strong>`)}
      ${row('Courier:', e(order.courier || order.shipping_method?.name || 'Assigned on dispatch'))}
      ${row('Tracking:', e(order.tracking_number || 'Generated on dispatch'))}
      ${row('Payment method:', order.payment_method === 'cod' ? 'Cash on Delivery' : 'Razorpay (online)')}
      ${row(
        'Payment status:',
        `<strong>${e((order.payment_status || 'pending').toUpperCase())}</strong>`,
        order.payment_status === 'paid' ? '#9ee0a8' : '#f3df9c'
      )}
    </table>
  </td></tr>
  <tr><td style="padding:10px 30px;">
    <h3 style="margin:0 0 12px;font-size:15px;color:#ecd897;text-transform:uppercase;letter-spacing:0.05em;">Items in your order</h3>
    <table width="100%" style="border-collapse:collapse;" cellspacing="0" cellpadding="0">
      <thead><tr style="border-bottom:1px solid #2b573a;color:#92a899;font-size:12px;text-transform:uppercase;">
        <th align="left" style="padding:8px 12px;">Spice</th><th align="center" style="padding:8px 12px;">Qty</th><th align="right" style="padding:8px 12px;">Total</th>
      </tr></thead>
      <tbody>${itemsHtml}</tbody>
    </table>
  </td></tr>
  <tr><td style="padding:10px 30px 20px;">
    <table width="100%" cellspacing="0" cellpadding="0" style="margin-top:12px;border-top:1px solid #244d32;padding-top:12px;">
      ${row('Subtotal:', inr(order.subtotal))}
      ${order.discount > 0 ? row(`Coupon${order.coupon_code ? ` (${e(order.coupon_code)})` : ''}:`, `-${inr(order.discount)}`, '#9ee0a8') : ''}
      ${row(`Shipping${order.shipping_method?.name ? ` (${e(order.shipping_method.name)})` : ''}:`, order.shipping_fee > 0 ? inr(order.shipping_fee) : 'FREE')}
      ${order.tax > 0 ? row('GST:', inr(order.tax)) : ''}
      <tr>
        <td style="padding:12px;font-size:16px;color:#ffffff;font-weight:700;border-top:1px solid #2b573a;">Total:</td>
        <td style="padding:12px;font-size:20px;color:#ecd897;font-weight:700;text-align:right;border-top:1px solid #2b573a;font-family:Georgia,serif;">${inr(order.total)}</td>
      </tr>
    </table>
  </td></tr>
  <tr><td style="padding:0 30px 24px;">
    <div style="background:#0e2618;border:1px solid #1f4229;border-radius:12px;padding:16px;">
      <div style="font-size:12px;text-transform:uppercase;letter-spacing:0.05em;color:#d4af37;margin-bottom:6px;">Shipping address</div>
      <div style="font-size:13px;line-height:1.5;color:#f5f0e6;">${e(formatAddress(order.shipping_address) || '—')}<br>Phone: ${e(order.customer_phone || 'N/A')}</div>
    </div>
  </td></tr>
  <tr><td style="padding:0 30px 28px;text-align:center;">
    <a href="${e(accountUrl)}" style="display:inline-block;background:#d4af37;color:#0a1f13;text-decoration:none;font-weight:700;padding:12px 26px;border-radius:30px;font-size:14px;">View my orders</a>
    <p style="margin:10px 0 0;font-size:12px;color:#789080;">Sign in with this email address — we'll send you a one-time code.</p>
  </td></tr>
  <tr><td style="background-color:#040c07;padding:24px 30px;text-align:center;border-top:1px solid #1a3824;font-size:12px;color:#789080;line-height:1.6;">
    <p style="margin:0 0 6px;color:#ecd897;font-weight:600;">Keyaar Premium Spices</p>
    <p style="margin:0;font-size:11px;color:#5a7060;">High Ranges, Idukki & Malabar Coast, Kerala, India</p>
  </td></tr>
</table></td></tr></table>
</body></html>`;
}

function buildAdminHtml(order) {
  const itemsList = (order.items || [])
    .map((i) => `<li><strong>${e(i.name)}</strong> (${e([i.grade, i.size].filter(Boolean).join(' · '))}) × ${e(i.quantity)} — ${inr(i.price)}</li>`)
    .join('');
  const tr = (label, value) =>
    `<tr style="border-bottom:1px solid #eee;"><td style="padding:8px 0;color:#666;width:40%;">${label}</td><td style="padding:8px 0;">${value}</td></tr>`;

  return `<!DOCTYPE html><html><head><meta charset="utf-8"></head>
<body style="font-family:Arial,sans-serif;background-color:#f4f6f8;padding:20px;color:#222;">
<div style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:8px;border:1px solid #dcdfe4;overflow:hidden;">
  <div style="background:#0f2717;color:#ffffff;padding:18px 24px;">
    <span style="background:#d4af37;color:#101010;font-size:11px;font-weight:bold;padding:2px 8px;border-radius:4px;text-transform:uppercase;">New order</span>
    <h2 style="margin:8px 0 0;font-size:20px;">Order #${e(order.id)}</h2>
  </div>
  <div style="padding:24px;">
    <table width="100%" style="font-size:14px;margin-bottom:20px;border-collapse:collapse;">
      ${tr('Customer', `<strong>${e(order.customer_name)}</strong>`)}
      ${tr('Email', e(order.customer_email))}
      ${tr('Phone', e(order.customer_phone))}
      ${tr('Total', `<strong style="font-size:16px;">${inr(order.total)}</strong>`)}
      ${tr('Payment', `${e((order.payment_method || '').toUpperCase())} — <strong>${e((order.payment_status || '').toUpperCase())}</strong>`)}
      ${order.razorpay_payment_id ? tr('Razorpay payment', `<code>${e(order.razorpay_payment_id)}</code>`) : ''}
      ${order.coupon_code ? tr('Coupon', `${e(order.coupon_code)} (−${inr(order.discount)})`) : ''}
      ${tr('Delivery', `${e(order.shipping_method?.name || 'Standard')}${order.shipping_method?.eta ? ` · ${e(order.shipping_method.eta)}` : ''} — ${order.shipping_fee > 0 ? inr(order.shipping_fee) : 'FREE'}`)}
      ${tr('Ship to', e(formatAddress(order.shipping_address)))}
    </table>
    <div style="background:#f8faf9;border-left:4px solid #0f2717;padding:14px;">
      <h4 style="margin:0 0 8px;font-size:14px;color:#0f2717;">Items to pack</h4>
      <ul style="margin:0;padding-left:20px;font-size:13px;line-height:1.6;">${itemsList}</ul>
    </div>
  </div>
</div></body></html>`;
}

function orderText(order) {
  const lines = (order.items || []).map((i) => `- ${i.name} (${[i.grade, i.size].filter(Boolean).join(' · ')}) x ${i.quantity} = ${inr(i.price * i.quantity)}`);
  return [
    `Order #${order.id}`,
    `Customer: ${order.customer_name} <${order.customer_email}> ${order.customer_phone || ''}`,
    ...lines,
    `Total: ${inr(order.total)} (${order.payment_method}, ${order.payment_status})`,
    `Delivery: ${order.shipping_method?.name || 'Standard'} (${order.shipping_fee > 0 ? inr(order.shipping_fee) : 'FREE'})`,
    `Ship to: ${formatAddress(order.shipping_address)}`,
  ].join('\n');
}

async function claimAndSend(orderId, stampField, buildMessage) {
  const now = new Date();
  const order = await Order.findOneAndUpdate(
    { id: orderId, [stampField]: null },
    { $set: { [stampField]: now } },
    { new: true }
  ).lean();
  if (!order) return 'already-sent';
  try {
    const msg = buildMessage(order);
    if (!msg) return 'skipped';
    await deliver(msg);
    return 'sent';
  } catch (err) {
    await Order.updateOne({ id: orderId, [stampField]: now }, { $unset: { [stampField]: 1 } });
    throw err;
  }
}

/**
 * Sends the customer confirmation and the admin alert for a confirmed order.
 * Safe to call more than once (payment verify + webhook both call it).
 */
async function sendOrderEmails(orderId) {
  const results = { customer: 'skipped', admin: 'skipped', errors: [] };

  try {
    results.customer = await claimAndSend(orderId, 'customer_email_sent_at', (order) =>
      order.customer_email
        ? {
            to: order.customer_email,
            subject: `Your Keyaar order #${order.id} is confirmed`,
            html: buildCustomerHtml(order),
            text: orderText(order),
          }
        : null
    );
  } catch (err) {
    results.errors.push(`customer: ${err.message}`);
  }

  try {
    if (!env.ADMIN_NOTIFICATION_EMAIL) throw new Error('ADMIN_NOTIFICATION_EMAIL is not set');
    results.admin = await claimAndSend(orderId, 'admin_email_sent_at', (order) => ({
      to: env.ADMIN_NOTIFICATION_EMAIL,
      subject: `[New Order] #${order.id} — ${inr(order.total)} from ${order.customer_name || order.customer_email}`,
      html: buildAdminHtml(order),
      text: orderText(order),
    }));
  } catch (err) {
    results.errors.push(`admin: ${err.message}`);
  }

  if (results.errors.length) console.error(`[email] order ${orderId}:`, results.errors.join(' | '));
  else console.log(`[email] order ${orderId}: customer=${results.customer} admin=${results.admin}`);
  return results;
}

async function sendOtpEmail(to, code) {
  const html = `<!DOCTYPE html><html><body style="margin:0;padding:30px 15px;background:#050d08;font-family:Arial,sans-serif;">
<div style="max-width:460px;margin:0 auto;background:#0a1f13;border:1px solid #20452d;border-radius:16px;padding:32px;text-align:center;color:#f5f0e6;">
  <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#d4af37;">Keyaar Premium Spices</div>
  <h2 style="margin:12px 0 8px;color:#ffffff;font-family:Georgia,serif;">Your sign-in code</h2>
  <div style="font-size:34px;letter-spacing:10px;font-weight:700;color:#ecd897;margin:18px 0;">${e(code)}</div>
  <p style="font-size:13px;color:#a9bea8;line-height:1.6;margin:0;">This code expires in 10 minutes. If you didn't ask for it, you can ignore this email — nobody can sign in without the code.</p>
</div></body></html>`;
  return deliver({
    to,
    subject: `${code} is your Keyaar sign-in code`,
    html,
    text: `Your Keyaar Premium Spices sign-in code is ${code}. It expires in 10 minutes.`,
  });
}

async function sendTestEmail(to) {
  return deliver({
    to,
    subject: 'Keyaar mail test',
    text: 'If you can read this, order notification emails from the Keyaar backend are working.',
    html: '<p>If you can read this, order notification emails from the Keyaar backend are working.</p>',
  });
}

async function sendContactMessage({ name, email, phone, subject, message }) {
  if (!env.ADMIN_NOTIFICATION_EMAIL) throw new Error('ADMIN_NOTIFICATION_EMAIL is not set');
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#222;">
  <h3 style="margin:0 0 12px;">Website enquiry: ${e(subject)}</h3>
  <p><strong>${e(name)}</strong> &lt;${e(email)}&gt; ${e(phone)}</p>
  <div style="white-space:pre-wrap;border-left:4px solid #0f2717;padding:10px 14px;background:#f8faf9;">${e(message)}</div>
  <p style="color:#888;font-size:12px;">Reply to this email to answer the customer directly.</p></div>`;
  return deliver({
    to: env.ADMIN_NOTIFICATION_EMAIL,
    replyTo: email,
    subject: `[Website enquiry] ${subject} — ${name}`.replace(/[\r\n]+/g, ' ').slice(0, 180),
    html,
    text: `${name} <${email}> ${phone}\n\n${message}`,
  });
}

module.exports = {
  isSmtpConfigured,
  sendContactMessage,
  verifySmtp,
  sendOrderEmails,
  sendOtpEmail,
  sendTestEmail,
  buildCustomerHtml,
  buildAdminHtml,
};
