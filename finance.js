/* ============================================================
   PRIME MOTO CRM — Финансы (все деньги)
   Расходы и закупки хранятся в store "settings" под ключом
   "expenses" — схема IndexedDB НЕ менялась, откат на старую
   версию кода безопасен, а экспорт/импорт JSON работает сам.
   ============================================================ */

const Finance = (() => {

  const KEY = 'expenses';
  const CATS = ['Аренда', 'Зарплата', 'Реклама', 'Доставка', 'Коммунальные', 'Налоги', 'Прочее'];
  let _range = 'month';

  /* ---------- Хранилище ---------- */
  async function all() {
    const r = await DB.get(DB.STORES.settings, KEY);
    return r && Array.isArray(r.value) ? r.value : [];
  }
  async function saveAll(list) {
    await DB.put(DB.STORES.settings, { key: KEY, value: list });
  }
  async function add(e) {
    const list = await all();
    const rec = {
      id: DB.uid('exp'), kind: 'opex', category: 'Прочее', note: '',
      date: Date.now(), ...e, amount: Math.abs(Number(e.amount) || 0)
    };
    list.push(rec);
    await saveAll(list);
    return rec;
  }
  async function remove(id) {
    await saveAll((await all()).filter((e) => e.id !== id));
  }
  /* Закупка товара = деньги ушли на склад (не расход в P&L) */
  async function recordPurchase(product, qty, unitCost) {
    const amount = (Number(qty) || 0) * (Number(unitCost) || 0);
    if (amount <= 0) return;
    await add({
      kind: 'purchase', category: 'Закупка товара', amount,
      note: `${product.name} × ${qty}`, productId: product.id
    });
  }

  /* ---------- Расчёты ---------- */
  function fromTs(range) {
    const now = new Date();
    if (range === 'today') return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    if (range === 'week') return now.getTime() - 7 * 864e5;
    if (range === 'month') return now.getTime() - 30 * 864e5;
    return 0;
  }

  const clean = (list) => (list || []).filter(Boolean).map((e) => ({
    ...e, date: Sales.toTimestamp(e.date), amount: Number(e.amount) || 0
  }));

  function compute(range, sales, expenses, products) {
    expenses = clean(expenses);
    const from = fromTs(range);
    const S = sales.filter((s) => s.date >= from);
    const E = expenses.filter((e) => e.date >= from);
    const catOf = {};
    products.forEach((p) => { catOf[p.id] = p.category || 'Прочее'; });

    let revenue = 0, cogs = 0, discounts = 0, units = 0;
    const byCat = {};
    S.forEach((s) => {
      const c = (Number(s.cost) || 0) * s.qty;
      revenue += s.revenue; cogs += c; units += s.qty;
      discounts += s.discountAmount || 0;
      const k = catOf[s.productId] || 'Прочее';
      const m = byCat[k] = byCat[k] || { revenue: 0, profit: 0, units: 0 };
      m.revenue += s.revenue; m.profit += s.profit; m.units += s.qty;
    });

    const opexList = E.filter((e) => e.kind !== 'purchase');
    const purchList = E.filter((e) => e.kind === 'purchase');
    const opexByCat = {};
    opexList.forEach((e) => { opexByCat[e.category] = (opexByCat[e.category] || 0) + e.amount; });
    const opex = opexList.reduce((a, e) => a + e.amount, 0);
    const purchases = purchList.reduce((a, e) => a + e.amount, 0);

    const gross = revenue - cogs;
    const orders = new Set(S.filter((s) => s.type !== 'return' && s.isReturn !== true).map((s) => s.orderId || s.id)).size;
    const returns = new Set(S.filter((s) => s.type === 'return' || s.isReturn === true).map((s) => s.returnId || s.id)).size;
    const net = gross - opex;
    return {
      range, count: orders, returns, units, revenue, cogs, gross, discounts,
      opex, opexByCat, net, purchases,
      cash: revenue - purchases - opex,
      marginPct: revenue ? Math.round((gross / revenue) * 100) : 0,
      netPct: revenue ? Math.round((net / revenue) * 100) : 0,
      avgCheck: orders ? revenue / orders : 0,
      byCat, expenseList: E.sort((a, b) => b.date - a.date)
    };
  }

  function stockInfo(products) {
    let cost = 0, retail = 0, items = 0;
    products.forEach((p) => {
      const q = Number(p.qty) || 0;
      cost += (Number(p.cost) || 0) * q;
      retail += (Number(p.price) || 0) * q;
      items += q;
    });
    return { cost, retail, potential: retail - cost, items };
  }

  function monthly(sales, expenses, n = 6) {
    expenses = clean(expenses);
    const now = new Date();
    const rows = [];
    for (let i = n - 1; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const a = d.getTime();
      const b = new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime();
      const S = sales.filter((s) => s.date >= a && s.date < b);
      const E = expenses.filter((e) => e.date >= a && e.date < b);
      const revenue = S.reduce((x, s) => x + s.revenue, 0);
      const gross = S.reduce((x, s) => x + s.profit, 0);
      const opex = E.filter((e) => e.kind !== 'purchase').reduce((x, e) => x + e.amount, 0);
      const purchases = E.filter((e) => e.kind === 'purchase').reduce((x, e) => x + e.amount, 0);
      rows.push({
        label: d.toLocaleDateString('ru-RU', { month: 'short', year: '2-digit' }),
        revenue, gross, opex, net: gross - opex, purchases
      });
    }
    return rows;
  }

  /* ---------- Рендер ---------- */
  const row = (label, value, cls = '', sub = '') =>
    `<div class="fin-row ${cls}"><span>${label}${sub ? `<span class="sub">${sub}</span>` : ''}</span><strong class="${Number(value) < 0 ? 'neg' : ''}">${UI.money(value)}</strong></div>`;

  async function render(range = _range) {
    _range = range;
    document.querySelectorAll('#finRange .seg').forEach((s) =>
      s.classList.toggle('active', s.dataset.range === range));

    const [products, sales, expenses] = await Promise.all([Products.all(), Sales.all(), all()]);
    const f = compute(range, sales, expenses, products);
    const st = stockInfo(products);

    // KPI
    document.getElementById('finKpi').innerHTML = [
      { icon: '💰', label: 'Выручка', value: UI.money(f.revenue) },
      { icon: '📈', label: 'Валовая прибыль', value: UI.money(f.gross) },
      { icon: '🧮', label: 'Чистая прибыль', value: UI.money(f.net), cls: f.net < 0 ? 'neg' : 'accent' },
      { icon: '💸', label: 'Расходы', value: UI.money(f.opex) },
      { icon: '🎯', label: 'Маржа', value: f.marginPct + '%' },
      { icon: '🏦', label: 'Денежный поток', value: UI.money(f.cash), cls: f.cash < 0 ? 'neg' : '' }
    ].map((c) => `
      <div class="stat-card glass">
        <div class="stat-icon">${c.icon}</div>
        <div class="stat-value ${c.cls || ''}">${c.value}</div>
        <div class="stat-label muted">${c.label}</div>
      </div>`).join('');

    // P&L
    document.getElementById('finPnl').innerHTML =
      row('Выручка', f.revenue, '', `${UI.num(f.count)} продаж · ${UI.num(f.units)} шт · ср. чек ${UI.money(f.avgCheck)}`) +
      (f.discounts ? row('в т.ч. отдано скидками', -f.discounts, 'soft') : '') +
      row('Себестоимость проданного', -f.cogs) +
      row('Валовая прибыль', f.gross, 'total', `маржа ${f.marginPct}%`) +
      row('Операционные расходы', -f.opex) +
      row('Чистая прибыль', f.net, 'total', `рентабельность ${f.netPct}%`);

    // Cash flow
    document.getElementById('finCash').innerHTML =
      row('Поступления от продаж', f.revenue) +
      row('Закупка товара', -f.purchases, '', 'пополнения склада') +
      row('Операционные расходы', -f.opex) +
      row('Итого движение денег', f.cash, 'total');

    // Расходы по категориям
    const ec = Object.entries(f.opexByCat).sort((a, b) => b[1] - a[1]);
    const ecMax = ec.length ? ec[0][1] : 1;
    document.getElementById('finExpCats').innerHTML = ec.length ? ec.map(([k, v]) => `
      <div class="top-item">
        <div class="top-main">
          <div class="top-name">${UI.esc(k)}</div>
          <div class="top-bar"><span style="width:${(v / ecMax) * 100}%"></span></div>
        </div>
        <div class="top-units">${UI.money(v)}${f.opex ? ` · ${Math.round(v / f.opex * 100)}%` : ''}</div>
      </div>`).join('') : UI.empty('Расходов за период нет', '💸');

    // Прибыль по категориям товаров
    const cc = Object.entries(f.byCat).sort((a, b) => b[1].profit - a[1].profit);
    const ccMax = cc.length ? Math.max(cc[0][1].profit, 1) : 1;
    document.getElementById('finCats').innerHTML = cc.length ? cc.map(([k, v]) => `
      <div class="top-item">
        <div class="top-main">
          <div class="top-name">${UI.esc(k)}</div>
          <div class="top-bar"><span style="width:${Math.max(3, (v.profit / ccMax) * 100)}%"></span></div>
        </div>
        <div class="top-units">${UI.money(v.profit)} <span class="muted">из ${UI.money(v.revenue)}</span></div>
      </div>`).join('') : UI.empty('Нет продаж за период', '📊');

    // Склад
    document.getElementById('finStock').innerHTML =
      row('Товара на складе', st.cost, '', `${UI.num(st.items)} шт по закупочной цене`) +
      row('Если продать по текущим ценам', st.retail) +
      row('Потенциальная прибыль склада', st.potential, 'total');

    // По месяцам
    const mo = monthly(sales, expenses);
    document.getElementById('finMonths').innerHTML = `
      <div class="fin-table-wrap"><table class="fin-table">
        <thead><tr><th>Месяц</th><th>Выручка</th><th>Валовая</th><th>Расходы</th><th>Чистая</th><th>Закупки</th></tr></thead>
        <tbody>${mo.map((m) => `<tr>
          <td>${UI.esc(m.label)}</td><td>${UI.money(m.revenue)}</td><td>${UI.money(m.gross)}</td>
          <td>${UI.money(m.opex)}</td><td class="${m.net < 0 ? 'neg' : 'accent'}">${UI.money(m.net)}</td>
          <td>${UI.money(m.purchases)}</td></tr>`).join('')}</tbody>
      </table></div>`;

    // Журнал расходов и закупок
    const list = f.expenseList.slice(0, 40);
    const el = document.getElementById('finExpenses');
    el.innerHTML = list.length ? list.map((e) => `
      <div class="history-item glass">
        <div class="hi-main">
          <div class="hi-name">${UI.esc(e.category)}${e.kind === 'purchase' ? ' <span class="chip">закупка</span>' : ''}</div>
          <div class="hi-meta">${UI.fmtDate(e.date)}${e.note ? ' · ' + UI.esc(e.note) : ''}</div>
        </div>
        <div class="hi-side"><div class="hi-rev">−${UI.money(e.amount)}</div></div>
        <button class="hi-del" data-delexp="${e.id}" title="Удалить">✕</button>
      </div>`).join('') : UI.empty('Записей нет', '🧾');
    el.querySelectorAll('[data-delexp]').forEach((b) =>
      b.addEventListener('click', () => UI.confirm('Удалить запись?', async () => {
        await remove(b.dataset.delexp);
        UI.toast('Запись удалена', 'success');
        render();
      }, 'Удалить')));
  }

  /* ---------- Форма расхода ---------- */
  function openExpenseForm() {
    const d = new Date();
    const today = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    const form = document.createElement('form');
    form.className = 'product-form';
    form.innerHTML = `
      <div class="field"><label>Сумма (сом) *</label>
        <input name="amount" type="number" min="1" step="1" required placeholder="15000" /></div>
      <div class="row-2">
        <div class="field"><label>Категория</label>
          <select name="category" class="select">${CATS.map((c) => `<option>${c}</option>`).join('')}</select></div>
        <div class="field"><label>Дата</label>
          <input name="date" type="date" value="${today}" /></div>
      </div>
      <div class="field"><label>Комментарий</label>
        <input name="note" placeholder="Аренда за декабрь" /></div>`;
    UI.modal({
      title: 'Новый расход',
      body: form,
      actions: [
        { label: 'Отмена', class: 'btn-ghost', onClick: (c) => c() },
        {
          label: 'Добавить', class: 'btn-primary',
          onClick: async (close) => {
            const amount = Number(form.amount.value);
            if (!amount || amount <= 0) { UI.toast('Укажите сумму', 'error'); return; }
            const date = form.date.value ? new Date(form.date.value + 'T12:00:00').getTime() : Date.now();
            await add({ amount, category: form.category.value, note: form.note.value.trim(), date });
            UI.toast('Расход добавлен', 'success');
            close();
            render();
          }
        }
      ]
    });
  }

  function init() {
    document.querySelectorAll('#finRange .seg').forEach((seg) =>
      seg.addEventListener('click', () => render(seg.dataset.range)));
    document.getElementById('addExpenseBtn')?.addEventListener('click', openExpenseForm);
  }

  return { all, add, remove, recordPurchase, compute, stockInfo, monthly, render, init, openExpenseForm, CATS };
})();
