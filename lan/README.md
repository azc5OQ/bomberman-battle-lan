# Bomberman LAN

See the [main README](../README.md) for a quick start, controls, and screenshots.

Install `bomberman-server.apk` on the Android phone that will host the match. Open **Bomberman LAN** and tap **Copy join link**. Friends on the same Wi-Fi or phone hotspot can open the full link in their browsers. Share the link exactly as shown. It includes `http://` and shows the port number whenever the room uses a port other than 80. **Play on this phone** opens the same join screen. While a browser is connected, the host keeps the phone's CPU awake so you can turn off its screen. The last browser disconnecting or **Stop hosting** releases the wake lock.

To host on a computer, start `host.bat` on Windows or `./host.sh` on Linux or macOS from the project root. macOS also has a double-clickable `host.command`. Share the complete **Join on Wi-Fi** link with friends. The launcher prints a **Play on this computer** link for the host and a local **Host controls** link. Keep the launcher window open during the match.

Both hosts try port 80 first so friends can type a shorter address. If it is unavailable, Android tries 8080 and the computer tries 8088. If that port is unavailable too, the host picks a free one. On Android, tap **Server port**, enter a number from 1 to 65535, or leave it empty for automatic selection. Changing the port starts a new room. For a specific port on a computer, pass the number to the launcher, for example `host.bat 8090` on Windows or `./host.sh 8090` on Linux or macOS. When you choose a specific port, the host uses that port or reports that it is unavailable. After changing ports, send friends the new join link.

The first named player to tap **Join** becomes the room admin. **Game select** shows the players, arena, rules, monsters and power-ups before the board opens. As the host, choose a row to edit those settings or choose **Open setup** to follow the setup screens in order. Guests enter the host’s current setup screen as soon as they join. If you want to inspect the other settings, open **Game select**, then tap **View shared setup** to follow the host again. During a live round, a newcomer starts spectating immediately and a reconnecting player resumes their seat.

Choose the player slots on **Players**. In **Free-for-all**, each player picks an available suit from the 64 designs. In **Teams**, the admin chooses the number of teams and a suit for each. The room balances the players across the teams and shows each person's team beneath their name. **Continue** takes everyone following setup through **Arena**, **Match rules**, **Monsters**, and **Power-ups**. On the last screen, tap the pictured items to enable them and select **Start match**.

For example, with eight friends and four teams, each pair wears one color. If your teammate survives everyone on the other three teams, your side earns one trophy. The scoreboard shows one helmet per team. After the final round, the team with the most trophies wins. Teams tied for the highest positive score share the win.

For a timed multiplayer round, turn on **Match rules → Closing arena** and enter the number of seconds. At time up, warning marks show the next ring of blocks. The blocks fill the arena from the outside in, crushing anyone caught underneath. A draw gives no trophy. Leave **Closing arena** off to play with the usual open-ended clock.

The admin chooses the number of rounds under **Rules** and starts the match from the browser. The default is three. The round number appears for two seconds and fades before play begins. During the countdown, your screen shows a flashing ring marked **YOU** around your bomber. Once the countdown ends, follow your suit’s colors and helmet. The stopwatch on the left counts elapsed round time. Each helmet shows its trophy total and dims when that bomber is out. **Menu** includes the sound controls. A late arrival can watch the round.

Suppose Mira wins the first round. After the death animations finish, her name and suit appear above the arena, and the standings show one trophy beside her name. Everyone has six seconds to read the scores. The arena then fades into the next round automatically. A draw in the second round leaves the trophies unchanged and still counts toward the three rounds.

After the final round's standings, the match champion holds up the trophy and the other bombers gather behind them in their own colors. Players tied for the most trophies share the spotlight. If nobody earned a trophy, everyone appears together for the draw. After eight seconds, everyone returns to setup, where the standings remain until the next match.

After a disconnect, the server reserves the player's seat and admin role for 90 seconds. When the admin's reservation expires, the server appoints a connected player.

On a phone, drag the left joystick to move and tap the bomb button on the right. A drag can start just outside the joystick ring. On a keyboard, use WASD or the arrow keys and Space. When **Detonate** appears, you can plant a bomb, take cover, and tap the remote control or press **X** or **Enter**. Each browser remembers its player on that address. Reloading or reopening the page within 90 seconds restores the seat, color, and current round state. Two separate browsers can play on one computer. Opening a second tab in the same browser transfers control of that player.

