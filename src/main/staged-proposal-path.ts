/** Portable relative paths used in review artifacts and MCP proposal manifests. */
export function isPortableProposalPath(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 4096 && !/[\\:]/.test(value)
    && !Array.from(value).some(character => { const code = character.codePointAt(0)!; return code < 32 || code === 127 })
    && value.split('/').every(part => !!part && part !== '.' && part !== '..' && !/[. ]$/.test(part)
      && !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part))
}

export function proposalPathKey(value: string): string {
  return value.normalize('NFC').toLowerCase()
}
