import { useMemo } from 'react';
import { noteFolder, noteName, useAppStore } from '../../store/useAppStore';
import { BookmarkIcon, CloseIcon } from '../../components/icons';
import { countLabel } from './plural';

interface FolderGroup {
  folder: string;
  paths: string[];
}

export function BookmarksPanel() {
  const bookmarks = useAppStore((s) => s.bookmarks);
  const openNote = useAppStore((s) => s.openNote);
  const toggleBookmark = useAppStore((s) => s.toggleBookmark);
  const activePath = useAppStore((s) => s.activePath);

  const groups = useMemo<FolderGroup[]>(() => {
    const map = new Map<string, string[]>();
    for (const path of bookmarks) {
      const folder = noteFolder(path);
      const list = map.get(folder);
      if (list) list.push(path);
      else map.set(folder, [path]);
    }
    return [...map.entries()]
      .map(([folder, paths]) => ({
        folder,
        paths: [...paths].sort((a, b) =>
          noteName(a).localeCompare(noteName(b), 'ru', { numeric: true, sensitivity: 'base' }),
        ),
      }))
      .sort((a, b) => {
        if (!a.folder) return -1;
        if (!b.folder) return 1;
        return a.folder.localeCompare(b.folder, 'ru', { numeric: true, sensitivity: 'base' });
      });
  }, [bookmarks]);

  const canAddCurrent = Boolean(activePath) && !bookmarks.includes(activePath ?? '');

  const addCurrent = () => {
    if (activePath && canAddCurrent) toggleBookmark(activePath);
  };

  return (
    <section className="vn-bookmarks" aria-label="Закладки">
      <div className="vn-bookmarks__head">
        <span className="vn-bookmarks__count" role="status">
          {bookmarks.length === 0
            ? 'Пусто'
            : countLabel(bookmarks.length, 'закладка', 'закладки', 'закладок')}
        </span>
        <button
          type="button"
          className="vn-bookmarks__add"
          onClick={addCurrent}
          disabled={!canAddCurrent}
          title={
            !activePath
              ? 'Сначала откройте заметку'
              : canAddCurrent
                ? `Добавить «${noteName(activePath)}»`
                : 'Текущая заметка уже в закладках'
          }
        >
          {canAddCurrent ? 'Добавить текущую' : activePath ? 'Уже добавлена' : 'Добавить текущую'}
        </button>
      </div>

      {bookmarks.length === 0 ? (
        <p className="vn-bookmarks__empty">
          Закладок нет. Откройте заметку и нажмите «Добавить текущую» или иконку закладки в
          topbar.
        </p>
      ) : (
        <div className="vn-bookmarks__groups">
          {groups.map((group) => (
            <div key={group.folder || '__root'} className="vn-bookmarks__group">
              <div className="vn-bookmarks__group-title">
                <span title={group.folder || 'Корень vault'}>
                  {group.folder || 'Корень'}
                </span>
                <span className="vn-bookmarks__group-count">{group.paths.length}</span>
              </div>
              <ul className="vn-bookmarks__list">
                {group.paths.map((path) => (
                  <li
                    key={path}
                    className={`vn-bookmarks__row${activePath === path ? ' is-active' : ''}`}
                  >
                    <span className="vn-bookmarks__mark" aria-hidden="true">
                      <BookmarkIcon size={13} />
                    </span>
                    <button
                      type="button"
                      className="vn-bookmarks__open"
                      title={path}
                      onClick={() => void openNote(path)}
                    >
                      <span className="vn-bookmarks__title">{noteName(path)}</span>
                      <span className="vn-bookmarks__path">{path}</span>
                    </button>
                    <button
                      type="button"
                      className="vn-bookmarks__remove"
                      aria-label={`Убрать из закладок ${noteName(path)}`}
                      title="Убрать из закладок"
                      onClick={() => toggleBookmark(path)}
                    >
                      <CloseIcon size={12} />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
