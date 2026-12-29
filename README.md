# Memoire

One link for your group's photos, kept in your own [Immich](https://immich.app).

If you use Immich, you are probably the one who takes the photos. Every weekend away, birthday and trip becomes another album and another link to send, each one pointing straight at your own server.

Memoire sits in front of Immich and gives your group a single link instead. Each album becomes a story with photos, words and a map, and new events appear in the same place. Visitors need no account and never reach Immich. When an album gets new photos, the story can add them by itself and notify the people following it.

You host it yourself, next to Immich, in a single container.

![A group, a photo, the filter by person and the map](.github/images/sharing.jpg)

The app is in English and Portuguese. It follows each visitor's browser and can be switched on the page. Stories can be written in any language.

## What it does

**Share it**

- Groups gather stories under one fixed link, such as `/g/family`. Visitors can search the photos of the whole group by person or by theme, using Immich's own recognition.
- Every story has its own link, with an optional password. Visitors need no account.
- Likes, comments, downloads, and a filter by person.
- A story or a group can be installed on the phone as an app and send a notification when photos are added.
- Guests can add their own photos to password-protected stories. Nothing appears until you approve it.

**Keep it private**

- The Immich API key stays on the server. Visitors only reach the photos of the stories they can open.
- Exact locations are not sent to visitors. Maps group the photos into places, with the precision you choose.
- New accounts wait for the administrator's approval.

**Make a story**

- Pick one or more Immich albums. Memoire groups the photos by day and place and gives you a first draft to edit.
- Edit on a phone or a computer, with blocks: opening, photos, text (Markdown), quote, map, video, chapter and spacing.
- Seven themes: full screen, scrapbook, route, magazine, cinema, gallery and party. Switch at any time without losing anything. Use one of ten palettes or choose every colour yourself.
- Maps are drawn from where the photos were taken. Nearby points merge, and tapping one opens the photos from that place.
- Changes save themselves, with undo, a local draft when you are offline, and a warning if the story was changed on another device.
- When an album gets new photos, Memoire tells you, adds them by itself, or leaves the story alone. You choose.

![The editor on a computer and on a phone](.github/images/editor.jpg)

![The same story in the seven themes](.github/images/themes.jpg)

## Install

You need Docker with Compose and an Immich server that the container can reach.

**1. Create an Immich API key** in Immich, under Account Settings > API Keys, with these permissions:

| Permission | Used for |
|---|---|
| `album.read`, `asset.read`, `asset.view`, `asset.download`, `person.read` | Showing albums, photos and people |
| `album.create`, `albumAsset.create`, `asset.upload` | Guest uploads only. Leave them out if you will not use them |

**2. Get the code and fill in the settings**

```bash
git clone https://github.com/paulomarques742/immich-story-builder.git memoire
cd memoire
cp .env.example .env
openssl rand -base64 48   # use the result as JWT_SECRET
nano .env
```

**3. Start it**

```bash
docker compose up -d --build
```

Open `http://<your-server>:3350` and create an account with the address you set in `ADMIN_EMAIL`. That account is the administrator and approves everybody else.

On CasaOS, follow [casaos/README.md](casaos/README.md) instead.

### Settings

| Variable | Default | |
|---|---|---|
| `JWT_SECRET` | required | At least 32 characters. Changing it signs everybody out |
| `IMMICH_URL` | required | Address of Immich as seen from the container. `localhost` will not work here |
| `IMMICH_API_KEY` | required | The key from step 1 |
| `ADMIN_EMAIL` | | The account with this email becomes the administrator |
| `PUBLIC_URL` | | Public address, with `https://`. Used in link previews |
| `DEFAULT_LANG` | `en` | `en` or `pt`. Language of link previews, and of the app when a browser asks for neither |
| `HOST_PORT` | `3350` | Port on your server |
| `CACHE_MAX_MB` | `2048` | Disk space for cached images |
| `SYNC_INTERVAL_MINUTES` | `15` | How often albums are checked for new photos |
| `PUSH_QUIET_MINUTES` | `10` | How long a story must go without changes before subscribers are notified |
| `CONTRIBUTION_MAX_SIZE_MB` | `200` | Largest file a guest can send |
| `IMMICH_CONTRIBUTIONS_ALBUM` | `Memoire` | Immich album that receives guest photos |

### Putting it online

Point your reverse proxy or tunnel (Caddy, Nginx, Traefik, Cloudflare Tunnel) at port 3350 and set `PUBLIC_URL`. Use HTTPS: browsers only allow installing the app and receiving notifications on secure addresses. Guest uploads are sent in 8 MB parts, so the proxy must accept request bodies of at least that size. In Nginx, that is `client_max_body_size 10m`.

Only Memoire needs to be public. Immich can stay on your local network.

### Update and back up

```bash
git pull && docker compose up -d --build
```

Everything Memoire stores is in the `story_data` volume, mounted at `/data`. To back it up, stop the container and copy `db.sqlite`. The `cache` folder can be deleted at any time and fills up again by itself. The photos always stay in Immich.

### Coming from version 1

Version 2 is a complete rewrite and converts the old database the first time it starts. It keeps an untouched copy beside it, named `backup-v1-<date>.sqlite`. Accounts, passwords, links, comments and likes are kept, and everybody has to sign in once more. See the [changelog](CHANGELOG.md) for what changed.

If you used the old `docker-compose.yml`, run `docker compose down` before updating and keep the same project folder, so that the same volume is used. If you ran the image yourself, mount your existing `/data` folder.

## Development

Node 22.18 or later. The server runs TypeScript directly, without a build step.

```bash
# A pretend Immich with drawings instead of photos, on port 2399
cd server && npm install
node test/mock-immich.ts 2399 test/drawings

# API on port 3001. In .env: IMMICH_URL=http://localhost:2399, IMMICH_API_KEY=mock-key
cp .env.example .env && npm run dev

# App on port 3000
cd web && npm install && npm run dev
```

Before sending a change, run `npm run typecheck` in both folders and `npm test` in `server/`.

| Path | |
|---|---|
| `server/` | Fastify API, SQLite, Immich client, link previews |
| `web/` | React app: viewer, editor, dashboard |
| `casaos/` | Dockerfile and CasaOS install |

## License

[MIT](LICENSE). Map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors.

Memoire works with Immich but isn't affiliated with the Immich project.
