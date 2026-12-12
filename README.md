# Lead Radar

Find clients who are actively asking for help — scan Reddit, LinkedIn, Facebook
groups, forums, and the web for people hiring freelancers or posting project
requests, with extracted client details, need, budget/timeline, competition, fit
score, and ready-to-send outreach messages.

## Features

- Multi-source lead search (Reddit, LinkedIn, X, Facebook groups, GitHub,
  Upwork, Freelancer, Contra, forums, general web)
- Recency filtering (prefer recent posts, configurable weight)
- Country targeting and per-source weight sliders
- AI analysis: client name, need, budget/timeline, competition, fit score,
  outreach message + follow-ups
- Marketplace/aggregator page filtering
- Lead history (already-seen URLs are excluded from future searches)
- CSV export and copy-all outreach

## Development

Requires Node.js 18+ and npm.

```sh
npm i
npm run dev
```

App runs at `http://localhost:8080` by default.

Scripts: `npm run dev`, `npm run build`, `npm run lint`, `npm run test`.

## Search backends

Lead search (`src/lib/leads.server.ts`) supports three backends, selected by
environment variables:

1. **SearXNG (free, preferred)** — set `SEARXNG_ENDPOINT`, e.g.
   `http://localhost:8090`. The app talks to it directly with `site:` targeting,
   recency rules, marketplace filtering, and automatic engine fallback. This is
   the default in `.env`.
2. **Self-hosted Firecrawl (free)** — set `FIRECRAWL_API_URL`, e.g.
   `http://localhost:3002`. No API key needed.
3. **Cloud key** — set `FIRECRAWL_API_KEY` with `FIRECRAWL_API_URL` and
   `SEARXNG_ENDPOINT` unset.

If the free backends return nothing (engine suspensions), the app automatically
falls back to the cloud Firecrawl key as a last resort.

## SSH tunnel (remote backends)

If SearXNG/Firecrawl run on a remote box, forward the ports to localhost:

```sh
ssh -p 2222 -N -L 3002:localhost:3002 -L 8090:localhost:8080 YOUR_SSH_USER@YOUR_BOX_HOST
```

Keep the tunnel open while the app is running.

## Built with

- TanStack Start
- TypeScript
- React
- Tailwind CSS
