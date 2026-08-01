/* ============================================================
   PRIME MOTO CRM — Модуль продаж
   Продажа, история, автоматический расчёт прибыли/выручки.
   ============================================================ */

const Sales = (() => {

  let _cache = [];

  async function all() {
    _cache = await DB.getAll(DB.STORES.sales);
    _cache.sort((a, b) => b.date - a.date);
    return _cache;
  }

  function cache() { return _cache; }

  /* ---- Создание продажи ---- */
  async function create(productId, qty) {
    const product = await Products.byId(productId);
    if (!product) { UI.toast('Товар не найден', 'error'); return null; }
    qty = Number(qty) || 0;
    if (qty <= 0) { UI.toast('Укажите количество', 'error'); return null; }
    if (qty > product.qty) { UI.toast('Недостаточно на складе', 'error'); return null; }

    const revenue = product.price * qty;
    const cost = product.cost * qty;
    const profit = revenue - cost;

    const sale = {
      id: DB.uid('sale'),
      productId,
      productName: product.name,
      sku: product.sku,
      qty,
      price: product.price,
      cost: product.cost,
      revenue,
      profit,
      date: Date.now()
    };

    await DB.add(DB.STORES.sales, sale);
    await Products.decrease(productId, qty);
    return sale;
  }

  async function remove(id) {
    await DB.remove(DB.STORES.sales, id);
  }

  /* ---- Фильтрация по периоду ---- */
  function inRange(sales, range) {
    if (range === 'all') return sales;
    const now = new Date();
    let from;
    if (range === 'today') {
      from = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    } else if (range === 'week') {
      from = now.getTime() - 7 * 864e5;
    } else if (range === 'month') {
      from = now.getTime() - 30 * 864e5;
    }
    return sales.filter((s) => s.date >= from);
  }

  /* =========================================================
     ДИАЛОГ ПРОДАЖИ
     ========================================================= */

  async function openSell(preselectId = null) {
    const products = (await Products.all()).filter((p) => p.qty > 0);

    if (!products.length) {
      UI.toast('Нет товаров в наличии', 'error');
      return;
    }

    const wrap = document.createElement('div');
    wrap.className = 'sell-dialog';
    wrap.innerHTML = `
      <div class="search-box glass sell-search">
        <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4-4"/></svg>
        <input type="text" id="sellSearch" placeholder="Найти товар…" />
      </div>
      <div class="sell-products" id="sellProducts"></div>
      <div class="sell-cart hidden" id="sellCart"></div>
    `;

    let selected = preselectId ? products.find((p) => p.id === preselectId) : null;
    let qty = 1;

    function renderList(q = '') {
      const listEl = wrap.querySelector('#sellProducts');
      const filtered = products.filter((p) =>
        p.name.toLowerCase().includes(q.toLowerCase()) ||
        (p.sku || '').toLowerCase().includes(q.toLowerCase()));
      listEl.innerHTML = filtered.map((p) => `
        <button class="sell-item ${selected?.id === p.id ? 'active' : ''}" data-pick="${p.id}">
          <div class="sell-item-name">${UI.esc(p.name)}</div>
          <div class="sell-item-meta">
            <span>${UI.money(p.price)}</span>
            <span class="muted">· ${UI.num(p.qty)} шт</span>
          </div>
        </button>
      `).join('') || UI.empty('Ничего не найдено', '🔍');

      listEl.querySelectorAll('[data-pick]').forEach((b) =>
        b.addEventListener('click', () => {
          selected = products.find((p) => p.id === b.dataset.pick);
          qty = 1;
          renderList(wrap.querySelector('#sellSearch').value);
          renderCart();
        }));
    }

    function renderCart() {
      const cart = wrap.querySelector('#sellCart');
      if (!selected) { cart.classList.add('hidden'); return; }
      cart.classList.remove('hidden');
      qty = Math.min(qty, selected.qty);
      const revenue = selected.price * qty;
      const profit = (selected.price - selected.cost) * qty;
      cart.innerHTML = `
        <div class="cart-name">${UI.esc(selected.name)}</div>
        <div class="qty-stepper">
          <button type="button" id="qtyMinus">−</button>
          <input type="number" id="qtyInput" min="1" max="${selected.qty}" value="${qty}" />
          <button type="button" id="qtyPlus">+</button>
        </div>
        <div class="cart-summary">
          <div><span class="muted">Выручка</span><strong>${UI.money(revenue)}</strong></div>
          <div><span class="muted">Прибыль</span><strong class="accent">${UI.money(profit)}</strong></div>
        </div>
      `;
      cart.querySelector('#qtyMinus').onclick = () => { qty = Math.max(1, qty - 1); renderCart(); };
      cart.querySelector('#qtyPlus').onclick = () => { qty = Math.min(selected.qty, qty + 1); renderCart(); };
      cart.querySelector('#qtyInput').oninput = (e) => {
        qty = Math.max(1, Math.min(selected.qty, Number(e.target.value) || 1));
      };
      cart.querySelector('#qtyInput').onblur = () => renderCart();
    }

    renderList();
    renderCart();

    const m = UI.modal({
      title: 'Оформить продажу',
      body: wrap,
      actions: [
        { label: 'Отмена', class: 'btn-ghost', onClick: (c) => c() },
        {
          label: 'Продать', class: 'btn-primary',
          onClick: async (close) => {
            if (!selected) { UI.toast('Выберите товар', 'error'); return; }
            const sale = await create(selected.id, qty);
            if (sale) {
              UI.toast(`Продано на ${UI.money(sale.revenue)}`, 'success');
              close();
              App.refresh();
            }
          }
        }
      ]
    });

    wrap.querySelector('#sellSearch').addEventListener('input', (e) => renderList(e.target.value));
  }

  /* =========================================================
     РЕНДЕР ИСТОРИИ
     ========================================================= */

  async function renderHistory(filterText = '', range = 'all') {
    await all();
    const listEl = document.getElementById('historyList');
    const countEl = document.getElementById('historyCount');

    let items = inRange(_cache, range);
    const q = filterText.trim().toLowerCase();
    if (q) {
      items = items.filter((s) =>
        s.productName.toLowerCase().includes(q) ||
        (s.sku || '').toLowerCase().includes(q));
    }

    if (countEl) countEl.textContent = `${items.length} записей`;

    if (!items.length) {
      listEl.innerHTML = UI.empty('Продаж пока нет', '🧾');
      return;
    }

    // Группировка по дням
    const groups = {};
    items.forEach((s) => {
      const key = UI.fmtDate(s.date);
      (groups[key] = groups[key] || []).push(s);
    });

    listEl.innerHTML = Object.entries(groups).map(([day, sales]) => {
      const dayRevenue = sales.reduce((a, s) => a + s.revenue, 0);
      return `
        <div class="history-group">
          <div class="history-day">
            <span>${day}</span>
            <span class="accent">${UI.money(dayRevenue)}</span>
          </div>
          ${sales.map((s) => `
            <div class="history-item glass" data-id="${s.id}">
              <div class="hi-main">
                <div class="hi-name">${UI.esc(s.productName)}</div>
                <div class="hi-meta">${UI.fmtTime(s.date)} · ${UI.num(s.qty)} шт × ${UI.money(s.price)}</div>
              </div>
              <div class="hi-side">
                <div class="hi-rev">${UI.money(s.revenue)}</div>
                <div class="hi-profit accent">+${UI.money(s.profit)}</div>
              </div>
              <button class="hi-del" data-del="${s.id}" title="Удалить">✕</button>
            </div>
          `).join('')}
        </div>
      `;
    }).join('');

    listEl.querySelectorAll('[data-del]').forEach((b) =>
      b.addEventListener('click', () => {
        UI.confirm('Удалить эту продажу из истории?', async () => {
          await remove(b.dataset.del);
          UI.toast('Запись удалена', 'success');
          App.refresh();
        }, 'Удалить');
      }));
  }

  return { all, cache, create, remove, inRange, openSell, renderHistory };
})();
