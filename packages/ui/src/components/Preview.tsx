import { useEffect, useMemo } from 'react';
import { renderMarkdown } from '../lib/markdown';
import { useAppStore } from '../store/useAppStore';

export interface PreviewProps {
  text: string;
  onOpenLink: (target: string) => void;
}

const MIME_BY_EXT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  svg: 'image/svg+xml',
  bmp: 'image/bmp',
};

function mimeOf(path: string): string {
  const ext = path.split('.').pop()?.toLowerCase() ?? '';
  return MIME_BY_EXT[ext] ?? 'application/octet-stream';
}

function directoryOf(path: string): string {
  const parts = path.split('/');
  parts.pop();
  return parts.join('/');
}

function resolveAsset(src: string, notePath: string): string | null {
  if (!src) return null;
  if (/^(https?:|data:|blob:)/i.test(src)) return null;
  let raw = src.split('#')[0].split('?')[0];
  try {
    raw = decodeURIComponent(raw);
  } catch {
    // Битая последовательность — пробуем как есть.
  }
  raw = raw.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\//, '');
  if (!raw) return null;
  if (raw.startsWith('../')) {
    const base = directoryOf(notePath).split('/').filter(Boolean);
    for (const segment of raw.split('/')) {
      if (segment === '..') base.pop();
      else if (segment !== '.' && segment !== '') base.push(segment);
    }
    return base.join('/');
  }
  return raw.includes('/') ? raw : `${directoryOf(notePath)}/${raw}`.replace(/^\//, '');
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunk) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunk));
  }
  return btoa(binary);
}

export function Preview({ text, onOpenLink }: PreviewProps) {
  const html = useMemo(() => renderMarkdown(text), [text]);
  const resolveLink = useAppStore((s) => s.resolveLink);
  const platform = useAppStore((s) => s.platform);
  const activePath = useAppStore((s) => s.activePath);

  // Относительные картинки лежат в vault, а не рядом с бандлом: подменяем
  // src на data URL, иначе WebView ищет файл в корне приложения.
  useEffect(() => {
    if (!platform || !activePath) return;
    const root = document.querySelector<HTMLElement>('.preview');
    if (!root) return;
    let cancelled = false;
    const cache = new Map<string, string>();

    const hydrate = async () => {
      const images = Array.from(root.querySelectorAll<HTMLImageElement>('img'));
      for (const image of images) {
        const src = image.getAttribute('src') ?? '';
        const path = resolveAsset(src, activePath);
        if (!path) continue;
        const ready = cache.get(path);
        if (ready) {
          image.src = ready;
          continue;
        }
        try {
          const bytes = await platform.storage.readBinary(path);
          if (cancelled) return;
          const url = `data:${mimeOf(path)};base64,${toBase64(bytes)}`;
          cache.set(path, url);
          image.src = url;
        } catch {
          image.classList.add('is-missing');
          image.alt = image.alt || `не найдено: ${path}`;
        }
      }
    };

    void hydrate();
    return () => {
      cancelled = true;
    };
  }, [html, platform, activePath]);

  return (
    <div
      className="preview markdown-body"
      onClick={(event) => {
        const anchor = (event.target as HTMLElement).closest('a');
        if (!anchor) return;
        const target = anchor.getAttribute('data-wikilink');
        if (!target) return;
        event.preventDefault();
        const path = resolveLink(target);
        if (path) onOpenLink(path);
      }}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
