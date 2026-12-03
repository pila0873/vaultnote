import { lazy, Suspense, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { useAppStore, type ThemeId } from '../store/useAppStore';
import { CloseIcon } from './icons';
import { useModalFocus } from './useModalFocus';

const SyncSettings = lazy(() =>
  import('../features/calendar').then((m) => ({ default: m.SyncSettings })),
);

const THEME_PRESETS: { id: ThemeId; label: string; note: string }[] = [
  { id: 'field-log', label: 'Полевой журнал', note: 'тёмный, по умолчанию' },
  { id: 'carbon-copy', label: 'Копирка', note: 'тёплая бумага' },
  { id: 'black-stallion', label: 'Чёрный жеребец', note: 'зелёно-чёрный' },
  { id: 'blood-god', label: 'Кровавый бог', note: 'графит и бордо' },
  { id: 'industrial-signal', label: 'Промышленный сигнал', note: 'чёрный и оранжевый' },
];

export function SettingsDialog() {
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const openSettings = useAppStore((s) => s.openSettings);
  const notes = useAppStore((s) => s.notes);
  const tags = useAppStore((s) => s.tags);
  const coreSource = useAppStore((s) => s.coreSource);
  const vaultRoot = useAppStore((s) => s.vaultRoot);
  const platform = useAppStore((s) => s.platform);
  const core = useAppStore((s) => s.core);

  const close = () => openSettings(false);
  const { containerRef, onKeyDown } = useModalFocus(close);

  const [focusPreset, setFocusPreset] = useState<number | null>(null);
  const presetRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const presetActive = THEME_PRESETS.some((preset) => preset.id === settings.theme);
  const selectedPreset = THEME_PRESETS.findIndex((preset) => preset.id === settings.theme);
  const rovingPreset = focusPreset ?? (selectedPreset >= 0 ? selectedPreset : 0);

  const movePreset = (target: number) => {
    const last = THEME_PRESETS.length - 1;
    const next = target < 0 ? last : target > last ? 0 : target;
    setFocusPreset(next);
    updateSettings({ theme: THEME_PRESETS[next].id });
    presetRefs.current[next]?.focus();
  };

  const onPresetKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowDown':
        event.preventDefault();
        movePreset(index + 1);
        break;
      case 'ArrowLeft':
      case 'ArrowUp':
        event.preventDefault();
        movePreset(index - 1);
        break;
      case 'Home':
        event.preventDefault();
        movePreset(0);
        break;
      case 'End':
        event.preventDefault();
        movePreset(THEME_PRESETS.length - 1);
        break;
      default:
        break;
    }
  };

  const dialog = (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div
        ref={containerRef}
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-dialog-title"
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <div className="modal-head">
          <h2 id="settings-dialog-title">Настройки</h2>
          <button
            type="button"
            className="icon-button"
            aria-label="Закрыть настройки"
            onClick={close}
          >
            <CloseIcon size={15} />
          </button>
        </div>

        <div className="modal-body">
          <section className="settings-section">
            <h3 className="panel-title" id="settings-theme-title">
              Тема
            </h3>
            <div
              className="theme-grid"
              role="radiogroup"
              aria-labelledby="settings-theme-title"
              onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                  setFocusPreset(null);
                }
              }}
            >
              {THEME_PRESETS.map((preset, index) => {
                const selected = settings.theme === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    tabIndex={index === rovingPreset ? 0 : -1}
                    className={`theme-option${selected ? ' is-active' : ''}`}
                    ref={(node) => {
                      presetRefs.current[index] = node;
                    }}
                    onClick={() => {
                      setFocusPreset(index);
                      updateSettings({ theme: preset.id });
                    }}
                    onKeyDown={(event) => onPresetKeyDown(event, index)}
                  >
                    <span className="theme-swatch" data-theme={preset.id} aria-hidden="true">
                      <i className="swatch-dot swatch-app" />
                      <i className="swatch-dot swatch-accent" />
                      <i className="swatch-dot swatch-text" />
                    </span>
                    <span className="theme-copy">
                      <span className="theme-name">{preset.label}</span>
                      <span className="theme-note">{preset.note}</span>
                    </span>
                  </button>
                );
              })}
            </div>
            {!presetActive ? (
              <p className="muted small">
                Активна дополнительная тема «{settings.theme}». Выберите один из пяти пресетов
                выше, чтобы вернуться к быстрому переключателю.
              </p>
            ) : null}
          </section>

          <section className="settings-section">
            <h3 className="panel-title">Редактор</h3>
            <label className="settings-row">
              <span>Размер шрифта</span>
              <input
                type="range"
                min={12}
                max={24}
                step={1}
                value={settings.fontSize}
                onChange={(event) => updateSettings({ fontSize: Number(event.target.value) })}
              />
              <span className="settings-value">{settings.fontSize}px</span>
            </label>
          </section>

          <section className="settings-section">
            <h3 className="panel-title">Граф</h3>
            <label className="settings-row">
              <span>Глубина локального графа</span>
              <input
                type="range"
                min={1}
                max={4}
                step={1}
                value={settings.graphDepth}
                onChange={(event) => updateSettings({ graphDepth: Number(event.target.value) })}
              />
              <span className="settings-value">{settings.graphDepth}</span>
            </label>
            <label className="settings-row settings-check">
              <input
                type="checkbox"
                checked={settings.graphTags}
                onChange={(event) => updateSettings({ graphTags: event.target.checked })}
              />
              <span>Показывать теги как узлы</span>
            </label>
          </section>

          {core ? (
            <section className="settings-section">
              <h3 className="panel-title">Синхронизация</h3>
              <Suspense fallback={<p className="muted small">Загружаем настройки sync…</p>}>
                <SyncSettings sync={core.sync} />
              </Suspense>
            </section>
          ) : null}

          <section className="settings-section">
            <h3 className="panel-title">Vault</h3>
            <dl className="settings-dl">
              <dt>Корень</dt>
              <dd>{vaultRoot || 'не задан'}</dd>
              <dt>Ядро</dt>
              <dd>{coreSource === 'core' ? '@vaultnote/core' : 'mock (в памяти)'}</dd>
              <dt>Платформа</dt>
              <dd>{platform?.kind ?? 'browser'}</dd>
              <dt>Заметки</dt>
              <dd>{notes.length}</dd>
              <dt>Теги</dt>
              <dd>{tags.length}</dd>
            </dl>
          </section>
        </div>

        <div className="modal-foot">
          <span className="muted small">Изменения применяются сразу и сохраняются локально.</span>
          <button type="button" className="primary-button" onClick={close}>
            Готово
          </button>
        </div>
      </div>
    </div>
  );

  return createPortal(dialog, document.body);
}
