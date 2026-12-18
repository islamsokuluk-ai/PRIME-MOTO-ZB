/* ============================================================
   PRIME MOTO CRM — Модуль статистики и метрик
   ============================================================ */

const Stats = (() => {

  /* ---- Агрегаты по массиву продаж ---- */
  function aggregate(sales) {
    const result = StatsEngine.summarize(sales, []);
    return {
      revenue: result.revenue, profit: result.grossProfit,
      units: result.units, count: result.orderCount,
      returns: result.returnCount, cogs: result.cogs
    };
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
      m.units += Number(s.qty) || 0;
      m.revenue += Number(s.revenue) || 0;
      m.profit += Number(s.profit) || 0;
    });
    return Object.values(map).sort((a, b) => b.units - a.units).slice(0, limit);
  }

  /* =========================================================
     DASHBOARD (главный экран)
     ========================================================= */

  async function renderDashboard() {
    const products = await Products.all();
    const sales = await Sales.all();

    const today = Sales.inRange(sales, 'today');
    const agg = aggregate(today);
    const low = lowStock(products);

    // Дата
    const dateEl = document.getElementById('dashDate');
    if (dateEl) dateEl.textContent = UI.fmtDateFull(Date.now());

    // Метрики
    const metrics = [
      { icon: '💰', label: 'Выручка сегодня', value: UI.money(agg.revenue), accent: true },
      { icon: '📈', label: 'Прибыль сегодня', value: UI.money(agg.profit), accent: true },
      { icon: '📦', label: 'Продано товаров', value: `${UI.num(agg.units)} шт` },
      { icon: '🏬', label: 'Стоимость склада', value: UI.money(stockValue(products)) },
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

    // Сегодня по способам оплаты
    const pay = {};
    today.forEach((s) => { const k = Sales.payName(s.payment) || 'Не указано'; pay[k] = (pay[k] || 0) + s.revenue; });
    document.getElementById('payPanel').classList.toggle('hidden', !today.length);
    document.getElementById('payToday').innerHTML = Object.entries(pay).map(([k, v]) =>
      `<div class="fin-row"><span>${k}</span><strong>${UI.money(v)}</strong></div>`).join('');

    // Итог дня: текст готовим заранее, чтобы iPhone не блокировал открытие WhatsApp
    const f1 = Finance.compute('today', sales, await Finance.all(), products);
    const soldIds = new Set(today.map((s) => s.productId));
    const ended = products.filter((p) => soldIds.has(p.id) && !(Number(p.qty) > 0));
    const report = [`PRIME MOTO — итог дня ${UI.fmtDate(Date.now())}`, '',
      `Чеков: ${agg.count}, товаров: ${agg.units} шт`,
      `Выручка: ${UI.money(agg.revenue)}`,
      ...Object.entries(pay).map(([k, v]) => `  ${k}: ${UI.money(v)}`),
      `Прибыль с продаж: ${UI.money(agg.profit)}`,
      `Расходы: ${UI.money(f1.opex)}`,
      `Чистая прибыль: ${UI.money(f1.net)}`,
      ...(ended.length ? ['', 'Сегодня закончились:', ...ended.map((p) => `• ${p.name}`)] : [])
    ].join('\n');
    document.getElementById('dayReportBtn').onclick = () => Sales.sendText(report);

    // Финансы за 30 дней
    const dash = document.getElementById('dashFin');
    if (dash) {
      const exp = await Finance.all();
      const f = Finance.compute('month', sales, exp, products);
      dash.innerHTML = `
        <div class="panel-head"><h3>Финансы · 30 дней</h3>
          <button class="link-btn" data-goto="finance">Подробнее →</button></div>
        <div class="fin-row"><span>Выручка</span><strong>${UI.money(f.revenue)}</strong></div>
        <div class="fin-row"><span>Расходы</span><strong>${UI.money(f.opex)}</strong></div>
        <div class="fin-row total"><span>Чистая прибыль</span><strong class="${f.net < 0 ? 'neg' : 'accent'}">${UI.money(f.net)}</strong></div>`;
      dash.querySelector('[data-goto]').addEventListener('click', () => App.navigate('finance'));
    }

    // Нужно докупить
    const lowPanel = document.getElementById('lowPanel');
    if (lowPanel) {
      const replenish = await Inventory.replenishment();
      lowPanel.classList.toggle('hidden', !low.length && !replenish.length);
      document.getElementById('lowList').innerHTML = [
        ...low.slice(0, 5).map((p) => `
        <div class="recent-item">
          <div class="ri-main">
            <div class="ri-name">${UI.esc(p.name)}</div>
            <div class="ri-meta muted">осталось ${UI.num(p.qty)} · минимум ${UI.num(p.minQty)}</div>
          </div>
          <button class="btn-ghost small" data-lowrestock="${p.id}">Пополнить</button>
        </div>`),
        ...replenish.filter((p) => !low.some((x) => x.id === p.id)).slice(0, 5).map((p) => `
        <div class="recent-item">
          <div class="ri-main">
            <div class="ri-name">${UI.esc(p.name)}</div>
            <div class="ri-meta muted">прогноз продаж · купить ${UI.num(p.recommend)} шт${p.incoming ? ` · уже заказано ${p.incoming}` : ''}</div>
          </div>
        </div>`)
      ].join('');
      lowPanel.querySelectorAll('[data-lowrestock]').forEach((b) =>
        b.addEventListener('click', () => Products.openRestock(b.dataset.lowrestock)));
    }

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
        <div class="ri-value accent">${UI.money(s.revenue)}</div>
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

    const grid = document.getElementById('statsGrid');
    const cards = [
      { label: 'Выручка', value: UI.money(agg.revenue), icon: '💰' },
      { label: 'Прибыль', value: UI.money(agg.profit), icon: '📈' },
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
        .reduce((a, s) => a + s.revenue, 0);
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
