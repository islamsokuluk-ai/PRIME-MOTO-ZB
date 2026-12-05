/* PRIME MOTO CRM — версия и совместимые исправления данных.
   Исправления запускаются после загрузки модулей, но до App.init(). */
const APP_VERSION = '1.4.2';

/*
 * Старые резервные копии и предыдущие версии могли содержать дату продажи
 * строкой, числа в виде строк или неполные записи. Нормализуем их на чтении,
 * не переписывая/не удаляя исходные записи в IndexedDB.
 */
document.addEventListener('DOMContentLoaded', () => {
  if (window.Sales) {
    Sales.renderHistory = async function renderHistory(filterText = '', range = 'all') {
      const listEl = document.getElementById('historyList');
      const countEl = document.getElementById('historyCount');
      if (!listEl) return;

      listEl.setAttribute('aria-busy', 'true');
      try {
        const rows = await DB.getAll(DB.STORES.sales);
        const records = (Array.isArray(rows) ? rows : [])
          .filter((sale) => sale && typeof sale === 'object')
          .map((sale) => ({
            ...sale,
            _timestamp: Sales.toTimestamp(sale.date),
            _name: String(sale.productName || sale.name || 'Товар'),
            _sku: String(sale.sku || ''),
            _qty: finite(sale.qty),
            _price: finite(sale.price),
            _revenue: finite(sale.revenue),
            _profit: finite(sale.profit)
          }))
          .sort((a, b) => b._timestamp - a._timestamp);

        let items = records;
        if (range !== 'all') {
          const now = new Date();
          let from = 0;
          if (range === 'today') from = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
          else if (range === 'week') from = now.getTime() - 7 * 864e5;
          else if (range === 'month') from = now.getTime() - 30 * 864e5;
          items = items.filter((sale) => sale._timestamp >= from);
        }

        const query = String(filterText || '').trim().toLocaleLowerCase('ru');
        if (query) items = items.filter((sale) =>
          sale._name.toLocaleLowerCase('ru').includes(query) || sale._sku.toLocaleLowerCase('ru').includes(query));

        if (countEl) countEl.textContent = `${items.length} записей`;
        if (!items.length) {
          listEl.innerHTML = UI.empty('Продаж пока нет', '🧾');
          return;
        }

        const groups = new Map();
        for (const sale of items) {
          const label = sale._timestamp ? UI.fmtDate(sale._timestamp) : 'Дата неизвестна';
          if (!groups.has(label)) groups.set(label, []);
          groups.get(label).push(sale);
        }

        listEl.innerHTML = Array.from(groups, ([day, sales]) => {
          const total = sales.reduce((sum, sale) => sum + sale._revenue, 0);
          const rowsHtml = sales.map((sale) => {
            const id = (typeof sale.id === 'string' || typeof sale.id === 'number') ? String(sale.id) : '';
            const discount = Math.max(0, finite(sale.discountAmount));
            const discountLabel = discount
              ? (sale.discountType === 'percent'
                ? ` · −${finite(sale.discountValue)}%`
                : ` · −${UI.money(discount)}`)
              : '';
            return `<div class="history-item glass">
              <div class="hi-main">
                <div class="hi-name">${UI.esc(sale._name)}</div>
                <div class="hi-meta">${sale._timestamp ? UI.fmtTime(sale._timestamp) : '--:--'} · ${UI.num(sale._qty)} шт × ${UI.money(sale._price)}${discountLabel}</div>
              </div>
              <div class="hi-side"><div class="hi-rev">${UI.money(sale._revenue)}</div><div class="hi-profit accent">${sale._profit >= 0 ? '+' : ''}${UI.money(sale._profit)}</div></div>
              ${id ? `<button type="button" class="hi-del" data-del="${UI.esc(id)}" title="Удалить" aria-label="Удалить продажу">✕</button>` : ''}
            </div>`;
          }).join('');
          return `<div class="history-group"><div class="history-day"><span>${UI.esc(day)}</span><span class="accent">${UI.money(total)}</span></div>${rowsHtml}</div>`;
        }).join('');

        listEl.querySelectorAll('[data-del]').forEach((button) => {
          button.addEventListener('click', () => UI.confirm('Удалить эту продажу из истории?', async () => {
            try {
              await Sales.remove(button.dataset.del);
              UI.toast('Запись удалена', 'success');
              await App.refresh();
            } catch (error) {
              console.error('[PRIME MOTO] Не удалось удалить продажу:', error);
              UI.toast('Не удалось удалить продажу', 'error');
            }
          }, 'Удалить'));
        });
      } catch (error) {
        console.error('[PRIME MOTO] Ошибка истории продаж:', error);
        if (countEl) countEl.textContent = 'Ошибка загрузки';
        listEl.innerHTML = '<div class="empty-state"><div class="empty-icon">⚠️</div><p>Не удалось загрузить историю.</p><button type="button" class="btn-primary small" id="historyRetry">Повторить</button></div>';
        listEl.querySelector('#historyRetry')?.addEventListener('click', () => renderHistory(filterText, range));
      } finally {
        listEl.removeAttribute('aria-busy');
      }
    };
  }

  // Финансовые агрегаты используют числовые даты и суммы, включая записи из
  // старых импортов. Нормализуем копии, сохраняя исходные данные без изменений.
  if (window.Finance) {
    const compute = Finance.compute;
    Finance.compute = (range, sales, expenses, products) => compute(
      range,
      (Array.isArray(sales) ? sales : []).filter(Boolean).map((sale) => {
        const qty = finite(sale.qty);
        const revenue = finite(sale.revenue);
        const cost = finite(sale.cost);
        return {
          ...sale,
          date: Sales?.toTimestamp(sale.date) || finite(sale.date),
          qty,
          revenue,
          cost,
          profit: Number.isFinite(Number(sale.profit)) ? Number(sale.profit) : revenue - cost * qty,
          discountAmount: finite(sale.discountAmount)
        };
      }),
      (Array.isArray(expenses) ? expenses : []).filter(Boolean).map((expense) => ({
        ...expense,
        date: Sales?.toTimestamp(expense.date) || finite(expense.date),
        amount: finite(expense.amount)
      })),
      Array.isArray(products) ? products.filter(Boolean) : []
    );
  }

  // В предыдущей HTML-версии подсказки для ИИ ошибочно называли Gemini «Anthropic».
  const aiDescription = document.querySelector('#aiSetupBox .ai-setup > p');
  if (aiDescription) aiDescription.textContent = 'Ключ Google Gemini хранится только на этом устройстве. В ИИ отправляется сводка по товарам, продажам и расходам.';
  const aiKey = document.getElementById('aiKey');
  if (aiKey) aiKey.placeholder = 'AIza...';
  const aiModel = document.getElementById('aiModel');
  if (aiModel) aiModel.placeholder = 'gemini-2.5-flash';
  const aiUrl = document.getElementById('aiUrl');
  if (aiUrl) aiUrl.placeholder = 'https://generativelanguage.googleapis.com/v1beta/models';
});

function finite(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}