![Touch controls in a live match, with the joystick at lower left, bomb button at lower right, and a planted bomb at the top left.](../docs/images/first-round.png)

When you collect a power-up, the chime plays on your device. The chime and explosion come from the 1992 PC game’s Sound Blaster samples. Everyone hears explosions. A blast beside your bomber plays at full volume. Six tiles away it plays at half volume, and across a large arena it falls to 18%. Spectators hear the whole arena at full volume. [Play the PC original](https://www.oldgame.cz/en/dyna-blaster)

The soundtrack ships inside the APK. When you open the room link, a progress bar tracks the game resources, including music and sound effects. The name field and **Join** appear when loading finishes. Tapping **Join** enables audio. Opening a setup screen plays a two-note cue. Changing an option plays a shorter click. **Sound** in the match menu controls audio on your own device.

When the round number appears, you hear the PC stage-start jingle. Your device schedules the music for the end of the two-second countdown and plays it locally, even if Wi-Fi drops for a moment. Joining a round in progress starts the song partway through. Everyone watching a multiplayer round hears the original Sound Blaster effect when a bomber is eliminated. A win plays the PC victory music and its three short accents. A draw has its own jingle. A solo round has separate sounds for clearing the arena and losing your last bomber.

On the Android host, open **Server settings → Soundtrack** to change the music everyone hears. You can do this during a round. The phone remembers your selection for the next time you host. During setup the browser admin can change the same room setting under **Match rules → Music** and tap **Listen** to preview it locally.

**Automatic** plays **PC · Stage 1**, the DOS single-player theme, in rooms with two or more slots. A one-slot room uses the Amiga theme for its chosen world or the PC battle tune for Night. Both PC stage themes, the three Amiga stage themes and the two battle themes are available in the picker.

The original DOS game stores its FM music in `MUSIC.DAT`. The PC tracks and jingles use the Video Game Music Preservation Foundation's recordings made with Much Music v1.11. The Amiga music comes from the Dyna Blaster demo on disk 31 of *Amiga Action*, issue 33, June 1992. [DOS soundtrack and recording notes](https://www.vgmpf.com/Wiki/index.php?title=Dyna_Blaster_(DOS)) · [Amiga magazine and disk listing](https://amr.abime.net/issue_106)

## Build the APK

Start the script in the project root for your computer. The first build downloads missing tools and may ask you to accept Google's SDK license. Later builds reuse the toolchain. The finished debug-signed file is **bomberman-server.apk** beside the scripts. The APK runs on Android 8.0 or newer.

| Build computer | Launcher |
| --- | --- |
| Windows x64 | Double-click `build-android-apk-on-windows.bat`. |
| Linux x86-64 | Run `./build-android-apk-on-linux.sh`. |
| Intel or Apple Silicon Mac | Double-click `build-android-apk-on-mac.command` or run `./build-android-apk-on-mac.sh`. |

The short launchers `build.bat` (Windows) and `build.sh` (Linux or macOS) also build the Android APK.

The launchers reuse a compatible JDK and Android SDK when configured. Otherwise they fetch a checksum-verified Temurin JDK and Android command-line tools, then install Android platform 36, build tools 35.0.0, and platform tools. The included Gradle wrapper downloads Gradle 8.13. Set `BOMBERMAN_TOOLS` to put the downloaded tools on a different drive.

## Configure a match

A new Android room starts with a square 19 × 19 arena. To play in a long corridor, open **Arena** to set width to 35 and keep height at 19. Guests see both changes as you make them. Both dimensions accept any integer from 9 through 51. Select a player limit from 1 through 64. An active round keeps its settings until the host returns to the lobby.

On **Arena**, tap a numbered stop on the campaign map. Your bomber moves to that landmark, and everyone sees a preview of the selected floor, pillars and crates. The arrows cycle through all nine locations. The first eight use the campaign terrain sets. Stop nine, on the distant ridge, selects the flat green battle arena. Two locations also offer alternate palettes.

![Arena selection with the nine numbered map stops, a preview of Classic, and separate shape and layout choices.](../docs/images/arena.png)

Pick the layout independently. **Even grid** places regularly spaced pillars. With **Center cache**, everyone starts on the perimeter. The middle is packed with enabled pickups, with a clear lane around them. The surrounding rings contain ordinary empty crates. Only the outer boundary is solid. **Random blocks** lets you set the percentage of solid walls separately from breakable cover. **Crossroads** opens wide lanes through four crate fields. **Racetrack** has an outer loop and four gates into the infield. **Switchbacks** connects long lanes with turns and a central shortcut. Each spawn has a turning lane and players can reach one another by clearing crates.

On **Power-ups**, the pictures with checkmarks can appear. To make one more common, open **Drop settings** and increase its weight. For example, if just two icons are enabled with weights of 6 and 3, the first is twice as likely to appear. A zero weight turns that icon off.

When you pick up the blue hood, your suit dims on your screen. You can still see your feet as you steer. Other players and spectators see the floor, and monsters lose your trail. The Cloak lasts five seconds by default. Picking up another one restarts the timer beside your clock. Flames and monster contact can still hurt you while you're hidden.

Pick up two **Hearts** and the counter beside your clock shows two. The next hit that would eliminate you spends one Heart. Your bomber flickers rapidly for two seconds while you get clear. Even if you touch a monster while standing in a blast, that hit costs just one Heart. Once the flicker ends, the next hit can spend the second Heart.

With a **Power Bomb**, the first bomb you plant carries an orange P. Its flames can travel to the far wall of the arena. If you plant a second bomb while the P is still on the board, that bomb uses your ordinary range. Once the P explodes, the next bomb you plant gets the P again.

For a round where **every** bomb can reach across the arena, enable **Full Fire** in setup. Picking it up raises that player's flame range to at least 1,000 for the round. Walls and crates still stop the blast. Full Fire starts switched off.

Pick up a **Skull** and one of three things happens for ten seconds. You move at half speed, newly planted bombs have a one-tile flame, or you temporarily lose the ability to plant bombs. Touch another bomber and they catch the same effect for the time left on your clock. Your upgrades are still there when the skull disappears. The ailments and contact rule follow the original battle item. [Bomberman ’93 manual, p. 12](https://dds.konami.com/games/manual/pcemini/en_Bomber93.pdf)

Place three bombs in a row and set off the first one. Each flame lights the next bomb about 0.13 seconds later. A shorter remaining fuse still goes off on time.

If you wait around a corner until the blast passes, you can step into the fading flame safely. A second bomb can still hit you if its blast reaches that tile while you are standing there.

Your flame icon beside the stopwatch shows how far a blast can travel in each direction. The flame touches the face of the first wall or crate it hits. A breakable block stops the blast that destroys it. An exposed pickup burns away when a flame reaches it. A pickup inside a crate survives the blast that opens the crate. Bomb capacity and flame range have no gameplay cap. The default top speed is 10 tiles per second.

After picking up bomb kick, walk into a bomb to send it rolling. A wall, crate, another bomb or a living player can stop it. Its fuse keeps counting. If you later pick up bomb pass, you walk through bombs. Pick up kick again and walking into a bomb sends it rolling again.

When the cyan force field surrounds your bomber, you can cross flames and eliminate an unprotected bomber on contact. Touch another active force field and both fields break in a burst of sparks. Both bombers survive the contact. A flameproof vest protects its wearer from flames and force-field contact for its full duration. Touching a shield while vested leaves your Hearts intact.

The vest flashes your suit white. If you collect both items, the white flash appears inside the cyan field. Their icons beside the clock show how many seconds remain. Under **Power-ups → Drop settings**, **Protection seconds** sets their duration. The default is eight seconds. The field animation uses the three poses from the Amiga fight. [Stage 8-8 recording at 1:58:22](https://www.youtube.com/watch?v=plQv_V4d3xY&t=7102s)

With two seconds left on the vest, amber brackets appear at your bomber’s feet. The force field gives its own warning by pulsing around the bomber. The matching timer changes color. If you collected both, each warns you when its own time runs low.

Under **Match rules**, **Bomber speed** starts at 3.75 tiles per second. With the default two-second fuse, you can drop a bomb, run two tiles and turn into cover in about 0.8 seconds. **More rules** lets you adjust the top speed, initial bomb count and flame length. On **Monsters**, **Movement settings** changes monster and kicked-bomb travel independently of the bomber.

Hold the new direction just before a corner. Your bomber faces the opening, slides along the wall and rounds it into the center of the lane. In open space you can run between lanes. Inside a narrow passage, pressing into either wall turns your bomber in place.

If a Wi-Fi update arrives late while you run, your browser keeps following your controls using the last known walls and bombs. When the host reports a different position, your bomber moves smoothly back into place. The host decides where bombs land and who a blast hits.

Use the counters beside the 19 monster portraits to choose how many of each appear. A count of zero leaves that sprite out. The last surviving player wins a multiplayer round. In solo play, clearing the monsters wins. A solo round with zero monsters is a practice arena.

In a one-player battle, the clock starts at four minutes. If monsters are still alive when it reaches zero, four flying coins enter the arena. They can cross breakable crates and must go around solid pillars. The white creature with the blue hood is the only monster that can pass through an interior pillar. Bombs and the outer rim block every monster. You can change the time under **Match rules** and the coin count under **Monsters**. Setting the timer to zero lets you place coins in the arena from the start.

## Work on the port

The Android host uses native Java views. The browser uses Canvas 2D, Web Audio, and ordinary JavaScript. NanoHTTPD serves the bundled page and WebSocket on the same port. Rhino executes the JavaScript match rules on the host. The host advances the game at 30 ticks per second and publishes up to 15 snapshots per second.

When you turn or plant a bomb, your browser draws the action using the shared movement and placement rules. The host confirms the position and whether the bomb fits. Releasing the control stops movement immediately, and the feet finish the stride in place. Other players, monsters, and kicked bombs move between updates on the browser's display clock. A slow connection receives the latest available positions and the map they belong to.

Suppose your 41st input is a turn to the right. Once host and browser agree to use binary inputs, the move payload is two bytes, `02 29` in hexadecimal. The first byte means right. The second is 41. Releasing the key sends `00 2A`. Larger input numbers use more bytes as needed. Planting a bomb includes the round identifier, and remote detonation takes one byte.

A browser with a native deflate decoder also asks for compressed snapshots. The host tries compression on snapshots of 512 bytes or more and sends the smaller result. Each compressed snapshot is an independent zlib stream containing the same JSON used by the text protocol. The browser processes messages in arrival order, so a round transition follows the state that preceded it even when decompression takes time. Older browsers and hosts can still exchange ordinary JSON.

- `assets/arena.js` contains maps, movement, monsters, items, kicks, and explosions.
- `assets/room.js` owns seats, names, reconnection, configuration, and snapshots.
- `assets/web/` contains the join screen, lobby, touch controls, renderer, and artwork.
- `host/` contains the shared HTTP and WebSocket server.
- `app/` contains the Android host screen and foreground service.

For desktop development, run `gradlew.bat :desktop:installDist` from the `lan` directory on Windows, or `bash gradlew :desktop:installDist` on Linux or macOS. From the same directory, launch `desktop/build/install/desktop/bin/desktop.bat 8085 assets 2` on Windows, or `bash desktop/build/install/desktop/bin/desktop 8085 assets 2` on Unix. This starts a two-seat room and prints its URLs. Open `http://127.0.0.1:8085/` on the host computer and the displayed LAN address on another device. Joining first grants admin controls. Refresh a browser to pick up client edits. The desktop server reloads edited JavaScript match rules while keeping the room alive.

Run the rules checks from `lan` with `node --test tests/game.test.cjs`. Node is only needed for these development checks.

From the same directory, run `java tests/WalkAtlasTest.java` with the build JDK to check the walking artwork. Run `java tests/DeathAtlasTest.java` to check the death frames.

To stress the host, first build the desktop distribution above. From `lan`, run the following command with the same JDK. It moves bombers around a 51 × 51 arena, plants staggered bombs and measures both simulation and outgoing snapshots. The first argument sets the monster count. The optional second argument chooses 32 or 64 bombers. For example, use `608 64` to exercise all 19 species at their maximum count in a full room.

```text
java -Xmx256m -cp "desktop/build/install/desktop/lib/*" org.mozilla.javascript.tools.shell.Main -version 200 -opt 1 -f assets/arena.js -f assets/room.js tests/stress.js 96
```

The test warms up for one arena, then measures 540 ticks over three seeded arenas. Compare the 95th and 99th percentile tick times with the 33.3 ms available at 30 ticks per second. The output also gives the number of ticks over that budget and the peak number of moving players, bombs, chained bombs and burning tiles.
