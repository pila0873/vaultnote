import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { EditorHandle } from './MarkdownEditor';
import { useAppStore } from '../store/useAppStore';
import './editor.css';

export interface EditorToolbarProps {
  editor: EditorHandle | null;
  noteLocked: boolean;
  hasEncryptedFragments: boolean;
  selectionEmpty: boolean;
  onLockNote: () => void;
  onDecryptFragments: () => void;
  onEncryptSelection: (from: number, to: number) => void;
  expanded: boolean;
  canExpand: boolean;
  onToggleExpanded: () => void;
  fullscreen: boolean;
  onToggleFullscreen: () => void;
}

interface ToolButtonProps {
  label: ReactNode;
  title: string;
  onClick: () => void;
  disabled?: boolean;
  pressed?: boolean;
  className?: string;
}

function ToolButton({ label, title, onClick, disabled, pressed, className }: ToolButtonProps) {
  const classes = className ? `tb-button ${className}` : 'tb-button';
  return (
    <button
      type="button"
      className={classes}
      title={title}
      aria-label={title}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
    >
      <span aria-hidden="true">{label}</span>
    </button>
  );
}

/** Одна команда тулбара: иконка в баре, иконка + подпись в меню «…». */
interface ToolAction {
  id: string;
  label: string;
  icon: ReactNode;
  onClick: () => void;
  title?: string;
  disabled?: boolean;
  pressed?: boolean;
  className?: string;
}

interface ToolGroup {
  id: string;
  ariaLabel: string;
  /** Основные группы не уезжают в меню и не прячутся. */
  primary: boolean;
  bar: ReactNode;
  items: ToolAction[];
}

function Divider() {
  return <span className="tb-divider" aria-hidden="true" />;
}

function IconUndo() {
  return (
    <svg className="tb-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d="M3.5 7.5h6.25a3.25 3.25 0 0 1 0 6.5H8" />
      <path d="M6.5 4.5l-3 3 3 3" />
    </svg>
  );
}

function IconRedo() {
  return (
    <svg className="tb-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d="M12.5 7.5H6.25a3.25 3.25 0 0 0 0 6.5H8" />
      <path d="M9.5 4.5l3 3-3 3" />
    </svg>
  );
}

function IconTable() {
  return (
    <svg className="tb-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <rect x="2.5" y="3.5" width="11" height="9" />
      <path d="M2.5 7h11M6.25 7v5.5M9.75 7v5.5" />
    </svg>
  );
}

function IconOrderedList() {
  return (
    <svg className="tb-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d="M6.5 3.5h7M6.5 8h7M6.5 12.5h7" />
      <path d="M2.2 3.2l.8-.4v2.4M1.9 7.4h1.4l-1.4 1.6h1.4M1.9 11.4h1.4l-1.4 1.6h1.4" />
    </svg>
  );
}

function IconClearFormat() {
  return (
    <svg className="tb-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d="M3 3.5h7M6.5 3.5l-1.8 8" />
      <path d="M2.5 13.5l11-11" />
    </svg>
  );
}

function IconLink() {
  return (
    <svg className="tb-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d="M6.9 9.1a3 3 0 0 0 4.2 0l1.9-1.9a3 3 0 0 0-4.2-4.2l-1 1" />
      <path d="M9.1 6.9a3 3 0 0 0-4.2 0L3 8.8a3 3 0 0 0 4.2 4.2l1-1" />
    </svg>
  );
}

function IconImage() {
  return (
    <svg className="tb-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <rect x="2.5" y="3.5" width="11" height="9" />
      <path d="M3 11l3.2-3.2 2.4 2.4 1.9-1.9 2.5 2.5" />
      <path d="M6 6.5h.01" />
    </svg>
  );
}

function IconClock() {
  return (
    <svg className="tb-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <circle cx="8" cy="8" r="5.5" />
      <path d="M8 4.75V8l2.25 1.5" />
    </svg>
  );
}

function IconLock() {
  return (
    <svg className="tb-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <rect x="3.5" y="7" width="9" height="6" />
      <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
    </svg>
  );
}

function IconUnlock() {
  return (
    <svg className="tb-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <rect x="3.5" y="7" width="9" height="6" />
      <path d="M5.5 7V5a2.5 2.5 0 0 1 4.9-.7" />
    </svg>
  );
}

