/**
 * Русские склонения для счётчиков.
 * pluralRu(3, 'команда', 'команды', 'команд') -> 'команды'
 * 11-14 всегда третья форма, дальше по последней цифре.
 */
export function pluralRu(count: number, one: string, few: string, many: string): string {
  const abs = Math.abs(Math.trunc(count)) % 100;
  const tail = abs % 10;
  if (abs >= 11 && abs <= 14) return many;
  if (tail === 1) return one;
  if (tail >= 2 && tail <= 4) return few;
  return many;
}

export function countLabel(
  count: number,
  one: string,
  few: string,
  many: string,
): string {
  return `${count} ${pluralRu(count, one, few, many)}`;
}
