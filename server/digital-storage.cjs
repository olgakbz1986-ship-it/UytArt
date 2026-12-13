// Модуль безопасного хранилища цифровых продуктов (ТЗ Раздел 4)
// Приватные файлы: server/uploads/digital (вне public/dist, недоступны по прямой ссылке)
// Публичные превью: public/previews
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const cfg = require('./config.cjs');
const SECRET = cfg.JWT_SECRET;
if (!SECRET) {
  console.error('[FATAL] JWT_SECRET не настроен — presigned-ссылки небезопасны');
  process.exit(1);
}

const DIGITAL_UPLOADS_DIR = process.env.DIGITAL_UPLOADS_DIR || path.join(__dirname, 'uploads', 'digital');
const PUBLIC_PREVIEWS_DIR = process.env.PUBLIC_PREVIEWS_DIR || path.join(__dirname, '..', 'public', 'previews');

if (!fs.existsSync(DIGITAL_UPLOADS_DIR)) fs.mkdirSync(DIGITAL_UPLOADS_DIR, { recursive: true });
if (!fs.existsSync(PUBLIC_PREVIEWS_DIR)) fs.mkdirSync(PUBLIC_PREVIEWS_DIR, { recursive: true });

function generateUniqueFilename(originalName) {
  const ext = path.extname(originalName);
  const uniqueId = crypto.randomBytes(16).toString('hex');
  return `${Date.now()}-${uniqueId}${ext}`;
}

module.exports = {
  digitalUploadsDir: DIGITAL_UPLOADS_DIR,
  publicPreviewsDir: PUBLIC_PREVIEWS_DIR,
  uploadDigitalFile: (fileBuffer, originalName) => {
    const filename = generateUniqueFilename(originalName);
    const filepath = path.join(DIGITAL_UPLOADS_DIR, filename);
    fs.writeFileSync(filepath, fileBuffer);
    return `/uploads/digital/${filename}`;
  },
  uploadPreview: (fileBuffer, originalName) => {
    const filename = generateUniqueFilename(originalName);
    const filepath = path.join(PUBLIC_PREVIEWS_DIR, filename);
    fs.writeFileSync(filepath, fileBuffer);
    return `/previews/${filename}`;
  },
  hasDigitalFile: (fileUrl, allowedExtensions) => {
    try {
      const pathname = new URL(fileUrl, 'http://localhost').pathname;
      const prefix = '/uploads/digital/';
      if (!pathname.startsWith(prefix)) return false;
      const filename = pathname.slice(prefix.length);
      if (!filename || filename !== path.basename(filename)) return false;
      if (allowedExtensions && !allowedExtensions.includes(path.extname(filename).slice(1).toLowerCase())) return false;
      return fs.existsSync(path.join(DIGITAL_UPLOADS_DIR, filename));
    } catch {
      return false;
    }
  },
  hasPublicPreview: (previewUrl) => {
    try {
      const pathname = new URL(previewUrl, 'http://localhost').pathname;
      const prefix = '/previews/';
      if (!pathname.startsWith(prefix)) return false;
      const filename = pathname.slice(prefix.length);
      if (!filename || filename !== path.basename(filename)) return false;
      return fs.existsSync(path.join(PUBLIC_PREVIEWS_DIR, filename));
    } catch {
      return false;
    }
  },
  generatePresignedUrl: (filepath) => {
    const expiresAt = Date.now() + 15 * 60 * 1000; // 15 минут
    const token = crypto.createHmac('sha256', SECRET).update(filepath + '|' + expiresAt).digest('hex');
    return `${filepath}?token=${token}&expires=${expiresAt}`;
  },
  validatePresignedUrl: (url) => {
    try {
      const urlObj = new URL(url, 'http://localhost');
      const expires = parseInt(urlObj.searchParams.get('expires'));
      if (!Number.isFinite(expires) || Date.now() > expires) return false;
      const expected = crypto.createHmac('sha256', SECRET).update(urlObj.pathname + '|' + expires).digest('hex');
      const got = String(urlObj.searchParams.get('token') || '');
      return got.length === expected.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(expected));
    } catch (_e) { return false; }
  }
};
