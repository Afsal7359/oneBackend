/**
 * Transactional Email Service
 * Sends automated, high-aesthetic customer order confirmation receipts
 * and real-time administrative dispatch alerts via Nodemailer.
 */
const nodemailer = require('nodemailer');
const env = require('../config/env');

const isSmtpConfigured = Boolean(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS);

let transporter;
if (isSmtpConfigured) {
  transporter = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_PORT === 465,
    auth: {
      user: env.SMTP_USER,
      pass: env.SMTP_PASS,
    },
  });
} else {
  // Development simulation logger
  transporter = {
    sendMail: async (options) => {
      console.log('--------------------------------------------------');
      console.log(`[EMAIL SIMULATION] To: ${options.to}`);
      console.log(`Subject: ${options.subject}`);
      console.log(`From: ${options.from}`);
      console.log('Status: Successfully queued and rendered.');
      console.log('--------------------------------------------------');
      return { messageId: `sim_${Date.now()}` };
    },
  };
}

/**
 * Builds the luxury Customer HTML Receipt
 */
function buildCustomerHtml(order) {
  const itemsHtml = (order.items || [])
    .map(
      (item) => `
      <tr style="border-bottom: 1px solid #1a3824;">
        <td style="padding: 14px 12px; color: #f5f0e6; font-size: 14px;">
          <strong style="color: #ecd897;">${item.name}</strong><br>
          <span style="color: #92a899; font-size: 12px;">Calibrated Size: ${item.size}</span>
        </td>
        <td style="padding: 14px 12px; text-align: center; color: #f5f0e6; font-size: 14px;">
          ${item.quantity}
        </td>
        <td style="padding: 14px 12px; text-align: right; color: #ecd897; font-weight: 600; font-size: 14px;">
          ₹${(Number(item.price) * (Number(item.quantity) || 1)).toLocaleString('en-IN')}
        </td>
      </tr>
    `
    )
    .join('');

  const addr = order.shipping_address || {};
  const formattedAddress = [addr.street, addr.apartment, addr.city, addr.state, addr.pincode, addr.country]
    .filter(Boolean)
    .join(', ');

  return `
  <!DOCTYPE html>
  <html>
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Order Confirmation - Keyaar Premium Spices</title>
  </head>
  <body style="margin: 0; padding: 0; background-color: #050d08; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #f5f0e6;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #050d08; padding: 30px 15px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" style="max-width: 620px; background: linear-gradient(180deg, #0a1f13 0%, #06140b 100%); border-radius: 20px; border: 1px solid #20452d; box-shadow: 0 20px 40px rgba(0,0,0,0.7); overflow: hidden;" cellspacing="0" cellpadding="0">
            
            <!-- HEADER -->
            <tr>
              <td style="background: linear-gradient(135deg, #0d2a1a 0%, #091a10 100%); padding: 32px 30px; text-align: center; border-bottom: 1px solid #244d32;">
                <div style="font-size: 11px; letter-spacing: 0.2em; text-transform: uppercase; color: #d4af37; margin-bottom: 8px;">
                  Single-Origin Reserve Collection
                </div>
                <h1 style="margin: 0; color: #ffffff; font-size: 26px; font-weight: 600; font-family: Georgia, serif; letter-spacing: 0.02em;">
                  KEYAAR PREMIUM SPICES
                </h1>
                <div style="margin-top: 10px;">
                  <span style="display: inline-block; background: rgba(212, 175, 55, 0.15); border: 1px solid rgba(212, 175, 55, 0.4); color: #f3df9c; padding: 4px 14px; border-radius: 20px; font-size: 12px; font-weight: 600;">
                    ✓ ORDER CONFIRMED
                  </span>
                </div>
              </td>
            </tr>

            <!-- SALUTATION -->
            <tr>
              <td style="padding: 28px 30px 10px;">
                <p style="margin: 0 0 12px; font-size: 16px; color: #ffffff;">
                  Dear <strong>${order.customer_name || 'Valued Patron'}</strong>,
                </p>
                <p style="margin: 0; font-size: 14px; line-height: 1.6; color: #a9bea8;">
                  Thank you for placing your order with Keyaar. Your hand-graded spices are being hand-selected from our estate vault, nitrogen-flushed to preserve raw essential oils, and prepared for dispatch.
                </p>
              </td>
            </tr>

            <!-- ORDER SUMMARY BOX -->
            <tr>
              <td style="padding: 15px 30px;">
                <table width="100%" style="background: rgba(14, 38, 24, 0.6); border: 1px solid #224c30; border-radius: 12px; padding: 16px;" cellspacing="0" cellpadding="0">
                  <tr>
                    <td style="padding: 6px 12px; font-size: 13px; color: #92a899;">Order Reference:</td>
                    <td style="padding: 6px 12px; font-size: 13px; color: #ecd897; font-weight: 600; text-align: right;">#${order.id}</td>
                  </tr>
                  <tr>
                    <td style="padding: 6px 12px; font-size: 13px; color: #92a899;">Consignment Tracking:</td>
                    <td style="padding: 6px 12px; font-size: 13px; color: #f5f0e6; text-align: right;">${order.tracking_number || 'Generated on dispatch'}</td>
                  </tr>
                  <tr>
                    <td style="padding: 6px 12px; font-size: 13px; color: #92a899;">Payment Method:</td>
                    <td style="padding: 6px 12px; font-size: 13px; color: #f5f0e6; text-align: right;">${order.payment_method === 'cod' ? 'Cash on Delivery (COD)' : 'Razorpay Secure Payment'}</td>
                  </tr>
                  <tr>
                    <td style="padding: 6px 12px; font-size: 13px; color: #92a899;">Payment Status:</td>
                    <td style="padding: 6px 12px; font-size: 13px; color: ${order.payment_status === 'paid' ? '#9ee0a8' : '#f3df9c'}; font-weight: 600; text-align: right;">
                      ${order.payment_status ? order.payment_status.toUpperCase() : 'PENDING'}
                    </td>
                  </tr>
                </table>
              </td>
            </tr>

            <!-- ITEMS TABLE -->
            <tr>
              <td style="padding: 10px 30px;">
                <h3 style="margin: 0 0 12px; font-size: 15px; color: #ecd897; text-transform: uppercase; letter-spacing: 0.05em;">
                  Items In Your Consignment
                </h3>
                <table width="100%" style="border-collapse: collapse;" cellspacing="0" cellpadding="0">
                  <thead>
                    <tr style="border-bottom: 1px solid #2b573a; color: #92a899; font-size: 12px; text-transform: uppercase;">
                      <th align="left" style="padding: 8px 12px;">Spice & Grade</th>
                      <th align="center" style="padding: 8px 12px;">Qty</th>
                      <th align="right" style="padding: 8px 12px;">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${itemsHtml}
                  </tbody>
                </table>
              </td>
            </tr>

            <!-- TOTALS -->
            <tr>
              <td style="padding: 10px 30px 20px;">
                <table width="100%" cellspacing="0" cellpadding="0" style="margin-top: 12px; border-top: 1px solid #244d32; padding-top: 12px;">
                  <tr>
                    <td style="padding: 4px 12px; font-size: 13px; color: #92a899;">Subtotal:</td>
                    <td style="padding: 4px 12px; font-size: 13px; color: #f5f0e6; text-align: right;">₹${Number(order.subtotal).toLocaleString('en-IN')}</td>
                  </tr>
                  ${
                    order.discount > 0
                      ? `<tr>
                    <td style="padding: 4px 12px; font-size: 13px; color: #9ee0a8;">Coupon Savings:</td>
                    <td style="padding: 4px 12px; font-size: 13px; color: #9ee0a8; text-align: right;">-₹${Number(order.discount).toLocaleString('en-IN')}</td>
                  </tr>`
                      : ''
                  }
                  <tr>
                    <td style="padding: 4px 12px; font-size: 13px; color: #92a899;">Hermetic Packaging & Delivery:</td>
                    <td style="padding: 4px 12px; font-size: 13px; color: #f5f0e6; text-align: right;">${order.shipping_fee > 0 ? `₹${order.shipping_fee}` : 'FREE (Complimentary)'}</td>
                  </tr>
                  <tr>
                    <td style="padding: 12px; font-size: 16px; color: #ffffff; font-weight: 700; border-top: 1px solid #2b573a;">Total Amount:</td>
                    <td style="padding: 12px; font-size: 20px; color: #ecd897; font-weight: 700; text-align: right; border-top: 1px solid #2b573a; font-family: Georgia, serif;">
                      ₹${Number(order.total).toLocaleString('en-IN')}
                    </td>
                  </tr>
                </table>
              </td>
            </tr>

            <!-- SHIPPING ADDRESS -->
            <tr>
              <td style="padding: 0 30px 24px;">
                <div style="background: rgba(14, 38, 24, 0.4); border: 1px solid #1f4229; border-radius: 12px; padding: 16px;">
                  <div style="font-size: 12px; text-transform: uppercase; letter-spacing: 0.05em; color: #d4af37; margin-bottom: 6px;">
                    Shipping Address:
                  </div>
                  <div style="font-size: 13px; line-height: 1.5; color: #f5f0e6;">
                    ${formattedAddress || 'Standard address on file'}<br>
                    Phone: ${order.customer_phone || 'N/A'}
                  </div>
                </div>
              </td>
            </tr>

            <!-- FOOTER -->
            <tr>
              <td style="background-color: #040c07; padding: 24px 30px; text-align: center; border-top: 1px solid #1a3824; font-size: 12px; color: #789080; line-height: 1.6;">
                <p style="margin: 0 0 6px; color: #ecd897; font-weight: 600;">
                  Keyaar Premium Spices Concierge Desk
                </p>
                <p style="margin: 0;">
                  Questions regarding your harvest? Contact us at <a href="mailto:concierge@keyaarspices.com" style="color: #d4af37; text-decoration: none;">concierge@keyaarspices.com</a>
                </p>
                <p style="margin: 10px 0 0; font-size: 11px; color: #5a7060;">
                  Estate Packing House • High Ranges, Idukki & Malabar Coast, Kerala, India
                </p>
              </td>
            </tr>

          </table>
        </td>
      </tr>
    </table>
  </body>
  </html>
  `;
}

