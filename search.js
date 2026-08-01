/* ============================================================
   PRIME MOTO CRM — Модуль поиска в реальном времени
   Подключает debounce-поиск к полям товаров и истории.
   ============================================================ */

const Search = (() => {

  function debounce(fn, delay = 180) {
    let t;
    return (...args) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...args), delay);
    };
  }

  function init() {
    // Поиск товаров
    const productSearch = document.getElementById('productSearch');
    const categoryFilter = document.getElementById('categoryFilter');

    const runProducts = debounce(() => {
      Products.render(productSearch.value, categoryFilter.value || 'Все');
    });

    productSearch?.addEventListener('input', runProducts);
    categoryFilter?.addEventListener('change', () =>
      Products.render(productSearch.value, categoryFilter.value));

    // Поиск истории
    const historySearch = document.getElementById('historySearch');
    const historyFilter = document.getElementById('historyFilter');

    const runHistory = debounce(() => {
      Sales.renderHistory(historySearch.value, historyFilter.value);
    });

    historySearch?.addEventListener('input', runHistory);
    historyFilter?.addEventListener('change', () =>
      Sales.renderHistory(historySearch.value, historyFilter.value));
  }

  return { init, debounce };
})();
