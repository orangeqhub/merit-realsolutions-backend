'use strict';

function roundMoney(value) {
  return Number(Number(value || 0).toFixed(2));
}

function formatInr(value) {
  return `₹${roundMoney(value).toLocaleString('en-IN')}`;
}

function formatDateTime(value) {
  if (!value) return '—';
  return new Date(value).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
}

function formatDate(value) {
  if (!value) return '—';
  return new Date(value).toLocaleDateString('en-IN', { dateStyle: 'long' });
}

const COMPANY = {
  name: 'Merit Real Solutions',
  tagline: 'Premium Real Estate Services',
  address: 'Hyderabad, Telangana, India',
  phone: '+91 98765 43210',
  email: 'info@meritrealsolutions.com',
  gst: '36AABCM1234A1Z5',
};

function receiptStyles() {
  return `
    * { box-sizing: border-box; }
    body { font-family: 'Segoe UI', Arial, sans-serif; color: #1a2744; margin: 0; padding: 24px; background: #f5f7fb; }
    .receipt { max-width: 760px; margin: 0 auto; background: #fff; border: 1px solid #d9e2ef; border-radius: 12px; overflow: hidden; }
    .receipt__header { display: flex; justify-content: space-between; gap: 16px; padding: 24px 28px; background: linear-gradient(135deg, #0a1628, #1a2744); color: #fff; }
    .receipt__brand h1 { margin: 0 0 4px; font-size: 1.35rem; color: #c9a84c; }
    .receipt__brand p { margin: 0; font-size: 0.85rem; opacity: 0.9; }
    .receipt__meta { text-align: right; font-size: 0.85rem; line-height: 1.6; }
    .receipt__body { padding: 24px 28px; }
    .receipt__grid { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-bottom: 20px; }
    .receipt__section h3 { margin: 0 0 8px; font-size: 0.78rem; text-transform: uppercase; letter-spacing: 0.06em; color: #64748b; }
    .receipt__section p { margin: 0 0 4px; font-size: 0.92rem; }
    .receipt__amount { margin: 20px 0; padding: 16px 20px; border-radius: 10px; background: #f8fafc; border: 1px solid #e2e8f0; }
    .receipt__amount-row { display: flex; justify-content: space-between; margin: 6px 0; }
    .receipt__amount-row--total { font-size: 1.1rem; font-weight: 700; color: #0a1628; border-top: 1px solid #e2e8f0; padding-top: 10px; margin-top: 10px; }
    .receipt__footer { padding: 16px 28px 24px; border-top: 1px dashed #cbd5e1; font-size: 0.8rem; color: #64748b; }
    .receipt__signatures { display: flex; justify-content: space-between; margin-top: 28px; }
    .receipt__signatures div { width: 42%; border-top: 1px solid #94a3b8; padding-top: 8px; font-size: 0.82rem; }
    .badge { display: inline-block; padding: 4px 10px; border-radius: 999px; background: #ecfdf5; color: #047857; font-size: 0.75rem; font-weight: 600; }
    @media print { body { background: #fff; padding: 0; } .receipt { border: none; box-shadow: none; } }
  `;
}

