/* ============================================================
   PRIME MOTO CRM — Настройки, тема, демо-данные
   ============================================================ */

const Settings = (() => {

  const KEY_THEME = 'theme';

  async function getTheme() {
    const rec = await DB.get(DB.STORES.settings, KEY_THEME);
    return rec?.value || 'dark';
  }

  async function setTheme(theme) {
    await DB.put(DB.STORES.settings, { key: KEY_THEME, value: theme });
    applyTheme(theme);
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
  }

  /* ---- Инициализация обработчиков настроек ---- */
  async function init() {
    // Тема
    const theme = await getTheme();
    applyTheme(theme);
    const toggle = document.getElementById('themeToggle');
    if (toggle) {
      toggle.checked = theme === 'dark';
      toggle.addEventListener('change', () =>
        setTheme(toggle.checked ? 'dark' : 'light'));
    }

    // Экспорт / импорт
    const ownerOnly = Team.can('manageTeam');
    const exportBtn = document.getElementById('exportBtn');
    const importBtn = document.getElementById('importBtn');
    if (exportBtn) exportBtn.hidden = !ownerOnly;
    if (importBtn) importBtn.hidden = !ownerOnly;
    exportBtn?.addEventListener('click', () => Team.can('manageTeam') ? Backup.exportJSON() : UI.toast('Резервная копия доступна владельцу', 'warn'));
    const importFile = document.getElementById('importFile');
    importBtn?.addEventListener('click', () => Team.can('manageTeam') ? importFile.click() : UI.toast('Импорт доступен владельцу', 'warn'));
    importFile?.addEventListener('change', (e) => {
      if (Team.can('manageTeam') && e.target.files[0]) Backup.importJSON(e.target.files[0]);
      e.target.value = '';
    });

    // Сброс базы
    document.getElementById('resetBtn')?.addEventListener('click', () => {
      if (!Team.can('manageTeam')) { UI.toast('Сброс доступен только владельцу', 'warn'); return; }
      UI.confirm('Полностью удалить все данные? Это необратимо!', async () => {
        await DB.wipe();
        await Team.init();
        Settings.refreshPermissions();
        UI.toast('База очищена', 'success');
        App.refresh();
      }, 'Удалить всё');
    });

    // Демо-данные
    document.getElementById('seedBtn')?.addEventListener('click', () => {
      if (!Team.can('manageProducts')) { UI.toast('Нет доступа', 'warn'); return; }
      UI.confirm('Загрузить демонстрационные товары и продажи?', async () => {
        await seed();
        UI.toast('Демо-данные загружены', 'success');
        App.refresh();
      }, 'Загрузить');
    });
  }

  function refreshPermissions() {
    const owner = Team.can('manageTeam');
    const manager = Team.can('manageProducts');
    ['exportBtn', 'importBtn', 'resetBtn'].forEach((id) => { const el = document.getElementById(id); if (el) el.hidden = !owner; });
    const seedBtn = document.getElementById('seedBtn'); if (seedBtn) seedBtn.hidden = !manager;
  }

  /* =========================================================
     ДЕМО-ДАННЫЕ
     ========================================================= */

  async function seed() {
    const demoProducts = [
      { name: 'Тормозные колодки Brembo', sku: 'BR-2041', category: 'Тормоза', cost: 1200, price: 2400, qty: 24, minQty: 5, supplier: 'MotoParts', description: 'Передние, спортивные' },
      { name: 'Масляный фильтр HiFlo', sku: 'OF-101', category: 'Фильтры', cost: 250, price: 590, qty: 60, minQty: 10, supplier: 'HiFlo', description: 'HF204' },
      { name: 'Цепь DID 520', sku: 'CH-520', category: 'Трансмиссия', cost: 3200, price: 5900, qty: 8, minQty: 3, supplier: 'DID', description: 'X-Ring, 120 звеньев' },
      { name: 'Свеча NGK Iridium', sku: 'SP-777', category: 'Зажигание', cost: 480, price: 990, qty: 40, minQty: 8, supplier: 'NGK', description: 'CR9EIX' },
      { name: 'Моторное масло Motul 7100', sku: 'OIL-7100', category: 'Масла', cost: 1800, price: 3200, qty: 30, minQty: 6, supplier: 'Motul', description: '10W-40 4L' },
      { name: 'Воздушный фильтр K&N', sku: 'AF-330', category: 'Фильтры', cost: 2100, price: 4200, qty: 4, minQty: 5, supplier: 'K&N', description: 'Многоразовый' },
      { name: 'Тормозной диск Galfer', sku: 'BD-560', category: 'Тормоза', cost: 4500, price: 7900, qty: 6, minQty: 2, supplier: 'Galfer', description: 'Плавающий, 320мм' },
      { name: 'Аккумулятор Yuasa', sku: 'BAT-12', category: 'Электрика', cost: 3800, price: 6500, qty: 10, minQty: 3, supplier: 'Yuasa', description: 'YTX12-BS' },
      { name: 'Рычаг сцепления CNC', sku: 'LV-CL', category: 'Аксессуары', cost: 900, price: 2200, qty: 15, minQty: 4, supplier: 'Rizoma', description: 'Складной, регулируемый' },
      { name: 'Ручки руля Domino', sku: 'GR-DOM', category: 'Аксессуары', cost: 650, price: 1500, qty: 2, minQty: 5, supplier: 'Domino', description: 'Спортивные' }
    ];

    const created = [];
    for (const p of demoProducts) {
      created.push(await Products.save(p));
    }

    // Демо-продажи за последние 14 дней
    const now = Date.now();
    for (let i = 0; i < 40; i++) {
      const prod = created[Math.floor(Math.random() * created.length)];
      const qty = 1 + Math.floor(Math.random() * 3);
      const daysAgo = Math.floor(Math.random() * 14);
      const date = now - daysAgo * 864e5 - Math.floor(Math.random() * 864e5);
      const sale = {
        id: DB.uid('sale'),
        productId: prod.id,
        productName: prod.name,
        sku: prod.sku,
        qty,
        price: prod.price,
        cost: prod.cost,
        revenue: prod.price * qty,
        profit: (prod.price - prod.cost) * qty,
        date
      };
      await DB.add(DB.STORES.sales, sale);
    }
  }

  return { getTheme, setTheme, applyTheme, init, seed, refreshPermissions };
})();
