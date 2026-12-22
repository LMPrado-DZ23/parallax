const words = text => new Set(String(text || '').toLowerCase().replace(/\d+/g, '#').split(/[^\p{L}\p{N}#]+/u).filter(Boolean));

export function similarity(a, b) {
  const x = words(a);
  const y = words(b);
  if (!x.size && !y.size) return 1;
  let common = 0;
  for (const word of x) if (y.has(word)) common++;
  return common / (x.size + y.size - common);
}
