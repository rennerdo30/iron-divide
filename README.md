# Iron Divide

**A browser tank game set on the Western Front in 1944.** Drive through the orchards and narrow streets of Saint-Valère in Normandy, or cross the snowy logging roads of Bois de Fer in the Ardennes. Play solo with bots, share a private room with friends, or drop into a public 5v5 match.

**[Play Iron Divide](https://play.renner.dev/iron-divide)** · [Player guide](docs/Play.md) · [Multiplayer hosting](docs/Hosting.md) · [Art and audio credits](docs/art.md)

![Conquest in Saint-Valère, with the player advancing toward the town square](docs/screenshots/conquest.jpg)

## Play in your browser

Open [the game](https://play.renner.dev/iron-divide) in a recent browser with hardware-accelerated **WebGL 2**. Play as a guest. Press **Enter** for a solo battle or choose **Multiplayer** to find a match or invite a friend.

The battlefield button in the lower right changes the map, mode, team size and bot difficulty. In the **Garage**, drag to rotate the vehicle, compare the fast Kestrel, balanced Vanguard and heavy Bastion, and choose one of five paint finishes.

| The garage | Bois de Fer, Ardennes |
| --- | --- |
| ![A Vanguard in the garage](docs/screenshots/garage.jpg) | ![A winter match on the village approach](docs/screenshots/ardennes.jpg) |

## Run locally

Only the host needs **Node.js 22.13 or newer** and npm. The game includes its models, textures, fonts and audio.

```sh
git clone https://github.com/rennerdo30/iron-divide.git
cd iron-divide
npm ci
npm run build
npm start
```

Open [127.0.0.1:4173](http://127.0.0.1:4173/). On macOS, you can also double-click **Play Iron Divide.command** in a fresh checkout to install dependencies, build and open the game.

## Two ways to win

- **Conquest** — Occupy the marked sectors. Each uncontested sector you hold earns one point per second. A knockout earns five. First to 300 wins.
- **Team clash** — Race to 20 knockouts. When the six-minute clock runs out in either mode, the higher score wins. Equal scores are a draw.

| Action | Desktop |
| --- | --- |
| Drive, turn and brake | W / S, A / D and X |
| Look around | Click the battlefield to capture the mouse, drag or use the arrow keys |
| Fire and zoom | Left click or Space to fire, right click or Shift to zoom |
| Recenter the camera | C |
| Map, scoreboard and menu | M, hold Tab and Esc |

On touch screens, steer with the left stick and swipe on the right to look. Use the two right-hand buttons to fire and zoom. Landscape orientation leaves more room for the controls.

## Play with friends

Everyone opens the **same server address**. Choose **Multiplayer** and pick one of these options.

- **Create a room** lets you pick 1v1 through 5v5, set the rules and choose whether bots fill vacancies. Share the invite link or six-character code. Guests press **Join**, then the host presses **Start battle**.
- **Find public match** joins a 5v5 Conquest round. Bots give up their seats as people arrive.

To host on a trusted local network, run `npm run lan` after building. On macOS you can use **Host Iron Divide on LAN.command**. Open the printed LAN address on every device, including the host. Only the host needs the game files.

For internet play, follow the [hosting guide](docs/Hosting.md). One Node process serves the game and WebSocket connections. Set `GAME_BASE_PATH` at runtime to share a hostname with other games. Rooms live in memory. A dropped connection reserves the player's seat for 18 seconds while the page tries to reconnect.

## Development

For live changes, run `npm run dev` and open [127.0.0.1:5173](http://127.0.0.1:5173/). The development server runs Vite and the multiplayer service together.

| Command | What it checks or builds |
| --- | --- |
| `npm run check` | TypeScript in the client, server, shared simulation and tests |
| `npm test` | Movement, bot navigation, scoring, prediction, real WebSocket sessions and room limits |
| `npm run format:check` | Formatting with Prettier |
| `npm run build` | Production web assets in `dist/play` and Node code in `dist/server` and `dist/shared` |
| `npm run test:play` | Chromium desktop, touch, invite, matchmaking, reconnect and rematch flows |
| `npm run test:webkit` | The same browser flows on WebKit, with the multi-touch steering gesture covered in Chromium |
| `npm run test:round` | A complete real-time round in two browsers with eight bots |
| `npm run test:live -- http://127.0.0.1:4173/` | Two players in a private match against a running deployment |
| `npm run package` | A standalone game folder in `release/Iron Divide.zip`, including the Node WebSocket dependency |
| `npm run test:release` | Extract and start that archive, then play from two browser sessions |

Build before the browser tests. Install browsers with `npx playwright install chromium webkit` or use an installed Google Chrome for the Chromium tests. `CHROME_PATH` selects a custom executable. Set `CAPTURE=1` to save test frames or `WINTER=1` to run the full round in the Ardennes. Packaging and the archive test use the `zip` and `unzip` commands.

### How a match works

- [Client](src/client/) — Three.js renders the world, animated tracks, weather and effects. Instancing, two vehicle detail levels and adaptive resolution keep scenes manageable. Graphics settings include Low, High and Ultra.
- [Shared simulation](src/shared/) — Solo games run a fixed-step simulation in the browser. Network games run the same movement, collision, navigation and scoring code on the server.
- [Server](src/server/) — Clients send controls. The server runs each match at 30 ticks per second and sends 15 snapshots per second. The browser predicts local motion and reconciles it with acknowledged inputs.

## Art, audio and licenses

![Iron Divide title screen and main menu](docs/screenshots/menu.jpg)

The setting draws on the Second World War. The vehicles, maps and arcade rules are fictional. The game renders playable scenes in 3D. The title illustration and foliage atlas use generated imagery. [Art credits](docs/art.md) list the CC0 materials and skies from Poly Haven.

The models, smoke atlas and original theme *Last Light* are included. To regenerate them, install the optional [asset tools](tools/) with `npm ci --prefix tools`, then use `npm run armor --prefix tools`, `npm run plume --prefix tools` or `npm run music --prefix tools`. Regenerating the music requires FFmpeg.

See the [third-party notices](public/licenses/) for the bundled libraries and fonts. No open-source license has been selected for the original project code and artwork.
