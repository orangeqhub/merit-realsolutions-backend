'use strict';
const express = require('express');
const router = express.Router();
const propertyRoutes = require('./properties');
const propertyCatalogRoutes = require('./propertyCatalog');
const bookingRoutes = require('./bookings');
const paymentRoutes = require('./payments');
const installmentPaymentRoutes = require('./installmentPayments');
const partnerRoutes = require('./partners');
const galleryRoutes = require('./gallery');
const builderRoutes = require('./builders');
const siteVisitRoutes = require('./siteVisits');
const ventureRoutes = require('./ventures');
const contentRoutes = require('./content');

router.use('/properties', propertyRoutes);
router.use('/ventures', ventureRoutes);
router.use('/property-catalog', propertyCatalogRoutes);
router.use('/customers', require('./customers'));
router.use('/bookings', bookingRoutes);
router.use('/payments', paymentRoutes);
router.use('/payments', installmentPaymentRoutes);
router.use('/gallery', galleryRoutes);
router.use('/builders', builderRoutes);
router.use('/site-visits', siteVisitRoutes);
router.use('/', contentRoutes);
router.use('/', partnerRoutes);

module.exports = router;
