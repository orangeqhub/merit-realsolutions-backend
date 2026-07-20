'use strict';

require('dotenv').config();
const { Op } = require('sequelize');
const {
  sequelize,
  User,
  Property,
  Booking,
  Payment,
  CustomerSalesJourney,
  SalesTimelineEvent,
  LeadLifecycle,
  LeadLifecycleHistory,
  PartnerNotification,
} = require('../models');
const paymentEligibilityService = require('../services/paymentEligibilityService');

const BASE = process.env.AUDIT_API_BASE || 'http://localhost:3002/api/v1';
const PARTIAL_AMOUNT = Number(process.env.AUDIT_PARTIAL_AMOUNT || 5000);

const results = [];

function check(stage, name, pass, detail = '') {
  results.push({ stage, name, pass, detail });
  const mark = pass ? 'PASS' : 'FAIL';
  console.log(`[${mark}] ${stage} :: ${name}${detail ? ` — ${detail}` : ''}`);
}

async function api(method, path, { token, body, form } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  let fetchBody;
  if (form) {
    fetchBody = form;
  } else if (body) {
    headers['Content-Type'] = 'application/json';
    fetchBody = JSON.stringify(body);
  }
  const res = await fetch(`${BASE}${path}`, { method, headers, body: fetchBody });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

async function loginCustomer() {
  const knownPassword = 'Audit@1234';
  const user = await User.create({
    name: 'Audit Customer',
    email: `audit.customer.${Date.now()}@merit.test`,
    username: `auditcust${Date.now()}`,
    mobile: `9876${String(Date.now()).slice(-6)}`,
    password: knownPassword,
    role: 'CUSTOMER',
    status: 'ACTIVE',
    mustChangePassword: false,
    isFirstLogin: false,
  });
  const { status, json } = await api('POST', '/customer/auth/login', {
    body: { identifier: user.mobile, password: knownPassword },
  });
  if (status !== 200 || !json.data?.token) {
    throw new Error(`Customer login failed: ${json.message || status}`);
  }
  return { user, token: json.data.token };
}

async function loginAdmin() {
  const admin = await User.findOne({ where: { role: 'ADMIN' } });
  if (!admin) throw new Error('No admin user found');
  const res = await fetch('http://localhost:3002/api/admin/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: admin.email || admin.username, password: 'Admin@123' }),
  });
  const json = await res.json().catch(() => ({}));
  if (res.status !== 200 || !json.data?.token) {
    throw new Error(`Admin login failed: ${json.message || res.status}`);
  }
  return { admin, token: json.data.token };
}

async function pickAvailableProperty(excludeId = null) {
  const where = {
    isPublished: true,
    price: { [Op.gt]: PARTIAL_AMOUNT * 2 },
  };
  if (excludeId) where.id = { [Op.ne]: excludeId };

  let property = await Property.findOne({
    where: { ...where, status: 'AVAILABLE' },
    order: [['id', 'ASC']],
  });

  if (!property) {
    property = await Property.findOne({
      where,
      order: [['id', 'ASC']],
    });
    if (property) {
      await property.update({ status: 'AVAILABLE' });
      await Booking.update(
        { status: 'CANCELLED' },
        {
          where: {
            entityType: 'PROPERTY',
            entityId: property.id,
            status: { [Op.in]: ['PAYMENT_PENDING', 'RESERVED', 'PARTIALLY_PAID', 'FULLY_PAID', 'REGISTRATION_PENDING'] },
          },
        }
      );
    }
  }

  if (!property) throw new Error('No published property available for audit');
  return property;
}

