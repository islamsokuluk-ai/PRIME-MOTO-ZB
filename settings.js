/* ============================================================
   PRIME MOTO CRM — Настройки, тема, демо-данные
   ============================================================ */

const Settings = (() => {

  const KEY_THEME = 'theme';

  async function getTheme() {
    const rec = await DB.get(DB.STORES.settings, KEY_THEME);
    return rec?.value || 'dark';
  }

  async function setTheme(theme) {
    await DB.put(DB.STORES.settings, { key: KEY_THEME, value: theme });
    applyTheme(theme);
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
  }

  /* ---- Инициализация обработчиков настроек ---- */
  async function init() {
    // Тема
    const theme = await getTheme();
    applyTheme(theme);
    const toggle = document.getElementById('themeToggle');
    if (toggle) {
      toggle.checked = theme === 'dark';
      toggle.addEventListener('change', () =>
        setTheme(toggle.checked ? 'dark' : 'light'));
    }

    // Экспорт / импорт
    document.getElementById('exportBtn')?.addEventListener('click', Backup.exportJSON);
    const importFile = document.getElementById('importFile');
    document.getElementById('importBtn')?.addEventListener('click', () => importFile.click());
    importFile?.addEventListener('change', (e) => {
      if (e.target.files[0]) Backup.importJSON(e.target.files[0]);
      e.target.value = '';
    });

    document.getElementById('exportCsvBtn')?.addEventListener('click', Backup.exportCSV);
    const ver = document.getElementById('appVersion');
    if (ver) ver.textContent = APP_VERSION;
    Backup.showLast();

  }

  return { getTheme, setTheme, applyTheme, init };
})();
