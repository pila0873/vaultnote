# Обмен файлами через Git

Короткая инструкция: как переносить vault, код и сборки между устройствами
через GitHub, не теряя версии и не устраивая «final-final-2».

## Что где лежит

| Репозиторий | Что внутри | Кто пишет |
|---|---|---|
| `pila0873/Skrynia` | исходники проекта (приватный) | разработка |
| `pila0873/vaultnote` | публичная копия v1.0, релизы, APK/EXE | только релизы |
| `pila0873/SyncGit` | корень vault: заметки, вложения | приложение и вручную |

Vault не хранится в репозитории кода. Его синхронизирует само приложение
(Настройки → Синхронизация → GitHub), а этот документ — про ручной обмен,
когда нужно перекинуть файлы без приложения.

## Один раз на новом устройстве

SSH-ключ (рекомендуется):

```powershell
ssh-keygen -t ed25519 -C "vaultnote"
Get-Content "$env:USERPROFILE\.ssh\id_ed25519.pub" | Set-Clipboard
# вставить ключ: GitHub → Settings → SSH and GPG keys → New SSH key
ssh -T git@github.com
```

Если SSH недоступен, работает HTTPS с токеном:

```powershell
gh auth login            # или git config --global credential.helper manager
git clone https://github.com/pila0873/Skrynia.git
```

Клонирование и базовая настройка:

```powershell
git clone git@github.com:pila0873/Skrynia.git
cd Skrynia
git config user.name  "pila0873"
git config user.email "you@example.com"
```

## Ежедневный цикл

Перед работой — забрать чужое:

```powershell
git pull --rebase
```

После работы — отдать своё:

```powershell
git status
git add -A
git commit -m "feat: короткое описание"
git push
```

Правила, которые экономят часы:

- Одна задача — один коммит. Сообщение отвечает на «что изменилось», а не «что делал».
- `git pull --rebase` до коммита, а не после конфликта.
- Никогда не коммитить `.secrets/`, `*.keystore`, `keystore.env`, `*.apk`, `node_modules/`, `dist/`, `target/`.
- Большие бинарники (фото, PDF) — в `attachments/` vault-репозитория и через Git LFS, если файлов много.

## Перенос файла с ПК на телефон

Вариант 1 — через vault-репозиторий (файл сразу виден в приложении):

```powershell
cd SyncGit
git pull --rebase
Copy-Item "C:\path\photo.jpg" "attachments\photo.jpg"
git add attachments/photo.jpg
git commit -m "add photo"
git push
```

На телефоне: открыть vaultnote → Синхронизация → Pull.

Вариант 2 — без Git на телефоне: загрузить файл в GitHub через веб-интерфейс
(Add file → Upload files), затем Pull в приложении.

Вариант 3 — отдать файл как релиз (APK, EXE, архивы):

```powershell
gh release upload v1.0.0 .\vaultnote-1.0.0-universal.apk --clobber
```

Релиз — единственное место, где бинарники лежат в Git-истории. В обычные
коммиты их не кладём.

## Конфликты

Приложение при синхронизации не перезаписывает правки: проигравшая версия
уходит в `<имя>.conflict-<время>.md`. В Git конфликт решается вручную:

```powershell
git status                 # какие файлы конфликтуют
git diff                   # что именно разошлось
# отредактировать файл, убрать <<<<<<< ======= >>>>>>>
git add <файл>
git rebase --continue      # или git commit, если это merge
```

Если правка была не нужна:

```powershell
git checkout --ours  -- <файл>
git checkout --theirs -- <файл>
git add <файл>
```

Отменить последний коммит, оставив изменения:

```powershell
git reset --soft HEAD~1
```

Отменить незакоммиченные правки файла:

```powershell
git restore -- <файл>
```

## Ветки для экспериментов

```powershell
git switch -c experiment/canvas
# ... правки ...
git push -u origin experiment/canvas
```

Не понравилось — ветка удаляется, `main` не тронут:

```powershell
git switch main
git branch -D experiment/canvas
git push origin --delete experiment/canvas
```

## Публикация релиза

Публичный репозиторий собирается из отдельной чистой копии, без `.secrets/`,
`qa/` и истории разработки:

```powershell
cd C:\Users\pila0873\Downloads\vaultnote-release
git add -A
git commit -m "release: vX.Y.Z"
git push
gh release create vX.Y.Z .\vaultnote_X.Y.Z_x64-setup.exe .\vaultnote-X.Y.Z-universal.apk `
  --title "vaultnote X.Y.Z" --notes "Что нового"
```

Проверка, что в публичную копию не утекло лишнее:

```powershell
git ls-files | Select-String "secrets|keystore|\.apk$|node_modules"
```

Пусто — можно публиковать.
