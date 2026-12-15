# Hosting Iron Divide

The production server serves the web client from `dist/play`, answers `GET /health` and accepts WebSocket upgrades on `/live`. Keep all three on **one hostname and one Node process**. A static file host alone can’t run multiplayer. Rooms, reconnect tokens and match state live in memory and disappear on restart.

## Build and run

Use Node.js 22.13 or newer. Build in the checkout root with development dependencies installed.

```sh
npm ci
npm test
npm run build
```

For a local game, run `npm start` and open [the game](http://127.0.0.1:4173/). For a LAN game, run `npm run lan` and use one of the LAN addresses printed by the server. The LAN command binds to all interfaces, so use a trusted network.

For a public service, use the root of a hostname or a path on a shared game portal. The following example mounts the game at `https://play.example.org/iron-divide`. Replace the example hostname in the service environment and the proxy configuration.

```sh
HOST=127.0.0.1 PORT=4173 GAME_ORIGIN=https://play.example.org GAME_BASE_PATH=/iron-divide node dist/server/index.js
```

Configure your process manager to run that command as an unprivileged user with the checkout root as its working directory and restart it on failure. Keep the Node port private to the proxy. For separate containers, listen on `0.0.0.0` inside the application container and expose it only on the shared private network. Serve only the production build. Keep the Vite development server on loopback.

| Variable | Default | Purpose |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | Bind address. LAN mode defaults to `0.0.0.0`. |
| `PORT` | `4173` | Port for the production server. LAN mode uses `4174` and development uses `5173`. |
| `GAME_ORIGIN` | Unset | Public origin including the scheme and any nonstandard port. When set, WebSocket requests need this exact browser Origin and matching Host. |
| `GAME_BASE_PATH` | Unset | Public path, such as `/iron-divide`. Set this at runtime, even when the proxy strips the path. Leave it unset for a root deployment or development. |
| `MAX_CLIENTS` | `128` | Maximum connected game sockets, including browsers sitting in menus. |
| `MAX_ROOMS` | `24` | Maximum simultaneous public and private rooms, including waiting lobbies. |

The limits are configurable ceilings. Choose values for your CPU, memory and bandwidth. When all rooms are in use, players can still enter existing rooms with space. At the connection limit, new upgrades receive HTTP 503.

## HTTPS and WebSockets

Set up DNS and TLS for the game hostname. Terminate HTTPS at a reverse proxy and pass requests through to the same Node instance, preserving the public `Host`, browser `Origin` and WebSocket upgrade. The client uses `wss://` automatically on HTTPS pages. The same production build supports both a dedicated hostname and a shared portal. Set `GAME_ORIGIN` to the origin only, without the game path.

For example, with Caddy and the game on the same host, use this [reverse proxy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy) site block. Check the [automatic HTTPS requirements](https://caddyserver.com/docs/automatic-https) for your DNS and network.

```caddyfile
play.example.org {
    encode zstd gzip
    handle /iron-divide {
        rewrite * /
        reverse_proxy 127.0.0.1:4173
    }
    handle_path /iron-divide/* {
        reverse_proxy 127.0.0.1:4173
    }
}
```

The first handler serves the exact path without a redirect. The second removes the prefix for child requests, including `/iron-divide/live` and `/iron-divide/health`. Proxies that forward the full prefix work too. Add only these game handlers to an existing portal and retain its other routes. For a dedicated hostname, omit `GAME_BASE_PATH` and replace both handlers with a single `reverse_proxy 127.0.0.1:4173` directive.

Let the game set its cache headers. The hashed assets under `/assets/` can be cached for a year. Keep `/health` and `/live` out of proxy caches. WebSocket connections need to stay open throughout a match. The server sends a heartbeat every 12 seconds.

## Verify a deployment

First check that `/iron-divide/health` (or `/health` on a dedicated hostname) returns HTTP 200 with `"game":"iron-divide"` and `"ok":true`. The response includes counts of connected sockets and active rooms. Then run the following from a checkout with dependencies installed, ideally from outside the hosting network.

```sh
npm run test:live -- https://play.example.org/iron-divide
```

The test loads the production page, JavaScript and a model. Two clients create and join a private 1v1 game, move, fire and compare the same server snapshot. One client disconnects and resumes its seat, then the host leaves and the guest inherits the room. Both clients leave when finished. The test avoids the public queue and keeps invite codes and session tokens out of its output.

Finally, open the game from two devices, create a room on one and follow its invite on the other. Confirm the callsigns appear on both screens and that the host can start a match.

## Privacy and troubleshooting

- **Invite links** use a URL fragment so that the room code stays out of the HTTP request. Treat the code as an invitation. Anyone with the code can join if there is space. Players see each other’s callsigns. The app has no account system, chat, analytics or persistent match database. Browser settings are stored locally. Hosts and proxies may retain their own logs.
- **The page loads but shows Offline.** Verify that `/live` reaches the game and that the WebSocket handshake succeeds. A 403 usually means the public origin or forwarded host differs from `GAME_ORIGIN`. A 503 means the connection limit has been reached.
- **Players cannot find a room.** Use the same origin for every player. Independent server processes have independent queues and room codes. A player can rejoin a reserved seat for 18 seconds if the original page stays open.
- **Deploying updates.** Build and test the replacement in a separate directory. Wait for active matches to finish before switching the service. A restart discards in-memory rooms. Retain the previous build so you can switch back if a check fails.
