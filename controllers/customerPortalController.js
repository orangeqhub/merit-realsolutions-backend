'use strict';



const customerPortalService = require('../services/customerPortalService');



function mapError(error, res, next) {

  const map = {

    CUSTOMER_NOT_FOUND: [404, 'Customer profile not found.'],

    NOTIFICATION_NOT_FOUND: [404, 'Notification not found.'],

    BOOKING_NOT_FOUND: [404, 'Booking not found.'],
    RESERVATION_NOT_FOUND: [404, 'Reservation not found.'],
    LAYOUT_NOT_FOUND: [404, 'Layout not found.'],
    FORBIDDEN: [403, 'You are not allowed to access this resource.'],
    BOOKING_NOT_EDITABLE: [400, 'This booking can no longer be edited.'],

    BOOKING_CANNOT_BE_CANCELLED: [400, 'Only pending bookings can be cancelled.'],

    ENQUIRY_NOT_FOUND: [404, 'Enquiry not found.'],

    ENQUIRY_NOT_EDITABLE: [400, 'This enquiry can no longer be edited.'],

    ENQUIRY_NOT_DELETABLE: [400, 'Only pending enquiries can be deleted.'],

    SITE_VISIT_NOT_FOUND: [404, 'Site visit not found.'],

    SITE_VISIT_NOT_EDITABLE: [400, 'This site visit can no longer be edited.'],

    SITE_VISIT_NOT_DELETABLE: [400, 'Only pending site visits can be deleted.'],
    PAYMENT_NOT_FOUND: [404, 'Payment not found.'],
    WISHLIST_NOT_FOUND: [404, 'Saved property not found.'],
    PROPERTY_NOT_FOUND: [404, 'Property not found.'],

  };

  if (map[error.message]) {

    const [status, message] = map[error.message];

    return res.status(status).json({ success: false, message, errors: [] });

  }

  return next(error);

}



class CustomerPortalController {

  async dashboard(req, res, next) {

    try {

      const data = await customerPortalService.getDashboard(req.user);

      return res.json({ success: true, message: 'Customer dashboard retrieved.', data });

    } catch (error) {

      return mapError(error, res, next);

    }

  }



  async listBookings(req, res, next) {

    try {

      const data = await customerPortalService.listBookings(req.user, req.query);

      return res.json({ success: true, message: 'Bookings retrieved.', data });

    } catch (error) {

      return mapError(error, res, next);

    }

  }



  async getBooking(req, res, next) {

    try {

      const data = await customerPortalService.getBookingDetail(req.user, req.params.bookingId);

      if (!data) {

        return res.status(404).json({ success: false, message: 'Booking not found.', errors: [] });

      }

      return res.json({ success: true, message: 'Booking retrieved.', data });

    } catch (error) {

      return mapError(error, res, next);

    }

  }



  async updateBooking(req, res, next) {

    try {

      const data = await customerPortalService.updateBookingForCustomer(req.user, req.params.bookingId, req.body);

      return res.json({ success: true, message: 'Booking updated successfully.', data });

    } catch (error) {

      return mapError(error, res, next);

    }

  }



  async cancelBooking(req, res, next) {

    try {

      const data = await customerPortalService.cancelBooking(req.user, req.params.bookingId);

      return res.json({ success: true, message: 'Booking cancelled successfully.', data });

    } catch (error) {

      return mapError(error, res, next);

    }

  }



  async listPayments(req, res, next) {

    try {

      const data = await customerPortalService.listPayments(req.user, req.query);

      return res.json({ success: true, message: 'Payments retrieved.', data });

    } catch (error) {

      return mapError(error, res, next);

    }

  }



  async getPayment(req, res, next) {

    try {

      const data = await customerPortalService.getPaymentDetail(req.user, req.params.id);

      if (!data) {

        return res.status(404).json({ success: false, message: 'Payment not found.', errors: [] });

      }

      return res.json({ success: true, message: 'Payment retrieved.', data });

    } catch (error) {

      return mapError(error, res, next);

    }

  }

  async getPaymentReceipt(req, res, next) {
    try {
      const installmentPaymentService = require('../services/installmentPaymentService');
      const receipt = await installmentPaymentService.getPaymentReceipt(req.params.id, req.user);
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
      const map = {
        PAYMENT_NOT_FOUND: [404, 'Payment not found.'],
        FORBIDDEN: [403, 'You are not allowed to download this receipt.'],
        RECEIPT_NOT_AVAILABLE: [400, 'Receipt is available only for approved payments.'],
      };
      if (map[error.message]) {
        const [status, message] = map[error.message];
        return res.status(status).json({ success: false, message, errors: [] });
      }
      return next(error);
    }
  }



  async listWishlist(req, res, next) {

    try {

      const data = await customerPortalService.listWishlist(req.user, req.query);

      return res.json({ success: true, message: 'Wishlist retrieved.', data });

    } catch (error) {

      return mapError(error, res, next);

    }

  }



  async syncWishlist(req, res, next) {

    try {

      const data = await customerPortalService.syncWishlist(req.user, req.body);

      return res.json({ success: true, message: 'Wishlist synced successfully.', data });

    } catch (error) {

      return mapError(error, res, next);

    }

  }



  async addWishlistItem(req, res, next) {

    try {

      const data = await customerPortalService.addWishlistItem(req.user, req.body);

      return res.json({ success: true, message: 'Property saved to wishlist.', data });

    } catch (error) {

      return mapError(error, res, next);

    }

  }



  async getWishlistItem(req, res, next) {

    try {

      const data = await customerPortalService.getWishlistItem(req.user, req.params.id);

      if (!data) {

        return res.status(404).json({ success: false, message: 'Saved property not found.', errors: [] });

      }

      return res.json({ success: true, message: 'Wishlist item retrieved.', data });

    } catch (error) {

      return mapError(error, res, next);

    }

  }



