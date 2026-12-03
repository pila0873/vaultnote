import { useState } from 'react';
import { requestSearch } from '../features/search';
import { noteName, useAppStore } from '../store/useAppStore';

type TabKey = 'backlinks' | 'tags' | 'outline';

const TABS: { id: TabKey; label: string }[] = [
  { id: 'backlinks', label: 'Связи' },
  { id: 'tags', label: 'Теги' },
  { id: 'outline', label: 'Структура' },
];

const PREVIEW_HEADINGS = '.preview-column h1, .preview-column h2, .preview-column h3, .preview-column h4, .preview-column h5, .preview-column h6';

export function RightPanel() {
  const activePath = useAppStore((s) => s.activePath);
  const activeNote = useAppStore((s) => s.activeNote);
  const contents = useAppStore((s) => s.contents);
  const backlinks = useAppStore((s) => s.backlinks);
  const tags = useAppStore((s) => s.tags);
  const notes = useAppStore((s) => s.notes);
  const openNote = useAppStore((s) => s.openNote);
  const toggleRight = useAppStore((s) => s.toggleRight);
  const toggleSidebar = useAppStore((s) => s.toggleSidebar);
  const setSidebarTab = useAppStore((s) => s.setSidebarTab);
  const setMode = useAppStore((s) => s.setMode);
  const [tab, setTab] = useState<TabKey>('backlinks');

  const tagCount = activeNote?.tags.length ?? 0;
  const headingCount = activeNote?.headings.length ?? 0;

  const searchByTag = (tag: string) => {
    setSidebarTab('search');
    requestSearch(`#${tag}`);
    if (window.innerWidth < 900) toggleSidebar(true);
  };

  // CodeMirror держит только видимые строки, поэтому позиция считается по номеру
  // строки из индекса и общему числу строк исходника. В режиме чтения ищем заголовок в DOM.
  const jumpToHeading = (line: number, text: string) => {
    const scroller = document.querySelector<HTMLElement>('.editor-host .cm-scroller');
    if (scroller && scroller.offsetParent !== null) {
      const source = activePath ? (contents[activePath] ?? '') : '';
      const total = Math.max(1, source.split('\n').length);
      const ratio = total > 1 ? Math.min(1, Math.max(0, (line - 1) / (total - 1))) : 0;
      const maxTop = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
      document.querySelector<HTMLElement>('.editor-host .cm-content')?.focus();
      scroller.scrollTo({ top: ratio * maxTop, behavior: 'smooth' });
      return;
    }

    const preview = Array.from(document.querySelectorAll<HTMLElement>(PREVIEW_HEADINGS)).find(
      (node) => (node.textContent ?? '').trim() === text.trim(),
    );
    preview?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  };

  const focusEditor = () => {
    const content = document.querySelector<HTMLElement>('.editor-host .cm-content');
    if (content && content.offsetParent !== null) {
      content.focus();
      return;
    }
    setMode('edit');
    window.requestAnimationFrame(() => {
      document.querySelector<HTMLElement>('.editor-host .cm-content')?.focus();
    });
  };

  return (
    <aside className="right-panel" aria-label="Правая панель">
      <div className="right-panel-head">
        <div className="segmented segmented-small right-panel-tabs" role="tablist" aria-label="Содержимое заметки">
          {TABS.map(({ id, label }) => {
            const count =
              id === 'backlinks' ? backlinks.length : id === 'tags' ? tags.length : headingCount;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                className={tab === id ? 'is-active' : ''}
                onClick={() => setTab(id)}
              >
                {label}
                {count > 0 ? <span className="badge">{count}</span> : null}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          className="icon-button"
          aria-label="Скрыть правую панель"
          title="Скрыть панель"
          onClick={() => toggleRight(false)}
        >
          ›
        </button>
      </div>

      <div className="right-panel-body">
        {tab === 'backlinks' ? (
          <>
            {activeNote ? (
              <div className="note-meta">
                <div className="note-meta-title">{activeNote.title}</div>
                <div className="note-meta-path">{activeNote.path}</div>
                <div className="note-meta-stats">
                  {activeNote.headings.length} заголовков · {activeNote.links.length} ссылок ·{' '}
                  {tagCount} тегов
                </div>
                {activeNote.tags.length > 0 ? (
                  <div className="chip-row">
                    {activeNote.tags.map((tag) => (
                      <button
                        type="button"
                        key={tag}
                        className="chip"
                        onClick={() => searchByTag(tag)}
                        title={`Искать заметки с #${tag}`}
                      >
                        #{tag}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}

            <h3 className="panel-title">Ссылаются сюда</h3>
            {backlinks.length === 0 ? (
              <p className="muted small">
                {activeNote
                  ? 'Пока никто. Ссылка появится, когда другая заметка упомянет эту через [[…]].'
                  : 'Заметка не выбрана.'}
              </p>
            ) : (
              <ul className="backlink-list">
                {backlinks.map((ref, index) => (
                  <li key={`${ref.source}:${ref.line}:${index}`}>
                    <button
                      type="button"
                      className="backlink"
                      onClick={() => void openNote(ref.source)}
                    >
                      <span className="backlink-source">{noteName(ref.source)}</span>
                      <span className="backlink-context">{ref.context || '·'}</span>
                      <span className="backlink-path">{ref.source}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {activeNote ? (
              <>
                <h3 className="panel-title">Соседи</h3>
                <ul className="neighbor-list">
                  {activeNote.links
                    .filter((link) => link.target)
                    .slice(0, 12)
                    .map((link, index) => (
                      <li key={`${link.target}:${index}`}>
                        <button
                          type="button"
                          className="neighbor"
                          onClick={() => link.target && void openNote(link.target)}
                        >
                          {noteName(link.target ?? '')}
                        </button>
                      </li>
                    ))}
                  {activeNote.links.filter((link) => link.target).length === 0 ? (
                    <li className="muted small">Исходящих ссылок нет.</li>
                  ) : null}
                </ul>
              </>
            ) : null}
          </>
        ) : null}

        {tab === 'tags' ? (
          <>
            <h3 className="panel-title">Все теги</h3>
            {tags.length === 0 ? (
              <p className="muted small">Тегов нет. Добавьте #тег в текст заметки.</p>
            ) : (
              <div className="tag-cloud">
                {tags.map((tag) => (
                  <button
                    type="button"
                    key={tag.name}
                    className="tag-pill"
                    onClick={() => searchByTag(tag.name)}
                    title={`Искать заметки с #${tag.name}`}
                  >
                    #{tag.name}
                    <span className="tag-count">{tag.count}</span>
                  </button>
                ))}
              </div>
            )}

            <h3 className="panel-title">Заметки vault</h3>
            <ul className="neighbor-list">
              {notes.slice(0, 30).map((note) => (
                <li key={note.path}>
                  <button type="button" className="neighbor" onClick={() => void openNote(note.path)}>
                    {note.title}
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : null}

        {tab === 'outline' ? (
          <>
            <h3 className="panel-title">Заголовки заметки</h3>
            {!activeNote ? (
              <p className="muted small">Заметка не выбрана. Откройте файл или создайте новый.</p>
            ) : activeNote.headings.length === 0 ? (
              <p className="muted small">
                Заголовков нет. Начните строку с #, чтобы она попала в структуру.
              </p>
            ) : (
              <>
                <ul className="outline-list">
                  {activeNote.headings.map((heading, index) => (
                    <li key={`${heading.line}:${index}`}>
                      <button
                        type="button"
                        className="outline-item"
                        data-level={heading.level}
                        title={`Строка ${heading.line}`}
                        onClick={() => jumpToHeading(heading.line, heading.text)}
                      >
                        <span className="outline-text">{heading.text || 'Без названия'}</span>
                        <span className="outline-line">{heading.line}</span>
                      </button>
                    </li>
                  ))}
                </ul>
                <button type="button" className="ghost-button outline-focus" onClick={focusEditor}>
                  Перейти в редактор
                </button>
              </>
            )}
          </>
        ) : null}
      </div>
    </aside>
  );
}
