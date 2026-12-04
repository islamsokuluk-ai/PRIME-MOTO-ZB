/* ============================================================
   PRIME MOTO CRM 2.0 — Ядро приложения
   ============================================================ */
const App = (() => {
  let currentView = 'dashboard';
  let deferredPrompt = null;
  const subtitles = {
    dashboard: 'Панель управления', products: 'Каталог товаров', history: 'История продаж',
    stats: 'Аналитика магазина', settings: 'Настройки', finance: 'Финансы магазина',
    team: 'Сотрудники и роли', assistant: 'Помощник магазина'
  };

  function navigate(view) {
    if (!view) return;
    if (view === 'finance' && !Team.can('manageFinance')) { UI.toast('Финансы доступны администратору и владельцу', 'warn'); return; }
    if (view === 'stats' && !Team.can('viewAnalytics')) { UI.toast('Аналитика доступна администратору и владельцу', 'warn'); return; }
    if (view === 'team' && !Team.can('viewProducts')) { UI.toast('Нет доступа', 'warn'); return; }
    currentView = view;
    document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.dataset.view === view));
    document.querySelectorAll('.tab[data-view]').forEach((t) => t.classList.toggle('active', t.dataset.view === (['finance', 'team', 'assistant'].includes(view) ? 'settings' : view)));
    const current = Team.current();
    const sub = document.getElementById('topbarSubtitle');
    if (sub) sub.textContent = `${current ? `${current.name} · ` : ''}${subtitles[view] || ''}`;
    document.querySelector('.views').scrollTo({ top: 0, behavior: 'smooth' });
    render(view);
  }

  async function render(view = currentView) {
    switch (view) {
      case 'dashboard': await Stats.renderDashboard(); break;
      case 'products': await Products.render(document.getElementById('productSearch').value, document.getElementById('categoryFilter').value || 'Все'); break;
      case 'history': await Sales.renderHistory(document.getElementById('historySearch').value, document.getElementById('historyFilter').value); break;
      case 'stats': await Stats.renderStats(document.querySelector('#statsRange .seg.active')?.dataset.range || 'today'); break;
      case 'finance': await Finance.render(document.querySelector('#financeRange .seg.active')?.dataset.range || 'month'); break;
      case 'team': await Team.render(); break;
      case 'assistant': break;
    }
    checkLowStock();
    const addProduct = document.getElementById('addProductBtn');
    if (addProduct) addProduct.hidden = !Team.can('manageProducts');
  }
  async function refresh() { await render(currentView); }

  let lowNotified = false;
  async function checkLowStock() {
    const low = Stats.lowStock(Products.cache());
    if (low.length && !lowNotified && currentView === 'dashboard') {
      lowNotified = true; UI.toast(`⚠️ ${low.length} товаров с низким остатком`, 'warn', 3500);
    }
  }
  function bindEvents() {
    document.querySelectorAll('.tab[data-view]').forEach((tab) => tab.addEventListener('click', () => navigate(tab.dataset.view)));
    document.getElementById('sellTab')?.addEventListener('click', () => Sales.openSell());
    document.getElementById('quickSellBtn')?.addEventListener('click', () => Sales.openSell());
    document.getElementById('addProductBtn')?.addEventListener('click', () => {
      if (Team.can('manageProducts')) Products.openForm(); else UI.toast('Нет доступа к изменению склада', 'warn');
    });
    document.querySelectorAll('[data-goto]').forEach((b) => b.addEventListener('click', () => navigate(b.dataset.goto)));
    document.querySelectorAll('#statsRange .seg').forEach((seg) => seg.addEventListener('click', () => {
      document.querySelectorAll('#statsRange .seg').forEach((s) => s.classList.remove('active'));
      seg.classList.add('active'); Stats.renderStats(seg.dataset.range);
    }));
  }
  function bindInstall() {
    const banner = document.getElementById('installBanner');
    window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredPrompt = e; banner.classList.remove('hidden'); });
    document.getElementById('installAccept')?.addEventListener('click', async () => {
      banner.classList.add('hidden'); if (deferredPrompt) { deferredPrompt.prompt(); await deferredPrompt.userChoice; deferredPrompt = null; }
    });
    document.getElementById('installDismiss')?.addEventListener('click', () => banner.classList.add('hidden'));
    window.addEventListener('appinstalled', () => { banner.classList.add('hidden'); UI.toast('Приложение установлено', 'success'); });
  }
  function registerSW() {
    if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('./service-worker.js').catch((err) => console.warn('[PWA] Ошибка SW:', err)));
  }
  function bindConnectivity() {
    const badge = document.getElementById('offlineBadge');
    const update = () => { if (!badge) return; badge.textContent = navigator.onLine ? 'онлайн · локальная база' : 'офлайн-режим'; badge.classList.toggle('online', navigator.onLine); };
    window.addEventListener('online', update); window.addEventListener('offline', update); update();
  }
  function hideSplash() {
    const splash = document.getElementById('splash'); const app = document.getElementById('app');
    setTimeout(() => { splash.classList.add('hide'); app.classList.remove('hidden'); setTimeout(() => splash.remove(), 500); }, 700);
  }
  async function init() {
    registerSW();
    await DB.open();
// Cloud.init().catch(err => console.warn('[Cloud]', err));
await Team.init();
    await Settings.init();
    Search.init();
    bindEvents(); bindInstall(); bindConnectivity();
    Finance.bind(); Team.bind(); Assistant.bind();
    await render('dashboard'); hideSplash();
  }
  document.addEventListener('DOMContentLoaded', init);
  return { navigate, render, refresh };
})();
