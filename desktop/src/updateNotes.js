// A GitHub release can have an automatic PR list after the short user-facing
// notes. Only show the opening section, as plain text, in the small dialog.
export function updateHighlights(notes) {
  if (typeof notes !== 'string') return []
  const highlights = []
  for (const raw of notes.split(/\r?\n/)) {
    let line = raw.trim()
    if (!line) continue
    if (/^#{1,6}\s/.test(line)) {
      if (highlights.length || /^#+\s*(?:what['’]s changed|new contributors)/i.test(line)) break
      continue
    }
    line = line.replace(/^(?:[-*+]\s+|[•·]\s*|\d+[.)、]\s*)/, '')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/\*\*|`/g, '').trim()
    if (!line || /https?:\/\/|^full changelog|^<|^---/i.test(line)) continue
    const chars = Array.from(line)
    highlights.push(chars.length > 36 ? chars.slice(0, 35).join('') + '…' : line)
    if (highlights.length === 3) break
  }
  return highlights
}
