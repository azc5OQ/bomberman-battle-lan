# Host a match on Android

Only the host phone needs the APK. Everyone else plays in a browser, including friends on iPhones and laptops.

## Open the room

1. Connect the host phone to Wi-Fi, or turn on its hotspot and have the other players connect to it.
2. Open `bomberman-server.apk` on the host phone and tap **Install**. If Android asks for permission, allow the app you used to open the file to install it.
3. Open **Bomberman LAN**. The room starts automatically. When **Join over Wi-Fi** shows an address, tap **Copy join link** and share it with the players.
4. To play and choose the settings yourself, tap **Play on this phone** and join before anyone else. The first browser to join gets the match controls.

![Android host with the Wi-Fi link and the button to play on the same phone.](images/host.png)

## Which address should friends use?

Share the whole address shown in the app. For example, if it displays `http://192.168.1.24:8080/`, friends need the `:8080` too. The address opened by **Play on this phone** leads back to the host phone only.

If the link opens on the host but a friend cannot reach it, check that both devices are on the same Wi-Fi or hotspot. A guest Wi-Fi network can prevent devices from reaching each other. After switching networks, copy the address from the app again.

## While people are playing

You can switch from the host app to your browser. The room runs in the background. **Server settings → Soundtrack** changes the music for the room, including during a round. Each player can mute their own browser.

**Server port** is for choosing a different address before the match. Changing ports starts a new room. Share the new link after applying the change. When everyone is finished, tap **Stop hosting**.

[Join and play your first round](first-match.md) · [Host on a computer](desktop-host.md) · [Build the APK from source](../lan/README.md#build-the-apk)
