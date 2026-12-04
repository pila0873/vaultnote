# GitHub: репозитории и доступ

## Репозитории

| Репозиторий | Назначение | Что внутри |
|---|---|---|
| `pila0873/Skrynia` | проект и публикация | код vaultnote, docs, examples |
| `pila0873/SyncGit` | синхронизация ПК ↔ Android | только vault (Markdown + вложения) |

`SyncGit` — корень vault. Приложение синхронизирует его содержимое, исключая `.vault/`.

## Требования к токену (fine-grained PAT)

- Repository access: **Both** `Skrynia` и `SyncGit` (или All repositories).
- Repository permissions:
  - **Contents: Read and write** — обязательно.
  - Metadata: Read-only — выдаётся автоматически.
- Срок действия — минимальный разумный.

> Токен из чата считается скомпрометированным. После настройки перевыпусти его
> и обнови `.secrets/github.env` (файл gitignored).

## Локальные переменные

`.secrets/github.env` (не коммитится):

```
GITHUB_TOKEN=...
GITHUB_OWNER=pila0873
GITHUB_PROJECT_REPO=Skrynia
GITHUB_SYNC_REPO=SyncGit
```

Шаблон — `.env.example`.

## Проверка доступа

```powershell
# чтение
curl.exe -H "Authorization: Bearer $env:GITHUB_TOKEN" `
  https://api.github.com/repos/pila0873/SyncGit

# запись (создаст тестовый файл)
curl.exe -X PUT -H "Authorization: Bearer $env:GITHUB_TOKEN" `
  -H "Content-Type: application/json" `
  -d '{"message":"smoke","content":"aGVsbG8="}' `
  https://api.github.com/repos/pila0873/SyncGit/contents/smoke.txt
```

## Синхронизация в приложении

1. Настройки → Синхронизация → GitHub.
2. Repo: `pila0873/SyncGit`, branch: `main`, PAT.
3. Save config → Pull (на телефоне) / Push (на ПК).
