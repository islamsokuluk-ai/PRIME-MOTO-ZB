/* PRIME MOTO CRM — интерактивная финансовая и товарная аналитика. */
(() => {
  const $ = (id) => document.getElementById(id);
  const engine = window.StatsEngine;
  const state = { range: 'today', custom: null, group: 'day', buckets: [], summary: null, previous: null, products: [], inventory: null };
  const fmtLocalDate = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  const localDate = (timestamp) => new Date(timestamp).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const periodLabel = (from, to) => `${localDate(from)} — ${localDate(to - 1)}`;
  const percent = (current, previous) => previous ? Math.round((current - previous) / Math.abs(previous) * 100) : current ? null : 0;
  const isReturn = engine.isReturn;

  function metricCard(icon, label, value, key, inverse = false) {
    const current = state.summary[key];
    const previous = state.previous?.[key];
    const change = state.previous ? percent(current, previous) : null;
    const changeClass = change === null || change === 0 ? '' : ((change > 0) !== inverse ? 'up' : 'down');
    const delta = change === null
      ? state.previous ? '<div class="sp-delta up">Новое</div>' : ''
      : change === 0 ? '' : `<div class="sp-delta ${changeClass}">${change > 0 ? '▲' : '▼'} ${Math.abs(change)}% к прошлому периоду</div>`;
    return `<article class="stat-card glass sp-card"><div class="stat-icon">${icon}</div><div class="stat-value">${UI.money(value)}</div><div class="stat-label muted">${label}</div>${delta}</article>`;
  }

  function countCard(icon, label, value, key) {
    const current = state.summary[key];
    const previous = state.previous?.[key];
    const change = state.previous ? percent(current, previous) : null;
    const delta = change === null
      ? state.previous ? '<div class="sp-delta">Новое</div>' : ''
      : change === 0 ? '' : `<div class="sp-delta">${change > 0 ? '▲' : '▼'} ${Math.abs(change)}% к прошлому периоду</div>`;
    return `<article class="stat-card glass sp-card"><div class="stat-icon">${icon}</div><div class="stat-value">${UI.num(value)}</div><div class="stat-label muted">${label}</div>${delta}</article>`;
  }

  function table(rows, columns, emptyMessage) {
    if (!rows.length) return UI.empty(emptyMessage, '📊');
    return `<div class="fin-table-wrap"><table class="fin-table"><thead><tr>${columns.map((column) => `<th>${column.label}</th>`).join('')}</tr></thead><tbody>${rows.map((row) => `<tr>${columns.map((column) => `<td class="${column.className ? column.className(row) : ''}">${column.render(row)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  }

  function renderChart(rows) {
    if (!rows.length) return UI.empty('Нет данных для графика', '📉');
    const width = 780, height = 250, left = 38, right = 12, top = 14, bottom = 34;
    const values = rows.flatMap((row) => [row.revenue, row.profit, row.expenses]);
    const low = Math.min(0, ...values), high = Math.max(1, ...values);
    const span = high - low || 1;
    const x = (index) => rows.length === 1 ? width / 2 : left + index * (width - left - right) / (rows.length - 1);
    const y = (value) => top + (high - value) * (height - top - bottom) / span;
    const series = [
      { key: 'revenue', label: 'Выручка после возвратов', color: '#00c853' },
      { key: 'profit', label: 'Валовая прибыль', color: '#55aaff' },
      { key: 'expenses', label: 'Расходы и закупки', color: '#ffb020' }
    ];
    const grid = Array.from({ length: 4 }, (_, index) => {
      const value = high - span * index / 3;
      return `<line x1="${left}" x2="${width - right}" y1="${y(value)}" y2="${y(value)}" class="sp-gridline"/><text x="${left - 7}" y="${y(value) + 4}" text-anchor="end" class="sp-axis">${UI.esc(UI.money(value).replace(' сом', ''))}</text>`;
    }).join('');
    const lines = series.map((item) => {
      const points = rows.map((row, index) => `${x(index)},${y(row[item.key])}`).join(' ');
      const dots = rows.map((row, index) => `<circle cx="${x(index)}" cy="${y(row[item.key])}" r="3" fill="${item.color}" class="sp-point" data-index="${index}"><title>${UI.esc(row.label)} · ${UI.esc(item.label)}: ${UI.esc(UI.money(row[item.key]))}</title></circle>`).join('');
      return `<polyline points="${points}" fill="none" stroke="${item.color}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>${dots}`;
    }).join('');
    const labels = rows.map((row, index) => {
      const step = Math.max(1, Math.ceil(rows.length / 7));
      return index % step === 0 || index === rows.length - 1
        ? `<text x="${x(index)}" y="${height - 8}" text-anchor="middle" class="sp-axis">${UI.esc(row.label)}</text>` : '';
    }).join('');
    return `<div class="sp-chart-wrap"><svg class="sp-chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="График выручки, прибыли и расходов">${grid}${lines}${labels}</svg></div><div class="sp-legend">${series.map((item) => `<span><i style="--series:${item.color}"></i>${item.label}</span>`).join('')}</div>`;
  }

  function renderProductTable(products, metric, emptyMessage) {
    return table(products.slice(0, 10), [
      { label: 'Товар', render: (row) => UI.esc(row.name) },
      { label: 'Продано', render: (row) => `${UI.num(row.soldUnits)} шт` },
      { label: 'Возвраты', render: (row) => `${UI.num(row.returnedUnits)} шт` },
      { label: 'Остаток', render: (row) => `${UI.num(row.stock)} / ${UI.num(row.minQty)}` },
      { label: metric === 'profit' ? 'Прибыль' : 'Выручка', render: (row) => UI.money(row[metric]) }
    ], emptyMessage);
  }

  function installLayout() {
    if ($('spRoot')) return;
    const range = $('statsRange');
    if (!range) return;
    range.insertAdjacentHTML('afterend',
      '<div class="panel glass sp-period" id="spPeriod"><label>С <input type="date" id="spFrom"></label><label>По <input type="date" id="spTo"></label><button class="btn-primary small" type="button" data-sp="apply">Применить</button><button class="btn-secondary small" type="button" data-sp="excel">Excel (CSV)</button><button class="btn-secondary small" type="button" data-sp="pdf">PDF / печать</button><button class="btn-ghost small" type="button" data-sp="refresh">Обновить</button></div><div class="sp-source muted" id="spSource" aria-live="polite"></div>');
    const root = document.createElement('div');
    root.id = 'spRoot';
    $('view-stats').appendChild(root);
    const today = new Date();
    $('spFrom').value = fmtLocalDate(new Date(today.getFullYear(), today.getMonth(), today.getDate()));
    $('spTo').value = fmtLocalDate(today);

    document.addEventListener('click', async (event) => {
      const action = event.target.closest('[data-sp]');
      if (!action) {
        const point = event.target.closest('.sp-point');
        if (point && root.contains(point)) {
          const row = state.buckets[Number(point.dataset.index)];
          if (row) $('spInfo').textContent = `${row.label}: выручка ${UI.money(row.revenue)}, валовая прибыль ${UI.money(row.profit)}, расходы и закупки ${UI.money(row.expenses + row.purchases)}, чеков ${UI.num(row.orderCount)}, возвратов ${UI.num(row.returnCount)}`;
        }
        return;
      }
      if (!root.contains(action) && !action.closest('#spPeriod')) return;
      if (action.dataset.sp === 'apply') {
        const from = $('spFrom').value, to = $('spTo').value;
        if (!from || !to) return UI.toast('Выберите обе даты', 'error');
        if (to < from) return UI.toast('Дата «по» раньше даты «с»', 'error');
        state.custom = { from, to };
        state.range = 'custom';
        range.querySelectorAll('.seg').forEach((button) => button.classList.toggle('active', button.dataset.range === 'custom'));
        await Stats.renderStats('custom');
      } else if (action.dataset.sp === 'excel') {
        exportCsv();
      } else if (action.dataset.sp === 'pdf') {
        document.body.classList.add('stats-print');
        window.addEventListener('afterprint', () => document.body.classList.remove('stats-print'), { once: true });
        window.print();
      } else if (action.dataset.sp === 'refresh') {
        await Stats.renderStats(state.range);
      } else if (action.dataset.sp === 'group') {
        state.group = action.dataset.value;
        await Stats.renderStats(state.range);
      }
    });
  }

  function csvCell(value) {
    const text = String(value ?? '');
    const safe = typeof value === 'string' && /^[\s]*[=+\-@]/.test(text) ? `'${text}` : text;
    return `"${safe.replace(/"/g, '""')}"`;
  }

  function exportCsv() {
    const summary = state.summary;
    const rows = [
      ['Отчёт PRIME MOTO', periodLabel(state.period.from, state.period.to)],
      ['Показатель', 'Значение'],
      ['Валовая выручка до возвратов', summary.grossRevenue],
      ['Возвраты', summary.returnedRevenue],
      ['Выручка после возвратов', summary.revenue],
      ['Себестоимость проданных товаров', summary.cogs],
      ['Валовая прибыль', summary.grossProfit],
      ['Операционные расходы', summary.opex],
      ['Все расходы и закупки (денежный отток)', summary.cashOutflow],
      ['Чистая прибыль', summary.netProfit],
      ['Закупки (денежный отток)', summary.purchases],
      ['Средний чек', summary.averageCheck],
      ['Количество продаж', summary.orderCount],
      ['Количество возвратов', summary.returnCount],
      [],
      ['Период', 'Выручка', 'Валовая прибыль', 'Расходы и закупки', 'Чеков', 'Возвратов'],
      ...state.buckets.map((row) => [row.label, row.revenue, row.profit, row.expenses + row.purchases, row.orderCount, row.returnCount]),
      [],
      ['Товар', 'Продано', 'Возвращено', 'Остаток', 'Минимальный остаток', 'Выручка', 'Прибыль', 'Стоимость запаса', 'Класс ABC', 'Продажи в день (30 дн.)', 'Запаса хватит (дни)', 'Рекомендуемая закупка'],
      ...state.products.map((product) => {
        const insight = state.inventory.abc.find((row) => row.id === product.id);
        return [product.name, product.soldUnits, product.returnedUnits, product.stock, product.minQty, product.revenue, product.profit, product.stockValue, insight?.abc || 'C', insight?.dailySales || 0, insight?.daysOfStock ?? '', insight?.recommendedPurchase || 0];
      })
    ];
    const content = '\ufeff' + rows.map((row) => row.map(csvCell).join(';')).join('\r\n');
    const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `prime-moto-report-${state.range}-${fmtLocalDate(new Date())}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function render() {
    const productData = engine.productPerformance(state.sales, state.allProducts);
    state.products = productData.products;
    const groupingOptions = [['day', 'По дням'], ['week', 'По неделям'], ['month', 'По месяцам']];
    const selected = state.group;
    state.buckets = engine.buckets(state.sales, state.expenses, state.period.from, state.period.to, selected);
    const stockValue = productData.products.reduce((sum, product) => sum + product.stockValue, 0);
    const lowStock = productData.lowStock;
    const now = Date.now();
    state.inventory = engine.inventoryInsights(state.allSales, state.allProducts, now - 30 * 864e5, now, 14);
    const purchases = state.expenses.filter((expense) => expense.kind === 'purchase').reduce((sum, expense) => sum + Number(expense.amount || 0), 0);
    state.summary.purchases = purchases;
    state.summary.cashOutflow = state.summary.opex + purchases;
    if (state.previous) {
      state.previous.cashOutflow = state.previous.opex + state.previous.purchases;
    }

    const stockRows = productData.products.filter((product) => product.stock > 0).sort((a, b) => a.stock - b.stock);
    const chartRows = state.buckets.map((row) => ({ ...row, expenses: row.expenses + row.purchases }));
    const last = chartRows[chartRows.length - 1];
    const markup =
      `<p class="sp-sub">${UI.esc(periodLabel(state.period.from, state.period.to))} · сравнение с предыдущим сопоставимым периодом${state.range === 'all' ? ' недоступно для всего периода' : ''}</p>` +
      `<div class="stats-grid sp-metrics">${metricCard('💰', 'Выручка до возвратов', state.summary.grossRevenue, 'grossRevenue')}${metricCard('↩️', 'Возвраты', state.summary.returnedRevenue, 'returnedRevenue', true)}${metricCard('📊', 'Выручка после возвратов', state.summary.revenue, 'revenue')}${metricCard('📦', 'Себестоимость (COGS)', state.summary.cogs, 'cogs', true)}${metricCard('📈', 'Валовая прибыль', state.summary.grossProfit, 'grossProfit')}${metricCard('💸', 'Операционные расходы', state.summary.opex, 'opex', true)}${metricCard('🛒', 'Закупки товаров', purchases, 'purchases', true)}${metricCard('💳', 'Все расходы и закупки', state.summary.cashOutflow, 'cashOutflow', true)}${metricCard('🧮', 'Чистая прибыль', state.summary.netProfit, 'netProfit')}${metricCard('🎯', 'Средний чек', state.summary.averageCheck, 'averageCheck')}${countCard('🧾', 'Количество продаж', state.summary.orderCount, 'orderCount')}${countCard('↩️', 'Количество возвратов', state.summary.returnCount, 'returnCount')}</div><p class="sp-footnote">Учитываются возвраты, записанные в истории операций. Старые продажи, удалённые до включения учёта возвратов, восстановить из базы невозможно.</p>` +
      `<section class="panel glass"><div class="panel-head"><h3>Выручка, прибыль и расходы</h3><span class="muted">${selected === 'day' ? 'Дневные периоды' : selected === 'week' ? 'Недельные периоды' : 'Месячные периоды'}</span></div><div class="sp-controls">${groupingOptions.map(([value, label]) => `<button type="button" class="btn-ghost small ${value === selected ? 'active' : ''}" data-sp="group" data-value="${value}">${label}</button>`).join('')}</div>${renderChart(chartRows)}<div class="sp-info" id="spInfo">${last ? `${UI.esc(last.label)} · выручка ${UI.money(last.revenue)}, прибыль ${UI.money(last.profit)}, расходы и закупки ${UI.money(last.expenses)}` : ''}</div><p class="sp-footnote">Денежный отток включает операционные расходы и закупки. Закупки не вычитаются из прибыли повторно: себестоимость учитывается при продаже.</p></section>` +
      `<section class="panel glass"><div class="panel-head"><h3>Динамика продаж по периодам</h3><span class="muted">последние 31 период</span></div>${table(state.buckets.slice(-31).reverse(), [{ label: 'Период', render: (row) => UI.esc(row.label) }, { label: 'Выручка', render: (row) => UI.money(row.revenue) }, { label: 'Валовая прибыль', render: (row) => UI.money(row.profit) }, { label: 'Расходы + закупки', render: (row) => UI.money(row.expenses + row.purchases) }, { label: 'Продаж', render: (row) => UI.num(row.orderCount) }, { label: 'Возвратов', render: (row) => UI.num(row.returnCount) }], 'Нет данных за период')}</section>` +
      `<section class="panel glass"><div class="panel-head"><h3>Товарная аналитика</h3><span class="muted">за выбранный период</span></div><h4 class="sp-heading">Лидеры продаж</h4>${renderProductTable(productData.topByUnits, 'revenue', 'Продаж за период нет')}<h4 class="sp-heading">Самые прибыльные</h4>${renderProductTable(productData.topByProfit, 'profit', 'Нет данных о прибыли')}<h4 class="sp-heading">Не продавались при наличии остатка</h4>${table(productData.notSold.slice(0, 10), [{ label: 'Товар', render: (row) => UI.esc(row.name) }, { label: 'Остаток', render: (row) => `${UI.num(row.stock)} шт` }, { label: 'Стоимость остатка', render: (row) => UI.money(row.stockValue) }], 'Все товары с остатком продавались за этот период')}</section>` +
      `<section class="panel glass"><div class="panel-head"><h3>ABC-анализ ассортимента</h3><span class="muted">выручка за выбранный период</span></div><p class="sp-footnote">A — товары, формирующие примерно первые 80% выручки; B — следующие 15%; C — оставшаяся часть. Классы помогают расставить приоритеты, но не учитывают сезонность.</p>${table(state.inventory.abc.slice(0, 15), [{ label: 'Класс', render: (row) => `<strong class="sp-abc sp-abc-${row.abc}">${row.abc}</strong>` }, { label: 'Товар', render: (row) => UI.esc(row.name) }, { label: 'Выручка', render: (row) => UI.money(row.revenue) }, { label: 'Доля', render: (row) => `${(row.revenueShare * 100).toFixed(1)}%` }, { label: 'Накопительно', render: (row) => `${(row.cumulativeRevenueShare * 100).toFixed(1)}%` }], 'Нет товаров для анализа')}</section>` +
      `<section class="panel glass"><div class="panel-head"><h3>Прогноз закупки</h3><span class="muted">спрос за 30 дней · целевой запас 14 дней</span></div><p class="sp-footnote">Расчёт использует чистые продажи за последние 30 дней и текущий остаток. Это ориентир без учёта сезонности, поставок в пути и краткосрочных всплесков спроса.</p>${table(state.inventory.replenishment.slice(0, 20), [{ label: 'Товар', render: (row) => UI.esc(row.name) }, { label: 'Продано в день', render: (row) => `${row.dailySales.toFixed(2)} шт` }, { label: 'Остаток', render: (row) => `${UI.num(row.stock)} шт` }, { label: 'Хватит примерно', render: (row) => `${row.daysOfStock.toFixed(1)} дн.` }, { label: 'Купить', render: (row) => `<strong>${UI.num(row.recommendedPurchase)} шт</strong>` }], 'За последние 30 дней нет спроса, требующего пополнения')}</section>` +
      `<section class="panel glass"><div class="panel-head"><h3>Склад</h3><span class="muted">Стоимость по закупочной цене: ${UI.money(stockValue)}</span></div><div class="sp-stock-alert ${lowStock.length ? '' : 'ok'}">${lowStock.length ? `Критически низкий остаток: ${UI.num(lowStock.length)} товаров (остаток ≤ установленного минимума)` : 'Критически низких остатков нет'}</div>${table(stockRows.slice(0, 20), [{ label: 'Товар', render: (row) => UI.esc(row.name) }, { label: 'Остаток / минимум', render: (row) => `${UI.num(row.stock)} / ${UI.num(row.minQty)} шт` }, { label: 'Продано за период', render: (row) => `${UI.num(row.soldUnits)} шт` }, { label: 'Стоимость запаса', render: (row) => UI.money(row.stockValue) }, { label: 'Статус', render: (row) => row.stock <= row.minQty ? 'Низкий запас' : 'В наличии', className: (row) => row.stock <= row.minQty ? 'neg' : '' }], 'Товаров на складе нет')}</section>`;
    $('spRoot').innerHTML = markup;
    document.querySelectorAll('#statsGrid, #statsChart, #statsTop').forEach((element) => {
      (element.id === 'statsGrid' ? element : element.closest('.panel') || element).classList.add('hidden');
    });
    $('spRoot').classList.remove('hidden');

    const cloudStatus = window.Cloud?.status?.();
    const source = cloudStatus?.state === 'idle'
      ? 'Источник: данные CRM, синхронизированные с Supabase'
      : cloudStatus?.state === 'offline' || !navigator.onLine
        ? 'Офлайн: показаны данные, сохранённые на этом устройстве'
        : cloudStatus?.state === 'error'
          ? `Ошибка синхронизации: ${cloudStatus.msg}. Показаны сохранённые данные CRM`
          : 'Источник: данные CRM; облачная синхронизация не подключена';
    $('spSource').textContent = source;
  }

  async function renderStats(range = state.range) {
    installLayout();
    if (!$('spRoot')) return;
    state.range = range;
    if (range !== 'custom') {
      const active = $('statsRange')?.querySelector(`[data-range="${range}"]`);
      $('statsRange')?.querySelectorAll('.seg').forEach((button) => button.classList.toggle('active', button === active));
    }
    if (window.Cloud?.syncNow) await window.Cloud.syncNow();
    const [allProducts, allSales, allExpenses] = await Promise.all([Products.all(), Sales.all(), Finance.all()]);
    const timestamp = (value) => Sales.toTimestamp(value);
    const products = allSales.filter(Boolean).map((sale) => ({ ...sale, date: timestamp(sale.date) }));
    const expenses = allExpenses.filter(Boolean).map((expense) => ({ ...expense, date: timestamp(expense.date), amount: Number(expense.amount) || 0 }));
    const earliest = [...products, ...expenses].map((row) => row.date).filter(Boolean).sort((a, b) => a - b)[0];
    state.period = engine.period(range, Date.now(), state.custom, earliest);
    const filter = (items, period) => items.filter((item) => item.date >= period.from && item.date < period.to);
    state.sales = filter(products, state.period);
    state.allSales = products;
    state.expenses = filter(expenses, state.period);
    state.allProducts = allProducts;
    state.summary = engine.summarize(state.sales, state.expenses);
    state.previous = state.period.previous
      ? engine.summarize(filter(products, state.period.previous), filter(expenses, state.period.previous))
      : null;
    state.group = ['day', 'week', 'month'].includes(state.group) ? state.group : 'day';
    render();
  }

  const oldRender = Stats.renderStats;
  const showLegacy = () => {
    document.querySelectorAll('#statsGrid, #statsChart, #statsTop').forEach((element) => {
      (element.id === 'statsGrid' ? element : element.closest('.panel') || element).classList.remove('hidden');
    });
    $('spRoot')?.classList.add('hidden');
  };
  Stats.renderStats = async (range = 'today') => {
    try {
      if (range === 'custom' && !state.custom && $('spFrom')?.value && $('spTo')?.value) {
        state.custom = { from: $('spFrom').value, to: $('spTo').value };
      }
      await renderStats(range);
    } catch (error) {
      console.error('[stats-pro] Не удалось построить отчёт:', error);
      UI.toast('Не удалось загрузить статистику: ' + (error?.message || error), 'error', 5000);
      showLegacy();
      if (oldRender) await oldRender(range);
    }
  };
  const current = $('statsRange')?.querySelector('.seg.active')?.dataset.range || 'today';
  if ($('view-stats')) Stats.renderStats(current);
})();
