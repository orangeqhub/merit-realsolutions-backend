'use strict';
const express = require('express');
const router = express.Router();

const propertyRoutes = require('./properties');
const propertyCatalogRoutes = require('./propertyCatalog');
const propertyEnquiryRoutes = require('./propertyEnquiries');
const propertyBookingRoutes = require('./propertyBookings');
const bookingRoutes = require('./bookings');
const paymentRoutes = require('./payments');
const notificationRoutes = require('./notifications');
const galleryRoutes = require('./gallery');
const builderRoutes = require('./builders');
const salesCrmRoutes = require('./salesCrm');
const userRoutes = require('./users');
const dashboardRoutes = require('./dashboard');
const financialReportsRoutes = require('./financialReports');
const websiteContentRoutes = require('./websiteContent');

router.use('/properties', propertyRoutes);
router.use('/property-catalog', propertyCatalogRoutes);
router.use('/property-enquiries', propertyEnquiryRoutes);
router.use('/property-bookings', propertyBookingRoutes);
router.use('/bookings', bookingRoutes);
router.use('/payments', paymentRoutes);
router.use('/notifications', notificationRoutes);
router.use('/gallery', galleryRoutes);
router.use('/builders', builderRoutes);
router.use('/sales-crm', salesCrmRoutes);
router.use('/users', userRoutes);
router.use('/dashboard', dashboardRoutes);
router.use('/financial-reports', financialReportsRoutes);
router.use('/website-content', websiteContentRoutes);

module.exports = router;
