# Host a game on your computer

To play on a laptop with a friend on a phone, connect both devices to the same Wi-Fi. Extract the project on the laptop and open the folder containing `host.bat` and `host.sh`.

| Computer | Start the room |
| --- | --- |
| Windows | Double-click `host.bat`. |
| macOS | Double-click `host.command` in Finder. |
| Linux | Run `host.sh` as a program, or open a terminal in the extracted folder and run `bash host.sh`. |

The first launch needs internet access to download the desktop build tools and game libraries. If a suitable Java development kit is already configured through `JAVA_HOME`, the launcher uses it. Otherwise it downloads one. Later launches reuse the cached tools. The desktop host builds independently of the Android SDK.

## Join the room

Open **Play on this computer** in your browser. Once the game loads, enter your name and press **Join**. Join first if you want to choose the match settings. The desktop room starts with two player slots.

Under **Join on Wi-Fi**, find the link beside the laptop’s Wi-Fi adapter and send it to your friend. For example, if the host prints `http://192.168.1.24/`, open that exact link on the phone. If the laptop asks whether Java may accept connections, allow access on the private network you are using.

Keep the host window open for the entire match. Press **Ctrl+C** in that window to stop the room.

## Choose a port

The launcher first tries port `80`, the standard port for a web link. If the computer reserves it or another program is using it, the launcher tries `8088`, then an available port. Share the exact link it prints, including any port number.

To request a specific port, run `host.bat 8090` on Windows or `bash host.sh 8090` on Linux or macOS. In the example above, the phone would then use `http://192.168.1.24:8090/`. If the computer cannot open the requested port, choose another number or launch again without a number.

[Set up a match](match-setup.md) · [Play your first round](first-match.md)
