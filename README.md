<a name="readme-top"></a>

[![Build](https://github.com/tnt-coders/rock-buddy-app/actions/workflows/build.yml/badge.svg)](https://github.com/tnt-coders/rock-buddy-app/actions/workflows/build.yml)

# RS Leaderboards

Compare your Rocksmith 2014 scores on official songs and custom charts at [RS Leaderboards](https://rsleaderboards.com/).

[Download for Windows](https://github.com/tnt-coders/rock-buddy-app/releases/latest) · [Browse all releases and betas](https://github.com/tnt-coders/rock-buddy-app/releases) · [Report a bug or request a feature](https://github.com/tnt-coders/rock-buddy-app/issues)

## Getting started

1. Download and run the Windows installer (`.exe`) under **Assets** on the release page.
2. Sign in with your existing account or choose **Sign Up**. For a new account, follow the prompts to verify your email.
3. Check **Config** if you need to choose a Steam profile or Rocksmith profile. The 1.12 beta can find your local save automatically.
4. Open **Sniffer** before starting a song in Rocksmith. It shows the leaderboard for the selected arrangement.

## Score verification

**RSMods is optional.** The desktop app uses the included RockSniffer reader to track each Learn a Song run. Play the whole arrangement at full speed and full difficulty. Speed changes and repeated pauses can prevent verification. You can miss notes and still get a verified score.

To submit scores, leave **Lurk Mode** off. Choosing **Use External RockSniffer** turns it on. Importing a score from your save file does not verify it.

## Streaming with OBS Studio

Under **Config → Addons**, enable add-ons and select **Open Addons Folder**. In OBS Studio, add a **Browser** source, check **Local file**, and select `capture/capture.html`. The browser source keeps updating when you minimize the desktop app.

For a two-PC setup, set the add-ons host to your gaming PC’s local network IP address. Copy the entire add-ons folder to the streaming PC. In its `config.js`, set `addonsHost` and `addonsPort` to match the gaming PC’s settings, then point OBS at the copied `capture/capture.html`.

## Contact

TNTMusicStudios - tntmusicstudios2018@gmail.com

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## Desktop development

See [desktop release preparation](docs/desktop-release.md) for the next public
version, manual installer builds, imported-data testing, automatic updates, and
PayPal sandbox support. Read [AGENTS.md](AGENTS.md) for local setup.
