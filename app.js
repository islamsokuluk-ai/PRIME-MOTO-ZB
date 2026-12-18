/* ============================================================
   PRIME MOTO CRM — Ядро приложения
   ============================================================ */
const App = (() => {
  let currentView = 'dashboard';
  let deferredPrompt = null;
  let renderToken = 0;
  let reloadAfterUpdate = false;

  const subtitles = {
    dashboard:'Панель управления', products:'Каталог товаров', history:'История продаж',
    stats:'Аналитика', settings:'Ещё', finance:'Финансы', suppliers:'Закупки',
    customers:'Клиенты', inventory:'Склад', assistant:'Помощник'
  };

  function navigate(view) {
    if (!view) return;
    currentView = view;
    document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.dataset.view === view));
    const tabView = ['finance','stats','suppliers','customers','inventory','assistant'].includes(view) ? 'settings' : view;
    document.querySelectorAll('.tab[data-view]').forEach((t) => t.classList.toggle('active', t.dataset.view === tabView));
    const sub = document.getElementById('topbarSubtitle');
    if (sub) sub.textContent = subtitles[view] || '';
    const views = document.querySelector('.views');
    if (views?.scrollTo) views.scrollTo({ top: 0, behavior: 'auto' });
    else if (views) views.scrollTop = 0;
    render(view);
  }

  async function render(view = currentView) {
    const token = ++renderToken;
    try {
      switch (view) {
        case 'dashboard': await Stats.renderDashboard(); break;
        case 'products': await Products.render(document.getElementById('productSearch')?.value || '', document.getElementById('categoryFilter')?.value || 'Все'); break;
        case 'history': await Sales.renderHistory(document.getElementById('historySearch')?.value || '', document.getElementById('historyFilter')?.value || 'all'); break;
        case 'finance': await Finance.render(); break;
        case 'stats': { const active = document.querySelector('#statsRange .seg.active'); await Stats.renderStats(active?.dataset.range || 'today'); break; }
        case 'suppliers': await Suppliers.render(); break;
        case 'customers': await Customers.render(document.getElementById('customerSearch')?.value || ''); break;
        case 'inventory': await Inventory.render(); break;
        case 'assistant': Assistant.bind(); break;
      }
      if (token === renderToken) await checkLowStock();
    } catch (error) {
      console.error('[PRIME MOTO] Ошибка рендера экрана:', error);
      if (view === 'history') {
        const list = document.getElementById('historyList');
        if (list) list.innerHTML = UI.empty('История временно недоступна. Повторите загрузку страницы.', '⚠️');
      }
    }
  }

  async function refresh() { await render(currentView); }

  let lowNotified = false;
  async function checkLowStock() {
    const low = Stats.lowStock(Products.cache());
    if (low.length && !lowNotified && currentView === 'dashboard') {
      lowNotified = true;
      UI.toast(`⚠️ ${low.length} товаров с низким остатком`, 'warn', 3500);
    }
  }

  function bindEvents() {
    document.querySelectorAll('.tab[data-view]').forEach((tab) => tab.addEventListener('click', () => navigate(tab.dataset.view)));
    document.getElementById('sellTab')?.addEventListener('click', () => Sales.openSell());
    document.getElementById('addProductBtn')?.addEventListener('click', () => Products.openForm());
    document.querySelectorAll('#stockFilter .seg').forEach((b) => b.addEventListener('click', () => Products.setStock(b.dataset.stock)));
    document.getElementById('shareBuyBtn')?.addEventListener('click', () => Products.shareBuyList());
    document.getElementById('shareShopBtn')?.addEventListener('click', async () => {
      const url = new URL('shop.html', location.href).href;
      try {
        if (navigator.share) await navigator.share({ title: 'PRIME MOTO — каталог', url });
        else { await navigator.clipboard.writeText(url); UI.toast('Ссылка скопирована', 'success'); }
      } catch (e) { if (e.name !== 'AbortError') UI.toast(url, 'success', 8000); }
    });
    document.querySelectorAll('[data-goto]').forEach((b) => b.addEventListener('click', () => navigate(b.dataset.goto)));
    document.querySelectorAll('#statsRange .seg').forEach((seg) => seg.addEventListener('click', () => {
      document.querySelectorAll('#statsRange .seg').forEach((s) => s.classList.remove('active'));
      seg.classList.add('active');
      Stats.renderStats(seg.dataset.range);
    }));
  }

  function bindInstall() {
    const banner = document.getElementById('installBanner');
    window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredPrompt = e; banner?.classList.remove('hidden'); });
    document.getElementById('installAccept')?.addEventListener('click', async () => {
      banner?.classList.add('hidden');
      if (deferredPrompt) { deferredPrompt.prompt(); await deferredPrompt.userChoice; deferredPrompt = null; }
    });
    document.getElementById('installDismiss')?.addEventListener('click', () => banner?.classList.add('hidden'));
    window.addEventListener('appinstalled', () => { banner?.classList.add('hidden'); UI.toast('Приложение установлено', 'success'); });
  }

  function registerSW() {
    if ('serviceWorker' in navigator) {
      const banner = document.getElementById('updateBanner');
      const showUpdate = () => banner?.classList.remove('hidden');
      window.addEventListener('load', () => navigator.serviceWorker.register('./service-worker.js', { updateViaCache: 'none' })
        .then((reg) => {
          if (reg.waiting) showUpdate();
          reg.addEventListener('updatefound', () => {
            const worker = reg.installing;
            worker?.addEventListener('statechange', () => {
              if (worker.state === 'installed' && navigator.serviceWorker.controller) showUpdate();
            });
          });
          reg.update().catch((err) => console.warn('[PWA] Не удалось проверить обновление:', err));
        })
        .catch((err) => console.warn('[PWA] Ошибка Service Worker:', err)));

      document.getElementById('updateAccept')?.addEventListener('click', async () => {
        try {
          const reg = await navigator.serviceWorker.getRegistration();
          if (!reg?.waiting) {
            banner?.classList.add('hidden');
            return;
          }
          reloadAfterUpdate = true;
          reg.waiting.postMessage('SKIP_WAITING');
        } catch (error) {
          reloadAfterUpdate = false;
          console.error('[PWA] Не удалось установить обновление:', error);
          UI.toast('Не удалось установить обновление. Перезагрузите страницу.', 'error');
        }
      });
      document.getElementById('updateDismiss')?.addEventListener('click', () => banner?.classList.add('hidden'));
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (reloadAfterUpdate) {
          reloadAfterUpdate = false;
          window.location.reload();
        }
      });
    }
  }

  function bindConnectivity() {
    const badge = document.getElementById('offlineBadge');
    const update = () => { if (!badge) return; const online = navigator.onLine; badge.textContent = online ? 'онлайн' : 'офлайн-режим'; badge.classList.toggle('online', online); };
    window.addEventListener('online', update); window.addEventListener('offline', update); update();
  }

  function hideSplash() {
    const splash = document.getElementById('splash');
    const app = document.getElementById('app');
    setTimeout(() => { splash?.classList.add('hide'); app?.classList.remove('hidden'); setTimeout(() => splash?.remove(), 500); }, 1400);
  }

  async function init() {
    registerSW();
    // Сбой одного модуля не должен оставлять мёртвые кнопки или вечную заставку
    const step = async (name, fn) => { try { await fn(); } catch (error) { console.error(`[PRIME MOTO] ${name}:`, error); UI.toast(`Ошибка запуска: ${name}`, 'error', 5000); } };
    bindEvents(); bindInstall(); bindConnectivity();
    await step('база данных', () => DB.open());
    await step('облако', () => Cloud.init());
    await step('настройки', () => Settings.init());
    await step('поиск', () => Search.init());
    await step('финансы', () => Finance.init());
    await step('закупки', () => Suppliers.init());
    await step('клиенты', () => Customers.init());
    await step('склад', () => Inventory.init());
    await render('dashboard');
    hideSplash();
    setTimeout(() => Backup.remind(), 4000);
    Cloud.start();
  }

  document.addEventListener('DOMContentLoaded', init);
  return { navigate, render, refresh };
})();
