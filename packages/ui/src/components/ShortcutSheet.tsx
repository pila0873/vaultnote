import { useEffect, useRef } from 'react';
import { CloseIcon } from './icons';

interface ShortcutSheetProps {
  onClose: () => void;
}

interface ShortcutRow {
  keys: string[];
  label: string;
}

const ROWS: ShortcutRow[] = [
  { keys: ['Ctrl', 'K'], label: 'Палитра команд и поиск' },
  { keys: ['Ctrl', 'N'], label: 'Новая заметка' },
  { keys: ['Ctrl', 'Shift', 'N'], label: 'Новая папка' },
  { keys: ['Ctrl', 'W'], label: 'Закрыть текущую вкладку' },
  { keys: ['Ctrl', 'Tab'], label: 'Следующая вкладка' },
  { keys: ['Ctrl', 'Shift', 'Tab'], label: 'Предыдущая вкладка' },
  { keys: ['Ctrl', 'S'], label: 'Сохранить сейчас' },
  { keys: ['Ctrl', 'Shift', 'G'], label: 'Граф связей' },
  { keys: ['?'], label: 'Эта шпаргалка' },
  { keys: ['Esc'], label: 'Закрыть палитру, диалог или меню' },
];

export function ShortcutSheet({ onClose }: ShortcutSheetProps) {
  const closeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="shortcut-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcut-sheet-title"
      >
        <div className="shortcut-sheet-head">
          <h2 id="shortcut-sheet-title">Горячие клавиши</h2>
          <button
            ref={closeRef}
            type="button"
            className="icon-button"
            aria-label="Закрыть шпаргалку"
            title="Закрыть"
            onClick={onClose}
          >
            <CloseIcon size={15} />
          </button>
        </div>

        <ul className="shortcut-list">
          {ROWS.map((row) => (
            <li key={`${row.keys.join('+')}:${row.label}`} className="shortcut-row">
              <span className="shortcut-label">{row.label}</span>
              <span className="shortcut-keys">
                {row.keys.map((key) => (
                  <kbd key={key}>{key}</kbd>
                ))}
              </span>
            </li>
          ))}
        </ul>

        <div className="shortcut-sheet-foot">
          <span className="muted small">На macOS Ctrl заменяется на Cmd.</span>
          <button type="button" className="ghost-button" onClick={onClose}>
            Закрыть
          </button>
        </div>
      </div>
    </div>
  );
}