  async updateWishlistItem(req, res, next) {

    try {

      const data = await customerPortalService.updateWishlistItem(req.user, req.params.id, req.body);

      return res.json({ success: true, message: 'Wishlist item updated successfully.', data });

    } catch (error) {

      return mapError(error, res, next);

    }

  }



  async deleteWishlistItem(req, res, next) {

    try {

      const data = await customerPortalService.deleteWishlistItem(req.user, req.params.id);

      return res.json({ success: true, message: 'Property removed from wishlist.', data });

    } catch (error) {

      return mapError(error, res, next);

    }

  }



  async listEnquiries(req, res, next) {

    try {

      const data = await customerPortalService.listEnquiries(req.user, req.query);

      return res.json({ success: true, message: 'Enquiries retrieved.', data });

    } catch (error) {

      return mapError(error, res, next);

    }

  }



  async getEnquiry(req, res, next) {

    try {

      const data = await customerPortalService.getEnquiry(req.user, req.params.id);

      if (!data) {

        return res.status(404).json({ success: false, message: 'Enquiry not found.', errors: [] });

      }

      return res.json({ success: true, message: 'Enquiry retrieved.', data });

    } catch (error) {

      return mapError(error, res, next);

    }

  }



  async updateEnquiry(req, res, next) {

    try {

      const data = await customerPortalService.updateEnquiry(req.user, req.params.id, req.body);

      return res.json({ success: true, message: 'Enquiry updated successfully.', data });

    } catch (error) {

      return mapError(error, res, next);

    }

  }



  async deleteEnquiry(req, res, next) {

    try {

      const data = await customerPortalService.deleteEnquiry(req.user, req.params.id);

      return res.json({ success: true, message: 'Enquiry deleted successfully.', data });

    } catch (error) {

      return mapError(error, res, next);

    }

  }



  async listSiteVisits(req, res, next) {

    try {

      const data = await customerPortalService.listSiteVisits(req.user, req.query);

      return res.json({ success: true, message: 'Site visits retrieved.', data });

    } catch (error) {

      return mapError(error, res, next);

    }

  }



  async getSiteVisit(req, res, next) {

    try {

      const data = await customerPortalService.getSiteVisit(req.user, req.params.id);

      if (!data) {

        return res.status(404).json({ success: false, message: 'Site visit not found.', errors: [] });

      }

      return res.json({ success: true, message: 'Site visit retrieved.', data });

    } catch (error) {

      return mapError(error, res, next);

    }

  }



  async updateSiteVisit(req, res, next) {

    try {

      const data = await customerPortalService.updateSiteVisit(req.user, req.params.id, req.body);

      return res.json({ success: true, message: 'Site visit updated successfully.', data });

    } catch (error) {

      return mapError(error, res, next);

    }

  }



  async deleteSiteVisit(req, res, next) {

    try {

      const data = await customerPortalService.deleteSiteVisit(req.user, req.params.id);

      return res.json({ success: true, message: 'Site visit deleted successfully.', data });

    } catch (error) {

      return mapError(error, res, next);

    }

  }



  async listNotifications(req, res, next) {

    try {

      const data = await customerPortalService.listNotifications(req.user);

      return res.json({ success: true, message: 'Notifications retrieved.', data });

    } catch (error) {

      return mapError(error, res, next);

    }

  }



  async markNotificationRead(req, res, next) {

    try {

      const data = await customerPortalService.markNotificationRead(req.user, req.params.id);

      return res.json({ success: true, message: 'Notification marked as read.', data });

    } catch (error) {

      return mapError(error, res, next);

    }

  }



  async markAllNotificationsRead(req, res, next) {

    try {

      const data = await customerPortalService.markAllNotificationsRead(req.user);

      return res.json({ success: true, message: 'All notifications marked as read.', data });

    } catch (error) {

      return mapError(error, res, next);

    }

  }

  async listPlotReservations(req, res, next) {
    try {
      const customerPlotPortalService = require('../services/customerPlotPortalService');
      const data = await customerPlotPortalService.listReservations(req.user, req.query);
      return res.json({ success: true, message: 'Plot reservations retrieved.', data });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

  async getPlotReservation(req, res, next) {
    try {
      const customerPlotPortalService = require('../services/customerPlotPortalService');
      const data = await customerPlotPortalService.getReservation(req.user, req.params.reservationId);
      return res.json({ success: true, message: 'Plot reservation retrieved.', data });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

  async listPlotBookings(req, res, next) {
    try {
      const customerPlotPortalService = require('../services/customerPlotPortalService');
      const data = await customerPlotPortalService.listPlotBookings(req.user, req.query);
      return res.json({ success: true, message: 'Plot bookings retrieved.', data });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

  async getPlotBooking(req, res, next) {
    try {
      const customerPlotPortalService = require('../services/customerPlotPortalService');
      const data = await customerPlotPortalService.getPlotBooking(req.user, req.params.bookingId);
      return res.json({ success: true, message: 'Plot booking retrieved.', data });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

  async getMyPlotMap(req, res, next) {
    try {
      const customerPlotPortalService = require('../services/customerPlotPortalService');
      const data = await customerPlotPortalService.getMyPlotMap(req.user, req.query);
      return res.json({ success: true, message: 'Customer plot map retrieved.', data });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

  async forgotPassword(req, res, next) {
    try {
      const customerPlotPortalService = require('../services/customerPlotPortalService');
      const data = await customerPlotPortalService.forgotPassword(req.body || {});
      return res.json({ success: true, message: data.message, data });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

}



module.exports = new CustomerPortalController();

