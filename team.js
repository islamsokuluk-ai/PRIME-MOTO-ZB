/* ============================================================
   PRIME MOTO CRM 2.0 — Сотрудники и локальные роли
   Внимание: роли в браузере не заменяют серверную авторизацию.
   ============================================================ */
const Team = (() => {
  const ACTIVE_KEY = 'activeEmployeeId';
  let members = [];
  let activeId = null;
  const roleNames = { owner: 'Владелец', admin: 'Администратор', seller: 'Продавец' };

  async function init() {
    members = await DB.getAll(DB.STORES.employees);
    if (!members.length) {
      const owner = { id: DB.uid('emp'), name: 'Владелец', role: 'owner', createdAt: Date.now() };
      await DB.add(DB.STORES.employees, owner);
      members = [owner];
    }
    const saved = await DB.get(DB.STORES.settings, ACTIVE_KEY);
    activeId = members.some((m) => m.id === saved?.value) ? saved.value : (members.find((m) => m.role === 'owner') || members[0]).id;
    await DB.put(DB.STORES.settings, { key: ACTIVE_KEY, value: activeId });
    updateHeader();
  }
  function current() { return members.find((m) => m.id === activeId) || members[0] || null; }
  function can(permission) {
    const role = current()?.role || 'seller';
    if (role === 'owner') return true;
    if (role === 'admin') return ['manageProducts', 'manageFinance', 'viewAnalytics', 'viewProducts', 'viewHistory', 'sell'].includes(permission);
    return ['sell', 'viewProducts', 'viewHistory'].includes(permission);
  }
  function updateHeader() {
    const currentUser = current();
    const el = document.getElementById('topbarSubtitle');
    if (el && currentUser) el.textContent = currentUser.name;
  }
  async function all() { members = await DB.getAll(DB.STORES.employees); return members; }
  async function save({ name, role }, id = null) {
    if (!can('manageTeam')) throw new Error('Добавлять сотрудников может только владелец.');
    if (!name?.trim()) throw new Error('Введите имя сотрудника.');
    if (role === 'owner') throw new Error('Нельзя создать второго владельца.');
    const row = id ? await DB.get(DB.STORES.employees, id) : { id: DB.uid('emp'), createdAt: Date.now() };
    if (!row) throw new Error('Сотрудник не найден.');
    row.name = name.trim(); row.role = role === 'admin' ? 'admin' : 'seller'; row.updatedAt = Date.now();
    await DB.put(DB.STORES.employees, row); await all(); return row;
  }
  async function activate(id) {
    if (!members.some((m) => m.id === id)) return;
    activeId = id; await DB.put(DB.STORES.settings, { key: ACTIVE_KEY, value: id }); updateHeader(); render(); Settings.refreshPermissions(); const addProduct = document.getElementById('addProductBtn'); if (addProduct) addProduct.hidden = !can('manageProducts');
    UI.toast(`Активный профиль: ${current().name}`, 'success');
  }
  async function remove(id) {
    const target = await DB.get(DB.STORES.employees, id);
    if (!target || target.role === 'owner') throw new Error('Профиль владельца нельзя удалить.');
    if (id === activeId) throw new Error('Сначала переключитесь на другой профиль.');
    await DB.remove(DB.STORES.employees, id); await all(); render();
  }
  function bind() { document.getElementById('addEmployeeBtn')?.addEventListener('click', () => openForm()); }
  function openForm(id = null) {
    if (!can('manageTeam')) { UI.toast('Управлять сотрудниками может только владелец', 'warn'); return; }
    (async () => {
      const old = id ? await DB.get(DB.STORES.employees, id) : null;
      const form = document.createElement('form'); form.className = 'stack-form';
      form.innerHTML = `<div class="field"><label>Имя сотрудника *</label><input name="name" required maxlength="50" value="${UI.esc(old?.name || '')}" placeholder="Имя"></div>
        <div class="field"><label>Роль</label><select name="role"><option value="seller" ${old?.role === 'seller' ? 'selected' : ''}>Продавец</option><option value="admin" ${old?.role === 'admin' ? 'selected' : ''}>Администратор</option></select></div>`;
      UI.modal({ title: old ? 'Изменить сотрудника' : 'Новый сотрудник', body: form, actions: [
        { label: 'Отмена', class: 'btn-ghost', onClick: (close) => close() },
        { label: 'Сохранить', class: 'btn-primary', onClick: async (close) => {
          if (!form.reportValidity()) return;
          try { await save({ name: form.elements.namedItem('name').value, role: form.elements.namedItem('role').value }, id); close(); render(); UI.toast('Профиль сохранён', 'success'); }
          catch (e) { UI.toast(e.message, 'error'); }
        } }
      ] });
    })();
  }
  async function render() {
    const root = document.getElementById('teamList'); if (!root) return;
    await all(); updateHeader();
    const owner = can('manageTeam');
    root.innerHTML = members.map((m) => `
      <div class="employee-row ${m.id === activeId ? 'employee-active' : ''}">
        <div class="employee-avatar">${UI.esc((m.name || '?').slice(0, 1).toUpperCase())}</div>
        <div class="finance-row-main"><strong>${UI.esc(m.name)} ${m.id === activeId ? '<span class="employee-current">Текущий</span>' : ''}</strong><span class="muted">${roleNames[m.role] || 'Сотрудник'}</span></div>
        <div class="employee-actions">${m.id !== activeId ? `<button class="btn-secondary small" data-activate="${m.id}">Выбрать</button>` : ''}${owner && m.role !== 'owner' ? `<button class="mini-danger" data-edit-employee="${m.id}" title="Изменить">✎</button><button class="mini-danger" data-remove-employee="${m.id}" title="Удалить">×</button>` : ''}</div>
      </div>`).join('');
    root.querySelectorAll('[data-activate]').forEach((b) => b.addEventListener('click', () => activate(b.dataset.activate)));
    root.querySelectorAll('[data-edit-employee]').forEach((b) => b.addEventListener('click', () => openForm(b.dataset.editEmployee)));
    root.querySelectorAll('[data-remove-employee]').forEach((b) => b.addEventListener('click', () => UI.confirm('Удалить этого сотрудника?', async () => { try { await remove(b.dataset.removeEmployee); UI.toast('Сотрудник удалён', 'success'); } catch (e) { UI.toast(e.message, 'error'); } }, 'Удалить')));
    const addBtn = document.getElementById('addEmployeeBtn'); if (addBtn) addBtn.hidden = !owner;
    const notice = document.getElementById('teamNotice'); if (notice) notice.textContent = owner ? 'Вы вошли как владелец. Вы можете управлять сотрудниками.' : 'Вы вошли в локальный профиль сотрудника. Управление командой доступно владельцу.';
  }
  return { init, current, can, all, save, activate, bind, render, roleNames };
})();
