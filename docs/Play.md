# Iron Divide

**Western Front · 1944**

A three-dimensional team tank game set in two fictional villages in Normandy and the Ardennes. The scenery draws on the Second World War. The three vehicles and the rules are original arcade designs.

## Start playing

Open [Iron Divide on Renner Web Play](https://play.renner.dev/iron-divide) in a recent browser with WebGL 2 and hardware acceleration. If someone has sent you a room invitation, open it and choose **Join**. You only need a browser to play on an existing server.

### Starting a packaged copy

The host computer needs Node.js 22.13 or newer. All models, textures, fonts and audio are included. The packaged game does not need an npm install.

**On macOS**, extract the whole folder and double-click **Play Iron Divide.command**. The game opens in your default browser. Keep the Terminal window open. Press Control+C there to stop the game server.

**On Windows or Linux**, open a terminal in the extracted folder, run `node dist/server/index.js` and open [http://127.0.0.1:4173/](http://127.0.0.1:4173/).

Choose **Quick Battle** to play with bots. The small button beside the battlefield name changes the map, mode, team size and difficulty. Visit the **Garage** to rotate the vehicle, compare its stats, choose a paint finish and select it. Click the callsign at the top of the menu to change your name.

## Play with friends

If you're on a hosted game, skip to step 3. For a local network game, start with step 1.

1. On one computer on your trusted network, open **Host Iron Divide on LAN.command** on macOS, or run `node dist/server/index.js --lan` on any supported host. This starts a server on all interfaces, normally on port 4174.
2. Open the **same LAN address** printed in the host's terminal on every device, including the host's browser. A friend only needs a browser. A link beginning with `127.0.0.1` or `localhost` points back to the device opening it.
3. For a private game, choose **Multiplayer → Create a room**, then copy the invite link or share the six-character room code. Guests open that link and press **Join**, or type the code under **Multiplayer**.
4. The host chooses the battlefield, game mode, team size, bot difficulty and whether bots fill empty seats. **Switch teams** moves a player to the other side when space is available. With bot filling off, both teams need a player to begin. Press **Start battle**.
5. For a drop-in game, choose **Find public match**. This joins a 5v5 Conquest game on the same server. Bots give up their seats as players arrive.

Use the same game server as your friends. Anyone who knows the room code can join while a seat is available. Use a callsign that you’re happy to share with other players. A brief connection loss gives you 18 seconds to recover your seat, provided you keep the game page open. Leaving a private room passes hosting to a remaining player. Closing the server ends its matches.

## Play a round

- **Conquest** awards one point per second for each uncontested sector you own and five for a knockout. Enter a marked circle and stay until it changes to your team's color. A sector stops changing hands while contested. The target is 300 points.
- **Team clash** is a race to 20 knockouts.
- Both modes last up to six minutes. The leading team wins at time. Equal scores are a draw. Blue marks your team and red marks the other team. You return seven seconds after a knockout.
- The small moving ring follows the vehicle's turret. The center crosshair shows where you are looking. The reload indicator counts down after each shot.

| Desktop control | Action |
| --- | --- |
| W / S | Forward / reverse |
| A / D | Turn |
| X | Brake |
| Mouse | Click the battlefield to capture the pointer, then move to look. Drag if capture is unavailable. |
| Arrow keys | Look horizontally or vertically |
| Left click or Space | Fire. Hold to repeat. |
| Right mouse button or Shift | Hold to zoom |
| C | Center the camera |
| M | Toggle the larger map |
| Tab | Hold for team standings |
| Esc | Open the menu. A solo match pauses. Network matches continue. |

On a touch screen, play in landscape for more space. Use the left stick, swipe on the right to aim, tap the crosshair to fire and tap the scope to toggle zoom. The map, pause and scoreboard also have touch controls.

## Troubleshooting

- **Game files fail to load.** Extract the complete archive and use a launcher or the Node command. Directly opening an HTML file bypasses the server.
- **Graphics load slowly.** Change Graphics to Low in the main menu. High and Low scale resolution down when frame times rise. Ultra favors detail and holds resolution fixed.
- **A friend cannot join.** Check that everyone opened the same network address. Guest Wi-Fi and some access points isolate devices. When the host has multiple network adapters, use the address on the network shared with the other players.
- **The server port is busy.** The Mac launcher reuses an existing local game or selects a free port. For direct Node launches, set the `PORT` environment variable to an available port.
- **Audio starts after a click.** Browsers need a user interaction before enabling audio. You can mute the game from the title screen and turn off menu music independently in Settings.

See the [art credits](art.md) and the [third-party notices](../public/licenses/).
