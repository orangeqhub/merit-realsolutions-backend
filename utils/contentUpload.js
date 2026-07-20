'use strict';
const path = require('path');
const fs = require('fs');
const multer = require('multer');

const IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/svg+xml',
]);

function ensureDir(relativePath) {
  const uploadPath = path.resolve(__dirname, '..', relativePath);
  if (!fs.existsSync(uploadPath)) {
    fs.mkdirSync(uploadPath, { recursive: true });
  }
  return uploadPath;
}

function createContentUpload(subfolder) {
  const storage = multer.diskStorage({
    destination: (req, file, cb) => {
      cb(null, ensureDir(`uploads/content/${subfolder}`));
    },
    filename: (req, file, cb) => {
      const uniqueSuffix = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
      cb(null, `${uniqueSuffix}${path.extname(file.originalname)}`);
    },
  });

  const fileFilter = (req, file, cb) => {
    if (IMAGE_MIME_TYPES.has(file.mimetype)) {
      cb(null, true);
      return;
    }
    cb(new Error('Invalid image type. Allowed: JPEG, JPG, PNG, WEBP, SVG.'));
  };

  return multer({
    storage,
    limits: { fileSize: 5 * 1024 * 1024 },
    fileFilter,
  });
}

const aboutUpload = createContentUpload('about').fields([{ name: 'companyImage', maxCount: 1 }]);
const testimonialUpload = createContentUpload('testimonials').fields([{ name: 'customerImage', maxCount: 1 }]);

module.exports = {
  aboutUpload,
  testimonialUpload,
  ensureDir,
};
