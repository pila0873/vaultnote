# Участие

Спасибо за интерес к vaultnote.

## Перед PR

```powershell
npm ci
npm run typecheck
npm test
npm run build
```

## Правила

- Один PR: одна тема.
- Не коммитьте секреты, токены и личные vault-файлы.
- Новые UI-элементы должны иметь состояния hover, focus-visible, active и disabled.
- Новые данные должны иметь empty, loading и error состояния.
- Для деструктивных действий используйте Undo или подтверждение.
- Тексты интерфейса на русском, без em dash.

## Структура

- `packages/core`: ядро, индекс, граф, поиск, документы, календарь, sync, crypto.
- `packages/ui`: React UI и платформенные адаптеры.
- `apps/desktop/src-tauri`: Tauri-шелл.
- `apps/mobile`: Capacitor Android.

## Баги

Опишите шаги, ожидаемое и фактическое поведение, версию ОС и приложения.
