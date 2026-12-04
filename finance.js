/* ============================================================
   PRIME MOTO CRM 2.0 — Расходы, возвраты и чистая прибыль
   ============================================================ */
const Finance = (() => {
  async function expenses() {
    const rows = await DB.getAll(DB.STORES.expenses);
    return rows.sort((a, b) => b.date - a.date);
  }
  async function returns() {
    const rows = await DB.getAll(DB.STORES.returns);
    return rows.sort((a, b) => b.date - a.date);
  }
  async function addExpense({ title, category, amount, note }) {
    if (!Team.can('manageFinance')) throw new Error('Нет доступа к финансовым операциям.');
    const value = Number(amount);
    if (!title?.trim() || !Number.isFinite(value) || value <= 0) throw new Error('Укажите название и сумму больше нуля.');
    const row = {
      id: DB.uid('exp'), title: title.trim(), category: category || 'Прочее',
      amount: Math.round(value), note: (note || '').trim(), date: Date.now(),
      employeeId: Team.current()?.id || null, employeeName: Team.current()?.name || 'Владелец'
    };
    await DB.add(DB.STORES.expenses, row);
    return row;
  }
  async function removeExpense(id) { if (!Team.can('manageFinance')) throw new Error('Нет доступа к финансовым операциям.'); await DB.remove(DB.STORES.expenses, id); }

  async function returnSale(saleId, qty, reason = '') {
    if (!Team.can('manageFinance')) throw new Error('Оформлять возвраты может администратор или владелец.');
    const sale = await DB.get(DB.STORES.sales, saleId);
    if (!sale) throw new Error('Продажа не найдена.');
    const sold = Number(sale.qty) || 0;
    const already = Number(sale.returnedQty) || 0;
    const remaining = sold - already;
    qty = Math.floor(Number(qty) || 0);
    if (qty < 1 || qty > remaining) throw new Error(`Можно вернуть от 1 до ${remaining} шт.`);

    // Распределяем остаток суммы, чтобы несколько частичных возвратов
    // в итоге не дали переплату из-за округления.
    const revenueLeft = Math.max(0, (Number(sale.revenue) || 0) - (Number(sale.returnedRevenue) || 0));
    const profitLeft = (Number(sale.profit) || 0) - (Number(sale.returnedProfit) || 0);
    const refund = qty === remaining ? revenueLeft : Math.round(revenueLeft * qty / remaining);
    const profitReversal = qty === remaining ? profitLeft : Math.round(profitLeft * qty / remaining);
    const record = {
      id: DB.uid('ret'), saleId, productId: sale.productId,
      productName: sale.productName, qty, amount: refund,
      profitReversal, reason: (reason || '').trim(), date: Date.now(),
      employeeName: Team.current()?.name || 'Владелец'
    };
    sale.returnedQty = already + qty;
    sale.returnedRevenue = (Number(sale.returnedRevenue) || 0) + refund;
    sale.returnedProfit = (Number(sale.returnedProfit) || 0) + profitReversal;
    await DB.put(DB.STORES.sales, sale);
    if (sale.productId) {
      const product = await Products.byId(sale.productId);
      if (product) await Products.restock(sale.productId, qty);
    }
    await DB.add(DB.STORES.returns, record);
    return record;
  }

  async function summary(range = 'month') {
    const [sales, expenseRows] = await Promise.all([Sales.all(), expenses()]);
    const scopedSales = Sales.inRange(sales, range);
    const from = rangeStart(range);
    const scopedExpenses = from === null ? expenseRows : expenseRows.filter((x) => x.date >= from);
    const revenue = scopedSales.reduce((a, s) => a + Math.max(0, (Number(s.revenue) || 0) - (Number(s.returnedRevenue) || 0)), 0);
    const profit = scopedSales.reduce((a, s) => a + (Number(s.profit) || 0) - (Number(s.returnedProfit) || 0), 0);
    const expenseTotal = scopedExpenses.reduce((a, x) => a + (Number(x.amount) || 0), 0);
    return { revenue, profit, expenses: expenseTotal, net: profit - expenseTotal, sales: scopedSales.length };
  }
  function rangeStart(range) {
    const now = new Date();
    if (range === 'all') return null;
    if (range === 'today') return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    if (range === 'week') return Date.now() - 7 * 864e5;
    if (range === 'month') return new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    return null;
  }

  function bind() {
    document.getElementById('addExpenseBtn')?.addEventListener('click', openExpenseForm);
    document.getElementById('financeRange')?.querySelectorAll('[data-range]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#financeRange [data-range]').forEach((x) => x.classList.remove('active'));
        btn.classList.add('active'); render(btn.dataset.range);
      });
    });
  }

  async function openExpenseForm() {
    if (!Team.can('manageFinance')) { UI.toast('Нет доступа к расходам', 'warn'); return; }
    const form = document.createElement('form');
    form.className = 'stack-form';
    form.innerHTML = `
      <div class="field"><label>Название расхода *</label><input name="title" required maxlength="80" placeholder="Например, аренда помещения"></div>
      <div class="field"><label>Категория</label><select name="category"><option>Аренда</option><option>Зарплата</option><option>Доставка</option><option>Реклама</option><option>Коммунальные услуги</option><option>Ремонт</option><option>Прочее</option></select></div>
      <div class="field"><label>Сумма (сом) *</label><input name="amount" type="number" min="1" step="1" required placeholder="0"></div>
      <div class="field"><label>Комментарий</label><textarea name="note" rows="2" maxlength="250" placeholder="Необязательно"></textarea></div>`;
    UI.modal({ title: 'Добавить расход', body: form, actions: [
      { label: 'Отмена', class: 'btn-ghost', onClick: (close) => close() },
      { label: 'Сохранить расход', class: 'btn-primary', onClick: async (close) => {
        if (!form.reportValidity()) return;
        try { await addExpense({ title: form.elements.namedItem('title').value, category: form.elements.namedItem('category').value, amount: form.elements.namedItem('amount').value, note: form.elements.namedItem('note').value }); close(); UI.toast('Расход сохранён', 'success'); render(); App.refresh(); }
        catch (e) { UI.toast(e.message, 'error'); }
      } }
    ] });
  }

  function openReturnForm(saleId) {
    if (!Team.can('manageFinance')) { UI.toast('Оформлять возврат может администратор', 'warn'); return; }
    (async () => {
      const sale = await DB.get(DB.STORES.sales, saleId);
      if (!sale) return;
      const remaining = Math.max(0, (Number(sale.qty) || 0) - (Number(sale.returnedQty) || 0));
      if (!remaining) { UI.toast('Эта продажа уже возвращена полностью', 'info'); return; }
      const form = document.createElement('form'); form.className = 'stack-form';
      form.innerHTML = `
        <p class="modal-text"><strong>${UI.esc(sale.productName)}</strong><br><span class="muted">Продано: ${UI.num(sale.qty)} шт · Осталось вернуть: ${remaining} шт</span></p>
        <div class="field"><label>Количество к возврату</label><input name="qty" type="number" min="1" max="${remaining}" step="1" value="1" required></div>
        <div class="field"><label>Причина</label><select name="reason"><option>Не подошёл товар</option><option>Брак</option><option>Ошибка продажи</option><option>Другое</option></select></div>`;
      UI.modal({ title: 'Оформить возврат', body: form, actions: [
        { label: 'Отмена', class: 'btn-ghost', onClick: (close) => close() },
        { label: 'Подтвердить возврат', class: 'btn-primary', onClick: async (close) => {
          if (!form.reportValidity()) return;
          try { const row = await returnSale(saleId, form.elements.namedItem('qty').value, form.elements.namedItem('reason').value); close(); UI.toast(`Возврат ${UI.money(row.amount)} оформлен`, 'success'); render(); App.refresh(); }
          catch (e) { UI.toast(e.message, 'error'); }
        } }
      ] });
    })();
  }

  async function render(range = 'month') {
    const statsEl = document.getElementById('financeStats');
    if (!statsEl) return;
    const canManage = Team.can('manageFinance');
    const data = await summary(range);
    const cards = [
      ['Выручка', data.revenue, '💳'], ['Валовая прибыль', data.profit, '📈'],
      ['Расходы', data.expenses, '🧾'], ['Чистая прибыль', data.net, '✨']
    ];
    statsEl.innerHTML = cards.map(([label, value, icon], i) => `
      <div class="stat-card glass ${i === 3 ? 'net-card' : ''}"><div class="stat-icon">${icon}</div>
      <div class="stat-value">${UI.money(value)}</div><div class="stat-label muted">${label}</div></div>`).join('');

    const [expenseRows, returnRows, sales] = await Promise.all([expenses(), returns(), Sales.all()]);
    const expenseEl = document.getElementById('expensesList');
    expenseEl.innerHTML = expenseRows.length ? expenseRows.slice(0, 30).map((x) => `
      <div class="finance-row"><div class="finance-row-main"><strong>${UI.esc(x.title)}</strong><span class="muted">${UI.esc(x.category)} · ${UI.fmtDate(x.date)} · ${UI.esc(x.employeeName || '')}</span>${x.note ? `<small>${UI.esc(x.note)}</small>` : ''}</div>
      <div class="finance-row-side"><strong class="warn">−${UI.money(x.amount)}</strong>${canManage ? `<button class="mini-danger" data-expense-del="${x.id}" aria-label="Удалить расход">×</button>` : ''}</div></div>`).join('') : UI.empty('Расходов пока нет', '🧾');
    expenseEl.querySelectorAll('[data-expense-del]').forEach((b) => b.addEventListener('click', () => UI.confirm('Удалить этот расход?', async () => { await removeExpense(b.dataset.expenseDel); render(range); }, 'Удалить')));

    const returnEl = document.getElementById('returnsList');
    returnEl.innerHTML = returnRows.length ? returnRows.slice(0, 20).map((x) => `
      <div class="finance-row"><div class="finance-row-main"><strong>${UI.esc(x.productName)}</strong><span class="muted">${UI.fmtDate(x.date)} · ${UI.num(x.qty)} шт · ${UI.esc(x.reason || 'Без причины')}</span></div><div class="finance-row-side"><strong class="warn">−${UI.money(x.amount)}</strong></div></div>`).join('') : UI.empty('Возвратов пока нет', '↩️');

    const candidates = sales.filter((s) => (Number(s.returnedQty) || 0) < (Number(s.qty) || 0)).slice(0, 15);
    const candidateEl = document.getElementById('returnCandidates');
    candidateEl.innerHTML = candidates.length ? candidates.map((s) => {
      const left = s.qty - (s.returnedQty || 0);
      return `<div class="finance-row"><div class="finance-row-main"><strong>${UI.esc(s.productName)}</strong><span class="muted">${UI.fmtDate(s.date)} · можно вернуть ${UI.num(left)} шт</span></div><button class="btn-secondary small" data-return="${s.id}" ${canManage ? '' : 'disabled'}>Возврат</button></div>`;
    }).join('') : UI.empty('Нет продаж, доступных для возврата', '✅');
    candidateEl.querySelectorAll('[data-return]').forEach((b) => b.addEventListener('click', () => openReturnForm(b.dataset.return)));
    const addBtn = document.getElementById('addExpenseBtn'); if (addBtn) addBtn.hidden = !canManage;
  }

  return { expenses, returns, addExpense, removeExpense, returnSale, summary, bind, render };
})();
