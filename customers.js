const Customers = (() => {
  async function all() {
    return (await DB.getAll(DB.STORES.customers)).filter(Boolean).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  }
  async function save(data, id = null) {
    const phone = String(data.phone || '').replace(/\s+/g, '');
    if (!String(data.name || '').trim()) throw new Error('Введите имя клиента');
    const old = id ? await DB.get(DB.STORES.customers, id) : null;
    const row = { id: id || DB.uid('cus'), name: data.name.trim(), phone, note: data.note || '', createdAt: old?.createdAt || Date.now(), updatedAt: Date.now() };
    await DB.put(DB.STORES.customers, row);
    return row;
  }
  function openForm(id = null) {
    (async () => {
      const old = id ? await DB.get(DB.STORES.customers, id) : null;
      const form = document.createElement('form');
      form.className = 'product-form';
      form.innerHTML = `<div class="field"><label>Имя *</label><input name="name" required value="${UI.esc(old?.name || '')}" placeholder="Имя клиента"></div>
        <div class="field"><label>Телефон / WhatsApp</label><input name="phone" value="${UI.esc(old?.phone || '')}" placeholder="+996..."></div>
        <div class="field"><label>Заметка</label><textarea name="note" rows="3" placeholder="Предпочтения, модель мотоцикла…">${UI.esc(old?.note || '')}</textarea></div>`;
      UI.modal({ title: old ? 'Карточка клиента' : 'Новый клиент', body: form, actions: [
        { label: 'Отмена', class: 'btn-ghost', onClick: (c) => c() },
        { label: 'Сохранить', class: 'btn-primary', onClick: async (c) => {
          try {
            await save({
              name: form.elements.namedItem('name').value,
              phone: form.elements.namedItem('phone').value,
              note: form.elements.namedItem('note').value
            }, id);
            c(); UI.toast('Клиент сохранён', 'success'); render(document.getElementById('customerSearch')?.value || '');
          } catch (e) { UI.toast(e.message, 'error'); }
        } }
      ] });
    })();
  }
  async function render(query = '') {
    const [customers, sales] = await Promise.all([all(), Sales.all()]);
    const q = query.trim().toLowerCase();
    const list = customers.filter((c) => !q || c.name.toLowerCase().includes(q) || (c.phone || '').toLowerCase().includes(q));
    const el = document.getElementById('customerList');
    if (!el) return;
    el.innerHTML = list.length ? list.map((c) => {
      const customerSales = sales.filter((s) => s.customerId === c.id && s.type !== 'return');
      const total = customerSales.reduce((sum, s) => sum + (Number(s.revenue) || 0), 0);
      const digits = c.phone.replace(/[^\d]/g, '');
      const wa = digits ? `https://wa.me/${digits.replace(/^0/, '996')}?text=${encodeURIComponent(`Здравствуйте, ${c.name}!`)}` : '';
      return `<div class="history-item glass"><div class="hi-main"><div class="hi-name">${UI.esc(c.name)}</div><div class="hi-meta">${UI.esc(c.phone || 'Без телефона')} · покупок ${customerSales.length} · ${UI.money(total)}</div>${c.note ? `<div class="hi-meta">${UI.esc(c.note)}</div>` : ''}</div>${wa ? `<a class="btn-ghost small" target="_blank" rel="noopener" href="${wa}">WhatsApp</a>` : ''}<button class="btn-ghost small" data-edit-customer="${c.id}">Изменить</button></div>`;
    }).join('') : UI.empty('Клиентов пока нет', '👤');
    el.querySelectorAll('[data-edit-customer]').forEach((b) => b.addEventListener('click', () => openForm(b.dataset.editCustomer)));
  }
  function init() {
    document.getElementById('addCustomerBtn')?.addEventListener('click', () => openForm());
    document.getElementById('customerSearch')?.addEventListener('input', (e) => render(e.target.value));
  }
  return { all, save, openForm, render, init };
})();
