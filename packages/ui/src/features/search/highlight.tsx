import { Fragment } from 'react';

const MARK_CLASS = 'vn-mark';

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function queryTokens(query: string): string[] {
  return Array.from(
    new Set(
      query
        .replace(/#/g, ' ')
        .split(/\s+/)
        .map((token) => token.trim())
        .filter((token) => token.length > 0),
    ),
  ).sort((a, b) => b.length - a.length);
}

interface Part {
  text: string;
  hit: boolean;
}

export function splitMatches(text: string, query: string): Part[] {
  const tokens = queryTokens(query);
  if (tokens.length === 0 || !text) return [{ text, hit: false }];

  const pattern = new RegExp(`(${tokens.map(escapeRegExp).join('|')})`, 'gi');
  const lowerTokens = new Set(tokens.map((token) => token.toLowerCase()));
  return text
    .split(pattern)
    .filter((chunk) => chunk.length > 0)
    .map((chunk) => ({ text: chunk, hit: lowerTokens.has(chunk.toLowerCase()) }));
}

interface HighlightProps {
  text: string;
  query: string;
}

/** Подсвечивает каждое вхождение токена запроса, не меняя остальной текст. */
export function Highlight({ text, query }: HighlightProps) {
  const parts = splitMatches(text, query);
  return (
    <>
      {parts.map((part, index) =>
        part.hit ? (
          <mark key={index} className={MARK_CLASS}>
            {part.text}
          </mark>
        ) : (
          <Fragment key={index}>{part.text}</Fragment>
        ),
      )}
    </>
  );
}
