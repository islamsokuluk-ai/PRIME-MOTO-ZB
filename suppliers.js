const Suppliers = (() => {
  async function all() {
    return (await DB.getAll(DB.STORES.suppliers)).filter(Boolean).sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ru'));
  }
  async function saveSupplier(data, id = null) {
    const old = id ? await DB.get(DB.STORES.suppliers, id) : null;
    const row = {
      ...(old || {}),
      id: id || DB.uid('sup'),
      name: data.name.trim(),
      phone: data.phone || '',
      note: data.note || '',
      createdAt: old?.createdAt || Date.now(),
      updatedAt: Date.now()
    };
    await DB.put(DB.STORES.suppliers, row);
    return row;
  }
  async function orders() {
    return (await DB.getAll(DB.STORES.purchaseOrders)).filter(Boolean).sort((a, b) => (b.date || 0) - (a.date || 0));
  }
  function openSupplierForm(id = null) {
    (async () => {
      const old = id ? await DB.get(DB.STORES.suppliers, id) : null;
      const form = document.createElement('form');
      form.className = 'product-form';
      form.innerHTML = `<div class="field"><label>Название *</label><input name="name" required value="${UI.esc(old?.name || '')}"></div>
        <div class="field"><label>Телефон / WhatsApp</label><input name="phone" value="${UI.esc(old?.phone || '')}" placeholder="+996..."></div>
        <div class="field"><label>Комментарий</label><textarea name="note" rows="2">${UI.esc(old?.note || '')}</textarea></div>`;
      UI.modal({ title: old ? 'Поставщик' : 'Новый поставщик', body: form, actions: [
        { label: 'Отмена', class: 'btn-ghost', onClick: (c) => c() },
        { label: 'Сохранить', class: 'btn-primary', onClick: async (c) => {
          const name = form.elements.namedItem('name').value.trim();
          if (!name) { UI.toast('Введите название поставщика', 'error'); return; }
          await saveSupplier({
            name,
            phone: form.elements.namedItem('phone').value.trim(),
            note: form.elements.namedItem('note').value.trim()
          }, id);
          c(); UI.toast('Поставщик сохранён', 'success'); render();
        } }
      ] });
    })();
  }
  function openOrderForm() {
    (async () => {
      const [suppliers, products] = await Promise.all([all(), Products.all()]);
      if (!suppliers.length) { UI.toast('Сначала добавьте поставщика', 'warn'); openSupplierForm(); return; }
      if (!products.length) { UI.toast('Сначала добавьте товар', 'warn'); return; }
      const form = document.createElement('form');
      form.className = 'product-form';
      form.innerHTML = `<div class="field"><label>Поставщик *</label><select name="supplier" class="select">${suppliers.map((s) => `<option value="${UI.esc(s.id)}">${UI.esc(s.name)}</option>`).join('')}</select></div>
        <div class="field"><label>Товар *</label><select name="product" class="select">${products.map((p) => `<option value="${UI.esc(p.id)}">${UI.esc(p.name)} — остаток ${p.qty}</option>`).join('')}</select></div>
        <div class="row-2"><div class="field"><label>Количество *</label><input name="qty" type="number" min="1" step="1" value="10"></div><div class="field"><label>Закупочная цена *</label><input name="cost" type="number" min="0" step="1" value="${products[0].cost || 0}"></div></div>
        <div class="field"><label>Дата заказа</label><input name="date" type="date" value="${new Date().toISOString().slice(0, 10)}"></div>`;
      const productInput = form.elements.namedItem('product');
      const costInput = form.elements.namedItem('cost');
      productInput.addEventListener('change', () => {
        const p = products.find((x) => x.id === productInput.value);
        if (p) costInput.value = p.cost || 0;
      });
      UI.modal({ title: 'Заказ поставщику', body: form, actions: [
        { label: 'Отмена', class: 'btn-ghost', onClick: (c) => c() },
        { label: 'Создать', class: 'btn-primary', onClick: async (c) => {
          const qty = Number(form.elements.namedItem('qty').value);
          const cost = Number(costInput.value);
          const supplier = suppliers.find((s) => s.id === form.elements.namedItem('supplier').value);
          const product = products.find((p) => p.id === productInput.value);
          if (!qty || qty <= 0 || cost < 0 || !supplier || !product) { UI.toast('Проверьте данные заказа', 'error'); return; }
          await DB.put(DB.STORES.purchaseOrders, {
            id: DB.uid('po'), supplierId: supplier.id, supplierName: supplier.name,
            productId: product.id, productName: product.name, qty, cost,
            date: form.elements.namedItem('date').value ? new Date(form.elements.namedItem('date').value + 'T12:00:00').getTime() : Date.now(),
            status: 'ordered', createdAt: Date.now()
          });
          c(); UI.toast('Заказ создан', 'success'); render();
        } }
      ] });
    })();
  }
  async function receive(orderId) {
    const order = await DB.get(DB.STORES.purchaseOrders, orderId);
    if (!order || order.status === 'received') return;
    await Products.restock(order.productId, order.qty, order.cost, true);
    order.status = 'received';
    order.receivedAt = Date.now();
    await DB.put(DB.STORES.purchaseOrders, order);
    UI.toast('Поступление зарегистрировано', 'success');
    render();
  }
  async function render() {
    const [suppliers, list] = await Promise.all([all(), orders()]);
    const supplierEl = document.getElementById('supplierList');
    const purchaseEl = document.getElementById('purchaseList');
    if (supplierEl) supplierEl.innerHTML = suppliers.length ? suppliers.map((s) => `<div class="history-item glass"><div class="hi-main"><div class="hi-name">${UI.esc(s.name)}</div><div class="hi-meta">${UI.esc(s.phone || 'Без телефона')}${s.note ? ' · ' + UI.esc(s.note) : ''}</div></div><button class="btn-ghost small" data-edit-supplier="${s.id}">Изменить</button></div>`).join('') : UI.empty('Поставщиков пока нет', '🚚');
    if (purchaseEl) purchaseEl.innerHTML = list.length ? list.map((o) => `<div class="history-item glass"><div class="hi-main"><div class="hi-name">${UI.esc(o.productName)} × ${o.qty}</div><div class="hi-meta">${UI.esc(o.supplierName)} · ${UI.fmtDate(o.date)} · ${o.status === 'received' ? 'Получено' : 'В пути'}</div></div><div class="hi-side"><div class="hi-rev">${UI.money(o.qty * o.cost)}</div></div>${o.status !== 'received' ? `<button class="btn-primary small" data-receive="${o.id}">Принять</button>` : ''}</div>`).join('') : UI.empty('Заказов пока нет', '🧾');
    supplierEl?.querySelectorAll('[data-edit-supplier]').forEach((b) => b.addEventListener('click', () => openSupplierForm(b.dataset.editSupplier)));
    purchaseEl?.querySelectorAll('[data-receive]').forEach((b) => b.addEventListener('click', () => UI.confirm('Принять товар и увеличить остаток?', () => receive(b.dataset.receive), 'Принять')));
  }
  function init() {
    document.getElementById('addPurchaseBtn')?.addEventListener('click', openOrderForm);
    document.getElementById('addSupplierBtn')?.addEventListener('click', () => openSupplierForm());
  }
  return { all, saveSupplier, orders, openSupplierForm, openOrderForm, receive, render, init };
})();
