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
