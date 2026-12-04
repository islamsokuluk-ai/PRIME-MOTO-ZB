/* ============================================================
   PRIME MOTO CRM — Модуль статистики и метрик
   ============================================================ */

const Stats = (() => {

  /* ---- Агрегаты по массиву продаж ---- */
  function aggregate(sales) {
    return sales.reduce((acc, s) => {
      acc.revenue += Math.max(0, (Number(s.revenue) || 0) - (Number(s.returnedRevenue) || 0));
      acc.profit += (Number(s.profit) || 0) - (Number(s.returnedProfit) || 0);
      acc.count += Math.max(0, (Number(s.qty) || 0) - (Number(s.returnedQty) || 0)) > 0 ? 1 : 0;
      acc.units += Math.max(0, (Number(s.qty) || 0) - (Number(s.returnedQty) || 0));
      return acc;
    }, { revenue: 0, profit: 0, count: 0, units: 0 });
  }

  /* ---- Стоимость склада ---- */
  function stockValue(products) {
    return products.reduce((a, p) => a + Products.stockValue(p), 0);
  }

  /* ---- Средний чек ---- */
  function avgCheck(agg) {
    return agg.count ? agg.revenue / agg.count : 0;
  }

  /* ---- Низкий остаток ---- */
  function lowStock(products) {
    return products.filter((p) => Products.isLow(p));
  }

  /* ---- ТОП товаров по количеству продаж ---- */
  function topProducts(sales, limit = 5) {
    const map = {};
    sales.forEach((s) => {
      const m = map[s.productId] = map[s.productId] || {
        id: s.productId, name: s.productName, units: 0, revenue: 0, profit: 0
      };
      m.units += Math.max(0, (Number(s.qty) || 0) - (Number(s.returnedQty) || 0));
      m.revenue += Math.max(0, (Number(s.revenue) || 0) - (Number(s.returnedRevenue) || 0));
      m.profit += (Number(s.profit) || 0) - (Number(s.returnedProfit) || 0);
    });
    return Object.values(map).filter((item) => item.units > 0).sort((a, b) => b.units - a.units).slice(0, limit);
  }

  /* =========================================================
     DASHBOARD (главный экран)
     ========================================================= */

  async function renderDashboard() {
    const products = await Products.all();
    const sales = await Sales.all();

    const today = Sales.inRange(sales, 'today');
    const agg = aggregate(today);
    const todayFinance = await Finance.summary('today');
    const low = lowStock(products);

    // Дата
    const dateEl = document.getElementById('dashDate');
    if (dateEl) dateEl.textContent = UI.fmtDateFull(Date.now());

    // Метрики
    const metrics = [
      { icon: '💰', label: 'Выручка сегодня', value: UI.money(agg.revenue), accent: true },
      ...(Team.can('manageFinance') ? [{ icon: '📈', label: 'Чистая прибыль сегодня', value: UI.money(todayFinance.net), accent: true }] : []),
      { icon: '📦', label: 'Продано товаров', value: `${UI.num(agg.units)} шт` },
      ...(Team.can('manageFinance') ? [{ icon: '🏬', label: 'Стоимость склада', value: UI.money(stockValue(products)) }] : []),
      { icon: '🧾', label: 'Средний чек', value: UI.money(avgCheck(agg)) },
      { icon: '⚠️', label: 'Низкий остаток', value: `${low.length}`, warn: low.length > 0 }
    ];

    document.getElementById('metricsGrid').innerHTML = metrics.map((m) => `
      <div class="metric-card glass ${m.accent ? 'metric-accent' : ''} ${m.warn ? 'metric-warn' : ''}">
        <div class="metric-icon">${m.icon}</div>
        <div class="metric-label">${m.label}</div>
        <div class="metric-value">${m.value}</div>
      </div>
    `).join('');

    // Последние продажи
    const recent = sales.slice(0, 5);
    const recentEl = document.getElementById('recentSales');
    recentEl.innerHTML = recent.length ? recent.map((s) => `
      <div class="recent-item">
        <div class="ri-dot"></div>
        <div class="ri-main">
          <div class="ri-name">${UI.esc(s.productName)}</div>
          <div class="ri-meta muted">${UI.fmtTime(s.date)} · ${UI.num(s.qty)} шт</div>
        </div>
        <div class="ri-value accent">${UI.money(Math.max(0, s.revenue - (s.returnedRevenue || 0)))}</div>
      </div>
    `).join('') : UI.empty('Продаж ещё не было', '💤');

    // ТОП-5
    const top = topProducts(sales, 5);
    const topEl = document.getElementById('topProducts');
    topEl.innerHTML = top.length ? top.map((t, i) => `
      <div class="top-item">
        <div class="top-rank">${i + 1}</div>
        <div class="top-main">
          <div class="top-name">${UI.esc(t.name)}</div>
          <div class="top-bar"><span style="width:${(t.units / top[0].units) * 100}%"></span></div>
        </div>
        <div class="top-units">${UI.num(t.units)} шт</div>
      </div>
    `).join('') : UI.empty('Нет данных', '📊');
  }

  /* =========================================================
     СТРАНИЦА СТАТИСТИКИ
     ========================================================= */

  async function renderStats(range = 'today') {
    const products = await Products.all();
    const sales = await Sales.all();
    const scoped = Sales.inRange(sales, range);
    const agg = aggregate(scoped);
    const finance = await Finance.summary(range);

    const grid = document.getElementById('statsGrid');
    const cards = [
      { label: 'Выручка', value: UI.money(agg.revenue), icon: '💰' },
      { label: 'Чистая прибыль', value: UI.money(finance.net), icon: '📈' },
      { label: 'Расходы', value: UI.money(finance.expenses), icon: '🧾' },
      { label: 'Продаж', value: UI.num(agg.count), icon: '🧾' },
      { label: 'Товаров продано', value: `${UI.num(agg.units)} шт`, icon: '📦' },
      { label: 'Средний чек', value: UI.money(avgCheck(agg)), icon: '🎯' },
      { label: 'Стоимость склада', value: UI.money(stockValue(products)), icon: '🏬' }
    ];
    grid.innerHTML = cards.map((c) => `
      <div class="stat-card glass">
        <div class="stat-icon">${c.icon}</div>
        <div class="stat-value">${c.value}</div>
        <div class="stat-label muted">${c.label}</div>
      </div>
    `).join('');

    // График по дням
    renderChart(scoped, range);

    // Топ продаж
    const top = topProducts(scoped, 8);
    document.getElementById('statsTop').innerHTML = top.length ? top.map((t, i) => `
      <div class="top-item">
        <div class="top-rank">${i + 1}</div>
        <div class="top-main">
          <div class="top-name">${UI.esc(t.name)}</div>
          <div class="top-bar"><span style="width:${(t.units / top[0].units) * 100}%"></span></div>
        </div>
        <div class="top-units">${UI.num(t.units)} шт · <span class="accent">${UI.money(t.profit)}</span></div>
      </div>
    `).join('') : UI.empty('Нет продаж за период', '📊');
  }

  /* ---- Простой SVG/CSS график по дням ---- */
  function renderChart(sales, range) {
    const el = document.getElementById('statsChart');
    const days = range === 'today' ? 1 : range === 'week' ? 7 : range === 'month' ? 30 : 14;

    const buckets = [];
    const now = new Date();
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const from = d.getTime();
      const to = from + 864e5;
      const rev = sales.filter((s) => s.date >= from && s.date < to)
        .reduce((a, s) => a + Math.max(0, (Number(s.revenue) || 0) - (Number(s.returnedRevenue) || 0)), 0);
      buckets.push({ label: d.getDate() + '.' + (d.getMonth() + 1), rev });
    }

    const max = Math.max(...buckets.map((b) => b.rev), 1);
    if (!sales.length) { el.innerHTML = UI.empty('Нет данных для графика', '📉'); return; }

    el.innerHTML = `<div class="bars">${buckets.map((b) => `
      <div class="bar-col" title="${UI.money(b.rev)}">
        <div class="bar" style="height:${Math.max(4, (b.rev / max) * 100)}%"></div>
        <span class="bar-label">${b.label}</span>
      </div>
    `).join('')}</div>`;
  }

  return {
    aggregate, stockValue, avgCheck, lowStock, topProducts,
    renderDashboard, renderStats
  };
})();
