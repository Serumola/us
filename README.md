# Dev Pulse — GitHub Activity Dashboard

Track commits, members and activity across your GitHub organisation or personal account.

## Setup

```bash
# 1. Install dependencies
npm install

# 2. Run dev server (Turbopack disabled for compatibility)
npm run dev
```

Open http://localhost:3000

## Configuration

Edit `.env.local`:

```env
GITHUB_TOKEN=ghp_...          # Personal access token (repo scope)
GITHUB_OWNER=your-org         # GitHub org or username
GITHUB_REPO=                  # Leave empty to track ALL repos
TRACKED_USERNAMES=            # Leave empty to auto-fetch from org
```

## Features

- **Members tab** — all org members ranked by total commits (personal + org, deduplicated)
- **Repositories tab** — all repos sorted by commit count
- **Activity tab** — 7-day bar chart + recent commit feed
- **1-hour cache** — GitHub API only called once per hour
- **IP rate limiting** — 20 requests/min per IP, protects against DoS
- **Debug route** — visit `/api/debug` in development for diagnostics

## Architecture

```
/api/leaderboard  → fetches all org members + all their commits (personal + org)
/api/digest       → fetches all org repo commits for the week
/api/repos        → fetches all repos sorted by commit count
/api/debug        → diagnostics (dev only)
```
