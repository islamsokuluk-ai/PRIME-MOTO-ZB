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

  async function create(productId, qty, discount = { type: 'percent', value: 0 }) {
    const product = await Products.byId(productId);
    if (!product) { UI.toast('Товар не найден', 'error'); return null; }
    qty = safeNumber(qty);
    if (!Number.isInteger(qty) || qty <= 0) { UI.toast('Укажите целое количество', 'error'); return null; }
    const available = safeNumber(product.qty);
    if (qty > available) { UI.toast('Недостаточно на складе', 'error'); return null; }

    const unitPrice = Math.max(0, safeNumber(product.price));
    const unitCost = Math.max(0, safeNumber(product.cost));
    const gross = unitPrice * qty;
    let discountValue = Math.max(0, safeNumber(discount?.value));
    let discountAmount = 0;

    if (discount?.type === 'percent') {
      discountValue = Math.min(discountValue, 100);
      discountAmount = gross * discountValue / 100;
    } else {
      discountAmount = Math.min(discountValue, gross);
    }

    const revenue = Math.max(0, Math.round(gross - discountAmount));
    const cost = unitCost * qty;
    const profit = revenue - cost;
    const sale = {
      id: DB.uid('sale'),
      productId,
      productName: String(product.name || 'Товар'),
      sku: String(product.sku || ''),
      qty,
      price: unitPrice,
      cost: unitCost,
      discountType: discount?.type === 'fixed' ? 'fixed' : 'percent',
      discountValue,
      discountAmount: Math.round(discountAmount),
      revenue,
      profit,
      date: Date.now()
    };

    try {
      await DB.add(DB.STORES.sales, sale);
      await Products.decrease(productId, qty);
      return sale;
    } catch (error) {
      console.error('[PRIME MOTO] Ошибка создания продажи:', error);
      UI.toast('Не удалось сохранить продажу. Проверьте резервную копию.', 'error', 5000);
      return null;
    }
  }

  async function remove(id) {
    if (!id) return;
    await DB.remove(DB.STORES.sales, id);
  }

  function confirmRemove(id) {
    const run = async (restore, close) => {
      const sale = await DB.get(DB.STORES.sales, id);
      if (sale) {
        await remove(id);
        const back = restore && await Products.restock(sale.productId, safeNumber(sale.qty), null, false);
        UI.toast(!restore ? 'Запись удалена' : back ? 'Товар вернулся на склад' : 'Запись удалена. Товара больше нет в каталоге', 'success');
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
    const products = (await Products.all()).filter((p) => p && safeNumber(p.qty) > 0);
    if (!products.length) { UI.toast('Нет товаров в наличии', 'error'); return; }

    const wrap = document.createElement('div');
    wrap.className = 'sell-dialog';
    wrap.innerHTML = `
      <div class="search-box glass sell-search">
        <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4-4"/></svg>
        <input type="text" id="sellSearch" placeholder="Найти товар…" autocomplete="off" />
      </div>
      <div class="sell-products" id="sellProducts"></div>
      <div class="sell-cart hidden" id="sellCart"></div>`;

    let selected = preselectId ? products.find((p) => p.id === preselectId) : null;
    let qty = 1, discountType = 'percent', discountValue = 0;

    function renderList(q = '') {
      const listEl = wrap.querySelector('#sellProducts');
      if (!listEl) return;
      const needle = String(q || '').trim().toLowerCase();
      const filtered = products.filter((p) => {
        const name = String(p.name || '').toLowerCase();
        const sku = String(p.sku || '').toLowerCase();
        return !needle || name.includes(needle) || sku.includes(needle);
      });
      listEl.innerHTML = filtered.map((p) => `
        <button type="button" class="sell-item ${selected?.id === p.id ? 'active' : ''}" data-pick="${UI.esc(p.id)}">
          <div class="sell-item-name">${UI.esc(p.name)}</div>
          <div class="sell-item-meta"><span>${UI.money(p.price)}</span><span class="muted"> · ${UI.num(p.qty)} шт</span></div>
        </button>`).join('') || UI.empty('Ничего не найдено', '🔍');

      listEl.querySelectorAll('[data-pick]').forEach((b) => b.addEventListener('click', () => {
        selected = products.find((p) => p.id === b.dataset.pick) || null;
        qty = 1;
        discountValue = 0;
        renderList(wrap.querySelector('#sellSearch')?.value || '');
        renderCart();
      }));
    }

    function calcTotals() {
      if (!selected) return { gross: 0, discountAmount: 0, revenue: 0, profit: 0 };
      const unitPrice = Math.max(0, safeNumber(selected.price));
      const unitCost = Math.max(0, safeNumber(selected.cost));
      const gross = unitPrice * qty;
      let dValue = Math.max(0, safeNumber(discountValue));
      let discountAmount = discountType === 'percent' ? gross * Math.min(dValue, 100) / 100 : Math.min(dValue, gross);
      if (!Number.isFinite(discountAmount)) discountAmount = 0;
      const revenue = Math.max(0, Math.round(gross - discountAmount));
      return { gross: Math.round(gross), discountAmount: Math.round(discountAmount), revenue, profit: revenue - unitCost * qty };
    }

    function renderCart() {
      const cart = wrap.querySelector('#sellCart');
      if (!cart) return;
      if (!selected) { cart.classList.add('hidden'); cart.innerHTML = ''; return; }
      cart.classList.remove('hidden');
      qty = Math.min(Math.max(1, qty), Math.max(1, safeNumber(selected.qty)));
      const t = calcTotals();
      cart.innerHTML = `
        <div class="cart-name">${UI.esc(selected.name)}</div>
        <div class="qty-stepper">
          <button type="button" id="qtyMinus">−</button>
          <input type="number" inputmode="numeric" id="qtyInput" min="1" max="${Math.max(1, safeNumber(selected.qty))}" value="${qty}" />
          <button type="button" id="qtyPlus">+</button>
        </div>
        <div class="discount-row">
          <label>Скидка</label>
          <div class="discount-controls">
            <input type="number" inputmode="decimal" id="discountInput" min="0" step="1" value="${discountValue}" placeholder="0" />
            <div class="discount-toggle">
              <button type="button" class="dtype ${discountType === 'percent' ? 'active' : ''}" data-type="percent">%</button>
              <button type="button" class="dtype ${discountType === 'fixed' ? 'active' : ''}" data-type="fixed">с</button>
            </div>
          </div>
        </div>
        <div class="cart-summary">
          ${t.discountAmount > 0 ? `<div class="cart-line"><span>Без скидки</span><strong style="text-decoration:line-through;opacity:.6">${UI.money(t.gross)}</strong></div><div class="cart-line"><span>Скидка</span><strong class="warn">−${UI.money(t.discountAmount)}</strong></div>` : ''}
          <div class="cart-line big"><span>Выручка</span><strong>${UI.money(t.revenue)}</strong></div>
          <div class="cart-line big"><span>Прибыль</span><strong class="accent">${UI.money(t.profit)}</strong></div>
        </div>`;

      cart.querySelector('#qtyMinus')?.addEventListener('click', () => { qty = Math.max(1, qty - 1); renderCart(); });
      cart.querySelector('#qtyPlus')?.addEventListener('click', () => { qty = Math.min(Math.max(1, safeNumber(selected.qty)), qty + 1); renderCart(); });
      cart.querySelector('#qtyInput')?.addEventListener('change', (e) => { qty = Math.min(Math.max(1, safeNumber(selected.qty)), Math.max(1, safeNumber(e.target.value))); renderCart(); });
      cart.querySelector('#discountInput')?.addEventListener('change', (e) => { discountValue = Math.max(0, safeNumber(e.target.value)); renderCart(); });
      cart.querySelectorAll('.dtype').forEach((b) => b.addEventListener('click', () => { discountType = b.dataset.type === 'fixed' ? 'fixed' : 'percent'; renderCart(); }));
    }

    renderList();
    renderCart();

    UI.modal({
      title: 'Оформить продажу', body: wrap,
      actions: [
        { label: 'Отмена', class: 'btn-ghost', onClick: (close) => close() },
        { label: 'Продать', class: 'btn-primary', onClick: async (close) => {
          if (!selected) { UI.toast('Выберите товар', 'error'); return; }
          const sale = await create(selected.id, qty, { type: discountType, value: discountValue });
          if (sale) { close(); UI.toast(sale.discountAmount > 0 ? `Продано на ${UI.money(sale.revenue)} (скидка ${UI.money(sale.discountAmount)})` : `Продано на ${UI.money(sale.revenue)}`, 'success'); App.refresh(); }
        }}
      ]
    });
    wrap.querySelector('#sellSearch')?.addEventListener('input', (e) => renderList(e.target.value));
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
          const qty = Math.max(0, safeNumber(s.qty));
          const price = Math.max(0, safeNumber(s.price));
          const revenue = safeNumber(s.revenue);
          const profit = safeNumber(s.profit);
          const id = typeof s.id === 'string' || typeof s.id === 'number' ? String(s.id) : '';
          return `<div class="history-item glass" data-id="${UI.esc(id)}">
            <div class="hi-main"><div class="hi-name">${UI.esc(name)}</div><div class="hi-meta">${timestamp ? UI.fmtTime(timestamp) : '--:--'} · ${UI.num(qty)} шт × ${UI.money(price)}${discountLabel ? `<span class="discount-badge">${UI.esc(discountLabel)}</span>` : ''}</div></div>
            <div class="hi-side"><div class="hi-rev">${UI.money(revenue)}</div><div class="hi-profit accent">${profit >= 0 ? '+' : ''}${UI.money(profit)}</div></div>
            ${id ? `<button type="button" class="hi-del" data-del="${UI.esc(id)}" title="Удалить">✕</button>` : ''}
          </div>`;
        }).join('')}</div>`;
      }).join('');

      if (rest > 0) {
        listEl.insertAdjacentHTML('beforeend', `<button type="button" class="btn-secondary history-more">Показать ещё (${rest})</button>`);
        listEl.querySelector('.history-more').addEventListener('click', () => { limit += STEP; renderHistory(filterText, range); });
      }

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

  return { all, cache, create, remove, inRange, openSell, renderHistory, toTimestamp };
})();
