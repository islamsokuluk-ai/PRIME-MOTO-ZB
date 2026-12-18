/* ============================================================
   PRIME MOTO CRM — Модуль товаров (склад)
   Добавление, редактирование, удаление, пополнение остатка.
   ============================================================ */

const Products = (() => {

  let _cache = [];
  let _stock = 'all';
  let _shown = [];

  /* ---- Загрузка всех товаров ---- */
  async function all() {
    _cache = await DB.getAll(DB.STORES.products);
    _cache = _cache.filter(Boolean).map((p) => ({ ...p, name: String(p.name || 'Товар') }));
    _cache.sort((a, b) => a.name.localeCompare(b.name, 'ru'));
    return _cache;
  }

  function cache() { return _cache; }

  async function byId(id) {
    return DB.get(DB.STORES.products, id);
  }

  /* ---- Расчёты ---- */
  function profitPerUnit(p) {
    return (Number(p.price) || 0) - (Number(p.cost) || 0);
  }

  function stockValue(p) {
    return (Number(p.cost) || 0) * (Number(p.qty) || 0);
  }

  function isLow(p) {
    return (Number(p.qty) || 0) <= (Number(p.minQty) || 0);
  }

  /* ---- Сохранение товара ---- */
  async function save(data, id = null, opts = {}) {
    const now = Date.now();
    for (const key of ['cost', 'price', 'qty', 'minQty']) {
      data[key] = Number(data[key]) || 0;
      if (!Number.isFinite(data[key]) || data[key] < 0) throw new Error('Цена и остаток не могут быть отрицательными');
    }
    if (!String(data.name || '').trim()) throw new Error('Введите название товара');
    if (id) {
      const existing = await byId(id);
      const updated = { ...existing, ...data, id, updatedAt: now };
      for (const k of ['cost', 'price', 'qty', 'minQty']) updated[k] = Number(updated[k]) || 0;
      await DB.put(DB.STORES.products, updated);
      return updated;
    }
    const product = {
      id: DB.uid('prd'),
      name: data.name,
      sku: data.sku || '',
      category: data.category || 'Прочее',
      cost: Number(data.cost) || 0,
      price: Number(data.price) || 0,
      qty: Number(data.qty) || 0,
      minQty: Number(data.minQty) || 0,
      supplier: data.supplier || '',
      description: data.description || '',
      photo: data.photo || '',
      createdAt: now,
      updatedAt: now
    };
    await DB.add(DB.STORES.products, product);
    if (!opts.skipPurchase) await Finance.recordPurchase(product, product.qty, product.cost);
    return product;
  }

  async function remove(id) {
    await DB.remove(DB.STORES.products, id);
  }

  /* ---- Пополнение остатка (закупка) ---- */
  async function restock(id, addQty, newCost = null, record = true) {
    const p = await byId(id);
    if (!p) return;
    const quantity = Number(addQty) || 0;
    p.qty = (Number(p.qty) || 0) + quantity;
    if (newCost !== null && newCost !== '' && !isNaN(newCost)) {
      p.cost = Number(newCost);
    }
    p.updatedAt = Date.now();
    await DB.put(DB.STORES.products, p);
    if (DB.STORES.movements) {
      await DB.add(DB.STORES.movements, {
        id: DB.uid('mov'), productId: p.id, productName: p.name,
        type: 'purchase', quantity, cost: p.cost,
        date: Date.now()
      });
    }
    if (record) await Finance.recordPurchase(p, addQty, p.cost);
    return p;
  }

  /* ---- Уменьшение остатка при продаже ---- */
  async function decrease(id, qty) {
    const p = await byId(id);
    if (!p) return;
    p.qty = Math.max(0, (Number(p.qty) || 0) - (Number(qty) || 0));
    p.updatedAt = Date.now();
    await DB.put(DB.STORES.products, p);
    return p;
  }

  /* ---- Список категорий ---- */
  function categories() {
    const set = new Set(['Все']);
    _cache.forEach((p) => set.add(p.category || 'Прочее'));
    return [...set];
  }

  /* =========================================================
     РЕНДЕР
     ========================================================= */

  async function render(filterText = '', category = 'Все') {
    await all();
    const listEl = document.getElementById('productsList');
    let items = _cache;

    // Фильтр по категории
    if (category && category !== 'Все') {
      items = items.filter((p) => (p.category || 'Прочее') === category);
    }

    // Поиск
    const q = filterText.trim().toLowerCase();
    if (q) {
      items = items.filter((p) =>
        p.name.toLowerCase().includes(q) ||
        (p.sku || '').toLowerCase().includes(q) ||
        (p.category || '').toLowerCase().includes(q) ||
        (p.supplier || '').toLowerCase().includes(q)
      );
    }

    if (_stock === 'low') items = items.filter((p) => isLow(p) && Number(p.qty) > 0);
    if (_stock === 'out') items = items.filter((p) => !(Number(p.qty) > 0));
    _shown = items;
    const units = items.reduce((a, p) => a + (Number(p.qty) || 0), 0);
    document.getElementById('stockSummary').textContent = `Позиций: ${items.length} · ${UI.num(units)} шт · склад ${UI.money(items.reduce((a, p) => a + stockValue(p), 0))}`;
    document.getElementById('shareBuyBtn').classList.toggle('hidden', _stock === 'all' || !items.length);

    // Обновляем список категорий в фильтре
    _renderCategoryFilter(category);

    if (!items.length) {
      listEl.innerHTML = UI.empty('Товары не найдены', '🔍');
      return;
    }

    listEl.innerHTML = items.map((p) => _card(p)).join('');

    // Навешиваем обработчики
    listEl.querySelectorAll('[data-edit]').forEach((b) =>
      b.addEventListener('click', () => openForm(b.dataset.edit)));
    listEl.querySelectorAll('[data-sell]').forEach((b) =>
      b.addEventListener('click', () => Sales.openSell(b.dataset.sell)));
    listEl.querySelectorAll('[data-restock]').forEach((b) =>
      b.addEventListener('click', () => openRestock(b.dataset.restock)));
    listEl.querySelectorAll('[data-del]').forEach((b) =>
      b.addEventListener('click', () => _confirmDelete(b.dataset.del)));
  }

  function setStock(value) {
    _stock = value;
    document.querySelectorAll('#stockFilter .seg').forEach((s) => s.classList.toggle('active', s.dataset.stock === value));
    return App.refresh();
  }

  /* Список для поставщика: отправить или скопировать */
  async function shareBuyList() {
    const text = 'PRIME MOTO — нужно докупить:\n' + _shown.map((p) =>
      `• ${p.name} — остаток ${Number(p.qty) || 0}${p.supplier ? ` (${p.supplier})` : ''}`).join('\n');
    try {
      if (navigator.share) await navigator.share({ text });
      else { await navigator.clipboard.writeText(text); UI.toast('Список скопирован', 'success'); }
    } catch (e) { if (e.name !== 'AbortError') UI.toast('Не удалось отправить список', 'error'); }
  }

  function _renderCategoryFilter(selected) {
    const sel = document.getElementById('categoryFilter');
    if (!sel) return;
    const cats = categories();
    sel.innerHTML = cats.map((c) =>
      `<option value="${UI.esc(c)}" ${c === selected ? 'selected' : ''}>${UI.esc(c)}</option>`
    ).join('');
  }

  function _card(p) {
    const low = isLow(p);
    const profit = profitPerUnit(p);
    const photo = p.photo
      ? `<img src="${UI.esc(p.photo)}" alt="" class="product-photo" loading="lazy" decoding="async" />`
      : `<div class="product-photo placeholder">${UI.esc((p.name[0] || '?').toUpperCase())}</div>`;

    return `
      <article class="product-card glass ${low ? 'low' : ''}">
        <div class="product-top">
          ${photo}
          <div class="product-meta">
            <h4>${UI.esc(p.name)}</h4>
            <span class="chip">${UI.esc(p.category || 'Прочее')}</span>
            ${p.sku ? `<span class="sku">арт. ${UI.esc(p.sku)}</span>` : ''}
          </div>
          ${low ? '<span class="low-badge">Низкий остаток</span>' : ''}
        </div>

        <div class="product-numbers">
          <div><span class="muted">Продажа</span><strong>${UI.money(p.price)}</strong></div>
          <div><span class="muted">Прибыль</span><strong class="accent">${UI.money(profit)}</strong></div>
          <div><span class="muted">Остаток</span><strong class="${low ? 'warn' : ''}">${UI.num(p.qty)} шт</strong></div>
        </div>

        <div class="product-actions">
          <button class="btn-primary small" data-sell="${p.id}" ${p.qty > 0 ? '' : 'disabled'}>Продать</button>
          <button class="btn-ghost small" data-restock="${p.id}">Пополнить</button>
          <button class="btn-ghost small" data-edit="${p.id}">Изменить</button>
          <button class="btn-ghost small danger" data-del="${p.id}">Удалить</button>
        </div>
      </article>
    `;
  }

  /* =========================================================
     ФОРМА ТОВАРА
     ========================================================= */

  async function openForm(id = null) {
    const p = id ? await byId(id) : null;
    const isEdit = !!p;

    const form = document.createElement('form');
    form.className = 'product-form';
    form.innerHTML = `
      <label class="photo-picker">
        <div class="photo-preview" id="photoPreview">
          ${p?.photo ? `<img src="${UI.esc(p.photo)}" />` : '<span>📷 Фото</span>'}
        </div>
        <input type="file" accept="image/*" id="photoInput" hidden />
      </label>

      <div class="field"><label>Название *</label>
        <input name="name" required value="${UI.esc(p?.name || '')}" placeholder="Тормозные колодки" /></div>

      <div class="row-2">
        <div class="field"><label>Артикул</label>
          <input name="sku" value="${UI.esc(p?.sku || '')}" placeholder="BR-1024" /></div>
        <div class="field"><label>Категория</label>
          <input name="category" value="${UI.esc(p?.category || '')}" placeholder="Тормоза" /></div>
      </div>

      <div class="row-2">
        <div class="field"><label>Закупка (сом) *</label>
          <input name="cost" type="number" min="0" step="1" required value="${p?.cost ?? ''}" /></div>
        <div class="field"><label>Продажа (сом) *</label>
          <input name="price" type="number" min="0" step="1" required value="${p?.price ?? ''}" /></div>
      </div>

      <div class="profit-hint" id="profitHint"></div>

      <div class="row-2">
        <div class="field"><label>Количество</label>
          <input name="qty" type="number" min="0" step="1" value="${p?.qty ?? 0}" /></div>
        <div class="field"><label>Мин. остаток</label>
          <input name="minQty" type="number" min="0" step="1" value="${p?.minQty ?? 3}" /></div>
      </div>

      <div class="field"><label>Поставщик</label>
        <input name="supplier" value="${UI.esc(p?.supplier || '')}" placeholder="MotoParts Ltd" /></div>

      <div class="field"><label>Описание</label>
        <textarea name="description" rows="2" placeholder="Комментарий…">${UI.esc(p?.description || '')}</textarea></div>
    `;

    let photoData = p?.photo || '';

    // Загрузка фото -> сжатый JPEG (base64)
    let photoJob = Promise.resolve();
    form.querySelector('#photoInput').addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;
      photoJob = _compress(file).then((data) => {
        photoData = data;
        form.querySelector('#photoPreview').innerHTML = `<img src="${data}" />`;
      }).catch(() => UI.toast('Не удалось прочитать фото. Выберите JPG или PNG', 'error', 4000));
    });

    // Живой расчёт прибыли
    const updateProfit = () => {
      const cost = Number(form.cost.value) || 0;
      const price = Number(form.price.value) || 0;
      const pr = price - cost;
      const margin = price ? Math.round((pr / price) * 100) : 0;
      form.querySelector('#profitHint').innerHTML =
        `Прибыль: <b class="accent">${UI.money(pr)}</b> · Маржа: <b>${margin}%</b>`;
    };
    form.cost.addEventListener('input', updateProfit);
    form.price.addEventListener('input', updateProfit);
    updateProfit();

    UI.modal({
      title: isEdit ? 'Редактировать товар' : 'Новый товар',
      body: form,
      actions: [
        { label: 'Отмена', class: 'btn-ghost', onClick: (c) => c() },
        {
          label: isEdit ? 'Сохранить' : 'Добавить',
          class: 'btn-primary',
          onClick: async (close) => {
            if (!form.name.value.trim()) { UI.toast('Введите название', 'error'); return; }
            await photoJob;
            await save({
              name: form.name.value.trim(),
              sku: form.sku.value.trim(),
              category: form.category.value.trim() || 'Прочее',
              cost: form.cost.value,
              price: form.price.value,
              qty: form.qty.value,
              minQty: form.minQty.value,
              supplier: form.supplier.value.trim(),
              description: form.description.value.trim(),
              photo: photoData
            }, id);
            UI.toast(isEdit ? 'Товар обновлён' : 'Товар добавлен', 'success');
            close();
            App.refresh();
          }
        }
      ]
    });
  }

  /* ---- Сжатие фото до ~600px ---- */
  function _compress(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const r = Math.min(1, 600 / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * r);
        canvas.height = Math.round(img.height * r);
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        URL.revokeObjectURL(url);
        resolve(canvas.toDataURL('image/jpeg', 0.8));
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('bad image')); };
      img.src = url;
    });
  }

  /* ---- Пополнение остатка ---- */
  async function openRestock(id) {
    const p = await byId(id);
    if (!p) return;

    const form = document.createElement('form');
    form.className = 'product-form';
    form.innerHTML = `
      <p class="modal-text">Текущий остаток: <b>${UI.num(p.qty)} шт</b> · закупка ${UI.money(p.cost)}</p>
      <div class="field"><label>Добавить количество</label>
        <input name="add" type="number" min="1" step="1" value="10" /></div>
      <div class="field"><label>Новая закупочная цена (необязательно)</label>
        <input name="cost" type="number" min="0" step="1" placeholder="${p.cost}" /></div>
    `;

    UI.modal({
      title: `Пополнить: ${p.name}`,
      body: form,
      actions: [
        { label: 'Отмена', class: 'btn-ghost', onClick: (c) => c() },
        {
          label: 'Пополнить', class: 'btn-primary',
          onClick: async (close) => {
            const add = Number(form.add.value);
            if (!add || add <= 0) { UI.toast('Укажите количество', 'error'); return; }
            await restock(id, add, form.cost.value);
            UI.toast(`+${add} шт добавлено`, 'success');
            close();
            App.refresh();
          }
        }
      ]
    });
  }

  function _confirmDelete(id) {
    UI.confirm('Удалить товар? Действие необратимо.', async () => {
      await remove(id);
      UI.toast('Товар удалён', 'success');
      App.refresh();
    }, 'Удалить');
  }

  return {
    all, cache, byId, save, remove, restock, decrease,
    profitPerUnit, stockValue, isLow, categories,
    render, openForm, openRestock, setStock, shareBuyList
  };
})();