class PaymentReceiptService {
  buildReceiptHtml(payment, booking, property = null, options = {}) {
    const amount = roundMoney(payment.amount);
    const totalPaid = roundMoney(booking.totalPaid);
    const remaining = roundMoney(booking.remainingBalance);
    const isFinal = options.isFinalReceipt || remaining <= 0;

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Receipt ${payment.receiptNumber || payment.paymentNumber}</title>
  <style>${receiptStyles()}</style>
</head>
<body>
  <div class="receipt">
    <div class="receipt__header">
      <div class="receipt__brand">
        <h1>${COMPANY.name}</h1>
        <p>${COMPANY.tagline}</p>
        <p>${COMPANY.address}</p>
        <p>Phone: ${COMPANY.phone} | GST: ${COMPANY.gst}</p>
      </div>
      <div class="receipt__meta">
        <div><strong>Receipt No.</strong> ${payment.receiptNumber || '—'}</div>
        <div><strong>Payment No.</strong> ${payment.paymentNumber}</div>
        <div><strong>Date</strong> ${formatDateTime(payment.paidAt || payment.approvedAt)}</div>
        ${isFinal ? '<div style="margin-top:8px"><span class="badge">FINAL PAYMENT</span></div>' : ''}
      </div>
    </div>
    <div class="receipt__body">
      <div class="receipt__grid">
        <div class="receipt__section">
          <h3>Customer</h3>
          <p><strong>${booking.customerName || 'Customer'}</strong></p>
          <p>Mobile: ${booking.mobile || '—'}</p>
          <p>Email: ${booking.email || '—'}</p>
        </div>
        <div class="receipt__section">
          <h3>Property & Booking</h3>
          <p><strong>${property?.title || 'Property'}</strong></p>
          <p>${[property?.locality, property?.city].filter(Boolean).join(', ') || '—'}</p>
          <p>Booking: ${booking.bookingNumber}</p>
        </div>
      </div>
      <div class="receipt__section">
        <h3>Payment Details</h3>
        <p>Method: ${payment.paymentMethod || '—'}</p>
        <p>Transaction Ref: ${payment.transactionReference || payment.transactionId || '—'}</p>
        <p>Status: Approved</p>
      </div>
      <div class="receipt__amount">
        <div class="receipt__amount-row"><span>Property Price</span><strong>${formatInr(booking.propertyPrice || property?.price)}</strong></div>
        <div class="receipt__amount-row receipt__amount-row--total"><span>Amount Paid (This Receipt)</span><strong>${formatInr(amount)}</strong></div>
        <div class="receipt__amount-row"><span>Total Paid To Date</span><strong>${formatInr(totalPaid)}</strong></div>
        <div class="receipt__amount-row"><span>Remaining Balance</span><strong>${formatInr(remaining)}</strong></div>
      </div>
      <div class="receipt__signatures">
        <div>Customer Signature</div>
        <div>Authorized Signatory — ${COMPANY.name}</div>
      </div>
    </div>
    <div class="receipt__footer">
      This is a computer-generated receipt and does not require a physical signature unless requested.
      <br />For queries contact ${COMPANY.email} or ${COMPANY.phone}.
    </div>
  </div>
</body>
</html>`;
  }

  buildNocHtml(booking, property = null) {
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>No Due Certificate — ${booking.bookingNumber}</title>
  <style>${receiptStyles()}</style>
</head>
<body>
  <div class="receipt">
    <div class="receipt__header">
      <div class="receipt__brand">
        <h1>${COMPANY.name}</h1>
        <p>No Due Certificate (NOC)</p>
      </div>
      <div class="receipt__meta">
        <div><strong>Booking</strong> ${booking.bookingNumber}</div>
        <div><strong>Date</strong> ${formatDate(new Date())}</div>
      </div>
    </div>
    <div class="receipt__body">
      <p>This is to certify that <strong>${booking.customerName}</strong> (Mobile: ${booking.mobile || '—'}) has cleared all outstanding payments against the following property booking:</p>
      <div class="receipt__grid" style="margin-top:20px">
        <div class="receipt__section">
          <h3>Property</h3>
          <p><strong>${property?.title || 'Property'}</strong></p>
          <p>${[property?.locality, property?.city].filter(Boolean).join(', ') || '—'}</p>
        </div>
        <div class="receipt__section">
          <h3>Financial Summary</h3>
          <p>Property Price: ${formatInr(booking.propertyPrice)}</p>
          <p>Total Paid: ${formatInr(booking.totalPaid)}</p>
          <p>Outstanding Balance: ${formatInr(0)}</p>
        </div>
      </div>
      <p style="margin-top:20px">There is <strong>no outstanding balance</strong> remaining on this booking. Registration and legal documentation may proceed as per company policy.</p>
      <div class="receipt__signatures">
        <div>Customer Acknowledgement</div>
        <div>Authorized Signatory — ${COMPANY.name}</div>
      </div>
    </div>
    <div class="receipt__footer">Computer-generated NOC — ${COMPANY.name}</div>
  </div>
</body>
</html>`;
  }

  buildReceiptText(payment, booking, property = null) {
    const lines = [
      `${COMPANY.name} — Payment Receipt`,
      `Receipt Number: ${payment.receiptNumber || '—'}`,
      `Payment Number: ${payment.paymentNumber}`,
      `Booking Number: ${booking.bookingNumber}`,
      `Customer: ${booking.customerName}`,
      `Mobile: ${booking.mobile || '—'}`,
      `Property: ${property?.title || 'Property'}`,
      `Amount: ${formatInr(payment.amount)}`,
      `Payment Method: ${payment.paymentMethod}`,
      `Transaction Reference: ${payment.transactionReference || payment.transactionId || '—'}`,
      `Paid At: ${formatDateTime(payment.paidAt)}`,
      `Total Paid: ${formatInr(booking.totalPaid)}`,
      `Remaining Balance: ${formatInr(booking.remainingBalance)}`,
      'Status: Approved',
      '',
      'This is a computer-generated receipt.',
    ];
    if (roundMoney(booking.remainingBalance) <= 0) {
      lines.push('', 'FINAL PAYMENT RECEIPT — Booking fully paid.');
    }
    return lines.join('\n');
  }
}

module.exports = new PaymentReceiptService();
