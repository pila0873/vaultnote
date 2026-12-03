import { useMemo } from 'react';
import { renderMarkdown } from '../lib/markdown';
import { useAppStore } from '../store/useAppStore';

export interface PreviewProps {
  text: string;
  onOpenLink: (target: string) => void;
}

export function Preview({ text, onOpenLink }: PreviewProps) {
  const html = useMemo(() => renderMarkdown(text), [text]);
  const resolveLink = useAppStore((s) => s.resolveLink);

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
