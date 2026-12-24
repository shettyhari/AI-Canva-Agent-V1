# Flowbase: our workflow automation platform

A self-hosted workflow builder (like n8n or Make) for the internal team. You build workflows on a drag-and-drop canvas, run them by hand, on a schedule or from a webhook, and see every run's data node by node.

## Run it

Requires Node.js 22.13 or newer (it uses the built-in `node:sqlite`).

```powershell
npm install
copy .env.example .env.local   # then set APP_PASSWORD
npm run dev                    # http://localhost:3000
```

For production: `npm run build`, then `npm start`. Run **one** server instance, because schedules run inside the server process.

| Setting (`.env.local`) | What it does |
|---|---|
| `APP_PASSWORD` | Team login password. Empty = no login (local only). |
| `APP_SECRET` | Signs sessions and encrypts credentials. Auto-generated into `data/.secret` if empty. **Back it up**: without it, saved credentials can't be decrypted. |
| `ANTHROPIC_API_KEY` | Optional default key for AI nodes when no credential is selected. |

All data lives in `data/app.db` (SQLite). Back up the `data/` folder.

## Deploy on Railway

The app needs an always-on server with a disk (SQLite database + schedules), so use Railway, not Vercel.

1. Railway → **New Project → Deploy from GitHub repo** → pick this repo. `railway.json` sets the build, start and health check.
2. Open the service → **right-click → Attach Volume**, mount path `/data`. The database and secret are stored there (found automatically through `RAILWAY_VOLUME_MOUNT_PATH`).
3. **Variables:** `APP_PASSWORD` (team login) and `APP_SECRET` (a long random string; keep it safe, it encrypts saved connections). Optional: `ANTHROPIC_API_KEY`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`.
4. **Settings → Networking → Generate Domain**, then set `APP_URL` to that address (e.g. `https://flowbase.up.railway.app`) so Google sign-in redirects back correctly. Add `<APP_URL>/api/oauth/google/callback` as a redirect URI in Google Cloud.
5. Keep **1 replica**: schedules and the SQLite file live in one process.

## Nodes

- **Triggers:** Manual, Webhook (`/api/webhook/<path>`, replies immediately or with the last node's output), Schedule (cron).
- **Core:** HTTP Request, Edit Fields, If (true/false branches), Code (JavaScript), Split Out, Aggregate, Wait.
- **AI:** Generate Text and AI Agent. These work with Claude (default `claude-opus-5-5`), Google Gemini (default `gemini-4-hydrogen`, tools included) or OpenAI. One Gemini key can run both the agent and its images. The agent has built-in tools (HTTP, calculator, time, Claude web search) and per-session memory.
- **Design (AI graphic designer):** AI Image (Google Gemini "Nano Banana" by default, or OpenAI `gpt-image`: generate, edit a photo, remove or replace a background) and Branded Design (lays out headline, text, button and logo on a photo in your Brand kit colours and Google font). Sizes: square, portrait, story, landscape, banner, or a 3-size ad set. The AI Agent can use both as tools. Telegram, Discord, Email and Google Drive upload images directly. Slack and WhatsApp Business need a public link, which means the deployed app with `APP_URL` set. Generated images are saved in `DATA_DIR/files` and served at `/api/files/<name>`.
- **Email:** Read Email (Gmail via Google sign-in, or any IMAP inbox), Send Email (SMTP).
- **Google** (one "Connect Google" sign-in; tick the services you want): Gmail send, Google Sheets (append / read rows), Google Calendar (list / create events), Google Drive (upload a file).
- **Messaging:** WhatsApp (CallMeBot, free, to yourself), WhatsApp Business (official Cloud API: text or template), Telegram, Slack (bot or incoming webhook), Discord, Microsoft Teams, Twilio SMS.
- **Business apps:** Notion (create page / query database), Airtable (create / update / list), HubSpot (upsert / get contact, create deal), Trello (create card), Stripe (find / create customer, list payments), GitHub (create / list issues).

Each app is set up on the **Connections** page: pick its logo, follow the "Where do I get this?" link, paste the key. Logos come from [Simple Icons](https://simpleicons.org) (CC0, in `lib/brands.ts`); apps without one there (Slack, Teams, Twilio, OpenAI) show a letter badge.

Every node also has **Retries** and **Continue on fail** settings.

**Expressions** work in any text field:
- `{{ $json.field }}`: the current item.
- `{{ $node("Node name").json.field }}`: any earlier node.
- `{{ $now }}` and `{{ $today }}`: the current time and date.

## Add your own node

1. `lib/nodes/apps.ts` (apps) or `lib/nodes/catalog.ts` (core): add a definition (type, label, fields, outputs). The editor builds the form from it.
2. `lib/nodes/appExecutors.ts` or `lib/nodes/executors.ts`: add a function with the same `type` that takes the input items and returns `{ main: items }` (or one list per output port).

To give the AI Agent a new tool (e.g. "look up a customer in our CRM"), add it to `lib/ai/tools.ts` and add a toggle field in the catalog.

## Code map

```
app/                 pages + API routes (workflows, run, executions, credentials, webhook, login)
components/editor/   canvas, node palette, settings panel
lib/engine/          runner (execution order, branching, retries), expressions, scheduler
lib/nodes/           node catalog (UI) and executors (server)
  apps.ts            app modules + their connection types
  appExecutors.ts    the API calls for each app
lib/google.ts        Google sign-in, tokens; lib/googleServices.ts lists the services
lib/ai/              Claude/OpenAI calls and agent tools
lib/db.ts            SQLite storage (credentials AES-GCM encrypted)
proxy.ts             login check (webhook URLs stay public)
```

## Known limits / next steps

- **Code node and expressions use `node:vm`, which is not a security sandbox.** That's fine for a trusted internal team. Before letting outside users write code, move it to an isolated worker or container.
- **The HTTP node and the agent's HTTP tool can reach internal network addresses.** Restrict outbound access if needed.
- **Runs execute inside the web server.** For heavy volume, move to Postgres with a Redis/BullMQ worker queue.
- **No loops (cycles) and no "Merge by key" node yet.** Branches that join simply combine their items.
- **There is one shared password.** Per-user accounts and roles would be the next step if more people get access.
