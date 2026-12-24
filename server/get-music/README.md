# The Resonus helper

A small helper beside your music server, for two things:

- **Sync between devices**: your listening stats, smart playlists and what the DJ learned are the
  same on phone and computer. Each device keeps its copy here and reads the others.
- **Get missing music**: in Resonus you search for a song you do not have, pick a
result, and the helper has [slskd](https://github.com/slskd/slskd) fetch it from Soulseek and puts it
in your library. You sign in with your normal Navidrome login.

## Set it up in Portainer

1. In slskd's `slskd.yml`, add an API key under `web.authentication.api_keys` with role `readwrite`, then restart slskd.
2. Portainer › Stacks › Add stack › Repository.
   - Repository URL: `https://github.com/Jurry0503/resonus-desktop`
   - Reference: `refs/heads/desktop`
   - Compose path: `server/get-music/docker-compose.yml`
3. Add these environment variables:

| Name | Value |
| --- | --- |
| `SLSKD_URL` | slskd's address, for example `http://192.168.1.10:5030` |
| `SLSKD_API_KEY` | the key from step 1 |
| `NAVIDROME_URL` | your Navidrome address |
| `SLSKD_DOWNLOADS` | the folder slskd downloads into |
| `MUSIC_DOWNLOAD_DIR` | a folder inside your music library, for example `.../Music/Downloaded` |
| `ALLOWED_USERS` | who may download, comma separated; empty allows every login |
| `PUID`, `PGID` | the user that owns the music files (default 1000) |

4. Deploy, then in Resonus: Settings › Connected services, switch on **Get missing music** and/or
   **Sync between devices**, and enter `http://<server>:8765` as the helper address.

## Keep it safe

- Do not forward port 8765 on your router. Use it at home, over a VPN, or behind an HTTPS reverse
  proxy: over plain `http` your login token can be read by others on the network.
- Set `ALLOWED_USERS` so only the people you pick can download.
- The slskd key stays on the server and is never sent to the app.
