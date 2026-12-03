/** Русские склонения для счётчиков. */
export function pluralRu(count: number, forms: [string, string, string]): string {
  const abs = Math.abs(count) % 100;
  const last = abs % 10;
  if (abs > 10 && abs < 20) return forms[2];
  if (last > 1 && last < 5) return forms[1];
  if (last === 1) return forms[0];
  return forms[2];
}

export const plural = {
  notes: (n: number) => pluralRu(n, ['заметка', 'заметки', 'заметок']),
  tags: (n: number) => pluralRu(n, ['тег', 'тега', 'тегов']),
  headings: (n: number) => pluralRu(n, ['заголовок', 'заголовка', 'заголовков']),
  words: (n: number) => pluralRu(n, ['слово', 'слова', 'слов']),
  chars: (n: number) => pluralRu(n, ['символ', 'символа', 'символов']),
  lines: (n: number) => pluralRu(n, ['строка', 'строки', 'строк']),
  nodes: (n: number) => pluralRu(n, ['узел', 'узла', 'узлов']),
  edges: (n: number) => pluralRu(n, ['связь', 'связи', 'связей']),
  events: (n: number) => pluralRu(n, ['событие', 'события', 'событий']),
  results: (n: number) => pluralRu(n, ['результат', 'результата', 'результатов']),
};
