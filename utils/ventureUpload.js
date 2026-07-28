'use strict';

const path = require('path');
const fs = require('fs');
const multer = require('multer');

const ALLOWED = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/svg+xml',
  'application/pdf',
  'video/mp4',
  'video/webm',
  'video/quicktime',
]);

/** High-res banners, gallery images, layout PDFs, and short videos. */
const MAX_FILE_SIZE_BYTES = 100 * 1024 * 1024; // 100MB
const MAX_FILE_SIZE_LABEL = '100MB';

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    const uploadPath = path.resolve(__dirname, '../uploads/ventures');
    if (!fs.existsSync(uploadPath)) {
      fs.mkdirSync(uploadPath, { recursive: true });
    }
    cb(null, uploadPath);
  },
  filename: (_req, file, cb) => {
    const uniqueSuffix = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
    cb(null, `${uniqueSuffix}${path.extname(file.originalname)}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: MAX_FILE_SIZE_BYTES },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED.has(file.mimetype)) {
      cb(null, true);
      return;
    }
    cb(new Error('Unsupported file type for venture media. Use JPG, PNG, WEBP, GIF, PDF, MP4, or WEBM.'));
  },
});

function formatUploadError(error) {
  if (!error) return 'Upload failed.';
  if (error.code === 'LIMIT_FILE_SIZE' || error.message === 'File too large') {
    return `File too large. Maximum allowed size is ${MAX_FILE_SIZE_LABEL} per file.`;
  }
  return error.message || 'Upload failed.';
}

module.exports = {
  MAX_FILE_SIZE_BYTES,
  MAX_FILE_SIZE_LABEL,
  formatUploadError,
  ventureMediaUpload: upload.single('file'),
  toPublicPath(filename) {
    return `/uploads/ventures/${filename}`;
  },
};
