# Big Blue Wire

An unofficial, Giants-only NFL news desk. It is not affiliated with the New York Giants, the NFL, ESPN, any outlet or any network. Headlines are titles that link to their source; the line is not a pick.

Every story, rumor, score, injury and date comes from a live source and updates on its own. The site runs on Cloudflare Workers with D1, built with TanStack Start.

- **Spec and source of truth:** [`PROJECT_START.md`](PROJECT_START.md)
- **Where each step stands:** [`docs/progress.md`](docs/progress.md)
- **Decisions:** [`docs/decisions.md`](docs/decisions.md)
- **Reporting a security problem:** [`SECURITY.md`](SECURITY.md)

## License

[MIT](LICENSE)

## Develop

Node 24 (see `.nvmrc`).

```bash
npm ci
npm run dev        # http://localhost:3000
npm run lint
npm run typecheck
npm test
npm run build
BASE_URL=<url> npm run e2e
```
