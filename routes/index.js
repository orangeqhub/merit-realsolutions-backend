'use strict';
const express = require('express');
const router = express.Router();
const adminRoutes = require('./admin');
const websiteRoutes = require('./website');
const partnerRoutes = require('./partner');
const salesRoutes = require('./sales');
const salesCrmPortalRoutes = require('./salesCrmPortal');
const customerRoutes = require('./customer');
const customersRoutes = require('./customers');
const agentRoutes = require('./agent');
const authRoutes = require('./auth');
const notificationsPortalRoutes = require('./notificationsPortal');
const v1Routes = require('./v1');

router.use('/v1', v1Routes);
router.use('/admin', adminRoutes);
router.use('/website', websiteRoutes);
router.use('/sales', salesRoutes);
router.use('/partner', partnerRoutes);
router.use('/sales/crm', salesCrmPortalRoutes);
router.use('/customers', customersRoutes);
router.use('/auth', authRoutes);
router.use('/notifications', notificationsPortalRoutes);
router.use('/partner/crm', (req, res) => {
  res.redirect(308, `/api/sales/crm${req.url === '/' ? '' : req.url}`);
});
router.use('/customer', customerRoutes);
router.use('/agent', agentRoutes);

module.exports = router;
