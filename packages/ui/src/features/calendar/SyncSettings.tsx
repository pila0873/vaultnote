import { useCallback, useEffect, useMemo, useState } from 'react';
import type { CSSProperties } from 'react';
import type { SyncConfig, SyncResult, SyncService, SyncStatus } from '@vaultnote/core';

type SyncWithExtras = SyncService & {
  getConfig?(providerId: string): Promise<SyncConfig | null>;
  hasToken?(providerId: string): boolean;
  onStatus?(cb: (status: SyncStatus) => void): () => void;
  syncNow?(providerId: string): Promise<SyncResult>;
};

export interface SyncSettingsProps {
  sync: SyncWithExtras;
  className?: string;
}

interface Tab {
  id: string;
  name: string;
  kind: 'github' | 'stub';
}

const TABS: Tab[] = [
  { id: 'github', name: 'GitHub', kind: 'github' },
  { id: 'own-server', name: 'Свой сервер', kind: 'stub' },
  { id: 'google-drive', name: 'Google Drive', kind: 'stub' },
  { id: 'dropbox', name: 'Dropbox', kind: 'stub' },
];

const wrap: CSSProperties = {
  fontFamily: 'var(--font-ui)',
  color: 'inherit',
  fontSize: 13,
  maxWidth: 560,
};
const tabsRow: CSSProperties = {
  display: 'flex',
  gap: 4,
  borderBottom: '1px solid var(--color-border)',
  marginBottom: 12,
};
const button: CSSProperties = {
  padding: '5px 10px',
  border: '1px solid var(--color-border)',
  borderRadius: 6,
  background: 'transparent',
  color: 'inherit',
  cursor: 'pointer',
  fontSize: 13,
};
const input: CSSProperties = {
  width: '100%',
  boxSizing: 'border-box',
  padding: '6px 8px',
  marginBottom: 8,
  border: '1px solid var(--color-border)',
  borderRadius: 6,
  background: 'var(--color-panel-raised)',
  color: 'inherit',
};
const label: CSSProperties = {
  display: 'block',
  marginBottom: 2,
  color: 'var(--color-text-muted)',
  fontSize: 11,
};
const statusBox: CSSProperties = {
  marginTop: 10,
  padding: '8px 10px',
  borderRadius: 6,
  border: '1px solid var(--color-border)',
  fontSize: 12,
  lineHeight: 1.5,
};
const errorBox: CSSProperties = {
  ...statusBox,
  borderColor: 'var(--color-danger)',
  color: 'var(--color-danger)',
};

function stateColor(state: SyncStatus['state']): string {
  switch (state) {
    case 'syncing':
      return 'var(--color-accent)';
    case 'error':
      return 'var(--color-danger)';
    case 'offline':
      return 'var(--color-accent-strong)';
    default:
      return 'inherit';
  }
}