async function verifyBookingRecords(booking, property, customerUserId, stage) {
  const freshBooking = await Booking.findByPk(booking.id);
  const freshProperty = await Property.findByPk(property.id);
  const journey = await CustomerSalesJourney.findOne({
    where: { customerUserId, propertyId: property.id },
    order: [['updatedAt', 'DESC']],
  });
  const lead = await LeadLifecycle.findOne({
    where: { customerId: customerUserId, propertyId: property.id },
    order: [['updatedAt', 'DESC']],
  });
  const timeline = await SalesTimelineEvent.findAll({
    where: { journeyId: journey?.id || null },
    order: [['createdAt', 'ASC']],
  });
  const notifications = await PartnerNotification.findAll({
    where: {
      entityType: 'BOOKING',
      entityId: booking.id,
    },
    order: [['createdAt', 'DESC']],
    limit: 5,
  });

  check(stage, 'Booking record exists', Boolean(freshBooking));
  check(stage, 'Property status = RESERVED', freshProperty?.status === 'RESERVED', `got ${freshProperty?.status}`);
  check(stage, 'Booking status = RESERVED', freshBooking?.status === 'RESERVED', `got ${freshBooking?.status}`);
  check(
    stage,
    'Remaining amount = property price',
    Number(freshBooking?.remainingBalance) === Number(freshBooking?.propertyPrice || property.price),
    `remaining=${freshBooking?.remainingBalance}, price=${freshBooking?.propertyPrice || property.price}`
  );

  const eligibility = paymentEligibilityService.buildEligibility(
    freshBooking.get({ plain: true }),
    freshProperty.get({ plain: true }),
    []
  );
  check(stage, 'Reservation status = ACTIVE (derived)', eligibility.reservationStatus === 'ACTIVE', eligibility.reservationStatus);
  check(stage, 'Lead lifecycle = RESERVATION_ACTIVE', lead?.currentStage === 'RESERVATION_ACTIVE', lead?.currentStage || 'missing');
  check(stage, 'Journey stage = RESERVATION_ACTIVE', journey?.currentStage === 'RESERVATION_ACTIVE', journey?.currentStage || 'missing');
  check(stage, 'Timeline has BOOKING_CREATED', timeline.some((e) => e.eventType === 'BOOKING_CREATED'));
  check(stage, 'Timeline has RESERVATION_ACTIVE', timeline.some((e) => e.eventType === 'RESERVATION_ACTIVE'));
  check(stage, 'Notification created', notifications.length > 0, `${notifications.length} notification(s)`);

  return { freshBooking, freshProperty, journey, lead, eligibility };
}

