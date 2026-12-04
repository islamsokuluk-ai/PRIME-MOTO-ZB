/* ============================================================
   PRIME MOTO CRM 2.0 — IndexedDB
   Миграция с v1 сохраняет существующие товары, продажи и настройки.
   ============================================================ */

const DB = (() => {
  const DB_NAME = 'prime_moto_crm';
  const DB_VERSION = 2;
  const STORES = {
    products: 'products', sales: 'sales', settings: 'settings',
    expenses: 'expenses', returns: 'returns', employees: 'employees'
  };
  let _db = null;

  function open() {
    return new Promise((resolve, reject) => {
      if (_db) return resolve(_db);
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORES.products)) {
          const s = db.createObjectStore(STORES.products, { keyPath: 'id' });
          s.createIndex('name', 'name', { unique: false });
          s.createIndex('sku', 'sku', { unique: false });
          s.createIndex('category', 'category', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORES.sales)) {
          const s = db.createObjectStore(STORES.sales, { keyPath: 'id' });
          s.createIndex('date', 'date', { unique: false });
          s.createIndex('productId', 'productId', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORES.settings)) db.createObjectStore(STORES.settings, { keyPath: 'key' });
        if (!db.objectStoreNames.contains(STORES.expenses)) {
          const s = db.createObjectStore(STORES.expenses, { keyPath: 'id' });
          s.createIndex('date', 'date', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORES.returns)) {
          const s = db.createObjectStore(STORES.returns, { keyPath: 'id' });
          s.createIndex('date', 'date', { unique: false });
          s.createIndex('saleId', 'saleId', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORES.employees)) {
          const s = db.createObjectStore(STORES.employees, { keyPath: 'id' });
          s.createIndex('name', 'name', { unique: false });
        }
      };
      req.onsuccess = (e) => {
        _db = e.target.result;
        _db.onversionchange = () => { _db.close(); _db = null; };
        resolve(_db);
      };
      req.onerror = (e) => reject(e.target.error);
      req.onblocked = () => console.warn('[DB] Обновление базы ожидает закрытия другой вкладки.');
    });
  }

  function tx(store, mode = 'readonly') {
    return open().then((db) => db.transaction(store, mode).objectStore(store));
  }
  function reqToPromise(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
  async function add(store, value) { return reqToPromise((await tx(store, 'readwrite')).add(value)); }
  async function put(store, value) { return reqToPromise((await tx(store, 'readwrite')).put(value)); }
  async function get(store, key) { return reqToPromise((await tx(store)).get(key)); }
  async function remove(store, key) { return reqToPromise((await tx(store, 'readwrite')).delete(key)); }
  async function getAll(store) { return reqToPromise((await tx(store)).getAll()); }
  async function clear(store) { return reqToPromise((await tx(store, 'readwrite')).clear()); }
  async function count(store) { return reqToPromise((await tx(store)).count()); }
  async function wipe() { await Promise.all(Object.values(STORES).map((store) => clear(store))); }
  function uid(prefix = 'id') { return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`; }

  return { STORES, open, add, put, get, remove, getAll, clear, count, wipe, uid };
})();
