import { BookmarkIcon, CloseIcon, FolderIcon, TrashIcon } from '../../components/icons';

interface BulkActionBarProps {
  count: number;
  bookmarkable: boolean;
  allBookmarked: boolean;
  onBookmark: () => void;
  onMove: () => void;
  onDelete: () => void;
  onClear: () => void;
}

/**
 * Панель массовых действий. Появляется при выделении двух и более строк,
 * чтобы не конкурировать с обычным кликом по одной заметке.
 */
export function BulkActionBar({
  count,
  bookmarkable,
  allBookmarked,
  onBookmark,
  onMove,
  onDelete,
  onClear,
}: BulkActionBarProps) {
  return (
    <div className="files-bulk" role="toolbar" aria-label="Действия с выделением">
      <span className="files-bulk-count">Выбрано: {count}</span>
      <div className="files-bulk-actions">
        <button
          type="button"
          className="files-bulk-button"
          onClick={onBookmark}
          disabled={!bookmarkable}
          title={
            bookmarkable
              ? allBookmarked
                ? 'Убрать из закладок'
                : 'В закладки'
              : 'Закладки только для заметок'
          }
        >
          <BookmarkIcon size={12} />
          {allBookmarked ? 'Убрать' : 'В закладки'}
        </button>
        <button
          type="button"
          className="files-bulk-button"
          onClick={onMove}
          title="Переместить в папку"
        >
          <FolderIcon size={12} />
          В папку
        </button>
        <button
          type="button"
          className="files-bulk-button is-danger"
          onClick={onDelete}
          title="Удалить выделенное"
        >
          <TrashIcon size={12} />
          Удалить
        </button>
        <button
          type="button"
          className="files-bulk-clear"
          onClick={onClear}
          aria-label="Снять выделение"
          title="Снять выделение"
        >
          <CloseIcon size={11} />
        </button>
      </div>
    </div>
  );
}
