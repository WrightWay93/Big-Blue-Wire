# Decisions

One dated line per decision. Newest last.

- 2026-11-28 · Spec fix 1 (cloud session): added a cloud-session note to §0 and rule 14 to §2: PRs through GitHub's API, screenshots committed under docs/screenshots/<step>/, Wayne runs Cloudflare account commands, docs hosts added to the session allowlist on approval, §7 branch names used.
- 2026-11-28 · Spec fix 2 (reference layout): moved the uploaded reference files from the root to docs/reference/ and fixtures/v0/ with the spec's names; the .mht snapshot is marked optional and not yet added; the existing MIT LICENSE is kept; repo name recorded as WrightWay93/Big-Blue-Wire.
- 2026-11-28 · Spec fix 3 (build-record changes): added §3.4 rows for the rumor rail (rumor topics only, B17), the ranked lead with "Up next" dropped (R2, R3), The Wire as what's left (R3), the ZIP lookup through the Worker (B16), and the hidden injury comment (§6.5).
- 2026-11-28 · Spec fix 4 (refresh cadence): Wayne chose about 60 s over the build record's 90 s; ~20 s while live unchanged (§3.2, §3.4).
- 2026-11-28 · Spec fix 5 (versions): Vitest pinned to the major @cloudflare/vitest-pool-workers supports (0.23.0 needs ^4.1.0 while Vitest 5.1.2 is out); Wrangler 4.169.0 noted as current, the 4.135.0 Previews minimum to be confirmed against Cloudflare's docs in Step 1.
- 2026-11-28 · Spec fix 6 (Node in Workers Builds): the Node 24 default is unverified; Step 1 checks the build image docs and sets NODE_VERSION=24 if needed.
- 2026-11-28 · Spec fix 7 (visibility): the repo is public, so SECURITY.md points to GitHub private vulnerability reporting, and CodeQL default setup plus secret scanning apply (S10, S12).
- 2026-11-28 · Spec fix 8 (rate limits): S5 now keys by route plus an in-memory salted hash of the client IP (never stored or logged), with route-wide backstop bindings SEARCH_ALL and ZIP_ALL at 10× in §8.1; the admin limit stays route-wide.
- 2026-11-28 · Git identity: this repo's commits use Wayne's GitHub noreply address and the name WrightWay93.
- 2026-11-28 · Idea (not scheduled): Wayne plans a security project to harden the desk against malicious agents and review secure processes; to be scoped as its own work after Step 0.
- 2026-11-29 · Docs check: Cloudflare's docs confirm Previews need Wrangler 4.135.0+, a required (even empty) "previews" block, no inherited bindings, and that Workers Builds defaults to Node 24.22.1 and reads .nvmrc; spec fix 6 closed. Free-plan limits in §5.3 still match.
- 2026-11-29 · Spec fix (§8.2): the local cron URL is /cdn-cgi/local/scheduled, not /cdn-cgi/handler/scheduled; dev runs on port 3000 here.
- 2026-11-29 · CI runs npm run build too (Wayne's choice), and also runs on pushes to main so main's status is visible.
- 2026-11-29 · Tooling: ESLint pinned to 9 because eslint-plugin-react (react/no-danger) doesn't support ESLint 10 yet; Vitest pinned to 4.x (fix 5); @playwright/test pinned to 1.63.0 to match the preinstalled browser here.
- 2026-11-29 · npm 11 (bundled with Node 24) blocks install scripts by default; only esbuild and workerd are approved, by name, in package.json allowScripts (S10). Approving by name keeps Dependabot bumps working.
- 2026-11-29 · gitleaks runs as the CLI from a pinned release with a hard-coded SHA-256 instead of gitleaks-action, which has a proprietary EULA and wants a token that can comment. Dependabot won't bump GITLEAKS_VERSION; update it by hand.
- 2026-11-29 · Starter trimmed: TanStack devtools, the typography plugin, the theme toggle (and its inline script), Google Fonts import, demo header/footer/about route removed (B11). routeTree.gen.ts and worker-configuration.d.ts are committed so typecheck works before a build.
- 2026-11-29 · Route A chosen for the first deploy: Wayne runs npm run deploy locally, then connects Workers Builds.
- 2026-11-29 · Spec fix (Step 1 item 10): the dashboard section is Settings → Builds, with Production and Previews Base tabs; Preview builds are switched on under Previews Base. Builds uses an auto-created API token (BBW-TOKEN); its scope gets checked against S9 in Step 7.
- 2026-12-17 · Step 2 v0 comparison (Wayne, option B): no v0 CSS or .mht exists, so the class patterns in desk-code-v0.html were ported and Wayne judges the styleguide screenshots against v0 by eye.
- 2026-12-17 · Fonts: @fontsource Barlow Condensed (500/600/700) and Source Sans 3 (400/600/700, italic 400), Latin subset only (OFL). v0's display headings carry no weight class, so they render at 500 (v0 loaded only 500–700); 500 is the preloaded face.
- 2026-12-17 · /styleguide sample data lives in src/routes/-styleguide-sample.ts: real ESPN titles and links from v0's board, plus two clearly labelled sample outlets on example.com for the three-outlet story. An exception to "live only", for the styleguide alone; pages never read it.
- 2026-12-17 · Copy: the disclaimer, footer note, "Opens on the source" and the regional-window caption keep v0's wording; each is said once per block (R7), with an ↗ icon plus screen-reader text "opens on {outlet} in a new tab" on each link.
- 2026-12-17 · StoryLink renders a link only for https URLs (anything else shows as plain text). A small first guard; Step 3's allowedLink() adds the per-source host check (S2).
- 2026-12-17 · "+N more" coverage is a native details/summary listing the other outlets' titles and links: no JavaScript, keyboard-accessible.
- 2026-12-17 · The practice grid uses fixed grid-cols classes (1–5 days) rather than inline styles, so the later CSP (S8) needs no style exceptions. PracticeRow and PlayerStatusRow share one status line (no duplicate modules).
- 2026-12-17 · Ticker separators use red-on-navy (B9), not red. Under reduced motion the item list wraps so every item fits at 390 px.
- 2026-12-17 · Dev-only audit finding: ws (via wrangler/miniflare/@cloudflare/vite-plugin) has a high advisory; the production audit is clean. Not fixed in Step 2; raised with Wayne.
- 2026-12-17 · Front layout (Wayne): the game-day board, chosen from four mock-ups (broadsheet, game-day board, wire timeline, bento grid). The next or live game leads as a full-width navy board with the lede and a record/last/rest strip; stories follow with the rumor rail and injuries beside them on wide screens. §3.4 row added and §6.4 items 3 and 6 merged; built in Step 5 with the Step 2 components.
