import { useState } from 'react';
import type { FolderOption } from './tree';
import { FilesDialog } from './FilesDialog';

interface MoveDialogProps {
  count: number;
  folders: FolderOption[];
  initial: string;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: (target: string) => void;
}

/** Видимый эквивалент drag-and-drop: выбрать папку списком и перенести. */
export function MoveDialog({
  count,
  folders,
  initial,
  busy,
  error,
  onClose,
  onConfirm,
}: MoveDialogProps) {
  const [target, setTarget] = useState(initial);

  return (
    <FilesDialog
      title={`Переместить (${count})`}
      onClose={busy ? () => undefined : onClose}
      footer={
        <>
          <button type="button" className="ghost-button" onClick={onClose} disabled={busy}>
            Отмена
          </button>
          <button
            type="button"
            className="primary-button"
            onClick={() => onConfirm(target)}
            disabled={busy}
            data-autofocus
          >
            {busy ? 'Переносим…' : 'Переместить'}
          </button>
        </>
      }
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy) onConfirm(target);
        }}
      >
        <label className="shell-field">
          <span>Папка назначения</span>
          <select
            value={target}
            onChange={(event) => setTarget(event.target.value)}
            disabled={busy}
          >
            <option value="">Корень vault</option>
            {folders.map((folder) => (
              <option key={folder.path} value={folder.path}>
                {folder.label}
              </option>
            ))}
          </select>
        </label>
      </form>
      {error ? <p className="shell-dialog-error">{error}</p> : null}
    </FilesDialog>
  );
}
