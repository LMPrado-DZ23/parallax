/** Collect transitive dependencies without following cycles indefinitely. */
export function missionReviewAncestors(
  dependencies: readonly string[],
  nodes: ReadonlyMap<string, { depends_on?: unknown }>,
): Set<string> {
  const seen = new Set<string>()
  const pending = [...dependencies]
  while (pending.length) {
    const id = pending.pop()!
    if (seen.has(id)) continue
    seen.add(id)
    const node = nodes.get(id)
    if (!node) throw new TypeError('Mission dependency is missing')
    if (Array.isArray(node.depends_on)) {
      if (node.depends_on.some(dep => typeof dep !== 'string')) throw new TypeError('Invalid mission dependency')
      pending.push(...node.depends_on as string[])
    }
  }
  return seen
}
