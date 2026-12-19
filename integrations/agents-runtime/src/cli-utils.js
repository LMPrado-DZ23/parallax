export function retryAfterFromText(text, now = Date.now()) {
  const at = /try again (?:at|after) ([^.\n]+?\d{1,2}:\d{2}(?:\s*[AP]M)?)/i.exec(text);
  if (at) {
    const when = Date.parse(at[1].replace(/(\d)(?:st|nd|rd|th)\b/g, '$1'));
    if (Number.isFinite(when) && when > now) return when - now;
  }
  const inMatch = /try again in (\d+)\s*(second|minute|hour)/i.exec(text);
  if (inMatch) return Number(inMatch[1]) * {second: 1000, minute: 60_000, hour: 3_600_000}[inMatch[2].toLowerCase()];
  return 0;
}