function IconSelectionLock() {
  return (
    <svg className="tb-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d="M2.5 5.5v-3h3M10.5 2.5h3v3M13.5 10.5v3h-3M5.5 13.5h-3v-3" />
      <rect x="5.5" y="7.5" width="5" height="4" />
      <path d="M6.75 7.5V6.5a1.25 1.25 0 0 1 2.5 0v1" />
    </svg>
  );
}

function IconExpand() {
  return (
    <svg className="tb-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d="M3 3l4 4M3 7V3h4" />
      <path d="M13 13l-4-4M13 9v4H9" />
    </svg>
  );
}

function IconFullscreen() {
  return (
    <svg className="tb-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d="M2.5 6V2.5H6" />
      <path d="M10 2.5h3.5V6" />
      <path d="M13.5 10v3.5H10" />
      <path d="M6 13.5H2.5V10" />
    </svg>
  );
}

function IconEllipsis() {
  return (
    <svg className="tb-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <circle cx="3.5" cy="8" r="1" fill="currentColor" stroke="none" />
      <circle cx="8" cy="8" r="1" fill="currentColor" stroke="none" />
      <circle cx="12.5" cy="8" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function nowStamp(): string {
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(
    now.getHours(),
  )}:${pad(now.getMinutes())}`;
}

// Геометрия тулбара: значения повторяют editor.css, чтобы расчёт посадки
// совпадал с тем, что видно. Меняешь CSS — меняй и здесь.
const BAR_PADDING = 16;
const GROUP_GAP = 2;
const DIVIDER_WIDTH = 9;
const OVERFLOW_WIDTH = 32;

function sameIds(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return false;
  return true;
}

export function EditorToolbar({
  editor,
  noteLocked,
  hasEncryptedFragments,
  selectionEmpty,
  onLockNote,
  onDecryptFragments,
  onEncryptSelection,
  expanded,
  canExpand,
  onToggleExpanded,
  fullscreen,
  onToggleFullscreen,
}: EditorToolbarProps) {
  const ready = editor !== null;
  const rootRef = useRef<HTMLDivElement | null>(null);
  const railRef = useRef<HTMLDivElement | null>(null);
  const rowRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [wrapped, setWrapped] = useState(false);
  const [visibleIds, setVisibleIds] = useState<string[]>([]);

  const encryptSelection = () => {
    if (!editor) return;
    const range = editor.getSelectionRange();
    onEncryptSelection(range.from, range.to);
  };

  const insertLink = () => {
    if (!editor) return;
    const label = editor.getSelection() || 'ссылка';
    editor.replaceSelection(`[${label}](https://)`);
  };

  const insertImage = () => {
    fileRef.current?.click();
  };

  const insertPhotoFiles = async (files: FileList | File[] | null) => {
    if (!editor || !files) return;
    for (const file of Array.from(files)) {
      if (!file.type.startsWith('image/')) continue;
      const path = await useAppStore.getState().importPhoto(file);
      if (!path) return;
      const alt = file.name.replace(/\.[^.]+$/, '') || 'фото';
      editor.insertBlock(`![${alt}](${path})`);
    }
  };

  const insertCodeBlock = () => {
    if (!editor) return;
    const selected = editor.getSelection();
    editor.insertBlock(selected ? '```\n' + selected + '\n```' : '```\n\n```');
  };

  const historyActions: ToolAction[] = [
    {
      id: 'undo',
      label: 'Отменить',
      icon: <IconUndo />,
      onClick: () => editor?.undo(),
      disabled: !ready,
    },
    {
      id: 'redo',
      label: 'Повторить',
      icon: <IconRedo />,
      onClick: () => editor?.redo(),
      disabled: !ready,
    },
  ];

  const inlineActions: ToolAction[] = [
    {
      id: 'bold',
      label: 'Жирный',
      title: 'Жирный (**текст**)',
      icon: 'B',
      className: 'tb-bold',
      onClick: () => editor?.wrapSelection('**', '**'),
      disabled: !ready,
    },
    {
      id: 'italic',
      label: 'Курсив',
      title: 'Курсив (*текст*)',
      icon: 'I',
      className: 'tb-italic',
      onClick: () => editor?.wrapSelection('*', '*'),
      disabled: !ready,
    },
    {
      id: 'strike',
      label: 'Зачёркнутый',
      title: 'Зачёркнутый (~~текст~~)',
      icon: 'S',
      className: 'tb-strike',
      onClick: () => editor?.wrapSelection('~~', '~~'),
      disabled: !ready,
    },
  ];

  const inlineExtraActions: ToolAction[] = [
    {
      id: 'code-inline',
      label: 'Код в строке',
      title: 'Код в строке (`код`)',
      icon: '`',
      className: 'tb-code',
      onClick: () => editor?.wrapSelection('`', '`'),
      disabled: !ready,
    },
    {
      id: 'highlight',
      label: 'Подсветка',
      title: 'Подсветка (==текст==)',
      icon: '==',
      className: 'tb-mark',
      onClick: () => editor?.wrapSelection('==', '=='),
      disabled: !ready,
    },
  ];

  const listActions: ToolAction[] = [
    {
      id: 'list-bullet',
      label: 'Маркированный список',
      icon: '•',
      onClick: () => editor?.toggleLinePrefix('- '),
      disabled: !ready,
    },
    {
      id: 'list-number',
      label: 'Нумерованный список',
      icon: <IconOrderedList />,
      onClick: () => editor?.toggleLinePrefix('1. '),
      disabled: !ready,
    },
    {
      id: 'list-task',
      label: 'Список задач',
      title: 'Список задач (- [ ] …)',
      icon: '☑',
      onClick: () => editor?.toggleLinePrefix('- [ ] '),
      disabled: !ready,
    },
  ];

  const blockActions: ToolAction[] = [
    {
      id: 'quote',
      label: 'Цитата',
      title: 'Цитата (> текст)',
      icon: '❝',
      onClick: () => editor?.toggleLinePrefix('> '),
      disabled: !ready,
    },
    {
      id: 'code-block',
      label: 'Блок кода',
      icon: <span className="tb-code">{'```'}</span>,
      onClick: insertCodeBlock,
      disabled: !ready,
    },
    {
      id: 'table',
      label: 'Таблица',
      icon: <IconTable />,
      onClick: () => editor?.insertBlock('| Столбец | Столбец |\n| --- | --- |\n|  |  |'),
      disabled: !ready,
    },
    {
      id: 'callout',
      label: 'Callout',
      title: 'Callout (> [!note])',
      icon: <span className="tb-box">!</span>,
      onClick: () => editor?.insertBlock('> [!note]\n> Текст заметки'),
      disabled: !ready,
    },
    {
      id: 'rule',
      label: 'Разделитель',
      title: 'Горизонтальный разделитель',
      icon: <span className="tb-rule" aria-hidden="true" />,
      onClick: () => editor?.insertBlock('---'),
      disabled: !ready,
    },
  ];

  const insertActions: ToolAction[] = [
    { id: 'link', label: 'Ссылка', icon: <IconLink />, onClick: insertLink, disabled: !ready },
    {
      id: 'image',
      label: 'Изображение',
      icon: <IconImage />,
      onClick: insertImage,
      disabled: !ready,
    },
    {
      id: 'date',
      label: 'Дата и время',
      title: 'Текущая дата и время',
      icon: <IconClock />,
      onClick: () => editor?.replaceSelection(nowStamp()),
      disabled: !ready,
    },
  ];

  const formatActions: ToolAction[] = [
    {
      id: 'clear',
      label: 'Очистить форматирование',
      icon: <IconClearFormat />,
      className: 'tb-clear',
      onClick: () => editor?.clearFormatting(),
      disabled: !ready,
    },
  ];

  const cryptoActions: ToolAction[] = [
    {
      id: 'lock-note',
      label: 'Зашифровать заметку',
      icon: <IconLock />,
      onClick: onLockNote,
      disabled: !ready || noteLocked,
    },
    {
      id: 'decrypt-fragments',
      label: 'Расшифровать фрагменты',
      icon: <IconUnlock />,
      onClick: onDecryptFragments,
      disabled: !ready || !hasEncryptedFragments,
    },
    {
      id: 'encrypt-selection',
      label: 'Зашифровать выделение',
      icon: <IconSelectionLock />,
      onClick: encryptSelection,
      disabled: !ready || selectionEmpty,
    },
  ];

  const workspaceActions: ToolAction[] = [
    {
      id: 'expand',
      label: expanded ? 'Свернуть рабочую область' : 'Развернуть рабочую область',
      title: canExpand ? 'Развернуть рабочую область' : 'Доступно в режиме разделения',
      icon: <IconExpand />,
      onClick: onToggleExpanded,
      pressed: expanded,
      disabled: !canExpand,
    },
    {
      id: 'fullscreen',
      label: fullscreen ? 'Выйти из полноэкранного режима' : 'На весь экран',
      title: fullscreen ? 'Выйти из полноэкранного режима' : 'На весь экран',
      icon: <IconFullscreen />,
      onClick: onToggleFullscreen,
      pressed: fullscreen,
    },
  ];

  const barFor = (items: ToolAction[]) =>
    items.map((action) => (
      <ToolButton
        key={action.id}
        label={action.icon}
        title={action.title ?? action.label}
        onClick={action.onClick}
        disabled={action.disabled}
        pressed={action.pressed}
        className={action.className}
      />
    ));

  const headingSelect = (
    <select
      className="tb-select"
      aria-label="Уровень заголовка"
      value=""
      disabled={!ready}
      onChange={(event) => {
        const level = Number(event.target.value);
        if (!editor || !level) return;
        editor.toggleLinePrefix(`${'#'.repeat(level)} `);
      }}
    >
      <option value="" disabled>
        H1 H2 H3
      </option>
      <option value="1">H1</option>
      <option value="2">H2</option>
      <option value="3">H3</option>
    </select>
  );

  const groups: ToolGroup[] = [
    {
      id: 'history',
      ariaLabel: 'История',
      primary: true,
      bar: barFor(historyActions),
      items: historyActions,
    },
    {
      id: 'headings',
      ariaLabel: 'Заголовки',
      primary: true,
      bar: headingSelect,
      items: [],
    },
    {
      id: 'inline',
      ariaLabel: 'Строка',
      primary: true,
      bar: barFor(inlineActions),
      items: inlineActions,
    },
    {
      id: 'lists',
      ariaLabel: 'Списки',
      primary: true,
      bar: barFor(listActions),
      items: listActions,
    },
    {
      id: 'inline-extra',
      ariaLabel: 'Код и подсветка',
      primary: false,
      bar: barFor(inlineExtraActions),
      items: inlineExtraActions,
    },
    {
      id: 'blocks',
      ariaLabel: 'Блоки',
      primary: false,
      bar: barFor(blockActions),
      items: blockActions,
    },
    {
      id: 'insert',
      ariaLabel: 'Вставка',
      primary: false,
      bar: barFor(insertActions),
      items: insertActions,
    },
    {
      id: 'format',
      ariaLabel: 'Оформление',
      primary: false,
      bar: barFor(formatActions),
      items: formatActions,
    },
    {
      id: 'crypto',
      ariaLabel: 'Шифрование',
      primary: false,
      bar: barFor(cryptoActions),
      items: cryptoActions,
    },
    {
      id: 'workspace',
      ariaLabel: 'Рабочая область',
      primary: false,
      bar: barFor(workspaceActions),
      items: workspaceActions,
    },
  ];

  const groupsRef = useRef(groups);
  groupsRef.current = groups;

  const allIds = groups.map((group) => group.id);
  const visible = visibleIds.length ? visibleIds : allIds;
  const groupById = new Map(groups.map((group) => [group.id, group]));
  const shown = visible.map((id) => groupById.get(id)).filter(Boolean) as ToolGroup[];
  const hidden = groups.filter((group) => !visible.includes(group.id));
  const hiddenItems = hidden.flatMap((group) => group.items);

  const measure = useCallback(() => {
    const root = rootRef.current;
    const rail = railRef.current;
    if (!root || !rail) return;

    const width = root.getBoundingClientRect().width;
    if (width < 40) return;

    const current = groupsRef.current;
    const measures = new Map<string, number>();
    rail.querySelectorAll<HTMLElement>('[data-measure]').forEach((node) => {
      measures.set(node.dataset.measure ?? '', node.getBoundingClientRect().width);
    });

    const primaryIds = current.filter((group) => group.primary).map((group) => group.id);
    const secondaryIds = current.filter((group) => !group.primary).map((group) => group.id);
    const widthOf = (id: string) => measures.get(id) ?? 0;

    let used = 0;
    for (const id of primaryIds) used += widthOf(id) + GROUP_GAP;

    const budget = width - BAR_PADDING;
    const needsWrap = used + OVERFLOW_WIDTH > budget;

    const next: string[] = [...primaryIds];
    if (!needsWrap) {
      for (const id of secondaryIds) {
        const cost = widthOf(id) + GROUP_GAP + DIVIDER_WIDTH;
        if (used + cost + OVERFLOW_WIDTH > budget) break;
        next.push(id);
        used += cost;
      }
    }

    setWrapped((prev) => (prev === needsWrap ? prev : needsWrap));
    setVisibleIds((prev) => (sameIds(prev, next) ? prev : next));
  }, []);

  // Оценка по мерной линейке может ошибиться на пару пикселей (разделители,
  // округление). Здесь сверяемся с реальной раскладкой и убираем лишнее,
  // пока строка не перестанет переполняться.
  useLayoutEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    if (row.scrollWidth <= row.clientWidth + 1) return;

    const current = visibleIds.length ? visibleIds : allIds;
    const removable = [...current].reverse().find((id) => !groupById.get(id)?.primary);
    if (removable) {
      setVisibleIds(current.filter((id) => id !== removable));
      return;
    }
    setWrapped(true);
  });

  useLayoutEffect(() => {
    measure();
  }, [measure]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const observer = new ResizeObserver(() => measure());
    observer.observe(root);
    window.addEventListener('resize', measure);
    const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
    void fonts?.ready.then(() => measure());
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [measure]);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const root = rootRef.current;
      if (root && event.target instanceof Node && root.contains(event.target)) return;
      setMenuOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setMenuOpen(false);
        triggerRef.current?.focus();
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  // Смена набора видимых групп могла спрятать кнопки, пока меню открыто.
  useEffect(() => {
    if (hiddenItems.length === 0 && menuOpen) setMenuOpen(false);
  }, [hiddenItems.length, menuOpen]);

  return (
    <div
      ref={rootRef}
      className={`editor-toolbar${wrapped ? ' is-wrapped' : ''}`}
      role="toolbar"
      aria-label="Форматирование Markdown"
    >
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        multiple
        className="tb-file-input"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          const picked = event.currentTarget.files
            ? Array.from(event.currentTarget.files)
            : [];
          event.currentTarget.value = '';
          void insertPhotoFiles(picked);
        }}
      />
      <div className="tb-row" ref={rowRef}>
        {shown.map((group, index) => (
          <span key={group.id} className="tb-group" role="group" aria-label={group.ariaLabel}>
            {!wrapped && index > 0 ? <Divider /> : null}
            {group.bar}
          </span>
        ))}

        {hiddenItems.length > 0 ? (
          <span className="tb-overflow">
            <button
              ref={triggerRef}
              type="button"
              className="tb-button tb-overflow-button"
              title="Ещё инструменты"
              aria-label="Ещё инструменты"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((prev) => !prev)}
            >
              <IconEllipsis />
            </button>
          </span>
        ) : null}
      </div>

      {/* Меню живёт вне .tb-row: строка обрезает содержимое, а список должен
          выходить за её пределы. */}
      {menuOpen ? (
        <div className="tb-menu" role="menu" aria-label="Ещё инструменты">
          {hidden.map((group) =>
            group.items.map((action) => (
              <button
                key={action.id}
                type="button"
                role="menuitem"
                className="tb-menu-item"
                disabled={action.disabled}
                title={action.title ?? action.label}
                aria-current={action.pressed ? 'true' : undefined}
                onClick={() => {
                  setMenuOpen(false);
                  action.onClick();
                }}
              >
                <span className="tb-menu-icon" aria-hidden="true">
                  {action.icon}
                </span>
                <span className="tb-menu-label">{action.label}</span>
              </button>
            )),
          )}
        </div>
      ) : null}

      {/* Мерная линейка: та же вёрстка, нулевая непрозрачность, вне потока.
          Нужна, чтобы знать ширину каждой группы до того, как её спрятать. */}
      <div className="tb-rail" ref={railRef} aria-hidden="true" inert>
        {groups.map((group) => (
          <span key={group.id} className="tb-group" data-measure={group.id}>
            {group.bar}
          </span>
        ))}
      </div>
    </div>
  );
}
