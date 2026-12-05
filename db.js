/* ============================================================
   PRIME MOTO CRM — Модуль базы данных (IndexedDB)
   Полностью офлайн-хранилище: товары, продажи, настройки.
   ============================================================ */

const DB = (() => {
  const DB_NAME = 'prime_moto_crm';
  const DB_VERSION = 1;

  const STORES = {
    products: 'products',
    sales: 'sales',
    settings: 'settings'
  };

  let _db = null;

  /* ---- Открытие / создание базы ---- */
  function open() {
    return new Promise((resolve, reject) => {
      if (_db) return resolve(_db);

      const req = indexedDB.open(DB_NAME, DB_VERSION);

      req.onupgradeneeded = (e) => {
        const db = e.target.result;

        // Товары
        if (!db.objectStoreNames.contains(STORES.products)) {
          const s = db.createObjectStore(STORES.products, { keyPath: 'id' });
          s.createIndex('name', 'name', { unique: false });
          s.createIndex('sku', 'sku', { unique: false });
          s.createIndex('category', 'category', { unique: false });
        }

        // Продажи
        if (!db.objectStoreNames.contains(STORES.sales)) {
          const s = db.createObjectStore(STORES.sales, { keyPath: 'id' });
          s.createIndex('date', 'date', { unique: false });
          s.createIndex('productId', 'productId', { unique: false });
        }

        // Настройки (key-value)
        if (!db.objectStoreNames.contains(STORES.settings)) {
          db.createObjectStore(STORES.settings, { keyPath: 'key' });
        }
      };

      req.onsuccess = (e) => { _db = e.target.result; resolve(_db); };
      req.onerror = (e) => reject(e.target.error);
    });
  }

  /* ---- Универсальная транзакция ---- */
  function tx(store, mode = 'readonly') {
    return open().then((db) => db.transaction(store, mode).objectStore(store));
  }

  function _reqToPromise(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  /* ---- CRUD ---- */
  async function add(store, value) {
    const os = await tx(store, 'readwrite');
    return _reqToPromise(os.add(value));
  }

  async function put(store, value) {
    const os = await tx(store, 'readwrite');
    return _reqToPromise(os.put(value));
  }

  async function get(store, key) {
    const os = await tx(store);
    return _reqToPromise(os.get(key));
  }

  async function remove(store, key) {
    const os = await tx(store, 'readwrite');
    return _reqToPromise(os.delete(key));
  }

  async function getAll(store) {
    const os = await tx(store);
    return _reqToPromise(os.getAll());
  }

  async function clear(store) {
    const os = await tx(store, 'readwrite');
    return _reqToPromise(os.clear());
  }

  async function count(store) {
    const os = await tx(store);
    return _reqToPromise(os.count());
  }

  /* ---- Полный сброс базы ---- */
  async function wipe() {
    await Promise.all([
      clear(STORES.products),
      clear(STORES.sales),
      clear(STORES.settings)
    ]);
  }

  /* ---- Генерация ID ---- */
  function uid(prefix = 'id') {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  }

  return {
    STORES, open, add, put, get, remove,
    getAll, clear, count, wipe, uid
  };
})();
