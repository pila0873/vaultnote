import { useCallback, useEffect, useState } from 'react';
import { useAppStore } from '../../store/useAppStore';
import { plural } from './tree';
import { listTrash, restoreTrashEntry } from './trash';
import type { TrashEntry } from './trash';
import { FileTypeIcon, FolderIcon } from '../../components/icons';
import { FilesDialog } from './FilesDialog';

interface TrashDialogProps {
  onClose: () => void;
}

type LoadState =
  | { status: 'loading'; entries: TrashEntry[] }
  | { status: 'ready'; entries: TrashEntry[] }
  | { status: 'error'; entries: TrashEntry[]; message: string };

const DATE_FORMAT = new Intl.DateTimeFormat('ru-RU', {
  day: '2-digit',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

function formatDate(mtime: number): string {
  if (!mtime) return 'дата неизвестна';
  const date = new Date(mtime);
  if (Number.isNaN(date.getTime())) return 'дата неизвестна';
  return DATE_FORMAT.format(date);
}

/** Корзина: список `.trash` с восстановлением в исходный путь (в памяти сессии). */
export function TrashDialog({ onClose }: TrashDialogProps) {
  const setNotice = useAppStore((state) => state.setNotice);
  const [state, setState] = useState<LoadState>({ status: 'loading', entries: [] });
  const [busyPath, setBusyPath] = useState<string | null>(null);

  const load = useCallback(async () => {
    setState((current) => ({ status: 'loading', entries: current.entries }));
    try {
      const entries = await listTrash();
      setState({ status: 'ready', entries });
    } catch (error) {
      setState({
        status: 'error',
        entries: [],
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const restore = async (entry: TrashEntry) => {
    setBusyPath(entry.trashPath);
    try {
      const target = await restoreTrashEntry(entry);
      setNotice(`Восстановлено: ${target}`, 'success');
      await load();
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : String(error),
        'error',
      );
    } finally {
      setBusyPath(null);
    }
  };

  const count = state.entries.length;

  return (
    <FilesDialog
      title="Корзина"
      wide
      onClose={onClose}
      footer={
        <button type="button" className="ghost-button" onClick={onClose} data-autofocus>
          Закрыть
        </button>
      }
    >
      <p className="shell-dialog-text files-trash-note">
        Удалённые записи лежат в <code>.trash</code>. Восстановление вернёт файл на место,
        а после перезапуска приложения, в корень vault.
      </p>

      {state.status === 'loading' ? (
        <p className="files-trash-status" role="status">
          Читаем корзину…
        </p>
      ) : state.status === 'error' ? (
        <div className="files-trash-status is-error" role="alert">
          <p>Корзина не открылась: {state.message}</p>
          <button type="button" className="ghost-button" onClick={() => void load()}>
            Повторить
          </button>
        </div>
      ) : count === 0 ? (
        <p className="files-trash-status">
          Корзина пуста. Всё, что удаляешь, попадает сюда и может вернуться.
        </p>
      ) : (
        <>
          <p className="files-trash-count">
            {count} {plural(count, ['запись', 'записи', 'записей'])}
          </p>
          <ul className="files-trash-list">
            {state.entries.map((entry) => (
              <li key={entry.trashPath} className="files-trash-row">
                <span className="files-trash-icon" aria-hidden="true">
                  {entry.isDir ? <FolderIcon size={14} /> : <FileTypeIcon path={entry.name} size={14} />}
                </span>
                <span className="files-trash-body">
                  <span className="files-trash-name" title={entry.name}>
                    {entry.name}
                  </span>
                  <span className="files-trash-meta">{formatDate(entry.mtime)}</span>
                </span>
                <button
                  type="button"
                  className="ghost-button files-trash-restore"
                  disabled={busyPath !== null}
                  onClick={() => void restore(entry)}
                >
                  {busyPath === entry.trashPath ? 'Возвращаем…' : 'Вернуть'}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </FilesDialog>
  );
}
