# Progress

Status is one of: not started, in progress, waiting on Wayne, in review, done.

| Step | Branch | PR | Preview URL | Status | What's left |
|---|---|---|---|---|---|
| 0 — Bootstrap the repo | `main` | — | — | done | — |
| 1 — Scaffold, first deploy, preview loop | `step-1-scaffold` | [#1](https://github.com/WrightWay93/Big-Blue-Wire/pull/1) | https://step-1-scaffold-big-blue-wire.unrulyai93.workers.dev | done | Merged. Production live at https://big-blue-wire.unrulyai93.workers.dev; `check` and `gitleaks` required on `main` |
| 2 — Look and components | `step-2-components` | [#13](https://github.com/WrightWay93/Big-Blue-Wire/pull/13) | https://step-2-components-big-blue-wire.unrulyai93.workers.dev | done | Merged. Front layout: game-day board (§3.4, §6.4) |
| 3 — Sources, fixtures and story rules | `step-3-data` | [#14](https://github.com/WrightWay93/Big-Blue-Wire/pull/14) | https://step-3-data-big-blue-wire.unrulyai93.workers.dev | done | Merged |
| 4 — Pipeline on D1 | `step-4-pipeline` | [#15](https://github.com/WrightWay93/Big-Blue-Wire/pull/15) | https://step-4-pipeline-big-blue-wire.unrulyai93.workers.dev | waiting on Wayne | Pipeline, API routes and tests built (186 tests). Waiting on Wayne: create the two D1 databases and send their ids; set the production and Preview REFRESH_TOKEN secrets; run the Preview admin refresh |
| 5 — Pages | `step-5-pages` | — | — | not started | — |
| 6 — Device features | `step-6-device` | — | — | not started | — |
| 7 — Hardening and launch | `step-7-launch` | — | — | not started | — |