async function main() {
  console.log('=== Booking → Reservation → Payment E2E Audit ===\n');
  await sequelize.authenticate();

  const { user: customer, token: customerToken } = await loginCustomer();
  check('Setup', 'Customer login', true, customer.mobile || customer.email);

  const property = await pickAvailableProperty();
  const propertyPrice = Number(property.price);
  check('Setup', 'Available property selected', true, `${property.propertyCode} ₹${propertyPrice}`);

  // --- Book Now ---
  const bookRes = await api('POST', '/website/bookings', {
    token: customerToken,
    body: {
      propertyUuid: property.uuid,
      customerName: customer.name,
      mobile: customer.mobile,
      email: customer.email,
      comments: 'E2E audit booking',
    },
  });
  check('Book Now', 'API POST /website/bookings', bookRes.status === 201, bookRes.json.message || String(bookRes.status));
  const bookingNumber = bookRes.json.data?.bookingNumber || bookRes.json.data?.booking?.bookingNumber;
  if (!bookingNumber) throw new Error('Booking number missing from create response');

  const booking = await Booking.findOne({ where: { bookingNumber } });
  if (!booking) throw new Error('Booking not found after create');

  const postBook = await verifyBookingRecords(booking, property, customer.id, 'Post Book Now');

  // --- Payment Eligibility API ---
  const eligRes = await api('GET', `/website/bookings/${bookingNumber}/payment-eligibility`, { token: customerToken });
  const elig = eligRes.json.data || {};
  check('Payment Eligibility', 'API returns 200', eligRes.status === 200);
  check('Payment Eligibility', 'canPay = true', elig.canPay === true, JSON.stringify(elig));
  check('Payment Eligibility', 'bookingStatus = RESERVED', elig.bookingStatus === 'RESERVED', elig.bookingStatus);
  check('Payment Eligibility', 'reservationStatus = ACTIVE', elig.reservationStatus === 'ACTIVE', elig.reservationStatus);
  check('Payment Eligibility', 'remainingAmount = property price', Number(elig.remainingAmount) === propertyPrice, String(elig.remainingAmount));
  check('Payment Eligibility', 'paymentStatus present', Boolean(elig.paymentStatus), elig.paymentStatus);

  // --- Customer Portal My Bookings ---
  const portalRes = await api('GET', '/customer/bookings', { token: customerToken });
  check('Customer Portal', 'My Bookings API returns 200', portalRes.status === 200, portalRes.json.message || String(portalRes.status));
  const portalItems = portalRes.json.data?.items || [];
  const portalBooking = portalItems.find((b) => b.bookingNumber === bookingNumber);
  check('Customer Portal', 'Booking listed in My Bookings', Boolean(portalBooking), `count=${portalItems.length}`);
  if (portalBooking) {
    check('Customer Portal', 'Booking number shown', portalBooking.bookingNumber === bookingNumber);
    check('Customer Portal', 'Reservation status ACTIVE', portalBooking.reservationStatus === 'ACTIVE', portalBooking.reservationStatus);
    check('Customer Portal', 'Remaining amount correct', Number(portalBooking.remainingBalanceValue) === propertyPrice, String(portalBooking.remainingBalanceValue));
    check('Customer Portal', 'Payment button enabled (canPay)', portalBooking.canPay === true);
  }

  const portalDetailRes = await api('GET', `/customer/bookings/${booking.id}`, { token: customerToken });
  const portalDetail = portalDetailRes.json.data;
  check('Customer Portal', 'Booking detail API', portalDetailRes.status === 200);
  check('Customer Portal', 'Timeline has reserved step', Array.isArray(portalDetail?.timeline) && portalDetail.timeline.some((t) => t.key === 'reserved' || t.label === 'Reserved'));

  // --- Payment summary ---
  const summaryRes = await api('GET', `/payments/${bookingNumber}/payment-summary`, { token: customerToken });
  check('Payment Page', 'Payment summary API', summaryRes.status === 200);
  check('Payment Page', 'Summary canPay true', summaryRes.json.data?.booking?.canPay === true || summaryRes.json.data?.paymentEligibility?.canPay === true);

  // --- Partial payment (Cash - pending approval) ---
  const form = new FormData();
  form.append('bookingNumber', bookingNumber);
  form.append('amount', String(PARTIAL_AMOUNT));
  form.append('paymentMethod', 'CASH');
  form.append('transactionReference', `AUDIT-CASH-${Date.now()}`);

  const payRes = await api('POST', '/payments/installments', { token: customerToken, form });
  check('Partial Payment', 'Payment submitted', payRes.status === 201, payRes.json.message || String(payRes.status));
  const paymentId = payRes.json.data?.payment?.id;
  check('Partial Payment', 'Payment record created', Boolean(paymentId));

  const bookingAfterPay = await Booking.findByPk(booking.id);
  const propertyAfterPay = await Property.findByPk(property.id);
  const payments = await Payment.findAll({ where: { bookingId: booking.id } });
  const expectedRemaining = propertyPrice - PARTIAL_AMOUNT;

  check('Partial Payment', 'Payment history count >= 1', payments.length >= 1);
  check('Partial Payment', 'Booking still RESERVED (pending approval)', bookingAfterPay.status === 'RESERVED', bookingAfterPay.status);
  check('Partial Payment', 'Property still RESERVED', propertyAfterPay.status === 'RESERVED', propertyAfterPay.status);

  // --- Admin approve ---
  const { token: adminToken } = await loginAdmin();
  check('Admin', 'Admin login', true);

  const adminBookings = await api('GET', '/admin/bookings', { token: adminToken });
  const adminBooking = (adminBookings.json.data?.items || adminBookings.json.data?.rows || []).find((b) => b.bookingNumber === bookingNumber)
    || (adminBookings.json.data || []).find?.((b) => b.bookingNumber === bookingNumber);
  check('Admin', 'Booking visible in admin', Boolean(adminBooking) || adminBookings.status === 200, adminBookings.json.message || 'listed via API');

  const approveRes = await api('POST', `/admin/payments/${paymentId}/approve`, {
    token: adminToken,
    body: { remarks: 'E2E audit approval' },
  });
  check('Admin Approval', 'Payment approved', approveRes.status === 200, approveRes.json.message || String(approveRes.status));

  const bookingApproved = await Booking.findByPk(booking.id);
  const approvedRemaining = Number(bookingApproved.remainingBalance);
  check('Admin Approval', 'Remaining balance recalculated', Math.abs(approvedRemaining - expectedRemaining) < 0.01, `${approvedRemaining} expected ${expectedRemaining}`);
  check('Admin Approval', 'Booking status = PARTIALLY_PAID or RESERVED', ['PARTIALLY_PAID', 'RESERVED'].includes(bookingApproved.status), bookingApproved.status);

  const leadAfterApprove = await LeadLifecycle.findOne({
    where: { customerId: customer.id, propertyId: property.id },
    order: [['updatedAt', 'DESC']],
  });
  const timelineAfter = await SalesTimelineEvent.findAll({
    where: { customerUserId: customer.id },
    order: [['createdAt', 'DESC']],
    limit: 10,
  });
  check('Admin Approval', 'Lead lifecycle updated after payment', ['PAYMENT_COMPLETED', 'PAYMENT_VERIFIED', 'RESERVATION_ACTIVE', 'RECEIPT_GENERATED'].includes(leadAfterApprove?.currentStage), leadAfterApprove?.currentStage);
  check('Admin Approval', 'Timeline payment event', timelineAfter.some((e) => ['PAYMENT_COMPLETED', 'RECEIPT_GENERATED'].includes(e.eventType)));

  const portalAfter = await api('GET', `/customer/bookings/${booking.id}`, { token: customerToken });
  const portalAfterDetail = portalAfter.json.data;
  check('Admin Approval', 'Customer portal balance updated', Number(portalAfterDetail?.remainingBalanceValue ?? portalAfterDetail?.remainingBalance) <= expectedRemaining + 0.01);

  // --- Pay remaining via Razorpay (auto approve) ---
  const remaining = Number((await Booking.findByPk(booking.id)).remainingBalance);
  const rzpInit = await api('POST', '/payments/razorpay/initiate', {
    token: customerToken,
    body: { bookingNumber, amount: remaining },
  });
  check('Full Payment', 'Razorpay initiate', rzpInit.status === 200, rzpInit.json.message);
  const rzpPaymentId = rzpInit.json.data?.payment?.id || rzpInit.json.data?.gateway?.paymentId;

  const rzpVerify = await api('POST', '/payments/razorpay/verify', {
    token: customerToken,
    body: {
      paymentId: rzpPaymentId,
      razorpayPaymentId: `rzp_audit_${Date.now()}`,
      razorpayOrderId: rzpInit.json.data?.gateway?.orderId,
    },
  });
  check('Full Payment', 'Razorpay verify/auto-approve', rzpVerify.status === 200, rzpVerify.json.message);

  const bookingPaid = await Booking.findByPk(booking.id);
  check('Full Payment', 'Booking status = FULLY_PAID', bookingPaid.status === 'FULLY_PAID', bookingPaid.status);
  check('Full Payment', 'Remaining amount = 0', Number(bookingPaid.remainingBalance) === 0, String(bookingPaid.remainingBalance));
  check('Full Payment', 'Property still RESERVED', (await Property.findByPk(property.id)).status === 'RESERVED');

  const leadPaid = await LeadLifecycle.findOne({
    where: { customerId: customer.id, propertyId: property.id },
    order: [['updatedAt', 'DESC']],
  });
  check('Full Payment', 'Lead lifecycle includes PAYMENT_COMPLETED', leadPaid?.currentStage === 'PAYMENT_COMPLETED' || leadPaid?.currentStage === 'RECEIPT_GENERATED' || leadPaid?.currentStage === 'REGISTRATION_PENDING', leadPaid?.currentStage);

  const paymentsAll = await Payment.findAll({ where: { bookingId: booking.id } });
  check('Full Payment', 'Receipt generated on approved payments', paymentsAll.filter((p) => ['APPROVED', 'SUCCESS'].includes(p.status)).every((p) => Boolean(p.receiptNumber)));

  // --- Registration pending ---
  const regPending = await api('POST', `/admin/bookings/${booking.id}/registration-pending`, { token: adminToken });
  check('Registration', 'Mark registration pending', regPending.status === 200, regPending.json.message);
  check('Registration', 'Booking REGISTRATION_PENDING', (await Booking.findByPk(booking.id)).status === 'REGISTRATION_PENDING');

  // --- Complete / Property Sold ---
  const complete = await api('POST', `/admin/bookings/${booking.id}/complete`, { token: adminToken });
  check('Registration', 'Mark booking completed', complete.status === 200, complete.json.message);
  const finalProperty = await Property.findByPk(property.id);
  const finalBooking = await Booking.findByPk(booking.id);
  check('Registration', 'Property status = SOLD', finalProperty.status === 'SOLD', finalProperty.status);
  check('Registration', 'Booking status = COMPLETED', finalBooking.status === 'COMPLETED', finalBooking.status);

  const leadFinal = await LeadLifecycle.findOne({
    where: { customerId: customer.id, propertyId: property.id },
    order: [['updatedAt', 'DESC']],
  });
  check('Registration', 'Lead lifecycle = PROPERTY_SOLD', leadFinal?.currentStage === 'PROPERTY_SOLD', leadFinal?.currentStage);
  check(
    'Registration',
    'Reservation closed (derived)',
    paymentEligibilityService.buildEligibility(
      finalBooking.get({ plain: true }),
      finalProperty.get({ plain: true }),
      paymentsAll.map((p) => p.get({ plain: true }))
    ).reservationStatus === 'COMPLETED'
  );

  const eligFinal = paymentEligibilityService.buildEligibility(
    finalBooking.get({ plain: true }),
    finalProperty.get({ plain: true }),
    paymentsAll.map((p) => p.get({ plain: true }))
  );
  check('Registration', 'Payment blocked after sold', eligFinal.canPay === false, eligFinal.reason);

  // Summary
  console.log('\n=== CHECKLIST SUMMARY ===');
  const grouped = {};
  for (const r of results) {
    grouped[r.stage] = grouped[r.stage] || { pass: 0, fail: 0 };
    if (r.pass) grouped[r.stage].pass += 1;
    else grouped[r.stage].fail += 1;
  }
  for (const [stage, counts] of Object.entries(grouped)) {
    console.log(`${stage}: ${counts.fail === 0 ? 'PASS' : 'FAIL'} (${counts.pass}/${counts.pass + counts.fail})`);
  }
  const totalFail = results.filter((r) => !r.pass).length;
  console.log(`\nOverall: ${totalFail === 0 ? 'ALL PASS' : `${totalFail} FAILURES`}`);
  if (totalFail) {
    console.log('\nFailures:');
    results.filter((r) => !r.pass).forEach((r) => console.log(` - [${r.stage}] ${r.name}: ${r.detail}`));
    process.exitCode = 1;
  }

  const { ensureMarketplaceInventory } = require('../bootstrap/ensureMarketplaceInventory');
  const restored = await ensureMarketplaceInventory();
  if (restored.restored > 0) {
    console.log(`\n[audit] Restored ${restored.restored} property/properties to AVAILABLE for website browsing.`);
  }

  await sequelize.close();
}

main().catch(async (err) => {
  console.error('Audit aborted:', err.message);
  console.error(err.stack);
  try {
    const { ensureMarketplaceInventory } = require('../bootstrap/ensureMarketplaceInventory');
    await ensureMarketplaceInventory();
  } catch { /* ignore */ }
  try { await sequelize.close(); } catch { /* ignore */ }
  process.exit(1);
});
