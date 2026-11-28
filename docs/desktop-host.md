# Host a game on your computer

Mira wants to play on her laptop while Robin plays on a phone. Both devices join the same Wi-Fi. Mira extracts the source ZIP on her laptop and opens the folder containing `host.bat` and `host.sh`.

| Computer | Start the room |
| --- | --- |
| Windows | Double-click `host.bat`. |
| macOS | Double-click `host.command` in Finder. |
| Linux | Run `host.sh` as a program, or open a terminal in the extracted folder and run `bash host.sh`. |

The first launch needs internet access to download the desktop build tools and game libraries. If a suitable Java development kit is already configured through `JAVA_HOME`, the launcher uses it. Otherwise it downloads one. Later launches reuse the cached tools. The desktop host builds independently of the Android SDK.

## Join the room

Mira opens the **Play on this computer** link in her browser. She enters her name and presses **Join**. As the first person in the room, she can change the match settings. The room starts with two player slots.

Under **Join on Wi-Fi**, Mira sees one link per network address. The host displays each adapter name beside its link when available and puts recognized Wi-Fi connections first. Mira sends Robin the link for the laptop’s Wi-Fi connection. For example, if the laptop’s Wi-Fi address is `192.168.1.24`, Robin opens `http://192.168.1.24/` on the phone. If the computer asks whether Java may accept connections, Mira allows access on her private network.

Keep the host window open for the entire match. Press **Ctrl+C** in that window to stop the room.

## Choose a port

The launcher first tries port `80`, the standard port for a web link. If the computer reserves it or another program is using it, the launcher tries `8088`, then an available port. Share the exact link it prints, including any port number.

To request a specific port, run `host.bat 8090` on Windows or `bash host.sh 8090` on Linux or macOS. Robin’s link would then be `http://192.168.1.24:8090/`. If the computer cannot open the requested port, choose another number or launch again without a number.
