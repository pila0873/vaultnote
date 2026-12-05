import { lazy, Suspense, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { useAppStore, type CustomTheme, type ThemeId } from '../store/useAppStore';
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
  { id: 'forest-concrete', label: 'Лес и бетон', note: 'холодная зелень' },
  { id: 'crimson-forest', label: 'Багровый лес', note: 'тёмно-красный' },
];

const BASE_COLORS: CustomTheme['colors'] = {
  appBg: '#081919',
  sidebarBg: '#16191e',
  panelBg: '#223330',
  editorBg: '#081919',
  text: '#e6e4dc',
  accent: '#75b69a',
  border: '#4d524b',
};

function readCurrentColors(): CustomTheme['colors'] {
  const style = getComputedStyle(document.documentElement);
  const read = (name: string, fallback: string) => {
    const value = style.getPropertyValue(name).trim();
    return /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
  };
  return {
    appBg: read('--color-app-bg', BASE_COLORS.appBg),
    sidebarBg: read('--color-sidebar-bg', BASE_COLORS.sidebarBg),
    panelBg: read('--color-panel-bg', BASE_COLORS.panelBg),
    editorBg: read('--color-editor-bg', BASE_COLORS.editorBg),
    text: read('--color-text', BASE_COLORS.text),
    accent: read('--color-accent', BASE_COLORS.accent),
    border: read('--color-border', BASE_COLORS.border),
  };
}

interface ColorRowProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
}

function ColorRow({ label, value, onChange }: ColorRowProps) {
  return (
    <label className="settings-color">
      <span>{label}</span>
      <input
        type="color"
        value={value}
        aria-label={`${label}: цвет`}
        onChange={(event) => onChange(event.target.value)}
      />
      <code>{value}</code>
    </label>
  );
}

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

  const customThemes = settings.customThemes;
  const activeCustom = settings.activeTheme
    ? customThemes.find((item) => item.id === settings.activeTheme) ?? null
    : null;

  const patchCustom = (id: string, patch: Partial<CustomTheme>) => {
    updateSettings({
      customThemes: customThemes.map((item) =>
        item.id === id ? { ...item, ...patch } : item,
      ),
    });
  };

  const patchColor = (key: keyof CustomTheme['colors'], value: string) => {
    if (!activeCustom) return;
    patchCustom(activeCustom.id, {
      colors: { ...activeCustom.colors, [key]: value },
    });
  };

  const createCustom = () => {
    const id = `custom-${Date.now().toString(36)}`;
    const theme: CustomTheme = {
      id,
      name: `Моя тема ${customThemes.length + 1}`,
      base: settings.theme,
      scheme: document.documentElement.style.colorScheme === 'light' ? 'light' : 'dark',
      colors: readCurrentColors(),
    };
    updateSettings({ customThemes: [...customThemes, theme], activeTheme: id });
  };

  const deleteCustom = (id: string) => {
    updateSettings({
      customThemes: customThemes.filter((item) => item.id !== id),
      activeTheme: settings.activeTheme === id ? null : settings.activeTheme,
    });
  };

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
                      updateSettings({ theme: preset.id, activeTheme: null });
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
                Активна дополнительная тема «{settings.theme}». Выберите один из пресетов
                выше, чтобы вернуться к быстрому переключателю.
              </p>
            ) : null}
          </section>

          <section className="settings-section">
            <h3 className="panel-title">Свои раскраски</h3>
            <p className="muted small">
              Своя палитра поверх любого пресета: фон, панели, текст, акцент и границы.
              Меняется сразу, хранится локально.
            </p>
            <div className="settings-actions">
              <button type="button" className="ghost-button" onClick={createCustom}>
                Создать из текущей
              </button>
            </div>
            {customThemes.length > 0 ? (
              <ul className="custom-theme-list">
                {customThemes.map((theme) => {
                  const isActive = activeCustom?.id === theme.id;
                  return (
                    <li key={theme.id} className={`custom-theme-item${isActive ? ' is-active' : ''}`}>
                      <button
                        type="button"
                        className="custom-theme-apply"
                        aria-pressed={isActive}
                        onClick={() => updateSettings({ activeTheme: theme.id })}
                      >
                        <span
                          className="custom-theme-dot"
                          style={{ background: theme.colors.accent }}
                          aria-hidden="true"
                        />
                        <span>{theme.name}</span>
                      </button>
                      <button
                        type="button"
                        className="icon-button custom-theme-remove"
                        aria-label={`Удалить тему ${theme.name}`}
                        title="Удалить тему"
                        onClick={() => deleteCustom(theme.id)}
                      >
                        <CloseIcon size={12} />
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : null}

            {activeCustom ? (
              <div className="settings-custom">
                <label className="settings-row settings-row-stack">
                  <span>Название темы</span>
                  <input
                    type="text"
                    value={activeCustom.name}
                    maxLength={48}
                    onChange={(event) =>
                      patchCustom(activeCustom.id, { name: event.target.value })
                    }
                  />
                </label>
                <label className="settings-row">
                  <span>Базовый пресет</span>
                  <select
                    value={activeCustom.base}
                    onChange={(event) =>
                      patchCustom(activeCustom.id, { base: event.target.value as ThemeId })
                    }
                  >
                    {THEME_PRESETS.map((preset) => (
                      <option key={preset.id} value={preset.id}>
                        {preset.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="settings-row">
                  <span>Схема</span>
                  <select
                    value={activeCustom.scheme}
                    onChange={(event) =>
                      patchCustom(activeCustom.id, {
                        scheme: event.target.value === 'light' ? 'light' : 'dark',
                      })
                    }
                  >
                    <option value="dark">Тёмная</option>
                    <option value="light">Светлая</option>
                  </select>
                </label>
                <div className="settings-colors">
                  <ColorRow
                    label="Фон"
                    value={activeCustom.colors.appBg}
                    onChange={(value) => patchColor('appBg', value)}
                  />
                  <ColorRow
                    label="Боковая панель"
                    value={activeCustom.colors.sidebarBg}
                    onChange={(value) => patchColor('sidebarBg', value)}
                  />
                  <ColorRow
                    label="Панели"
                    value={activeCustom.colors.panelBg}
                    onChange={(value) => patchColor('panelBg', value)}
                  />
                  <ColorRow
                    label="Редактор"
                    value={activeCustom.colors.editorBg}
                    onChange={(value) => patchColor('editorBg', value)}
                  />
                  <ColorRow
                    label="Текст"
                    value={activeCustom.colors.text}
                    onChange={(value) => patchColor('text', value)}
                  />
                  <ColorRow
                    label="Акцент"
                    value={activeCustom.colors.accent}
                    onChange={(value) => patchColor('accent', value)}
                  />
                  <ColorRow
                    label="Границы"
                    value={activeCustom.colors.border}
                    onChange={(value) => patchColor('border', value)}
                  />
                </div>
                <div className="settings-actions">
                  <button
                    type="button"
                    className="ghost-button"
                    onClick={() =>
                      patchCustom(activeCustom.id, { colors: readCurrentColors() })
                    }
                  >
                    Снять с текущего вида
                  </button>
                  <button
                    type="button"
                    className="ghost-button"
                    onClick={() =>
                      updateSettings({ activeTheme: null, theme: activeCustom.base })
                    }
                  >
                    Вернуться к пресету
                  </button>
                </div>
              </div>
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
