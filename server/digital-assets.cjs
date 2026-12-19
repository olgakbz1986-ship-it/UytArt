const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const BASE_DIR = path.join(__dirname, 'uploads', 'digital');

// Гарантируем существование базовой директории
if (!fs.existsSync(BASE_DIR)) {
  fs.mkdirSync(BASE_DIR, { recursive: true });
}

const ASSET_TYPES = ['product', 'preview', 'thumb', 'gallery', 'video', 'container', 'meta'];

/**
 * Создаёт структуру папок для конкретного продукта
 * @param {string} productId - ID продукта
 * @returns {string} Базовый путь к папке продукта
 */
function ensureDirs(productId) {
  const dirs = ASSET_TYPES.map(type => path.join(BASE_DIR, productId, type));
  dirs.forEach(dir => {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  });
  return path.join(BASE_DIR, productId);
}

/**
 * Генерирует безопасное имя файла
 */
function generateSafeFilename(originalName) {
  const ext = path.extname(originalName).toLowerCase();
  const safeName = path.basename(originalName, ext).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 50);
  const uniqueId = crypto.randomBytes(8).toString('hex');
  return `${safeName}-${uniqueId}${ext}`;
}

/**
 * Обрабатывает и сохраняет артефакт цифрового продукта
 * @param {Buffer} fileBuffer - Буфер файла
 * @param {string} originalName - Оригинальное имя файла
 * @param {string} productId - ID продукта
 * @param {string} assetType - Тип артефакта ('product', 'preview', 'thumb', 'gallery', 'video', 'container')
 * @returns {Object} { filepath, meta }
 */
function processAsset(fileBuffer, originalName, productId, assetType = 'product') {
  if (!ASSET_TYPES.includes(assetType)) {
    throw new Error(`Недопустимый тип артефакта: ${assetType}. Разрешены: ${ASSET_TYPES.join(', ')}`);
  }

  const baseProductDir = ensureDirs(productId);
  const targetDir = path.join(baseProductDir, assetType);
  const filename = generateSafeFilename(originalName);
  const filepath = path.join(targetDir, filename);

  // 1. Сохраняем файл
  fs.writeFileSync(filepath, fileBuffer);

  // 2. Вычисляем метаданные
  const sha256 = crypto.createHash('sha256').update(fileBuffer).digest('hex');
  const size = fileBuffer.length;
  const ext = path.extname(filename).slice(1).toLowerCase();

  // Определение статуса обработки в зависимости от расширения файла
  let status = "ready";
  if (["blend", "fbx", "max", "ma", "mb", "skp"].includes(ext)) {
    status = "needsConversion";
  } else if (["mp3", "wav", "ogg", "flac", "m4a"].includes(ext) && assetType === "product") {
    status = "needsWaveform";
  } else if (["psd", "ai", "indd", "cdr"].includes(ext)) {
    status = "needsRasterization";
  }

  const meta = {
    originalName,
    filename,
    ext,
    size,
    sha256,
    assetType,
    productId,
    createdAt: new Date().toISOString(),
    status,
  };

  // 3. Сохраняем meta.json в папку meta
  const metaPath = path.join(baseProductDir, 'meta', `${filename}.json`);
  fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2));

  // Возвращаем относительный путь для API и полные метаданные
  return {
    filepath: `/uploads/digital/${productId}/${assetType}/${filename}`,
    meta
  };
}

/**
 * Получает метаданные файла по имени
 */
function getAssetMeta(productId, filename) {
  const metaPath = path.join(BASE_DIR, productId, 'meta', `${filename}.json`);
  if (fs.existsSync(metaPath)) {
    return JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  }
  return null;
}

module.exports = {
  BASE_DIR,
  ensureDirs,
  processAsset,
  getAssetMeta,
};
