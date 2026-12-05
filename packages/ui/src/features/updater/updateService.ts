/**
 * Проверка и установка обновлений.
 *
 * Desktop: официальный Tauri updater — качает подписанный NSIS-пакет,
 * ставит его в passive-режиме и перезапускает приложение.
 * Android: GitHub Release → universal APK → системный установщик
 * (Android всегда спрашивает подтверждение, обойти это нельзя).
 * Браузер: только ссылка на релиз.
 */

export type UpdateSource = 'tauri' | 'apk' | 'link';

export interface UpdateInfo {
  version: string;
  currentVersion: string;
  notes: string | null;
  releaseUrl: string;
  assetUrl: string | null;
  source: UpdateSource;
  canInstall: boolean;
}

export interface UpdateProgress {
  downloaded: number;
  total: number | null;
  percent: number | null;
}

const REPO = 'pila0873/vaultnote';
const API_LATEST = `https://api.github.com/repos/${REPO}/releases/latest`;
const RELEASES_PAGE = `https://github.com/${REPO}/releases`;

interface GithubAsset {
  name: string;
  browser_download_url: string;
}

interface GithubRelease {
  tag_name?: string;
  html_url?: string;
  body?: string | null;
  assets?: GithubAsset[];
}

let pendingTauri: unknown = null;

let pendingApkUrl: string | null = null;

export function compareVersions(a: string, b: string): number {
  const parse = (value: string) =>
    value
      .replace(/^v/i, '')
      .split(/[.+-]/)
      .map((part) => Number.parseInt(part, 10))
      .map((part) => (Number.isFinite(part) ? part : 0));
  const left = parse(a);
  const right = parse(b);
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    const diff = (left[index] ?? 0) - (right[index] ?? 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

function normalizeTag(tag: string | undefined): string {
  return (tag ?? '').replace(/^v/i, '');
}

async function githubLatest(): Promise<GithubRelease> {
  let response: Response;
  try {
    response = await fetch(API_LATEST, {
      headers: { Accept: 'application/vnd.github+json' },
      cache: 'no-store',
    });
  } catch (error) {
    throw new Error(
      `Нет связи с GitHub: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (!response.ok) {
    throw new Error(`GitHub ответил ${response.status} ${response.statusText}`);
  }
  return (await response.json()) as GithubRelease;
}

export interface CheckOptions {
  currentVersion: string;
  platformKind: string;
}

export async function checkForUpdate({
  currentVersion,
  platformKind,
}: CheckOptions): Promise<UpdateInfo | null> {
  if (platformKind === 'tauri') {
    try {
      const updater = await import('@tauri-apps/plugin-updater');
      const update = await updater.check();
      if (!update) return null;
      pendingTauri = update;
      return {
        version: update.version,
        currentVersion: update.currentVersion,
        notes: update.body ?? null,
        releaseUrl: `${RELEASES_PAGE}/tag/v${update.version}`,
        assetUrl: null,
        source: 'tauri',
        canInstall: true,
      };
    } catch {
      // Плагин недоступен (dev-сборка, сеть) — пробуем GitHub API как ссылку.
    }
  }

  const release = await githubLatest();
  const version = normalizeTag(release.tag_name);
  if (!version || compareVersions(version, currentVersion) <= 0) return null;

  const apk = release.assets?.find((asset) => /universal\.apk$/i.test(asset.name));
  const canApk = platformKind === 'capacitor' && Boolean(apk);
  pendingApkUrl = canApk ? apk!.browser_download_url : null;

  return {
    version,
    currentVersion,
    notes: release.body ?? null,
    releaseUrl: release.html_url ?? `${RELEASES_PAGE}/tag/v${version}`,
    assetUrl: apk?.browser_download_url ?? null,
    source: canApk ? 'apk' : 'link',
    canInstall: canApk,
  };
}

function apkPath(version: string): string {
  return `updates/vaultnote-${version}.apk`;
}

export async function installUpdate(
  info: UpdateInfo,
  onProgress: (progress: UpdateProgress) => void,
): Promise<void> {
  if (info.source === 'tauri') {
    if (!pendingTauri) throw new Error('Обновление не найдено, проверьте ещё раз.');
    const handle = pendingTauri as {
      downloadAndInstall: (
        callback: (event: {
          event: string;
          data?: { chunkLength?: number; contentLength?: number };
        }) => void,
      ) => Promise<void>;
    };
    let downloaded = 0;
    let total: number | null = null;
    await handle.downloadAndInstall((event) => {
      if (event.event === 'Started' && event.data?.contentLength) {
        total = event.data.contentLength;
        onProgress({ downloaded: 0, total, percent: 0 });
      } else if (event.event === 'Progress' && event.data?.chunkLength) {
        downloaded += event.data.chunkLength;
        onProgress({
          downloaded,
          total,
          percent: total ? Math.min(100, Math.round((downloaded / total) * 100)) : null,
        });
      } else if (event.event === 'Finished') {
        onProgress({ downloaded, total, percent: 100 });
      }
    });
    try {
      const process = await import('@tauri-apps/plugin-process');
      await process.relaunch();
    } catch {
      // Пакет уже установлен; приложение перезапустится при следующем открытии.
    }
    return;
  }

  if (info.source === 'apk') {
    const url = pendingApkUrl ?? info.assetUrl;
    if (!url) throw new Error('В релизе нет APK для установки.');
    const { Directory, Filesystem } = await import('@capacitor/filesystem');
    const path = apkPath(info.version);
    // downloadFile не создаёт вложенные папки на Android — готовим каталог сами.
    try {
      await Filesystem.mkdir({
        path: 'updates',
        directory: Directory.Cache,
        recursive: true,
      });
    } catch {
      // Каталог уже существует.
    }
    const listener = await Filesystem.addListener('progress', (progress) => {
      const total = progress.contentLength > 0 ? progress.contentLength : null;
      onProgress({
        downloaded: progress.bytes,
        total,
        percent: total ? Math.min(100, Math.round((progress.bytes / total) * 100)) : null,
      });
    });
    let result: { path?: string };
    try {
      result = await Filesystem.downloadFile({
        url,
        path,
        directory: Directory.Cache,
        recursive: true,
      });
    } finally {
      await listener.remove();
    }
    const uri =
      result.path ??
      (
        await Filesystem.getUri({ directory: Directory.Cache, path })
      ).uri;
    const { FileOpener } = await import('@capacitor-community/file-opener');
    await FileOpener.open({
      filePath: uri,
      contentType: 'application/vnd.android.package-archive',
      openWithDefault: true,
    });
    onProgress({ downloaded: 0, total: null, percent: 100 });
    return;
  }

  throw new Error('Автоустановка недоступна: откройте страницу релиза.');
}
