/* ============================================================
   PRIME MOTO CRM — ИИ-помощник (Google Gemini)
   ============================================================ */

const AI = (() => {

  const LS_KEY = 'pm_gemini_api_key';
  const LS_MODEL = 'pm_gemini_model';
  const LS_URL = 'pm_gemini_url';

  const DEFAULT_MODEL = 'gemini-2.5-flash';
  const DEFAULT_URL = 'https://generativelanguage.googleapis.com/v1beta/models';

  let history = [];
  let busy = false;

  const ls = {
    get: (k) => {
      try { return localStorage.getItem(k) || ''; }
      catch { return ''; }
    },
    set: (k, v) => {
      try {
        v ? localStorage.setItem(k, v) : localStorage.removeItem(k);
      } catch {}
    }
  };

  const cfg = () => ({
    key: ls.get(LS_KEY),
    model: ls.get(LS_MODEL) || DEFAULT_MODEL,
    url: ls.get(LS_URL) || DEFAULT_URL
  });

  const ready = () => !!cfg().key;

  const SYSTEM = `Ты — финансовый и товарный аналитик магазина мотозапчастей PRIME MOTO. Валюта — рубли (₽).

Отвечай по-русски, коротко и конкретно, как опытный управляющий.

Опирайся ТОЛЬКО на данные из блока ДАННЫЕ. Если данных не хватает — так и скажи, ничего не выдумывай.

Давай конкретные действия:
- Что докупить и в каком количестве.
- Где поднять или снизить цену.
- Какие расходы урезать.
- Какие товары залежались.
- Как увеличить прибыль магазина.
- Анализируй продажи и остатки.
- Приводи конкретные цифры из данных.

Не используй таблицы Markdown — только короткие списки и **жирный** для главного.
Не давай юридических и налоговых гарантий.`;

  /* ---------- Сводка данных для ИИ ---------- */

  async function buildContext() {

    const [products, sales, expenses] = await Promise.all([
      Products.all(),
      Sales.all(),
      Finance.all()
    ]);

    const slim = (f) => ({
      выручка: f.revenue,
      себестоимость: f.cogs,
      валовая_прибыль: f.gross,
      скидки: f.discounts,
      расходы: f.opex,
      расходы_по_категориям: f.opexByCat,
      чистая_прибыль: f.net,
      закупки_товара: f.purchases,
      денежный_поток: f.cash,
      продаж: f.count,
      штук: f.units,
      маржа_процент: f.marginPct
    });

    const fin = {};

    ['today', 'week', 'month', 'all'].forEach((r) => {

      fin[{
        today: 'сегодня',
        week: '7_дней',
        month: '30_дней',
        all: 'всё_время'
      }[r]] = slim(
        Finance.compute(r, sales, expenses, products)
      );

    });

    const from30 = Date.now() - 30 * 864e5;

    const per = {};

    sales.filter((s) => s.date >= from30).forEach((s) => {

      const m = per[s.productId] =
        per[s.productId] || {
          units: 0,
          revenue: 0,
          profit: 0
        };

      m.units += s.qty;
      m.revenue += s.revenue;
      m.profit += s.profit;

    });

    const items = products.slice(0, 150).map((p) => ({

      название: p.name,
      категория: p.category,
      закупка: p.cost,
      цена: p.price,
      остаток: p.qty,
      минимум: p.minQty,
      продано_30д: per[p.id]?.units || 0,
      прибыль_30д: per[p.id]?.profit || 0

    }));

    const days = [];

    for (let i = 13; i >= 0; i--) {

      const d = new Date();

      d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() - i);

      const a = d.getTime();
      const b = a + 864e5;

      days.push({

        дата: d.toISOString().slice(5, 10),

        выручка: sales
          .filter((s) => s.date >= a && s.date < b)
          .reduce((x, s) => x + s.revenue, 0)

      });

    }

    return JSON.stringify({

      сегодня: new Date().toLocaleDateString('ru-RU'),

      финансы: fin,

      склад: Finance.stockInfo(products),

      выручка_по_дням_14: days,

      товары: items

    });

  }

  /* ---------- Запрос к Google Gemini API ---------- */

  async function ask(userText) {

    const c = cfg();

    const context = await buildContext();

    const baseUrl = c.url.replace(/\/+$/, '');

    const endpoint =
      `${baseUrl}/${encodeURIComponent(c.model)}:generateContent`;

    const messages = history
      .filter((m) => !m.error)
      .slice(-10)
      .map((m) => ({

        role: m.role === 'assistant' ? 'model' : 'user',

        parts: [{ text: m.text }]

      }));

    const res = await fetch(endpoint, {

      method: 'POST',

      headers: {

        'content-type': 'application/json',

        'x-goog-api-key': c.key

      },

      body: JSON.stringify({

        systemInstruction: {

          parts: [{
            text: `${SYSTEM}\n\nДАННЫЕ:\n${context}`
          }]

        },

        contents: messages,

        generationConfig: {

          maxOutputTokens: 1500,

          temperature: 0.4

        }

      })

    });

    if (!res.ok) {

      let detail = '';

      try {
        detail = (await res.json())?.error?.message || '';
      } catch {}

      const map = {

        400: 'Некорректный запрос к Gemini. Проверьте настройки модели.',

        401: 'Не удалось авторизовать запрос. Проверьте API-ключ Gemini.',

        403: 'Доступ запрещён. Проверьте API-ключ и доступ к Gemini API.',

        404: 'Модель или адрес API не найдены. Проверьте название модели.',

        429: 'Слишком много запросов или закончился лимит Gemini. Попробуйте позже.',

        500: 'Внутренняя ошибка Gemini. Попробуйте позже.',

        503: 'Gemini временно перегружен. Попробуйте через минуту.'

      };

      throw new Error(
        (map[res.status] || `Ошибка Gemini API ${res.status}`) +
        (detail ? `\n(${detail})` : '')
      );

    }

    const data = await res.json();

    const answer = (data.candidates?.[0]?.content?.parts || [])
      .filter((part) => typeof part.text === 'string')
      .map((part) => part.text)
      .join('\n')
      .trim();

    return answer ||
      'Gemini вернул пустой ответ. Возможно, ответ был остановлен фильтром безопасности.';

  }

  /* ---------- Мини-Markdown ---------- */

  function md(text) {

    const lines = UI.esc(text).split('\n');

    let out = '';
    let inList = false;

    const inline = (s) =>
      s.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');

    for (const raw of lines) {

      const line = raw.trim();

      const li = line.match(/^(?:[-*•]|\d+[.)])\s+(.*)$/);

      if (li) {

        if (!inList) {
          out += '<ul>';
          inList = true;
        }

        out += `<li>${inline(li[1])}</li>`;

        continue;

      }

      if (inList) {
        out += '</ul>';
        inList = false;
      }

      if (!line) continue;

      const h = line.match(/^#{1,4}\s+(.*)$/);

      out += h
        ? `<h5>${inline(h[1])}</h5>`
        : `<p>${inline(line)}</p>`;

    }

    return out + (inList ? '</ul>' : '');

  }

  /* ---------- Чат ---------- */

  function renderChat() {

    const el = document.getElementById('aiChat');

    if (!el) return;

    if (!history.length) {

      el.innerHTML = UI.empty(
        ready()
          ? 'Задайте вопрос или выберите быстрый запрос выше'
          : 'Сначала подключите Gemini: откройте «Подключение ИИ» выше',
        '✨'
      );

      return;

    }

    el.innerHTML = history.map((m) =>

      `<div class="ai-msg ${m.role === 'user' ? 'user' : 'bot'}${m.error ? ' err' : ''}">
        ${m.role === 'user' ? UI.esc(m.text) : md(m.text)}
      </div>`

    ).join('') +

    (busy
      ? '<div class="ai-msg bot typing"><span></span><span></span><span></span></div>'
      : '');

    const views = document.querySelector('.views');

    if (views) {
      views.scrollTo({
        top: views.scrollHeight,
        behavior: 'smooth'
      });
    }

  }

  /* ---------- Отправка сообщения ---------- */

  async function send(text) {

    text = (text || '').trim();

    if (!text || busy) return;

    if (!ready()) {

      UI.toast('Сначала введите API-ключ Google Gemini', 'error');

      document.getElementById('aiSetupBox').open = true;

      return;

    }

    if (!navigator.onLine) {

      UI.toast('Нет интернета — ИИ работает только онлайн', 'error');

      return;

    }

    history.push({
      role: 'user',
      text
    });

    busy = true;

    document.getElementById('aiText').value = '';

    renderChat();

    try {

      const answer = await ask(text);

      history.push({
        role: 'assistant',
        text: answer
      });

    } catch (e) {

      history.pop();

      history.push({

        role: 'assistant',

        text: '⚠️ ' +
          (e.message === 'Failed to fetch'
            ? 'Не удалось связаться с Gemini. Проверьте интернет и адрес API.'
            : e.message),

        error: true

      });

    }

    busy = false;

    renderChat();

  }

  /* ---------- Быстрые запросы ---------- */

  const QUICK = [

    [
      '📊 Разбор недели',
      'Сделай разбор последних 7 дней: выручка, валовая и чистая прибыль, что росло и что падало, 3 главных вывода и 3 действия.'
    ],

    [
      '🛒 Что докупить',
      'Какие товары мне нужно докупить в первую очередь и в каком количестве? Учти остатки, минимум и скорость продаж за 30 дней.'
    ],

    [
      '💸 Где теряю деньги',
      'Найди, где магазин теряет деньги: расходы, скидки, залежавшийся товар, низкая маржа. Дай конкретные шаги.'
    ],

    [
      '🏷 Цены',
      'Проанализируй цены и маржу по товарам. Где стоит поднять цену, где снизить, чтобы увеличить прибыль?'
    ],

    [
      '🧊 Залежалое',
      'Какой товар залежался (есть остаток, но почти нет продаж)? Что с ним сделать — акция, скидка, не докупать?'
    ]

  ];

  function renderChips() {

    const el = document.getElementById('aiChips');

    if (!el) return;

    el.innerHTML = QUICK.map(([l], i) =>

      `<button class="chip-btn" data-q="${i}">${l}</button>`

    ).join('');

    el.querySelectorAll('[data-q]').forEach((b) =>

      b.addEventListener('click', () =>
        send(QUICK[b.dataset.q][1])
      )

    );

  }

  /* ---------- Экран настроек ---------- */

  function render() {

    const c = cfg();

    const box = document.getElementById('aiSetupBox');

    document.getElementById('aiKey').value = c.key;

    document.getElementById('aiModel').value = ls.get(LS_MODEL);

    document.getElementById('aiModel').placeholder = DEFAULT_MODEL;

    document.getElementById('aiUrl').value = ls.get(LS_URL);

    if (box && !ready()) box.open = true;

    renderChips();

    renderChat();

  }

  /* ---------- Инициализация ---------- */

  function init() {

    document.getElementById('aiSend')?.addEventListener('click', () =>
      send(document.getElementById('aiText').value)
    );

    document.getElementById('aiText')?.addEventListener('keydown', (e) => {

      if (e.key === 'Enter' && !e.shiftKey) {

        e.preventDefault();

        send(e.target.value);

      }

    });

    document.getElementById('aiClear')?.addEventListener('click', () => {

      history = [];

      renderChat();

    });

    document.getElementById('aiSave')?.addEventListener('click', () => {

      ls.set(
        LS_KEY,
        document.getElementById('aiKey').value.trim()
      );

      ls.set(
        LS_MODEL,
        document.getElementById('aiModel').value.trim()
      );

      ls.set(
        LS_URL,
        document.getElementById('aiUrl').value.trim()
      );

      UI.toast('Настройки Gemini сохранены', 'success');

      document.getElementById('aiSetupBox').open = false;

      renderChat();

    });

    document.getElementById('aiForget')?.addEventListener('click', () => {

      [LS_KEY, LS_MODEL, LS_URL].forEach((k) =>
        ls.set(k, '')
      );

      render();

      UI.toast('API-ключ удалён с этого устройства', 'success');

    });

  }

  return {
    init,
    render,
    send,
    ready
  };

})();
