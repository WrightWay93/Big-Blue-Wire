// DeskSnapshot: the one shape every page reads (PROJECT_START §6.1).
// Raw values only (numbers, ISO UTC). Formatting happens at render through format.ts.
export type Outcome = "W" | "L" | "T";
export type Record3 = { w: number; l: number; t: number };
export type Participation = "DNP" | "LP" | "FP";
export type Tier = "official" | "newsroom" | "blog";
export type Topic =
  | "game" | "injury" | "roster" | "contract" | "trade" | "coaching" | "draft" | "analysis" | "other";
export type Heat = "confirmed" | "reported" | "buzz";

export type DeskSnapshot = {
  version: 1;
  source: "live" | "delayed" | "empty";      // drives the live bar (P2)
  generatedAt: string;                       // ISO UTC, when this snapshot was assembled
  sources: Record<string, { ok: boolean; changedAt?: string; error?: string }>;  // keyed by source id
  team?: {
    id: string; abbr: string; name: string; record: Record3;
    divisionRank: number; coach?: string;
  };
  season?: { year: number; type: "pre" | "regular" | "post" | "off"; week?: number };  // the feed's, never the calendar's (M1)
  games: Game[];                             // full season, byes included, by week
  live?: LiveGame;
  standings?: { division: string; rows: StandingRow[] };
  teamStats?: TeamRates;                     // team sheet
  injuries: Injury[];                        // Giants and next opponent, full lists
  practice: PracticeReport | null;           // next game; null until this week's first note
  lastGameInactives: { playerId: string; name: string; pos: string; body?: string }[];
  roster: RosterPlayer[];
  depth: DepthUnit[];
  moves: RosterMove[];                       // roster moves, last 30 days (M2)
  stories: Story[];                          // top stories by rank, last 7 days; the archive is /api/stories
  gameFile?: GameFile;                       // next game
};

export type Game = {
  id: string; week: number; kind: "game" | "bye";
  seasonType?: "pre" | "regular" | "post";  // from the feed; drives seasonPhase() (M1)
  kickoff?: string;                          // ISO UTC
  dateLocked: boolean;                       // false → "Date not locked"
  home?: boolean;
  opponent?: { id: string; abbr: string; name: string; record?: Record3 };
  venue?: { name: string; city?: string; indoor?: boolean; grass?: boolean };
  networks: string[];                        // as named by the feed; empty → "Channel not posted"
  status?: "pre" | "in" | "post" | "postponed";
  result?: { us: number; them: number; overtime: boolean };  // outcome comes from outcome() (B12)
};

export type LiveGame = {
  gameId: string; us: number; them: number; period: number; clock: string;
  possession?: "us" | "them"; spot?: string; updatedAt: string;
};

export type StandingRow = {
  teamId: string; name: string; record: Record3;
  pointsFor: number; pointsAgainst: number; streak?: string;
};

export type TeamRates = {
  pointsPerGame: number; yardsPerGame: number; passYardsPerGame: number; rushYardsPerGame: number;
  pointsAllowedPerGame: number; yardsAllowedPerGame: number;
  passYards: number; rushYards: number; takeaways: number; sacks: number; turnoverMargin: number;
};

export type StoryItem = {                    // titles only: no description, no image (legal pass)
  outlet: string;                            // display name, e.g. "ESPN"
  title: string;
  url: string;                               // canonical, https; the outlet's home page when searchFor is set
  searchFor?: string;                        // the outlet allows home-page links only: the reader searches there for this
  publishedAt: string;                       // ISO UTC
};

export type Story = {                        // one story as covered by one or more outlets
  id: string;                                // cluster id
  lead: StoryItem;                           // highest tier, then earliest
  coverage: StoryItem[];                     // the other outlets' items, newest first
  topic: Topic;
  heat?: Heat;                               // rumor topics only (§5.5)
  playerIds: string[];                       // Giants roster ids named in any title
  publishedAt: string;                       // ISO UTC, earliest item
  updatedAt: string;                         // ISO UTC, newest item
  video: boolean;                            // the lead is a video clip
  paywall: boolean;                          // the lead outlet is marked paywalled in sources.ts
};

export type Injury = {
  playerId: string; teamId: string; name: string; pos: string;
  status: string; body?: string; note?: string; notedAt: string;
};

export type PracticeRow = {
  playerId: string; name: string; pos: string; status: string; body?: string;
  note?: string; notedAt: string;
  byDay: Record<string, Participation | null>;  // filled only when the note says so
};

export type PracticeReport = {
  gameId: string;
  days: string[];                            // e.g. ["Mon", "Tue", "Wed"] before a Thursday game
  today?: string;                            // current report day, from the gap to kickoff
  rows: PracticeRow[];                       // this week's notes only (B3)
  reserve: PracticeRow[];                    // listed under the grid, not in it
};

export type RosterPlayer = {                 // no headshot field (legal pass)
  id: string; name: string; jersey: string; pos: string;
  unit: "Offense" | "Defense" | "Special" | "Practice" | "Reserve"; status: string;
  height?: string; weight?: number; age?: number; experience?: number; college?: string;
};

export type RosterMove = {
  playerId: string; name: string;
  kind: "added" | "removed" | "to-reserve" | "from-reserve" | "to-practice" | "from-practice";
  detail?: string;                           // the feed's wording for the new status
  seenAt: string;                            // ISO UTC, the pull that showed the change
};

export type DepthUnit = {
  name: string;                              // e.g. "3WR 1TE", "Base 3-4 D", "Special Teams"
  rows: { pos: string; players: { id: string; name: string }[] }[];
};

export type FormGame = {
  week: number; opponentAbbr: string; home: boolean; us: number; them: number; overtime: boolean;
};

export type GameFile = {
  gameId: string;
  projection?: { usPct: number; source: string };
  odds?: { usMoneyline?: number; themMoneyline?: number; spread?: number; total?: number; provider?: string };
  weather?: { tempF: number; precipPct: number; gustMph: number; forecastFor: string } | { indoor: true };
  surface?: "turf" | "grass";
  form: { us: FormGame[]; them: FormGame[] };
  rates: { us: TeamRates; them: TeamRates };
  leaders: {
    team: "us" | "them"; category: "passing" | "rushing" | "receiving";
    playerId: string; name: string; line: string;   // line: the feed's display value
  }[];
};
