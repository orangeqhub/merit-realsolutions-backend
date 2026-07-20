'use strict';

const installmentPaymentService = require('../services/installmentPaymentService');
const bookingService = require('../services/bookingService');
const paymentEligibilityService = require('../services/paymentEligibilityService');
const { proofPublicPath } = require('../utils/paymentUpload');

function mapError(error, res, next) {
  const map = {
    BOOKING_NOT_FOUND: [404, 'Booking not found.'],
    PAYMENT_NOT_FOUND: [404, 'Payment not found.'],
    FORBIDDEN: [403, 'You are not allowed to perform this action.'],
    BOOKING_NOT_PAYABLE: [400, 'Booking is not accepting payments.'],
    INVALID_AMOUNT: [400, 'Enter a valid payment amount.'],
    AMOUNT_EXCEEDS_BALANCE: [400, 'Amount exceeds remaining balance.'],
    INVALID_PAYMENT_METHOD: [400, 'Invalid payment method.'],
    TRANSACTION_REFERENCE_REQUIRED: [400, 'Transaction reference is required.'],
    PROOF_REQUIRED: [400, 'Proof of payment is required for bank transfer and cheque.'],
    PAYMENT_NOT_PENDING: [400, 'Payment is not pending approval.'],
    BOOKING_NOT_EXTENDABLE: [400, 'Booking reservation cannot be extended.'],
    BOOKING_NOT_FULLY_PAID: [400, 'Booking must be fully paid first.'],
    INVALID_STATUS_TRANSITION: [400, 'Invalid booking status transition.'],
    INVALID_FILE_TYPE: [400, 'Invalid proof file type. Upload JPG, PNG, WEBP, or PDF.'],
    RECEIPT_NOT_AVAILABLE: [400, 'Receipt is available only for approved payments.'],
  };
  if (map[error.message]) {
    const [status, defaultMessage] = map[error.message];
    const message = error.details?.reason || defaultMessage;
    return res.status(status).json({ success: false, message, errors: [], data: error.details || null });
  }
  return next(error);
}

class InstallmentPaymentController {
  async getPaymentEligibility(req, res, next) {
    try {
      const data = await paymentEligibilityService.evaluateByBookingKey(
        req.params.bookingId,
        req.user || null
      );
      return res.json({
        success: true,
        message: 'Payment eligibility retrieved.',
        data: {
          canPay: data.canPay,
          reason: data.reason,
          remainingAmount: data.remainingAmount,
          bookingStatus: data.bookingStatus,
          reservationStatus: data.reservationStatus,
          paymentStatus: data.paymentStatus,
        },
      });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

  async getPaymentSummary(req, res, next) {
    try {
      const summary = await installmentPaymentService.getPaymentSummary(
        req.params.bookingId,
        req.user || null
      );
      return res.json({ success: true, message: 'Payment summary retrieved.', data: summary });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

  async createInstallment(req, res, next) {
    try {
      const payload = { ...req.body };
      if (req.file) {
        payload.proofOfPaymentUrl = proofPublicPath(req.file.filename);
      }
      const result = await installmentPaymentService.createInstallmentPayment(payload, req.user || null);
      return res.status(201).json({
        success: true,
        message: result.requiresApproval
          ? 'Payment submitted for admin approval.'
          : 'Payment recorded successfully.',
        data: result,
      });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

  async initiateRazorpay(req, res, next) {
    try {
      const result = await installmentPaymentService.initiateRazorpay(req.body, req.user || null);
      return res.json({ success: true, message: 'Razorpay order created.', data: result });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

  async verifyRazorpay(req, res, next) {
    try {
      const result = await installmentPaymentService.verifyRazorpay(req.body, req.user || null);
      return res.json({ success: true, message: 'Payment verified successfully.', data: result });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

  async listPending(req, res, next) {
    try {
      const result = await installmentPaymentService.listPendingApprovals(req.query);
      return res.json({ success: true, message: 'Pending payments retrieved.', data: result });
    } catch (error) {
      return next(error);
    }
  }

  async listAll(req, res, next) {
    try {
      const result = await installmentPaymentService.listAllPayments(req.query);
      return res.json({ success: true, message: 'Payments retrieved.', data: result });
    } catch (error) {
      return next(error);
    }
  }

  async listReceipts(req, res, next) {
    try {
      const result = await installmentPaymentService.listReceipts(req.query);
      return res.json({ success: true, message: 'Receipts retrieved.', data: result });
    } catch (error) {
      return next(error);
    }
  }

  async getPayment(req, res, next) {
    try {
      const payment = await installmentPaymentService.getPaymentDetail(req.params.id);
      if (!payment) {
        return res.status(404).json({ success: false, message: 'Payment not found.', errors: [] });
      }
      return res.json({ success: true, message: 'Payment retrieved.', data: payment });
    } catch (error) {
      return next(error);
    }
  }

  async approve(req, res, next) {
    try {
      await installmentPaymentService.approvePayment(
        req.params.id,
        req.user,
        req.body.remarks || null
      );
      const payment = await installmentPaymentService.getPaymentDetail(req.params.id);
      return res.json({
        success: true,
        message: 'Payment approved successfully.',
        data: payment,
      });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

  async reject(req, res, next) {
    try {
      await installmentPaymentService.rejectPayment(
        req.params.id,
        req.user,
        req.body.remarks || null
      );
      const payment = await installmentPaymentService.getPaymentDetail(req.params.id);
      return res.json({
        success: true,
        message: 'Payment rejected.',
        data: payment,
      });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

  async extendReservation(req, res, next) {
    try {
      const booking = await installmentPaymentService.extendReservation(
        req.params.id,
        req.body.days,
        req.user
      );
      const formatted = await bookingService.getWebsiteBooking(booking.bookingNumber);
      return res.json({ success: true, message: 'Reservation extended.', data: formatted });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

  async cancelBooking(req, res, next) {
    try {
      const booking = await installmentPaymentService.cancelBooking(
        req.params.id,
        req.user,
        req.body.reason || null
      );
      const formatted = await bookingService.getWebsiteBooking(booking.bookingNumber);
      return res.json({ success: true, message: 'Booking cancelled.', data: formatted });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

  async markRegistrationPending(req, res, next) {
    try {
      const booking = await installmentPaymentService.markRegistrationPending(Number(req.params.id));
      const formatted = await bookingService.getWebsiteBooking(booking.bookingNumber);
      return res.json({ success: true, message: 'Registration workflow enabled.', data: formatted });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

  async markCompleted(req, res, next) {
    try {
      const booking = await installmentPaymentService.markCompleted(Number(req.params.id));
      const formatted = await bookingService.getWebsiteBooking(booking.bookingNumber);
      return res.json({ success: true, message: 'Booking marked completed.', data: formatted });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

  async downloadReceipt(req, res, next) {
    try {
      const receipt = await installmentPaymentService.getPaymentReceipt(
        req.params.id,
        req.user?.role === 'CUSTOMER' ? req.user : null
      );
      const wantsHtml = req.query.format === 'html'
        || String(req.headers.accept || '').includes('text/html');

      if (wantsHtml && receipt.html) {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Content-Disposition', `inline; filename="${receipt.filename}"`);
        return res.send(receipt.html);
      }

      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${receipt.filename.replace('.html', '.txt')}"`);
      return res.send(receipt.text);
    } catch (error) {
      return mapError(error, res, next);
    }
  }
}

module.exports = new InstallmentPaymentController();
