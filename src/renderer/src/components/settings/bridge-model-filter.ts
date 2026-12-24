export type BridgeModelChoice = {id: string; label: string; free: boolean}

export function filterBridgeModels(models: readonly BridgeModelChoice[], query: string, onlyFree: boolean): BridgeModelChoice[] {
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean)
  return models.filter(model => (!onlyFree || model.free) && terms.every(term =>
    `${model.id} ${model.label}`.toLocaleLowerCase().includes(term)))
}

/** Selecting visible results preserves selections outside the current filter. */
export function selectVisibleBridgeModels(selected: readonly string[], visible: readonly BridgeModelChoice[]): string[] {
  return [...new Set([...selected, ...visible.map(model => model.id)])]
}
