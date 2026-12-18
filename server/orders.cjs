const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const { load, save } = require('./digital-storage.cjs');

// Хранилище заказов (в dev-db.json)
function getOrders() {
  const db = load();
  return db.orders || [];
}

function saveOrders(orders) {
  const db = load();
  db.orders = orders;
  save(db);
}

// Генерация защищённой ссылки для скачивания
function generateDownloadLink(_orderId, _productId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = Date.now() + 7 * 24 * 60 * 60 * 1000; // 7 дней по умолчанию
  return { token, expiresAt };
}

// POST /api/orders/create — создание заказа
router.post('/create', (req, res) => {
  const { productId, buyerId, price, licenseType } = req.body;
  
  if (!productId || !buyerId || !price || !licenseType) {
    return res.status(400).json({ error: 'missing_fields' });
  }

  const orders = getOrders();
  const order = {
    id: crypto.randomUUID(),
    productId,
    buyerId,
    price,
    licenseType,
    status: 'pending', // pending, paid, delivered
    createdAt: new Date().toISOString(),
    paymentId: null,
    downloadToken: null,
    downloadExpiresAt: null,
    downloadCount: 0,
    maxDownloads: -1, // безлимит по умолчанию
  };

  orders.push(order);
  saveOrders(orders);

  res.json({ orderId: order.id, status: order.status });
});

// POST /api/orders/confirm-payment — подтверждение оплаты (webhook от YooKassa)
router.post('/confirm-payment', (req, res) => {
  const { orderId, paymentId } = req.body;
  
  const orders = getOrders();
  const order = orders.find(o => o.id === orderId);
  
  if (!order) {
    return res.status(404).json({ error: 'order_not_found' });
  }

  // Загружаем товар для получения настроек доставки
  const db = load();
  const product = db.digital?.products?.find(p => p.id === order.productId);
  
  if (!product) {
    return res.status(404).json({ error: 'product_not_found' });
  }

  // Генерируем ссылку для скачивания
  const { token, expiresAt } = generateDownloadLink(order.id, order.productId);
  
  order.status = 'paid';
  order.paymentId = paymentId;
  order.downloadToken = token;
  order.downloadExpiresAt = expiresAt;
  order.maxDownloads = product.deliveryConfig?.maxDownloads || -1;
  
  // Применяем срок жизни ссылки из настроек товара
  const linkLifetime = product.deliveryConfig?.linkLifetime || 'lifetime';
  if (linkLifetime === '24h') {
    order.downloadExpiresAt = Date.now() + 24 * 60 * 60 * 1000;
  } else if (linkLifetime === '7d') {
    order.downloadExpiresAt = Date.now() + 7 * 24 * 60 * 60 * 1000;
  } else if (linkLifetime === '30d') {
    order.downloadExpiresAt = Date.now() + 30 * 24 * 60 * 60 * 1000;
  } else {
    order.downloadExpiresAt = null; // бессрочно
  }

  saveOrders(orders);

  res.json({ success: true, downloadToken: token });
});

// GET /api/orders/download/:token — скачивание товара по токену
router.get('/download/:token', (req, res) => {
  const { token } = req.params;
  
  const orders = getOrders();
  const order = orders.find(o => o.downloadToken === token);
  
  if (!order) {
    return res.status(404).json({ error: 'invalid_token' });
  }

  // Проверяем срок жизни ссылки
  if (order.downloadExpiresAt && Date.now() > order.downloadExpiresAt) {
    return res.status(410).json({ error: 'link_expired' });
  }

  // Проверяем лимит скачиваний
  if (order.maxDownloads !== -1 && order.downloadCount >= order.maxDownloads) {
    return res.status(403).json({ error: 'download_limit_reached' });
  }

  // Загружаем товар
  const db = load();
  const product = db.digital?.products?.find(p => p.id === order.productId);
  
  if (!product || !product.fileUrl) {
    return res.status(404).json({ error: 'product_file_not_found' });
  }

  // Увеличиваем счётчик скачиваний
  order.downloadCount++;
  saveOrders(orders);

  // Отдаём файл (путь хранится в product.fileUrl)
  res.json({ fileUrl: product.fileUrl, fileName: product.fileName });
});

// GET /api/orders/my-purchases — мои покупки (для покупателя)
router.get('/my-purchases', (req, res) => {
  const { userId } = req.query;
  
  if (!userId) {
    return res.status(400).json({ error: 'missing_user_id' });
  }

  const orders = getOrders();
  const myOrders = orders.filter(o => o.buyerId === userId && o.status === 'paid');
  
  // Добавляем информацию о товарах
  const db = load();
  const enriched = myOrders.map(order => {
    const product = db.digital?.products?.find(p => p.id === order.productId);
    return {
      ...order,
      productTitle: product?.title || 'Товар не найден',
      productType: product?.type || 'unknown',
      canDownload: !order.downloadExpiresAt || Date.now() < order.downloadExpiresAt,
    };
  });

  res.json({ orders: enriched });
});

module.exports = router;
