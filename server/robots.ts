// Small robots.txt parser: user-agent groups, Allow/Disallow with `*` and `$`, longest match wins.

interface Rule { allow: boolean; pattern: string }

export interface Robots {
  isAllowed(url: string): boolean
  sitemaps: string[]
}

function toRegExp(pattern: string) {
  const anchored = pattern.endsWith('$')
  const body = (anchored ? pattern.slice(0, -1) : pattern)
    .split('*')
    .map(part => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*')
  return new RegExp(`^${body}${anchored ? '$' : ''}`)
}

export function parseRobots(text: string, token: string): Robots {
  const groups: { agents: string[]; rules: Rule[] }[] = []
  const sitemaps: string[] = []
  let current: { agents: string[]; rules: Rule[] } | null = null
  let lastWasAgent = false

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*/, '').trim()
    const match = line.match(/^([a-z-]+)\s*:\s*(.*)$/i)
    if (!match) continue
    const key = match[1].toLowerCase()
    const value = match[2].trim()
    if (key === 'sitemap') { if (value) sitemaps.push(value); continue }
    if (key === 'user-agent') {
      if (!current || !lastWasAgent) { current = { agents: [], rules: [] }; groups.push(current) }
      current.agents.push(value.toLowerCase())
      lastWasAgent = true
      continue
    }
    lastWasAgent = false
    if (!current) continue
    if (key === 'allow' || key === 'disallow') {
      // An empty Disallow means "allow everything".
      if (value) current.rules.push({ allow: key === 'allow', pattern: value })
    }
  }

  // RFC 9309: a group applies when its user-agent equals our product token (case-insensitive).
  // Substring matching would wrongly apply "User-agent:" (empty) or "scope" groups to "carbonscope".
  const product = token.toLowerCase()
  const specific = groups.filter(g => g.agents.some(a => a.split('/')[0].trim() === product))
  const chosen = specific.length ? specific : groups.filter(g => g.agents.includes('*'))
  const rules = chosen.flatMap(g => g.rules).map(rule => ({ ...rule, re: toRegExp(rule.pattern) }))

  return {
    sitemaps,
    isAllowed(url: string) {
      const { pathname, search } = new URL(url)
      const path = pathname + search
      let best: (typeof rules)[number] | null = null
      for (const rule of rules) {
        if (!rule.re.test(path)) continue
        if (!best || rule.pattern.length > best.pattern.length || (rule.pattern.length === best.pattern.length && rule.allow)) best = rule
      }
      return !best || best.allow
    },
  }
}

export const allowAll: Robots = { isAllowed: () => true, sitemaps: [] }