/**
 * Builds the Admin Notification HTML
 */
function buildAdminHtml(order) {
  const addr = order.shipping_address || {};
  const formattedAddress = [addr.street, addr.apartment, addr.city, addr.state, addr.pincode, addr.country]
    .filter(Boolean)
    .join(', ');

  const itemsList = (order.items || [])
    .map((item) => `<li><strong>${item.name}</strong> (${item.size}) × ${item.quantity} - ₹${item.price}</li>`)
    .join('');

  return `
  <!DOCTYPE html>
  <html>
  <head><meta charset="utf-8"></head>
  <body style="font-family: Arial, sans-serif; background-color: #f4f6f8; padding: 20px; color: #222;">
    <div style="max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 8px; border: 1px solid #dcdfe4; overflow: hidden; box-shadow: 0 4px 12px rgba(0,0,0,0.08);">
      <div style="background: #0f2717; color: #ffffff; padding: 18px 24px;">
        <span style="background: #d4af37; color: #101010; font-size: 11px; font-weight: bold; padding: 2px 8px; border-radius: 4px; text-transform: uppercase;">
          New Order Alert
        </span>
        <h2 style="margin: 8px 0 0; font-size: 20px;">Order #${order.id}</h2>
      </div>

      <div style="padding: 24px;">
        <p style="margin: 0 0 16px; font-size: 15px;">
          A new customer order has been confirmed on <strong>Keyaar Premium Spices</strong>.
        </p>

        <table width="100%" style="font-size: 14px; margin-bottom: 20px; border-collapse: collapse;">
          <tr style="border-bottom: 1px solid #eee;">
            <td style="padding: 8px 0; color: #666;">Customer Name:</td>
            <td style="padding: 8px 0; font-weight: bold;">${order.customer_name}</td>
          </tr>
          <tr style="border-bottom: 1px solid #eee;">
            <td style="padding: 8px 0; color: #666;">Customer Email:</td>
            <td style="padding: 8px 0;"><a href="mailto:${order.customer_email}">${order.customer_email}</a></td>
          </tr>
          <tr style="border-bottom: 1px solid #eee;">
            <td style="padding: 8px 0; color: #666;">Customer Phone:</td>
            <td style="padding: 8px 0;"><a href="tel:${order.customer_phone}">${order.customer_phone}</a></td>
          </tr>
          <tr style="border-bottom: 1px solid #eee;">
            <td style="padding: 8px 0; color: #666;">Order Total:</td>
            <td style="padding: 8px 0; font-weight: bold; color: #0f2717; font-size: 16px;">₹${Number(order.total).toLocaleString('en-IN')}</td>
          </tr>
          <tr style="border-bottom: 1px solid #eee;">
            <td style="padding: 8px 0; color: #666;">Payment Method:</td>
            <td style="padding: 8px 0; font-weight: bold;">${(order.payment_method || 'razorpay').toUpperCase()}</td>
          </tr>
          <tr style="border-bottom: 1px solid #eee;">
            <td style="padding: 8px 0; color: #666;">Payment Status:</td>
            <td style="padding: 8px 0; font-weight: bold; color: ${order.payment_status === 'paid' ? '#0f7a2d' : '#b87700'};">
              ${(order.payment_status || 'PENDING').toUpperCase()}
            </td>
          </tr>
          ${
            order.razorpay_payment_id
              ? `<tr style="border-bottom: 1px solid #eee;">
            <td style="padding: 8px 0; color: #666;">Razorpay Payment ID:</td>
            <td style="padding: 8px 0; font-family: monospace;">${order.razorpay_payment_id}</td>
          </tr>`
              : ''
          }
          <tr>
            <td style="padding: 8px 0; color: #666;">Shipping Address:</td>
            <td style="padding: 8px 0;">${formattedAddress}</td>
          </tr>
        </table>

        <div style="background: #f8faf9; border-left: 4px solid #0f2717; padding: 14px; margin-bottom: 24px;">
          <h4 style="margin: 0 0 8px; font-size: 14px; color: #0f2717;">Items To Pack:</h4>
          <ul style="margin: 0; padding-left: 20px; font-size: 13px; line-height: 1.6;">
            ${itemsList}
          </ul>
        </div>
      </div>
    </div>
  </body>
  </html>
  `;
}

