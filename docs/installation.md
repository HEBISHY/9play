# Installation

[Back to README](../README.md)

## Windows (official 9PLAY release)

Download the latest 9PLAY installer from
[GitHub Releases](https://github.com/HEBISHY/9play/releases/latest), run it,
add your own source, and watch. The installed app checks the same releases
for updates.

9PLAY is a player: it does not provide or sell subscriptions, channels,
playlists or other media. You bring your own M3U playlist, Xtream Codes
account or Stalker portal.

## Other platforms (experimental, build from source)

The source tree also contains web/PWA, Docker, Android TV / Fire TV, LG webOS
and Samsung Tizen builds inherited from the upstream IPTVnator project. They
are **not** official 9PLAY releases yet and are not published to app stores,
Homebrew, Snap, AUR or Docker Hub under the 9PLAY name. Packages named
`iptvnator` in those stores belong to the upstream project, not to 9PLAY.

## Linux Embedded MPV Support

Embedded MPV on Linux is experimental and currently supports x64 desktop
sessions where 9PLAY runs under X11 or Xwayland. Native Wayland embedding
is not supported yet. Linux package launchers request X11 with
`--ozone-platform=x11`, so Wayland desktops still need Xwayland available.

The Linux backend starts a system `mpv` executable with `--wid`, so `mpv` must
be installed and available on `PATH`.
