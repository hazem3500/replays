/**
 * Names cut to the words that tell them apart: the leading words every name shares go, so "Checkout, Chrome" and
 * "Checkout, Safari" read "Chrome" and "Safari" in a phone's narrow segments. Names left empty keep their full text.
 */
export function distinctNames(names: readonly string[]): string[] {
  if (names.length < 2) return [...names];
  const words = names.map((name) => name.split(/\s+/).filter(Boolean));
  const shortest = Math.min(...words.map((list) => list.length));
  let shared = 0;
  while (shared < shortest - 1 && words.every((list) => list[shared] === words[0]?.[shared])) shared += 1;
  return words.map((list, index) => {
    const full = names[index] ?? '';
    if (!shared) return full;
    const tail = list
      .slice(shared)
      .join(' ')
      .replace(/^[\s,·:|/-]+/, '');
    return tail === '' ? full : tail;
  });
}
