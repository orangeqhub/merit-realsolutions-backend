'use strict';

const profileController = require('../controllers/profileController');
const { updateProfileRules } = require('../validations/profileValidation');

function registerProfileRoutes(router, middlewares = []) {
  middlewares.forEach((middleware) => router.use(middleware));

  router.get('/profile', profileController.getProfile.bind(profileController));
  router.put('/profile', updateProfileRules, profileController.updateProfile.bind(profileController));
  router.post('/profile/photo', profileController.uploadPhoto.bind(profileController));
  router.delete('/profile/photo', profileController.deletePhoto.bind(profileController));
}

module.exports = { registerProfileRoutes };
