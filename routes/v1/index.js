'use strict';

const express = require('express');

const router = express.Router();
const adminV1Routes = require('./admin');
const websiteV1Routes = require('./website');
const paymentRoutes = require('./website/payments');
const installmentPaymentRoutes = require('./website/installmentPayments');
const salesRoutes = require('../sales');
const customerRoutes = require('../customer');
const salesCrmPortalRoutes = require('../salesCrmPortal');
const customersRoutes = require('../customers');
const agentRoutes = require('../agent');
const authRoutes = require('../auth');
const notificationsPortalRoutes = require('../notificationsPortal');

router.use('/admin', adminV1Routes);
router.use('/website', websiteV1Routes);
router.use('/payments', paymentRoutes);
router.use('/payments', installmentPaymentRoutes);
router.use('/sales/crm', salesCrmPortalRoutes);
router.use('/sales', salesRoutes);
router.use('/customer', customerRoutes);
router.use('/customers', customersRoutes);
router.use('/agent', agentRoutes);
router.use('/auth', authRoutes);
router.use('/notifications', notificationsPortalRoutes);

module.exports = router;
