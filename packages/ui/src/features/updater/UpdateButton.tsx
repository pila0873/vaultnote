import { useCallback, useEffect, useState } from 'react';
import { useAppStore } from '../../store/useAppStore';
import { UpdateIcon } from '../../components/icons';
import {
  checkForUpdate,
  installUpdate,
  type UpdateInfo,
  type UpdateProgress,
} from './updateService';
import './updater.css';

type Status = 'idle' | 'checking' | 'ready' | 'current' | 'installing' | 'error';

/**
 * Кнопка обновлений в подвале боковой панели. Проверяет релиз при старте,
 * при нажатии открывает диалог и ставит обновление без похода в браузер.
 */
export function UpdateButton() {
  const platform = useAppStore((s) => s.platform);
  const setNotice = useAppStore((s) => s.setNotice);
  const [info, setInfo] = useState<UpdateInfo | null>(null);
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<Status>('idle');
  const [progress, setProgress] = useState<UpdateProgress | null>(null);
  const [error, setError] = useState<string | null>(null);

  const runCheck = useCallback(
    async (manual: boolean) => {
      if (!platform) return;
      setStatus('checking');
      setError(null);
      try {
        const found = await checkForUpdate({
          currentVersion: __APP_VERSION__,
          platformKind: platform.kind,
        });
        setInfo(found);
        setStatus(found ? 'ready' : 'current');
        if (manual && !found) {
          setNotice(`Установлена последняя версия: ${__APP_VERSION__}`, 'success');
        }
      } catch (err) {
        setStatus('error');
        setError(err instanceof Error ? err.message : String(err));
        if (manual) {
          setNotice(err instanceof Error ? err.message : String(err), 'error');
        }
      }
    },
    [platform, setNotice],
  );

  useEffect(() => {
    if (!platform) return;
    if (platform.kind === 'browser') return;
    const timer = window.setTimeout(() => void runCheck(false), 3000);
    const interval = window.setInterval(() => void runCheck(false), 3 * 60 * 60 * 1000);
    return () => {
      window.clearTimeout(timer);
      window.clearInterval(interval);
    };
  }, [platform, runCheck]);

  const startInstall = async () => {
    if (!info) return;
    if (!info.canInstall) {
      await platform?.openExternal(info.releaseUrl);
      return;
    }
    setStatus('installing');
    setError(null);
    setProgress({ downloaded: 0, total: null, percent: 0 });
    try {
      await installUpdate(info, setProgress);
      if (info.source === 'apk') {
        setStatus('ready');
        setProgress(null);
        setNotice('Установщик Android открыт. Подтвердите установку.', 'success');
        setOpen(false);
      }
    } catch (err) {
      setStatus('error');
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const badge = status === 'ready' ? info?.version : null;

  return (
    <>
      <button
        type="button"
        className={`sidebar-update${badge ? ' has-update' : ''}`}
        onClick={() => {
          setOpen(true);
          if (status !== 'installing') void runCheck(false);
        }}
        title={badge ? `Доступно обновление ${badge}` : 'Проверить обновления'}
        aria-label={badge ? `Доступно обновление ${badge}` : 'Проверить обновления'}
      >
        <UpdateIcon size={13} />
        <span>обновления</span>
        {badge ? <span className="sidebar-update-dot" aria-hidden="true" /> : null}
      </button>

      {open ? (
        <div
          className="update-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && status !== 'installing') setOpen(false);
          }}
        >
          <div
            className="update-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="update-title"
          >
            <div className="update-head">
              <h2 id="update-title">Обновление</h2>
              <button
                type="button"
                className="ghost-button"
                onClick={() => setOpen(false)}
                disabled={status === 'installing'}
              >
                Закрыть
              </button>
            </div>

            <div className="update-body">
              <p className="update-versions">
                Сейчас: <code>{__APP_VERSION__}</code>
                {info ? (
                  <>
                    {' '}→ доступно: <code>{info.version}</code>
                  </>
                ) : null}
              </p>

              {status === 'checking' ? <p className="muted">Проверяем релизы…</p> : null}
              {status === 'current' ? (
                <p className="muted">Обновлений нет — стоит последняя версия.</p>
              ) : null}
              {status === 'error' && !info ? (
                <p className="update-error">{error ?? 'Не удалось проверить обновления.'}</p>
              ) : null}

              {info ? (
                <>
                  <p className="muted small">
                    {info.canInstall
                      ? info.source === 'tauri'
                        ? 'Установщик скачается, поставится и приложение перезапустится само.'
                        : 'APK скачается, Android попросит подтвердить установку.'
                      : 'Автоустановка недоступна на этой платформе — откроем страницу релиза.'}
                  </p>
                  {info.notes ? (
                    <pre className="update-notes">{info.notes.slice(0, 4000)}</pre>
                  ) : null}
                </>
              ) : null}

              {status === 'installing' ? (
                <div className="update-progress">
                  <div className="update-progress-bar">
                    <span style={{ width: `${progress?.percent ?? 8}%` }} />
                  </div>
                  <span className="muted small">
                    {progress?.percent !== null && progress?.percent !== undefined
                      ? `${progress.percent}%`
                      : 'Скачиваем…'}
                  </span>
                </div>
              ) : null}

              {status === 'error' && info ? (
                <p className="update-error">{error}</p>
              ) : null}
            </div>

            <div className="update-foot">
              <button
                type="button"
                className="ghost-button"
                onClick={() => {
                  setOpen(false);
                  void runCheck(true);
                }}
                disabled={status === 'checking' || status === 'installing'}
              >
                Проверить снова
              </button>
              {info ? (
                <button
                  type="button"
                  className="primary-button"
                  onClick={() => void startInstall()}
                  disabled={status === 'installing'}
                >
                  {status === 'installing'
                    ? 'Устанавливаем…'
                    : info.canInstall
                      ? 'Обновить и перезапустить'
                      : 'Открыть релиз'}
                </button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
