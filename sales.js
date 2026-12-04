/* ============================================================
   PRIME MOTO CRM — Модуль продаж
   Продажа, история, автоматический расчёт прибыли/выручки.
   + Система скидок при продаже
   ============================================================ */

const Sales = (() => {

  let _cache = [];

  async function all() {
    _cache = await DB.getAll(DB.STORES.sales);
    _cache.sort((a, b) => b.date - a.date);
    return _cache;
  }

  function cache() { return _cache; }

  /* ---- Создание продажи (с поддержкой скидки) ---- */
  async function create(productId, qty, discount = { type: 'percent', value: 0 }) {
    if (!Team.can('sell')) { UI.toast('Нет доступа к оформлению продаж', 'warn'); return null; }
    const product = await Products.byId(productId);
    if (!product) { UI.toast('Товар не найден', 'error'); return null; }
    qty = Number(qty) || 0;
    if (qty <= 0) { UI.toast('Укажите количество', 'error'); return null; }
    if (qty > product.qty) { UI.toast('Недостаточно на складе', 'error'); return null; }

    const unitPrice = Number(product.price) || 0;
    const unitCost  = Number(product.cost)  || 0;
    const gross     = unitPrice * qty;

    let discountValue = Math.max(0, Number(discount.value) || 0);
    let discountAmount = 0;

    if (discount.type === 'percent') {
      discountValue = Math.min(discountValue, 100);
      discountAmount = gross * (discountValue / 100);
    } else {
      discountAmount = Math.min(discountValue, gross);
    }

    const revenue = Math.max(0, Math.round(gross - discountAmount));
    const cost    = unitCost * qty;
    const profit  = revenue - cost;

    const sale = {
      id: DB.uid('sale'),
      productId,
      productName: product.name,
      sku: product.sku,
      qty,
      price: unitPrice,
      cost: unitCost,
      discountType: discount.type || 'percent',
      discountValue: discountValue,
      discountAmount: Math.round(discountAmount),
      revenue,
      profit,
      returnedQty: 0,
      returnedRevenue: 0,
      returnedProfit: 0,
      soldBy: Team.current()?.name || 'Владелец',
      date: Date.now()
    };

    await DB.add(DB.STORES.sales, sale);
    await Products.decrease(productId, qty);
    return sale;
  }

  async function remove(id) {
    if (!Team.can('manageFinance')) throw new Error('Удалять продажи может администратор или владелец.');
    const sale = await DB.get(DB.STORES.sales, id);
    if (sale?.productId) {
      const restockQty = Math.max(0, (Number(sale.qty) || 0) - (Number(sale.returnedQty) || 0));
      if (restockQty) await Products.restock(sale.productId, restockQty);
    }
    const linkedReturns = await DB.getAll(DB.STORES.returns);
    for (const row of linkedReturns.filter((x) => x.saleId === id)) await DB.remove(DB.STORES.returns, row.id);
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
      from = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    }
    return sales.filter((s) => s.date >= from);
  }

  /* =========================================================
     ДИАЛОГ ПРОДАЖИ
     ========================================================= */

  async function openSell(preselectId = null) {
    if (!Team.can('sell')) { UI.toast('Нет доступа к оформлению продаж', 'warn'); return; }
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
    let discountType = 'percent';
    let discountValue = 0;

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
          discountValue = 0;
          renderList(wrap.querySelector('#sellSearch').value);
          renderCart();
        }));
    }

    function calcTotals() {
      if (!selected) return { gross: 0, discountAmount: 0, revenue: 0, profit: 0 };

      const unitPrice = Number(selected.price) || 0;
      const unitCost  = Number(selected.cost)  || 0;
      const gross     = unitPrice * qty;

      let dValue = Math.max(0, Number(discountValue) || 0);
      let discountAmount = 0;

      if (discountType === 'percent') {
        dValue = Math.min(dValue, 100);
        discountAmount = gross * (dValue / 100);
      } else {
        discountAmount = Math.min(dValue, gross);
      }

      const revenue = Math.max(0, Math.round(gross - discountAmount));
      const profit  = revenue - (unitCost * qty);

      return {
        gross: Math.round(gross),
        discountAmount: Math.round(discountAmount),
        revenue,
        profit
      };
    }

    function renderCart() {
      const cart = wrap.querySelector('#sellCart');
      if (!selected) { cart.classList.add('hidden'); return; }
      cart.classList.remove('hidden');
      qty = Math.min(qty, selected.qty);

      const t = calcTotals();

      cart.innerHTML = `
        <div class="cart-name">${UI.esc(selected.name)}</div>

        <div class="qty-stepper">
          <button type="button" id="qtyMinus">−</button>
          <input type="number" id="qtyInput" min="1" max="${selected.qty}" value="${qty}" />
          <button type="button" id="qtyPlus">+</button>
        </div>

        <div class="discount-row">
          <label>Скидка</label>
          <div class="discount-controls">
            <input type="number" id="discountInput" min="0" step="1"
                   value="${discountValue}" placeholder="0" />
            <div class="discount-toggle">
              <button type="button" class="dtype ${discountType === 'percent' ? 'active' : ''}" data-type="percent">%</button>
              <button type="button" class="dtype ${discountType === 'fixed' ? 'active' : ''}" data-type="fixed">сом</button>
            </div>
          </div>
        </div>

        <div class="cart-summary">
          ${t.discountAmount > 0 ? `
            <div class="cart-line">
              <span>Без скидки</span>
              <strong style="text-decoration:line-through;opacity:.6">${UI.money(t.gross)}</strong>
            </div>
            <div class="cart-line">
              <span>Скидка</span>
              <strong class="warn">−${UI.money(t.discountAmount)}</strong>
            </div>
          ` : ''}
          <div class="cart-line big">
            <span>Выручка</span>
            <strong>${UI.money(t.revenue)}</strong>
          </div>
          ${Team.can('manageFinance') ? `<div class="cart-line big">
            <span>Прибыль</span>
            <strong class="accent">${UI.money(t.profit)}</strong>
          </div>` : ''}
        </div>
      `;

      cart.querySelector('#qtyMinus').onclick = () => { qty = Math.max(1, qty - 1); renderCart(); };
      cart.querySelector('#qtyPlus').onclick  = () => { qty = Math.min(selected.qty, qty + 1); renderCart(); };
      cart.querySelector('#qtyInput').oninput = (e) => {
        qty = Math.max(1, Math.min(selected.qty, Number(e.target.value) || 1));
      };
      cart.querySelector('#qtyInput').onblur = () => renderCart();

      const discInput = cart.querySelector('#discountInput');
      discInput.oninput = (e) => {
        discountValue = Math.max(0, Number(e.target.value) || 0);
      };
      discInput.onblur = () => renderCart();

      cart.querySelectorAll('.dtype').forEach((btn) => {
        btn.onclick = () => {
          discountType = btn.dataset.type;
          renderCart();
        };
      });
    }

    renderList();
    renderCart();

    UI.modal({
      title: 'Оформить продажу',
      body: wrap,
      actions: [
        { label: 'Отмена', class: 'btn-ghost', onClick: (c) => c() },
        {
          label: 'Продать', class: 'btn-primary',
          onClick: async (close) => {
            if (!selected) { UI.toast('Выберите товар', 'error'); return; }
            const sale = await create(selected.id, qty, {
              type: discountType,
              value: discountValue
            });
            if (sale) {
              const msg = sale.discountAmount > 0
                ? `Продано на ${UI.money(sale.revenue)} (скидка ${UI.money(sale.discountAmount)})`
                : `Продано на ${UI.money(sale.revenue)}`;
              UI.toast(msg, 'success');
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

    const groups = {};
    items.forEach((s) => {
      const key = UI.fmtDate(s.date);
      (groups[key] = groups[key] || []).push(s);
    });

    listEl.innerHTML = Object.entries(groups).map(([day, sales]) => {
      const dayRevenue = sales.reduce((a, s) => a + Math.max(0, s.revenue - (s.returnedRevenue || 0)), 0);
      return `
        <div class="history-group">
          <div class="history-day">
            <span>${day}</span>
            <span class="accent">${UI.money(dayRevenue)}</span>
          </div>
          ${sales.map((s) => {
            const hasDiscount = (s.discountAmount || 0) > 0;
            const discountLabel = hasDiscount
              ? (s.discountType === 'percent'
                  ? `−${s.discountValue}%`
                  : `−${UI.money(s.discountAmount)}`)
              : '';

            return `
              <div class="history-item glass" data-id="${s.id}">
                <div class="hi-main">
                  <div class="hi-name">${UI.esc(s.productName)}</div>
                  <div class="hi-meta">
                    ${UI.fmtTime(s.date)} · ${UI.num(s.qty)} шт × ${UI.money(s.price)}
                    ${hasDiscount ? `<span class="discount-badge">${discountLabel}</span>` : ''}
                    ${(s.returnedQty || 0) > 0 ? `<span class="discount-badge">Возврат: ${UI.num(s.returnedQty)} шт</span>` : ''}
                  </div>
                </div>
                <div class="hi-side">
                  <div class="hi-rev">${UI.money(Math.max(0, s.revenue - (s.returnedRevenue || 0)))}</div>
                  ${Team.can('manageFinance') ? `<div class="hi-profit accent">+${UI.money(s.profit - (s.returnedProfit || 0))}</div>` : ''}
                </div>
                ${Team.can('manageFinance') ? `<button class="hi-del" data-del="${s.id}" title="Удалить">✕</button>` : ''}
              </div>
            `;
          }).join('')}
        </div>
      `;
    }).join('');

    listEl.querySelectorAll('[data-del]').forEach((b) =>
      b.addEventListener('click', () => {
        UI.confirm('Удалить продажу из истории? Не возвращённый товар будет добавлен обратно на склад.', async () => {
          await remove(b.dataset.del);
          UI.toast('Запись удалена', 'success');
          App.refresh();
        }, 'Удалить');
      }));
  }

  return { all, cache, create, remove, inRange, openSell, renderHistory };
})();
