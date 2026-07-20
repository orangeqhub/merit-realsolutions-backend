'use strict';

module.exports = (req, res, next) => {
  req.skipPasswordSetupCheck = true;
  next();
};
