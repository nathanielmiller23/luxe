# Luxe Chat

# [YouTube Demo](https://youtu.be/HLBkvglFsNE)

A restrained communication workspace powered by **Typelex**, a deterministic and explainable affect-analysis engine.

Typelex runs in your browser and is rule-based: every reading shows the words it came from, and anything it can't read with confidence is left unlabelled rather than guessed.

Inspired by [Microsoft Comic Chat](https://github.com/microsoft/comic-chat)

> Microsoft Comic Chat is a Microsoft-developed Internet Relay Chat (IRC) chat client released in 1996 that rendered conversations as automatically generated comic strips. Instead of plain text, users communicated through cartoon avatars with messages displayed in speech bubbles inside dynamically composed comic panels. The application used an expert system to determine character placement, gestures, facial expressions, balloon shape, and panel layout in real time. It shipped as part of Internet Explorer 3.0 and was later bundled with Windows 98 and MSN before being discontinued in the early 2000s.

The first thing that led me to work on a chat application was my fond memory of Ryohgo Narita's hit series, [Durarara!!](https://en.wikipedia.org/wiki/Durarara!!) (iykyk)


## User Interface

![Luxe Chat in Luxe Classic with Comic faces: a nine-message release-night conversation, and the analysis panel open on a message where another speaker's quoted anger is excluded](luxe-classic.png)

The demo conversation exercises the engine: joy from a reviewed cue ("relieved"), a reading withheld because "not" negates "happy", anger, sadness, fear while another speaker's quoted "furious" is excluded (open in the analysis panel above), surprise, no reading for the conventional "Happy to help", strong joy from "thrilled" plus "!!!", and affection. Each reading picks a [Comic Chat face](docs/design/COMIC_FACES.md).

<details>
<summary>The same conversation in Luxe Quiet</summary>

![Luxe Chat in Luxe Quiet with Comic faces](luxe-quiet.png)

</details>

Captured 2026-12-02 with `node apps/chat/scripts/readme-shots.mjs`.

## Workspace

- `apps/chat` — Next.js chat experience.
- `apps/worker` — the chat server: a Cloudflare Worker with one Durable Object per room.
- `packages/ui` — Luxe design system and Storybook.
- `packages/emotion-engine` — framework-free TypeScript analysis engine.
- `packages/protocol` — the WebSocket protocol shared by the app and the server.
- `docs` — feature roadmap, design standards, implementation agenda, and Mermaid architecture.
- `.kiro/steering/luxe-design-standards.md` — mandatory repository-wide UI rules.

## Run it

There are three ways to run Luxe Chat. Pick one:

- **A. Quick local demo** on your own computer. Nothing to sign up for.
- **B. Host it** on the internet, so other people can open a link.
- **C. Let your agent turn it on for you.**

All three need [Node.js](https://nodejs.org) 22 or newer and a copy of this repository.

### A. Quick local demo

1. Open a terminal in the repository folder.
2. Install the dependencies (once):

   ```bash
   npm install
   ```

3. Start the app and the chat server together:

   ```bash
   npm run demo
   ```

4. Wait for `Luxe Chat is running.` The first start takes a minute or two.
5. Open `http://localhost:3000` in your browser.
6. To chat as two people, open the same address in a private (incognito) window too. Each
   window is a different person. Rooms, passwords, presence, and typing all work between them.
7. Press `Ctrl-C` in the terminal to stop.

What `npm run demo` does:
- It runs the chat server on your machine with `wrangler dev`, so no Cloudflare account is
  needed. On the first run it creates `apps/worker/.dev.vars` with a random local secret.
- Messages are kept in `apps/worker/.wrangler/state` between runs.
- The ports are 3000 for the app and 8787 for the server. Change them with `LUXE_APP_PORT` and
  `LUXE_WORKER_PORT`.

**Even quicker, one window only.** `npm run dev` starts the app without a chat server. You chat
with yourself in demo rooms, and everything stays in your browser's local storage. It's enough
to try Typelex, the themes, and the layout.

### B. Host it

Hosting has two parts: the chat server goes to Cloudflare Workers, and the app goes to any
Next.js host (Vercel below, or your own server). The free plans of both are enough for a demo. The production build and the server are
tested together locally in CI (`npm run e2e:realtime`).

**1. Deploy the chat server to Cloudflare**

1. Create a Cloudflare account, then sign in from the repository folder:

   ```bash
   cd apps/worker
   npx wrangler login
   ```

2. Decide the address your app will have, for example `https://luxe-chat.vercel.app`. The
   server only accepts browsers from the addresses you list here.
3. Deploy:

   ```bash
   npx wrangler deploy --var ALLOWED_ORIGINS:https://luxe-chat.vercel.app
   ```

   Wrangler prints the server's address, like
   `https://luxe-chat-worker.<your-subdomain>.workers.dev`. Keep it for step 2.
4. Set the server's secret. Use a long random value, not the one in `.dev.vars`:

   ```bash
   openssl rand -hex 32          # prints a value to paste below
   npx wrangler secret put JOIN_TOKEN_SECRET
   ```

   Until the secret is set, the server refuses to let anyone join (it answers 503). The secret
   is set after the first deploy because Cloudflare can't store a secret for a Worker that
   doesn't exist yet.

Pass `--var ALLOWED_ORIGINS:...` on every later `wrangler deploy` too. To allow more than one
address, separate them with commas.

**2. Deploy the app**

On Vercel:
1. Import the repository as a new project.
2. Set **Root Directory** to `apps/chat`. Keep **Include source files outside of the Root Directory in
   the Build Step** turned on, because the app uses the shared packages in `packages/`.
3. Add the environment variable `NEXT_PUBLIC_CHAT_GATEWAY_URL` with the server address from
   step 1, for example `https://luxe-chat-worker.<your-subdomain>.workers.dev`. No trailing
   slash.
4. Deploy. The app reads this variable when it's built, so redeploy after changing it.

On your own server:

```bash
npm ci
NEXT_PUBLIC_CHAT_GATEWAY_URL=https://luxe-chat-worker.<your-subdomain>.workers.dev npm run build
npm run start --workspace @luxe/chat     # serves on port 3000; put HTTPS in front of it
```

**3. Check it**
1. Open the app's address. The top bar should say **Connected**.
2. Open it again in a private window and send a message. It should appear in both windows.
3. If the app's address isn't the one you chose in step 1.2, deploy the server again with the
   right `ALLOWED_ORIGINS`.

More detail on the server, its routes, and its limits is in
[`apps/worker/README.md`](apps/worker/README.md).

### C. Let your agent turn it on for you

You can ask a coding agent, such as Kiro, to start Luxe Chat. Paste this:

> Start the Luxe Chat demo from this repository, following "Instructions for agents" in
> README.md, and tell me when it's ready.

What you get depends on where the agent runs:
- **An agent on your computer** (an IDE or terminal agent) starts the demo, and you open
  `http://localhost:3000` yourself.
- **An agent in a cloud sandbox** (Kiro on the web, for example) can start the app and show you
  screenshots, but your browser can't reach its `localhost`. For a link you can open, ask it
  to host the app (option B). Give it a Cloudflare API token with permission to edit Workers,
  and a Vercel token, as secrets in its environment. Never paste tokens into the chat.

#### Instructions for agents

1. Check `node -v` is 22 or newer, then run `npm install` in the repository root.
2. Run `npm run demo` as a **background** process. It runs until stopped, so don't wait for it
   to exit.
3. Wait until its output says `Luxe Chat is running.`, or poll until both of these return
   200: `http://127.0.0.1:8787/rooms` (the chat server) and `http://localhost:3000` (the
   app). Allow up to 3 minutes for the first start.
4. If it fails, run it again with `LUXE_DEMO_VERBOSE=1` to see both servers' output. If a port
   is taken, set `LUXE_APP_PORT` or `LUXE_WORKER_PORT`.
5. Tell the user the app address. If they can't reach your `localhost`, say so and offer
   screenshots or hosting (option B) instead.
6. To stop, send the process `SIGINT` (Ctrl-C). That stops both servers.
7. To host, follow option B without interactive login: wrangler reads the
   `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` environment variables. Ask the user before
   you deploy anything, and confirm the app address to put in `ALLOWED_ORIGINS`.

Run the component workshop with `npm run storybook` and open `http://localhost:6006`.

## Validate

```bash
npm run typecheck
npm run build
npm run build-storybook
```

## Design rules

All interface work follows [`docs/DESIGN_STANDARDS.md`](docs/DESIGN_STANDARDS.md), which the Kiro steering files in `.kiro/steering` enforce. The architecture and package boundaries are in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md); the threat model and privacy notes are in [`docs/design`](docs/design).

## Originality

Luxe Chat uses an original visual system. It does not include franchise names, characters, logos, or copied product compositions. The one exception is the experimental **Comic faces** setting, which shows the seven emotion-wheel faces from [Microsoft Comic Chat](https://github.com/microsoft/comic-chat) (MIT License; art by Jim Woodring). See [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) and [`docs/design/COMIC_FACES.md`](docs/design/COMIC_FACES.md).

## License

MIT.
