const Inventory = (() => {
  async function movements() {
    return (await DB.getAll(DB.STORES.movements)).filter(Boolean).sort((a, b) => (b.date || 0) - (a.date || 0));
  }
  async function addAdjustment(productId, quantity, reason = 'Корректировка') {
    const product = await Products.byId(productId);
    if (!product) throw new Error('Товар не найден');
    const delta = Number(quantity);
    if (!Number.isFinite(delta) || !Number.isInteger(delta) || delta === 0) throw new Error('Укажите целое ненулевое количество');
    const nextQty = (Number(product.qty) || 0) + delta;
    if (nextQty < 0) throw new Error('Корректировка сделает остаток отрицательным');
    await DB.runTransaction([DB.STORES.products, DB.STORES.movements], 'readwrite', async (tx) => {
      product.qty = nextQty;
      product.updatedAt = Date.now();
      await tx.request(DB.STORES.products, 'put', product);
      await tx.request(DB.STORES.movements, 'add', {
        id: DB.uid('mov'), productId: product.id, productName: product.name,
        type: 'adjustment', quantity: delta, cost: product.cost,
        reason, date: Date.now()
      });
    });
  }
  async function replenishment(targetDays = 14) {
    const [products, sales, purchaseOrders] = await Promise.all([Products.all(), Sales.all(), Suppliers.orders()]);
    const now = Date.now();
    const from = now - 30 * 864e5;
    const incoming = new Map();
    purchaseOrders.filter((o) => o.status !== 'received').forEach((o) => incoming.set(o.productId, (incoming.get(o.productId) || 0) + (Number(o.qty) || 0)));
    return products.map((p) => {
      const sold = sales.filter((s) => s.productId === p.id && s.date >= from && s.type !== 'return')
        .reduce((sum, s) => sum + Math.max(0, Number(s.qty) || 0), 0);
      const returned = sales.filter((s) => s.productId === p.id && s.date >= from && s.type === 'return')
        .reduce((sum, s) => sum + Math.abs(Number(s.qty) || 0), 0);
      const netDaily = Math.max(0, sold - returned) / 30;
      const stock = (Number(p.qty) || 0) + (incoming.get(p.id) || 0);
      const days = netDaily > 0 ? stock / netDaily : null;
      const recommend = netDaily > 0 ? Math.max(0, Math.ceil(netDaily * targetDays - stock)) : 0;
      return { ...p, netDaily, days, recommend, incoming: incoming.get(p.id) || 0 };
    }).filter((p) => p.recommend > 0).sort((a, b) => (a.days ?? 9999) - (b.days ?? 9999));
  }
  function openAdjustment() {
    (async () => {
      const products = await Products.all();
      if (!products.length) { UI.toast('Нет товаров для корректировки', 'warn'); return; }
      const form = document.createElement('form');
      form.className = 'product-form';
      form.innerHTML = `<div class="field"><label>Товар *</label><select name="product" class="select">${products.map((p) => `<option value="${UI.esc(p.id)}">${UI.esc(p.name)} — ${p.qty} шт</option>`).join('')}</select></div>
        <div class="field"><label>Изменение остатка *</label><input name="quantity" type="number" step="1" placeholder="+10 или -2"></div>
        <div class="field"><label>Причина</label><input name="reason" value="Инвентаризация"></div>`;
      UI.modal({ title: 'Корректировка склада', body: form, actions: [
        { label: 'Отмена', class: 'btn-ghost', onClick: (c) => c() },
        { label: 'Сохранить', class: 'btn-primary', onClick: async (c) => {
          try {
            await addAdjustment(
              form.elements.namedItem('product').value,
              Number(form.elements.namedItem('quantity').value),
              form.elements.namedItem('reason').value.trim() || 'Корректировка'
            );
            c(); UI.toast('Остаток скорректирован', 'success'); render();
          }
          catch (e) { UI.toast(e.message, 'error'); }
        } }
      ] });
    })();
  }
  async function render() {
    const [rows, replenishmentRows] = await Promise.all([movements(), replenishment()]);
    const totalValue = (await Products.all()).reduce((sum, p) => sum + (Number(p.cost) || 0) * (Number(p.qty) || 0), 0);
    document.getElementById('inventorySummary').innerHTML = [
      { icon: '📦', label: 'Движений', value: rows.length },
      { icon: '🛒', label: 'К закупке', value: replenishmentRows.length },
      { icon: '💰', label: 'Стоимость склада', value: UI.money(totalValue) }
    ].map((m) => `<div class="stat-card glass"><div class="stat-icon">${m.icon}</div><div class="stat-value">${m.value}</div><div class="stat-label muted">${m.label}</div></div>`).join('');
    const el = document.getElementById('inventoryList');
    if (!el) return;
    const names = { sale: 'Продажа', purchase: 'Закупка', return: 'Возврат', adjustment: 'Корректировка' };
    el.innerHTML = rows.length ? rows.slice(0, 100).map((m) => `<div class="history-item glass"><div class="hi-main"><div class="hi-name">${UI.esc(m.productName || 'Товар')}</div><div class="hi-meta">${UI.esc(names[m.type] || m.type)} · ${UI.fmtDate(m.date)} · ${UI.esc(m.reason || '')}</div></div><div class="hi-side"><div class="${m.quantity < 0 ? 'neg' : 'accent'}">${m.quantity > 0 ? '+' : ''}${UI.num(m.quantity)} шт</div></div></div>`).join('') : UI.empty('Движений пока нет', '📦');
  }
  function init() {
    document.getElementById('inventoryAdjustBtn')?.addEventListener('click', openAdjustment);
  }
  return { movements, addAdjustment, replenishment, openAdjustment, render, init };
})();
