# Show RS Leaderboards in OBS Studio

1. In RS Leaderboards, open **Config** and turn on **Enabled** under **Addons**.
2. Choose **Open Addons Folder** and locate the folder containing this README.
3. In OBS Studio, add a **Browser** source, check **Local file** and select `capture/capture.html`.

If OBS and RS Leaderboards run on the same PC with the default settings, leave `config.js` unchanged.

## Using a second PC

Set the add-ons host in RS Leaderboards to your gaming PC's local network IP address. Copy this entire folder to the streaming PC. In the copy of `config.js`, set `addonsHost` and `addonsPort` to match the host and port in **Config**. Select the copied `capture/capture.html` in OBS.
