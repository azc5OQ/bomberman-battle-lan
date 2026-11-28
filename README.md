# Bomberman LAN

A local multiplayer Bomberman game with the pixel graphics of **Dyna Blaster for DOS**. One Android phone or computer hosts the match. Up to 64 players join from their own phones or computers on the same Wi-Fi or phone hotspot.

## Setup

### Host and join

| Host device | Start the room |
| --- | --- |
| Android | [Build the APK](lan/README.md#build-the-apk), install `bomberman-server.apk`, then open **Bomberman LAN** and tap **Copy join link**. |
| Windows | Double-click `host.bat`. |
| macOS | Double-click `host.command`. |
| Linux | Run `bash host.sh` in the project folder. |

On a computer, share the **Join on Wi-Fi** link and keep the host window open. Everyone opens the link in a browser, waits for the game to load, enters a name, and taps **Join**. Friends follow setup automatically or spectate if the round is underway.

![Android host app showing the HTTP link players open over Wi-Fi.](docs/images/host.png)

### Match settings

The first player to join selects **Open setup** to configure the match.

| Screen | Options |
| --- | --- |
| Players | Player slots, free-for-all or teams, number of teams, and suit colors |
| Arena | Nine arenas, map width and height, block layout, and block density |
| Match rules | Number of rounds, bomber speed, bomb fuse, starting bomb count, flame range, music, and an optional timer that closes the arena from the edges |
| Monsters | Which monsters appear, how many of each, and movement pace |
| Power-ups | Which items appear, how often each drops, pickup size, and shield and cloak duration |

[Set up a four-player team match](docs/match-setup.md)

[Host on Android](docs/android-host.md) · [Host on a computer](docs/desktop-host.md) · [Play your first round](docs/first-match.md)

[Build instructions and settings](lan/README.md)

### Setup screens

![Browser join screen.](docs/images/join.png)

![Team color selection.](docs/images/teams.png)

![Arena selection.](docs/images/arena.png)

![Monsters setup screen with a count for each monster and the movement settings open.](docs/images/monster-settings.png)

![Power-ups setup screen showing enabled items and the Drop settings menu.](docs/images/power-up-settings.png)

## Controls

Play free-for-all or in teams. Blast through bricks, collect power-ups, and be the last bomber or team standing. Each round is worth one trophy.

| Controls | Move | Plant a bomb | Detonate |
| --- | --- | --- | --- |
| Touch | Left joystick | Right bomb button | Tap **Detonate** |
| Keyboard | Arrow keys or WASD | Space | X or Enter |

Manual detonation requires the **Detonator** power-up.

## Music and sound

Multiplayer uses the DOS single-player stage theme by default. Choose a DOS or Amiga track under **Match rules → Music**. The soundtrack plays locally in each browser.

Explosions and pickups use the DOS Sound Blaster effects. Distant blasts are quieter. Only the player who collects an item hears its chime.

## Network protocol

The host serves the game over HTTP. Each browser opens a WebSocket connection to `/room` on the same port. Movement, bomb placement, and detonation use compact binary messages when supported. The host runs the match at 30 ticks per second and sends game-state updates up to 15 times per second.

## Gameplay

**8 players · Classic**

![Eight-player free-for-all on Classic.](docs/images/match-8.png)

**16 players · Water**

![Sixteen-player Water arena with power-ups in the center.](docs/images/match-16.png)

**24 players · Factory · Four teams of six**

![Four teams on the Factory map.](docs/images/match-24.png)

### Team mode

Teammates share a suit color and trophies. Friendly fire is always on. Your bomb can eliminate you, your teammates, and your opponents. Names appear above visible bombers. A small gold arrow marks yours.

![Two pink bombers against two cyan bombers.](docs/images/team-round.png)

### Touch controls

![Touch controls during a match.](docs/images/first-round.png)

### Game over

[![Game over and final score.](docs/images/match-loss.png)](docs/images/match-loss.png)

[![Trophy ceremony.](docs/images/match-podium.png)](docs/images/match-podium.png)

### 64-player team match

![Animated team battle with the arena closing in.](docs/images/team-battle.webp)
