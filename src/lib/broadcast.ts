// H3: what kind of broadcast a game is, from the networks the feed names.

export type BroadcastKind = 'local-cbs' | 'local-fox' | 'national-broadcast' | 'national-cable' | 'streaming' | 'unknown'

const RULES: [BroadcastKind, RegExp][] = [
  ['national-broadcast', /^(nbc|abc)$/],
  ['local-cbs', /^cbs$/],
  ['local-fox', /^fox$/],
  ['national-cable', /^(espn|espn2|nfl network|nfln|nfl net)$/],
  ['streaming', /^(prime video|amazon prime video|amazon|netflix|peacock|youtube|youtube tv|espn\+|paramount\+|nfl\+)$/],
]

/** A national broadcast (NBC, ABC) wins over cable or streaming simulcasts; then CBS, FOX, cable, streaming. */
export function broadcastKind(networks: readonly string[]): BroadcastKind {
  const names = networks.map((n) => n.trim().toLowerCase())
  for (const [kind, re] of RULES) if (names.some((n) => re.test(n))) return kind
  return 'unknown'
}
