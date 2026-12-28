# Memoire on CasaOS

The image is built on the CasaOS machine itself. You need SSH access. Docker and Compose already come with CasaOS.

## Install

1. Create the Immich API key, as described in the [main README](../README.md#install).
2. Over SSH, get the code and fill in the settings:

   ```bash
   sudo git clone https://github.com/paulomarques742/immich-story-builder.git /DATA/memoire
   cd /DATA/memoire
   sudo cp casaos/.env.example casaos/.env
   openssl rand -base64 48        # use the result as JWT_SECRET
   sudo nano casaos/.env
   ```

   If Immich runs on the same machine on its usual port, 2283, you don't need to set `IMMICH_URL`.

3. Start it:

   ```bash
   sudo docker compose -f casaos/docker-compose.yml up -d --build
   sudo docker compose -f casaos/docker-compose.yml logs -f
   ```

Open `http://<casaos-address>:3350` and create the account with the email you set in `ADMIN_EMAIL`. Memoire also appears in the CasaOS dashboard.

## Put it online with Cloudflare Tunnel

1. In Cloudflare, under Zero Trust > Networks > Tunnels, open the tunnel of this machine and add a public hostname with the service `http://<casaos-address>:3350`.
2. If that name already has a DNS record, write it down and delete it first. The tunnel cannot replace it.
3. Set `PUBLIC_URL` in `casaos/.env` to the new address and run the command from step 3 again.

Guest uploads are sent in 8 MB parts, so Cloudflare's limit of 100 MB per request does not affect them.

## Bring a database from version 1

Before the first start, copy `db.sqlite` to `/DATA/AppData/memoire/`, together with `db.sqlite-wal` and `db.sqlite-shm` if they exist. The `-wal` file may hold the latest changes. The database is converted when Memoire starts, and an untouched copy stays beside it as `backup-v1-<date>.sqlite`.

## Maintenance

- **Update:** `cd /DATA/memoire && sudo git pull`, then the command from step 3.
- **Back up:** stop the container and copy `/DATA/AppData/memoire/db.sqlite`. The `cache` folder can be deleted; it fills up again by itself.
