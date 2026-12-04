/* ============================================================
   PRIME MOTO CRM — UI-хелперы: модалки, тосты, форматирование
   ============================================================ */

const UI = (() => {

  /* ---- Форматирование денег ---- */
  function money(n) {
    n = Number(n) || 0;
    return n.toLocaleString('ru-RU', { maximumFractionDigits: 0 }) + ' сом';
  }

  function num(n) {
    return (Number(n) || 0).toLocaleString('ru-RU');
  }

  /* ---- Форматирование дат ---- */
  function fmtDate(ts) {
    const d = new Date(ts);
    return d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' });
  }

  function fmtTime(ts) {
    const d = new Date(ts);
    return d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  }

  function fmtDateFull(ts) {
    const d = new Date(ts);
    return d.toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' });
  }

  /* ---- Экранирование HTML ---- */
  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /* ---- Тосты (уведомления) ---- */
  function toast(message, type = 'info', duration = 2600) {
    const root = document.getElementById('toastRoot');
    const el = document.createElement('div');
    el.className = `toast toast-${type}`;
    el.innerHTML = `<span>${esc(message)}</span>`;
    root.appendChild(el);
    requestAnimationFrame(() => el.classList.add('show'));
    setTimeout(() => {
      el.classList.remove('show');
      setTimeout(() => el.remove(), 300);
    }, duration);
  }

  /* ---- Модальное окно ---- */
  function modal({ title, body, actions = [], onClose }) {
    const root = document.getElementById('modalRoot');
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';

    const box = document.createElement('div');
    box.className = 'modal glass';

    box.innerHTML = `
      <div class="modal-head">
        <h3>${esc(title)}</h3>
        <button class="icon-btn modal-close">✕</button>
      </div>
      <div class="modal-body"></div>
      <div class="modal-actions"></div>
    `;

    box.querySelector('.modal-body').append(
      typeof body === 'string' ? _fromHTML(body) : body
    );

    const actionsWrap = box.querySelector('.modal-actions');
    actions.forEach((a) => {
      const btn = document.createElement('button');
      btn.className = a.class || 'btn-secondary';
      btn.textContent = a.label;
      btn.addEventListener('click', () => a.onClick?.(close));
      actionsWrap.appendChild(btn);
    });

    function close() {
      overlay.classList.remove('show');
      box.classList.remove('show');
      setTimeout(() => { overlay.remove(); onClose?.(); }, 250);
    }

    box.querySelector('.modal-close').addEventListener('click', close);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });

    overlay.appendChild(box);
    root.appendChild(overlay);
    requestAnimationFrame(() => { overlay.classList.add('show'); box.classList.add('show'); });

    return { close, box };
  }

  /* ---- Подтверждение ---- */
  function confirm(message, onYes, yesLabel = 'Подтвердить') {
    modal({
      title: 'Подтверждение',
      body: `<p class="modal-text">${esc(message)}</p>`,
      actions: [
        { label: 'Отмена', class: 'btn-ghost', onClick: (c) => c() },
        { label: yesLabel, class: 'btn-danger', onClick: (c) => { onYes(); c(); } }
      ]
    });
  }

  function _fromHTML(html) {
    const t = document.createElement('template');
    t.innerHTML = html.trim();
    return t.content;
  }

  /* ---- Пустое состояние ---- */
  function empty(text, icon = '📦') {
    return `<div class="empty-state"><div class="empty-icon">${icon}</div><p>${esc(text)}</p></div>`;
  }

  return {
    money, num, fmtDate, fmtTime, fmtDateFull,
    esc, toast, modal, confirm, empty
  };
})();
