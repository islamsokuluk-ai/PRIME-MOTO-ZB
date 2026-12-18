/* PRIME MOTO CRM — версия приложения */
const APP_VERSION = '1.8.0';

/* Расширенная статистика: подключается сама, правка index.html не нужна */
(() => {
  const load = () => {
    const l = document.createElement('link');
    l.rel = 'stylesheet'; l.href = 'stats-pro.css';
    document.head.appendChild(l);
    const s = document.createElement('script');
    s.src = 'stats-pro.js';
    document.body.appendChild(s);
  };
  document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', load) : load();
})();
