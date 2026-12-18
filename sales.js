/* ============================================================
   PRIME MOTO CRM — Модуль продаж
   Продажа, история, автоматический расчёт прибыли/выручки.
   ============================================================ */

const Sales = (() => {
  let _cache = [];
  const STEP = 100;
  let limit = STEP, lastQuery = '';

  function toTimestamp(value) {
    if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? value : 0;
    if (typeof value === 'string' && value.trim()) {
      const numeric = Number(value);
      if (Number.isFinite(numeric) && numeric > 0) return numeric;
      const parsed = Date.parse(value);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
    return 0;
  }

  function safeNumber(value) {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
  }

  async function all() {
    try {
      const rows = await DB.getAll(DB.STORES.sales);
      _cache = (Array.isArray(rows) ? rows : []).filter((s) => s && typeof s === 'object').map((s) => ({
        ...s,
        productName: String(s.productName || s.name || 'Товар'),
        date: toTimestamp(s.date),
        qty: safeNumber(s.qty), price: safeNumber(s.price), cost: safeNumber(s.cost),
        revenue: safeNumber(s.revenue), profit: safeNumber(s.profit),
        discountAmount: safeNumber(s.discountAmount)
      }));
      _cache.sort((a, b) => toTimestamp(b.date) - toTimestamp(a.date));
      return _cache;
    } catch (error) {
      console.error('[PRIME MOTO] Не удалось прочитать продажи:', error);
      _cache = [];
      throw error;
    }
  }

  function cache() { return _cache; }

  const PAYMENTS = { cash: 'Наличные', transfer: 'Перевод' };
  const payName = (k) => PAYMENTS[k === 'mbank' ? 'transfer' : k] || '';

  /* Суммы по строкам чека: общая скидка делится между товарами пропорционально */
  function calcOrder(lines, discount) {
    const gross = lines.reduce((a, l) => a + Math.max(0, safeNumber(l.product.price)) * l.qty, 0);
    let value = Math.max(0, safeNumber(discount.value));
    if (discount.type === 'percent') value = Math.min(value, 100);
    const total = Math.round(discount.type === 'percent' ? gross * value / 100 : Math.min(value, gross));
    let left = total, restGross = gross;
    const rows = lines.map((l) => {
      const price = Math.max(0, safeNumber(l.product.price)), cost = Math.max(0, safeNumber(l.product.cost));
      const sum = price * l.qty;
      const off = restGross ? Math.round(left * sum / restGross) : 0;
      left -= off; restGross -= sum;
      const revenue = Math.max(0, Math.round(sum - off));
      return { ...l, price, cost, discountAmount: off, discountValue: discount.type === 'percent' ? value : off, revenue, profit: revenue - cost * l.qty };
    });
    return { rows, gross, discountAmount: total, revenue: rows.reduce((a, r) => a + r.revenue, 0), profit: rows.reduce((a, r) => a + r.profit, 0) };
  }

  /* Один чек = несколько записей продаж с общим orderId */
  async function createOrder(cart, discount, payment, customerId = '') {
    const lines = [];
    for (const item of cart) {
      const product = await Products.byId(item.id);
      if (!product) { UI.toast('Товар не найден', 'error'); return null; }
      if (!Number.isInteger(item.qty) || item.qty <= 0) { UI.toast('Укажите целое количество', 'error'); return null; }
      if (item.qty > safeNumber(product.qty)) { UI.toast(`Недостаточно на складе: ${product.name}`, 'error'); return null; }
      lines.push({ product, qty: item.qty });
    }
    const orderId = DB.uid('ord'), date = Date.now();
    const sales = calcOrder(lines, discount).rows.map((r) => ({
      id: DB.uid('sale'), orderId, payment, customerId: customerId || '',
      productId: r.product.id, productName: String(r.product.name || 'Товар'), sku: String(r.product.sku || ''),
      qty: r.qty, price: r.price, cost: r.cost,
      discountType: discount.type, discountValue: r.discountValue, discountAmount: r.discountAmount,
      revenue: r.revenue, profit: r.profit, date
    }));
    if (typeof DB.runTransaction === 'function') {
      await DB.runTransaction([DB.STORES.sales, DB.STORES.products, DB.STORES.movements], 'readwrite', async (tx) => {
        for (const sale of sales) {
          const product = await tx.request(DB.STORES.products, 'get', sale.productId);
          if (!product || (Number(product.qty) || 0) < sale.qty) throw new Error(`Недостаточно на складе: ${sale.productName}`);
          await tx.request(DB.STORES.sales, 'add', sale);
          product.qty = (Number(product.qty) || 0) - sale.qty;
          product.updatedAt = Date.now();
          await tx.request(DB.STORES.products, 'put', product);
          await tx.request(DB.STORES.movements, 'add', {
            id: DB.uid('mov'), productId: product.id, productName: product.name,
            type: 'sale', quantity: -sale.qty, cost: sale.cost, referenceId: sale.id,
            orderId, date
          });
        }
      });
    } else {
      for (const sale of sales) {
        await DB.add(DB.STORES.sales, sale);
        await Products.decrease(sale.productId, sale.qty);
      }
    }
    return sales;
  }

  function receiptText(sales) {
    const total = sales.reduce((a, s) => a + safeNumber(s.revenue), 0);
    const off = sales.reduce((a, s) => a + safeNumber(s.discountAmount), 0);
    const date = toTimestamp(sales[0]?.date);
    return ['PRIME MOTO — чек', date ? `${UI.fmtDate(date)} ${UI.fmtTime(date)}` : '', '',
      ...sales.map((s) => `• ${s.productName || s.name || 'Товар'} — ${s.qty} × ${UI.money(s.price)}`),
      '', off > 0 ? `Скидка: ${UI.money(off)}` : null, `Итого: ${UI.money(total)}`,
      payName(sales[0]?.payment) ? `Оплата: ${payName(sales[0].payment)}` : null,
      'Спасибо за покупку!'].filter((x) => x !== null).join('\n');
  }

  function sendText(text) {
    window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank', 'noopener');
  }
  const sendReceipt = (sales) => sendText(receiptText(sales));

  async function remove(id) {
    if (!id) return;
    await DB.remove(DB.STORES.sales, id);
  }

  async function returnSale(id) {
    const sale = await DB.get(DB.STORES.sales, id);
    if (!sale || sale.type === 'return') return { status: 'not-found' };
    const records = await all();
    if (records.some((record) => record.returnOf === id)) return { status: 'already-returned' };
    const product = await Products.byId(sale.productId);
    if (!product) return { status: 'missing-product' };

    const qty = Math.abs(safeNumber(sale.qty));
    const returnId = DB.uid('return');
    const reversal = {
      ...sale,
      id: DB.uid('sale'),
      type: 'return',
      returnId,
      returnOf: id,
      orderId: returnId,
      qty: -qty,
      revenue: -Math.abs(safeNumber(sale.revenue)),
      profit: -safeNumber(sale.profit),
      discountAmount: -Math.abs(safeNumber(sale.discountAmount)),
      date: Date.now()
    };

    if (typeof DB.runTransaction === 'function') {
      await DB.runTransaction([DB.STORES.sales, DB.STORES.products, DB.STORES.movements], 'readwrite', async (tx) => {
        await tx.request(DB.STORES.sales, 'add', reversal);
        const product = await tx.request(DB.STORES.products, 'get', sale.productId);
        if (product) {
          product.qty = (Number(product.qty) || 0) + qty;
          product.updatedAt = Date.now();
          await tx.request(DB.STORES.products, 'put', product);
        }
        await tx.request(DB.STORES.movements, 'add', {
          id: DB.uid('mov'), productId: sale.productId, productName: sale.productName,
          type: 'return', quantity: qty, cost: sale.cost, referenceId: reversal.id,
          orderId: returnId, date: reversal.date
        });
      });
    } else {
      await Products.restock(sale.productId, qty, null, false);
      try {
        await DB.add(DB.STORES.sales, reversal);
      } catch (error) {
        try { await Products.decrease(sale.productId, qty); } catch (rollbackError) {
          throw new AggregateError([error, rollbackError], 'Не удалось сохранить возврат и восстановить остаток');
        }
        throw error;
      }
    }
    return { status: 'returned' };
  }

  function confirmRemove(id) {
    const run = async (restore, close) => {
      const sale = await DB.get(DB.STORES.sales, id);
      if (sale) {
        if (sale.type === 'return') {
          UI.toast('Запись о возврате сохранена в истории операций', 'error');
          close();
          return;
        }
        const records = await all();
        if (records.some((record) => record.returnOf === id)) {
          UI.toast('Сначала удалите связанную запись о возврате', 'error');
          close();
          return;
        }
        if (restore) {
          const result = await returnSale(id);
          const message = {
            returned: 'Возврат сохранён, товар вернулся на склад',
            'already-returned': 'Возврат по этой продаже уже зарегистрирован',
            'missing-product': 'Нельзя вернуть товар: он удалён из каталога',
            'not-found': 'Продажа не найдена'
          }[result.status];
          UI.toast(message, result.status === 'returned' ? 'success' : 'error');
          close();
          App.refresh();
          return;
        }
        await remove(id);
        UI.toast('Запись удалена', 'success');
      }
      close();
      App.refresh();
    };
    UI.modal({
      title: 'Удалить продажу?',
      body: '<p class="modal-text">Если клиент вернул товар, выберите «Вернуть на склад».</p>',
      actions: [
        { label: 'Отмена', class: 'btn-ghost', onClick: (c) => c() },
        { label: 'Только удалить', class: 'btn-danger', onClick: (c) => run(false, c) },
        { label: 'Вернуть на склад', class: 'btn-primary', onClick: (c) => run(true, c) }
      ]
    });
  }

  function inRange(sales, range) {
    if (range === 'all') return Array.isArray(sales) ? sales : [];
    const now = new Date();
    let from = 0;
    if (range === 'today') from = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    else if (range === 'week') from = now.getTime() - 7 * 864e5;
    else if (range === 'month') from = now.getTime() - 30 * 864e5;
    return (Array.isArray(sales) ? sales : []).filter((s) => toTimestamp(s?.date) >= from);
  }

  async function openSell(preselectId = null) {
    const [productsAll, customers] = await Promise.all([Products.all(), Customers.all()]);
    const products = productsAll.filter((p) => p && safeNumber(p.qty) > 0);
    if (!products.length) { UI.toast('Нет товаров в наличии', 'error'); return; }

    const wrap = document.createElement('div');
    wrap.className = 'sell-dialog';
    wrap.innerHTML = `
      <div class="search-box glass sell-search">
        <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4-4"/></svg>
        <input type="text" id="sellSearch" placeholder="Нажмите на товар, чтобы добавить…" autocomplete="off" />
      </div>
      ${customers.length ? `<div class="field"><label>Клиент (необязательно)</label><select id="sellCustomer" class="select"><option value="">Без привязки</option>${customers.map((c) => `<option value="${UI.esc(c.id)}">${UI.esc(c.name)}</option>`).join('')}</select></div>` : ''}
      <div class="sell-products" id="sellProducts"></div>
      <div class="sell-cart hidden" id="sellCart"></div>`;

    const cart = new Map();   // id товара -> количество
    const byId = (id) => products.find((p) => p.id === id);
    if (byId(preselectId)) cart.set(preselectId, 1);
    let discountType = 'percent', discountValue = 0, payment = 'cash';

    const setQty = (id, qty) => cart.set(id, Math.min(Math.max(1, Math.floor(qty) || 1), safeNumber(byId(id).qty)));
    const lines = () => [...cart].map(([id, qty]) => ({ product: byId(id), qty }));

    function renderList() {
      const needle = String(wrap.querySelector('#sellSearch').value || '').trim().toLowerCase();
      const listEl = wrap.querySelector('#sellProducts');
      listEl.innerHTML = products.filter((p) => !needle || `${p.name} ${p.sku || ''}`.toLowerCase().includes(needle)).map((p) => `
        <button type="button" class="sell-item ${cart.has(p.id) ? 'active' : ''}" data-pick="${UI.esc(p.id)}">
          <div class="sell-item-name">${UI.esc(p.name)}</div>
          <div class="sell-item-meta"><span>${UI.money(p.price)}</span><span class="muted"> · ${UI.num(p.qty)} шт${cart.has(p.id) ? ` · в чеке ${cart.get(p.id)}` : ''}</span></div>
        </button>`).join('') || UI.empty('Ничего не найдено', '🔍');
      listEl.querySelectorAll('[data-pick]').forEach((b) => b.addEventListener('click', () => {
        const id = b.dataset.pick, top = listEl.scrollTop;
        setQty(id, (cart.get(id) || 0) + 1);
        renderList(); renderCart();
        listEl.scrollTop = top;
      }));
    }

    const summary = (t) => `
      ${t.discountAmount > 0 ? `<div class="cart-line"><span>Скидка</span><strong class="warn">−${UI.money(t.discountAmount)}</strong></div>` : ''}
      <div class="cart-line big"><span>Итого</span><strong>${UI.money(t.revenue)}</strong></div>
      <div class="cart-line"><span>Прибыль</span><strong class="accent">${UI.money(t.profit)}</strong></div>`;

    function renderCart() {
      const el = wrap.querySelector('#sellCart');
      el.classList.toggle('hidden', !cart.size);
      if (!cart.size) { el.innerHTML = ''; return; }
      const t = calcOrder(lines(), { type: discountType, value: discountValue });
      el.innerHTML = `
        ${t.rows.map((r) => `
          <div class="cart-row" data-id="${UI.esc(r.product.id)}">
            <div class="cart-row-name">${UI.esc(r.product.name)}<span class="muted">${UI.money(r.price * r.qty)}</span></div>
            <button type="button" data-step="-1">−</button>
            <input type="number" inputmode="numeric" min="1" value="${r.qty}" />
            <button type="button" data-step="1">+</button>
            <button type="button" class="cart-drop" title="Убрать">✕</button>
          </div>`).join('')}
        <div class="discount-row">
          <label>Скидка на чек</label>
          <div class="discount-controls">
            <input type="number" inputmode="decimal" id="discountInput" min="0" value="${discountValue}" />
            <div class="discount-toggle">
              <button type="button" class="dtype ${discountType === 'percent' ? 'active' : ''}" data-type="percent">%</button>
              <button type="button" class="dtype ${discountType === 'fixed' ? 'active' : ''}" data-type="fixed">с</button>
            </div>
          </div>
        </div>
        <div class="segmented pay-row">${Object.entries(PAYMENTS).map(([k, v]) => `<button type="button" class="seg ${payment === k ? 'active' : ''}" data-pay="${k}">${v}</button>`).join('')}</div>
        <div class="cart-summary">${summary(t)}</div>`;
      const update = () => { renderList(); renderCart(); };
      el.querySelectorAll('.cart-row').forEach((row) => {
        const id = row.dataset.id;
        row.querySelectorAll('[data-step]').forEach((b) => b.addEventListener('click', () => { setQty(id, cart.get(id) + Number(b.dataset.step)); update(); }));
        row.querySelector('input').addEventListener('change', (e) => { setQty(id, Number(e.target.value)); update(); });
        row.querySelector('.cart-drop').addEventListener('click', () => { cart.delete(id); update(); });
      });
      el.querySelector('#discountInput').addEventListener('input', (e) => {
        discountValue = Math.max(0, safeNumber(e.target.value));
        el.querySelector('.cart-summary').innerHTML = summary(calcOrder(lines(), { type: discountType, value: discountValue }));
      });
      el.querySelectorAll('.dtype').forEach((b) => b.addEventListener('click', () => { discountType = b.dataset.type; renderCart(); }));
      el.querySelectorAll('[data-pay]').forEach((b) => b.addEventListener('click', () => { payment = b.dataset.pay; renderCart(); }));
    }

    wrap.querySelector('#sellSearch').addEventListener('input', renderList);
    renderList();
    renderCart();

    UI.modal({
      title: 'Оформить продажу', body: wrap,
      actions: [
        { label: 'Отмена', class: 'btn-ghost', onClick: (close) => close() },
        { label: 'Продать', class: 'btn-primary', onClick: async (close) => {
          if (!cart.size) { UI.toast('Выберите товар', 'error'); return; }
          // скидку берём из поля, даже если событие change ещё не сработало
          discountValue = Math.max(0, safeNumber(wrap.querySelector('#discountInput')?.value));
          const customerId = wrap.querySelector('#sellCustomer')?.value || '';
          const sales = await createOrder([...cart].map(([id, qty]) => ({ id, qty })), { type: discountType, value: discountValue }, payment, customerId);
          if (!sales) return;
          close();
          App.refresh();
          UI.modal({
            title: 'Продано ✓',
            body: `<p class="modal-text" style="white-space:pre-line">${UI.esc(receiptText(sales))}</p>`,
            actions: [
              { label: 'Готово', class: 'btn-ghost', onClick: (c) => c() },
              { label: 'Чек в WhatsApp', class: 'btn-primary', onClick: (c) => { sendReceipt(sales); c(); } }
            ]
          });
        }}
      ]
    });
  }

  async function renderHistory(filterText = '', range = 'all') {
    const listEl = document.getElementById('historyList');
    const countEl = document.getElementById('historyCount');
    if (!listEl) return;

    listEl.setAttribute('aria-busy', 'true');
    try {
      await all();
      const records = Array.isArray(_cache) ? _cache.filter((s) => s && typeof s === 'object') : [];
      let items = inRange(records, range);
      const q = String(filterText || '').trim().toLowerCase();
      if (q) items = items.filter((s) => {
        const name = String(s.productName || s.name || 'Товар').toLowerCase();
        const sku = String(s.sku || '').toLowerCase();
        return name.includes(q) || sku.includes(q);
      });

      if (countEl) countEl.textContent = `${items.length} записей`;
      if (!items.length) { listEl.innerHTML = UI.empty('Продаж пока нет', '🧾'); return; }

      const key = `${q}|${range}`;
      if (key !== lastQuery) { lastQuery = key; limit = STEP; }
      const dayTotals = new Map();
      items.forEach((s) => { const d = s.date ? UI.fmtDate(s.date) : 'Дата неизвестна'; dayTotals.set(d, (dayTotals.get(d) || 0) + s.revenue); });
      const rest = items.length - limit;
      items = items.slice(0, limit);

      const groups = new Map();
      items.forEach((s) => {
        const timestamp = toTimestamp(s.date);
        const day = timestamp ? UI.fmtDate(timestamp) : 'Дата неизвестна';
        if (!groups.has(day)) groups.set(day, []);
        groups.get(day).push(s);
      });

      listEl.innerHTML = Array.from(groups.entries()).map(([day, sales]) => {
        const dayRevenue = dayTotals.get(day) || 0;
        return `<div class="history-group"><div class="history-day"><span>${UI.esc(day)}</span><span class="accent">${UI.money(dayRevenue)}</span></div>${sales.map((s) => {
          const name = String(s.productName || s.name || 'Товар');
          const timestamp = toTimestamp(s.date);
          const discountAmount = Math.max(0, safeNumber(s.discountAmount));
          const discountLabel = discountAmount > 0 ? (s.discountType === 'percent' ? `−${safeNumber(s.discountValue)}%` : `−${UI.money(discountAmount)}`) : '';
          const isReturn = s.type === 'return';
          const qty = Math.abs(safeNumber(s.qty));
          const price = Math.max(0, safeNumber(s.price));
          const revenue = safeNumber(s.revenue);
          const profit = safeNumber(s.profit);
          const id = typeof s.id === 'string' || typeof s.id === 'number' ? String(s.id) : '';
          return `<div class="history-item glass" data-id="${UI.esc(id)}">
            <div class="hi-main"><div class="hi-name">${isReturn ? '↩ Возврат · ' : ''}${UI.esc(name)}</div><div class="hi-meta">${timestamp ? UI.fmtTime(timestamp) : '--:--'} · ${UI.num(qty)} шт × ${UI.money(price)}${discountLabel ? `<span class="discount-badge">${UI.esc(discountLabel)}</span>` : ''}${payName(s.payment) ? ` · ${payName(s.payment)}` : ''}</div></div>
            <div class="hi-side"><div class="hi-rev ${isReturn ? 'neg' : ''}">${UI.money(revenue)}</div><div class="hi-profit ${profit < 0 ? 'neg' : 'accent'}">${profit >= 0 ? '+' : ''}${UI.money(profit)}</div></div>
            ${id && !isReturn ? `<button type="button" class="hi-receipt" data-receipt="${UI.esc(id)}" title="Чек в WhatsApp">🧾</button>` : ''}
            ${id && !isReturn ? `<button type="button" class="hi-del" data-del="${UI.esc(id)}" title="Удалить">✕</button>` : ''}
          </div>`;
        }).join('')}</div>`;
      }).join('');

      if (rest > 0) {
        listEl.insertAdjacentHTML('beforeend', `<button type="button" class="btn-secondary history-more">Показать ещё (${rest})</button>`);
        listEl.querySelector('.history-more').addEventListener('click', () => { limit += STEP; renderHistory(filterText, range); });
      }

      listEl.querySelectorAll('[data-receipt]').forEach((b) => b.addEventListener('click', () => {
        const sale = _cache.find((s) => String(s.id) === b.dataset.receipt);
        if (sale) sendReceipt(sale.orderId ? _cache.filter((s) => s.orderId === sale.orderId) : [sale]);
      }));
      listEl.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', () => confirmRemove(b.dataset.del)));
    } catch (error) {
      console.error('[PRIME MOTO] Ошибка истории продаж:', error);
      if (countEl) countEl.textContent = 'Ошибка загрузки';
      listEl.innerHTML = `<div class="empty-state"><div class="empty-icon">⚠️</div><p>Не удалось загрузить историю.</p><button type="button" class="btn-primary small" id="historyRetry">Повторить</button></div>`;
      listEl.querySelector('#historyRetry')?.addEventListener('click', () => renderHistory(filterText, range));
    } finally {
      listEl.removeAttribute('aria-busy');
    }
  }

  return { all, cache, createOrder, payName, sendText, remove, returnSale, inRange, openSell, renderHistory, toTimestamp };
})();
