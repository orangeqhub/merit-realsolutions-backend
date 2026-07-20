'use strict';
const express = require('express');
const router = express.Router();

// Public website routes — modules will be added as the ERP grows
router.get('/health', (req, res) => {
  res.status(200).json({
    success: true,
    message: 'Merit Real Solutions website API is running.',
    data: {
      service: 'website',
      status: 'ok'
    }
  });
});

module.exports = router;