/**
 * Dispatches both Customer and Admin emails concurrently
 */
async function sendOrderEmails(order) {
  const results = { customerSent: false, adminSent: false, errors: [] };
  if (!order) return results;

  // 1. Customer Email
  if (order.customer_email) {
    try {
      await transporter.sendMail({
        from: env.SMTP_FROM,
        to: order.customer_email,
        subject: `Your Keyaar Spice Order #${order.id} is Confirmed`,
        html: buildCustomerHtml(order),
      });
      results.customerSent = true;
      console.log(`[Email] Customer confirmation dispatched to: ${order.customer_email}`);
    } catch (err) {
      console.error(`[Email Error] Failed customer email to ${order.customer_email}:`, err.message);
      results.errors.push(`Customer: ${err.message}`);
    }
  }

  // 2. Admin Alert Email
  try {
    await transporter.sendMail({
      from: env.SMTP_FROM,
      to: env.ADMIN_NOTIFICATION_EMAIL,
      subject: `🚨 [New Order] #${order.id} - ₹${order.total} from ${order.customer_name}`,
      html: buildAdminHtml(order),
    });
    results.adminSent = true;
    console.log(`[Email] Admin notification dispatched to: ${env.ADMIN_NOTIFICATION_EMAIL}`);
  } catch (err) {
    console.error(`[Email Error] Failed admin email to ${env.ADMIN_NOTIFICATION_EMAIL}:`, err.message);
    results.errors.push(`Admin: ${err.message}`);
  }

  return results;
}

module.exports = {
  sendOrderEmails,
  buildCustomerHtml,
  buildAdminHtml,
};