export function SyncSettings({ sync, className }: SyncSettingsProps) {
  const [tab, setTab] = useState<string>('github');
  const [repo, setRepo] = useState('');
  const [branch, setBranch] = useState('main');
  const [token, setToken] = useState('');
  const [endpoint, setEndpoint] = useState('');
  const [path, setPath] = useState('');
  const [tokenSaved, setTokenSaved] = useState(false);
  const [status, setStatus] = useState<SyncStatus>(() => sync.getState().status);
  const [result, setResult] = useState<SyncResult | null>(() => sync.getState().lastResult ?? null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const current = useMemo(() => TABS.find((t) => t.id === tab) ?? TABS[0], [tab]);
  const provider = useMemo(() => sync.providers().find((p) => p.id === current.id) ?? null, [sync, current.id]);

  const loadConfig = useCallback(async () => {
    setNotice(null);
    setError(null);
    setToken('');
    setTokenSaved(Boolean(sync.hasToken?.(current.id)));
    try {
      const cfg = (await sync.getConfig?.(current.id)) ?? null;
      setRepo(cfg?.repo ?? '');
      setBranch(cfg?.branch ?? 'main');
      setEndpoint(cfg?.endpoint ?? '');
      setPath(cfg?.path ?? '');
      const providerStatus = provider ? await provider.status() : { state: 'idle' as const };
      setStatus(providerStatus);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [current.id, provider, sync]);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  useEffect(() => {
    if (!sync.onStatus) return;
    return sync.onStatus((next) => setStatus(next));
  }, [sync]);

  const connect = async () => {
    if (!provider) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const config: SyncConfig = {
        branch: branch.trim() || 'main',
        path: path.trim() || undefined,
        endpoint: endpoint.trim() || undefined,
      };
      if (current.kind === 'github') config.repo = repo.trim();
      if (token.trim()) config.token = token.trim();
      await provider.connect(config);
      setToken('');
      setTokenSaved(Boolean(sync.hasToken?.(current.id)));
      setNotice(`${current.name} config saved.`);
      setStatus(await provider.status());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async () => {
    if (!provider) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await provider.disconnect();
      setToken('');
      setTokenSaved(false);
      setNotice(`${current.name} disconnected.`);
      await loadConfig();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const run = async (direction: 'pull' | 'push') => {
    if (!provider) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    setStatus({ state: 'syncing', lastSync: status.lastSync });
    try {
      const r = direction === 'pull' ? await provider.pull() : await provider.push();
      setResult(r);
      setNotice(
        `${direction === 'pull' ? 'Загружено' : 'Отправлено'}: ${r.pulled}, конфликтов ${r.conflicts.length}`,
      );
      setStatus(await provider.status());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      try {
        setStatus(await provider.status());
      } catch {
        // Provider status may be unavailable while disconnected.
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={className} style={wrap}>
      <div style={tabsRow}>
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            style={{
              ...button,
              border: 'none',
              borderBottom: t.id === tab ? '2px solid var(--color-accent)' : '2px solid transparent',
              borderRadius: 0,
              opacity: t.id === tab ? 1 : 0.65,
            }}
            onClick={() => setTab(t.id)}
          >
            {t.name}
          </button>
        ))}
      </div>

      {current.kind === 'github' ? (
        <>
          <label style={label} htmlFor="sync-repo">Репозиторий (owner/repo)</label>
          <input
            id="sync-repo"
            style={input}
            value={repo}
            spellCheck={false}
            onChange={(e) => setRepo(e.target.value)}
            placeholder="octocat/private-vault"
          />

          <label style={label} htmlFor="sync-branch">Ветка</label>
          <input
            id="sync-branch"
            style={input}
            value={branch}
            spellCheck={false}
            onChange={(e) => setBranch(e.target.value)}
            placeholder="main"
          />

          <label style={label} htmlFor="sync-token">Токен доступа</label>
          <input
            id="sync-token"
            style={input}
            type="password"
            autoComplete="off"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder={tokenSaved ? '•••• сохранён, оставьте пустым' : 'ghp_... (contents: read/write)'}
          />

          <label style={label} htmlFor="sync-subpath">Подпапка vault (необязательно)</label>
          <input
            id="sync-subpath"
            style={input}
            value={path}
            spellCheck={false}
            onChange={(e) => setPath(e.target.value)}
            placeholder="vault"
          />

          <p style={{ color: 'var(--color-text-muted)', fontSize: 11, margin: '0 0 8px' }}>
            В v1 токен хранится в localStorage (техдолг: системный keychain). В vault он не
            пишется и в логи не попадает.
          </p>
        </>
      ) : (
        <>
          {current.id === 'own-server' ? (
            <>
              <label style={label} htmlFor="sync-endpoint">Адрес сервера</label>
              <input
                id="sync-endpoint"
                style={input}
                value={endpoint}
                spellCheck={false}
                onChange={(e) => setEndpoint(e.target.value)}
                placeholder="https://sync.example.com"
              />
            </>
          ) : null}

          <label style={label} htmlFor="sync-path">Папка на сервере (необязательно)</label>
          <input
            id="sync-path"
            style={input}
            value={path}
            spellCheck={false}
            onChange={(e) => setPath(e.target.value)}
            placeholder="vaultnote"
          />

          <p style={{ color: 'var(--color-text-muted)', fontSize: 11, margin: '0 0 8px' }}>
            {current.name}: в v1 это заглушка. Конфиг сохраняется, pull/push возвращают
            NOT_IMPLEMENTED.
          </p>
        </>
      )}

      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        <button type="button" style={button} disabled={busy || !provider} onClick={() => void connect()}>
          Сохранить
        </button>
        <button type="button" style={button} disabled={busy || !provider} onClick={() => void run('pull')}>
          Загрузить
        </button>
        <button type="button" style={button} disabled={busy || !provider} onClick={() => void run('push')}>
          Отправить
        </button>
        <span style={{ flex: '1 1 auto' }} />
        <button type="button" style={button} disabled={busy || !provider} onClick={() => void disconnect()}>
          Отключить
        </button>
      </div>

      {error ? <div style={errorBox}>{error}</div> : notice ? <div style={statusBox}>{notice}</div> : null}

      <div style={statusBox}>
        <div>
          <strong>status:</strong>{' '}
          <span style={{ color: stateColor(status.state) }}>{status.state}</span>
          {status.lastSync ? <span style={{ opacity: 0.7 }}> · last sync {new Date(status.lastSync).toLocaleString()}</span> : null}
        </div>
        {status.message ? <div style={{ opacity: 0.8 }}>{status.message}</div> : null}
        {result ? (
          <div style={{ marginTop: 6, opacity: 0.85 }}>
            <div>
              pulled {result.pulled} · pushed {result.pushed} · conflicts {result.conflicts.length}
              {result.at ? ` · ${new Date(result.at).toLocaleString()}` : ''}
            </div>
            {result.conflicts.length > 0 ? (
              <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
                {result.conflicts.slice(0, 8).map((c) => (
                  <li key={c} style={{ fontFamily: 'ui-monospace, monospace', fontSize: 11 }}>{c}</li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
