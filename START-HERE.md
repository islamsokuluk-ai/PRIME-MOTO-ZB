# PRIME MOTO v1.4.1 — что уже сделано и что осталось

## Уже сделано в Supabase (проект hcnsmwmznlkekqnhwhif)
- Создана таблица `pm_records` с защитой (каждый видит только свои записи)
- Выданы права только вошедшим пользователям, анонимам доступ закрыт
- Проверено на реальной базе: свои данные виден, чужие — нет, запись «за другого» заблокирована
- Адрес проекта и публичный ключ уже вписаны в `cloud-config.js`
- Другие таблицы проекта (shops, shop_members, crm_records) не тронуты

## Осталось сделать вам (10 минут)
1. GitHub: Releases → Create a new release → тег `stable-v1.0` (точка отката)
2. GitHub: создать ветку `improvements`, загрузить ВСЕ файлы из этой папки (Add file → Upload files), Commit
3. GitHub: Settings → Pages → Branch: `improvements` → Save, подождать 1–2 минуты
4. Телефон: закрыть приложение полностью, открыть 2 раза. «Ещё» → версия 1.4.1
5. «Ещё» → «Экспорт JSON» (страховка)
6. «Ещё» → ☁ Облако → email и пароль от Supabase-аккаунта → «Войти в облако»
   Email в проекте: taspolotovislambek@gmail.com
   Забыли пароль: Supabase → Authentication → Users → ⋯ у пользователя → Send password recovery
7. Проверка: Supabase → Table Editor → pm_records — появились записи

Подробности и решение проблем — SETUP-CLOUD.md. Откат — ROLLBACK.md.
