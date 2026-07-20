'use strict';
const express = require('express');

const router = express.Router();

router.use((req, res) => {
  res.status(410).json({
    success: false,
    message: 'Partner self-registration has been removed. Contact Merit Real Solutions admin to create your account.',
    errors: [],
  });
});

module.exports = router;
