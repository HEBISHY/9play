# 9PLAY identity and product definition

9PLAY is the official, user-visible product name across this repository:
desktop app, web/PWA, TV apps, Android TV shell, remote control, installer,
store metadata, documentation and release notes.

9PLAY is a **player for the user's own sources** (M3U/M3U8 playlists, Xtream
Codes accounts, Stalker / Ministra portals). It does not provide or sell
subscriptions, channels, playlists or other media.

9PLAY is based on the open-source IPTVnator project by 4gray, distributed
under the MIT License. The original copyright notice stays in
[LICENSE.md](../../LICENSE.md) and is shipped inside the installer; the
original project's trademark notice stays in
[TRADEMARK.md](../../TRADEMARK.md). 9PLAY uses its own name and logo and does
not claim the original work as its own.

## Platform status (honest scope)

| Platform | Status |
| --- | --- |
| Windows desktop | Official 9PLAY release (GitHub Releases + in-app update) |
| Web / PWA | In source tree, experimental; no official hosted 9PLAY site yet |
| Docker self-hosting | In source tree, experimental; build locally, no official Docker Hub image |
| Android TV / Fire TV (`tv-shell/`) | In source tree, experimental; not published to stores |
| LG webOS (`apps/tv`) | In source tree, experimental; unsigned developer-mode package |
| Samsung Tizen (`apps/tv`) | In source tree, experimental; user signs with their TV certificate |
| macOS / Linux desktop | Packaging config exists; not official 9PLAY releases yet |
| Marketing website (`apps/website`) | Upstream IPTVnator site, **not** a 9PLAY site; deployment from this repository is disabled |

Do not advertise a platform, store listing or download channel as 9PLAY
until a build from this repository is actually published there.

## Identifiers deliberately kept (not user-visible branding)

Changing these would break updates, installed apps, saved data or pairing,
so they stay until a migration is designed and tested:

- Electron `appId` / Bundle ID `com.hebishy.tv`
- Electron app name `iptvnator` (userData directory) and `~/.iptvnator` data
- Android `applicationId` `org.tvshell.iptvnator` and the
  `iptvnator://pair` / `org.tvshell.iptvnator://oauth/callback` schemes
- webOS app id `com.iptvnator.tv.prototype` (and `.nightly`) and its service
- Tizen application id/package `IPTVnatorT.TV` / `IPTVnatorT`
- Internal package scope `@iptvnator/*`, root package name, Nx project names
- Environment variables `IPTVNATOR_*`, storage keys, IndexedDB name
- `iptvnator-artwork:` protocol, `X-IPTVnator-*` headers, User-Agent format
- M3U/M3U8 file associations

## Proposed release

- Target: **9PLAY 1.0.0** after this identity round is reviewed and approved.
- Until approval, releases keep the current `0.26.<run>` auto-update scheme;
  the 1.0.0 stamp must be wired into the Windows workflow in the same change
  that publishes it, so installed apps keep updating.
