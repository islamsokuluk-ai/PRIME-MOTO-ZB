/* ============================================================
   PRIME MOTO CRM — Ядро приложения
   Навигация, инициализация, регистрация Service Worker.
   ============================================================ */

const App = (() => {

  let currentView = 'dashboard';
  let deferredPrompt = null;

  const subtitles = {
    dashboard: 'Панель управления',
    products: 'Каталог товаров',
    history: 'История продаж',
    stats: 'Аналитика',
    settings: 'Ещё',
    finance: 'Финансы',
    ai: 'ИИ-помощник'
  };

  /* ---- Навигация между экранами ---- */
  function navigate(view) {
    if (!view) return;
    currentView = view;

    document.querySelectorAll('.view').forEach((v) =>
      v.classList.toggle('active', v.dataset.view === view));

    const tabView = ['finance', 'stats', 'ai'].includes(view) ? 'settings' : view;
    document.querySelectorAll('.tab[data-view]').forEach((t) =>
      t.classList.toggle('active', t.dataset.view === tabView));

    const sub = document.getElementById('topbarSubtitle');
    if (sub) sub.textContent = subtitles[view] || '';

    // Прокрутка вверх
    document.querySelector('.views').scrollTo({ top: 0, behavior: 'smooth' });

    render(view);
  }

  /* ---- Рендер активного экрана ---- */
  async function render(view = currentView) {
    switch (view) {
      case 'dashboard': await Stats.renderDashboard(); break;
      case 'products':
        await Products.render(
          document.getElementById('productSearch').value,
          document.getElementById('categoryFilter').value || 'Все'
        );
        break;
      case 'history':
        await Sales.renderHistory(
          document.getElementById('historySearch').value,
          document.getElementById('historyFilter').value
        );
        break;
      case 'finance': await Finance.render(); break;
      case 'ai': AI.render(); break;
      case 'stats': {
        const active = document.querySelector('#statsRange .seg.active');
        await Stats.renderStats(active?.dataset.range || 'today');
        break;
      }
    }
    checkLowStock();
  }

  /* ---- Обновить текущий + фоновые данные ---- */
  async function refresh() {
    await render(currentView);
  }

  /* ---- Уведомление о низком остатке ---- */
  let lowNotified = false;
  async function checkLowStock() {
    const low = Stats.lowStock(Products.cache());
    if (low.length && !lowNotified && currentView === 'dashboard') {
      lowNotified = true;
      UI.toast(`⚠️ ${low.length} товаров с низким остатком`, 'warn', 3500);
    }
  }

  /* ---- Привязка событий интерфейса ---- */
  function bindEvents() {
    // Табы
    document.querySelectorAll('.tab[data-view]').forEach((tab) =>
      tab.addEventListener('click', () => navigate(tab.dataset.view)));

    // Кнопка «Продать» (FAB в таббаре)
    document.getElementById('sellTab')?.addEventListener('click', () => Sales.openSell());
    document.getElementById('quickSellBtn')?.addEventListener('click', () => Sales.openSell());

    document.getElementById('aiBtn')?.addEventListener('click', () => navigate('ai'));

    // Добавить товар
    document.getElementById('addProductBtn')?.addEventListener('click', () => Products.openForm());

    // Ссылки-переходы
    document.querySelectorAll('[data-goto]').forEach((b) =>
      b.addEventListener('click', () => navigate(b.dataset.goto)));

    // Сегменты статистики
    document.querySelectorAll('#statsRange .seg').forEach((seg) =>
      seg.addEventListener('click', () => {
        document.querySelectorAll('#statsRange .seg').forEach((s) => s.classList.remove('active'));
        seg.classList.add('active');
        Stats.renderStats(seg.dataset.range);
      }));
  }

  /* ---- PWA: установка ---- */
  function bindInstall() {
    const banner = document.getElementById('installBanner');

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredPrompt = e;
      banner.classList.remove('hidden');
    });

    document.getElementById('installAccept')?.addEventListener('click', async () => {
      banner.classList.add('hidden');
      if (deferredPrompt) {
        deferredPrompt.prompt();
        await deferredPrompt.userChoice;
        deferredPrompt = null;
      }
    });

    document.getElementById('installDismiss')?.addEventListener('click', () =>
      banner.classList.add('hidden'));

    window.addEventListener('appinstalled', () => {
      banner.classList.add('hidden');
      UI.toast('Приложение установлено', 'success');
    });
  }

  /* ---- Регистрация Service Worker ---- */
  function registerSW() {
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('./service-worker.js')
          .then(() => console.log('[PWA] Service Worker зарегистрирован'))
          .catch((err) => console.warn('[PWA] Ошибка SW:', err));
      });
    }
  }

  /* ---- Онлайн/офлайн индикатор ---- */
  function bindConnectivity() {
    const badge = document.getElementById('offlineBadge');
    const update = () => {
      if (!badge) return;
      const online = navigator.onLine;
      badge.textContent = online ? 'онлайн' : 'офлайн-режим';
      badge.classList.toggle('online', online);
    };
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    update();
  }

  /* ---- Скрыть Splash ---- */
  function hideSplash() {
    const splash = document.getElementById('splash');
    const app = document.getElementById('app');
    setTimeout(() => {
      splash.classList.add('hide');
      app.classList.remove('hidden');
      setTimeout(() => splash.remove(), 500);
    }, 1400);
  }

  /* ---- Инициализация ---- */
  async function init() {
  registerSW();
  bindEvents();
  bindInstall();
  bindConnectivity();

  try {
    await DB.open();
    await Settings.init();
    Search.init();
    Finance.init();
    AI.init();
    Cloud.init();
    await render('dashboard');
  } catch (err) {
    console.error('[App] Ошибка инициализации:', err);
    if (window.UI?.toast) UI.toast('Ошибка запуска, проверьте данные', 'error');
  } finally {
    hideSplash();
  }

  setTimeout(() => Backup.remind(), 4000);
  Cloud.start();
}
    bindEvents();
    bindInstall();
    bindConnectivity();

    // Если база пуста — предложить демо
    const cnt = await DB.count(DB.STORES.products);
    if (cnt === 0) {
      // тихо не сидим — пользователь может загрузить демо в настройках
    }

    await render('dashboard');
    hideSplash();
    setTimeout(() => Backup.remind(), 4000);
    Cloud.start();
  }

  document.addEventListener('DOMContentLoaded', init);

  return { navigate, render, refresh };
})();
