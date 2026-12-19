// Club identity and front sizes (H1, H2, H11). The coach, venue and records come from the feed.

export const TEAM = {
  espnId: '19',
  abbr: 'nyg',
  /** Names a title can use for the club (B14). "San Francisco Giants" etc. are excluded in stories.ts. */
  names: ['Giants', 'NYG', 'Big Blue'],
} as const

/** NFC East, by ESPN team id: Cowboys, Giants, Eagles, Commanders (H2). Checked against the standings fixture. */
export const DIVISION = {
  name: 'NFC East',
  teamIds: ['6', '19', '21', '28'],
} as const

/** Every front-section size in one place (H11). Counts shown to readers come from full lists (B10). */
export const FRONT_LIMITS = {
  cards: 3,          // story cards under the lead
  rumors: 4,         // rumor rail
  watchCards: 5,     // the board's game plus the next four
  notRight: 6,       // injuries shown before "see all"
  outNames: 5,       // names listed beside an out count
  wire: 12,          // The Wire on the front
} as const
