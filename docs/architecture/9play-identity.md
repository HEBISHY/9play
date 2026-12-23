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
| Marketing website (`apps/website`) | Upstream IPTVnator site, **not** a 9PLAY site; its deploy workflow is NOT guarded to upstream (only the Homebrew step is), so merging `apps/website/**` changes to master would publish it from this repository — guard or disable that workflow in the GitHub web UI before any such merge |

Do not advertise a platform, store listing or download channel as 9PLAY
until a build from this repository is actually published there.

## Brand assets (checked in, all platforms)

The 27 binary brand assets are checked into the tree at their real paths,
so every platform build (Windows, Linux, macOS, web/PWA, TV) uses them
with no restore step:

- `apps/web/src/assets/icons/9play-logo*.png` and
  `9play-symbol-*.png` — the approved 9PLAY logo (merged 9p mark, by
  Alaa Hebishy) in dark/light theme variants.
- `apps/web/src/assets/icons/icon*.png`, `favicon.*`,
  `android-chrome-*.png`, `apple-touch-icon.png` — app icons derived
  from the same approved logo, replacing the upstream icon files at the
  same paths.
- `apps/web/src/assets/splash/9play-splash-{dark,light}.mp4` — 9PLAY
  splash videos.
- `apps/tv/public/icon.png` and `large-icon.png` — TV icons derived
  from the same approved logo.

Provenance: these files were previously carried as a base64-split
archive (`tools/packaging/9play-binary-assets.tar.gz.b64.part-*`) that
only the Windows workflow restored, because the tooling available at
the time could not push binary files. They are public brand artwork —
no secrets or sensitive data — and were verified byte-for-byte against
that archive before it was removed. Replacing the upstream icon files
does not change upstream rights: `LICENSE.md` (© 4gray, MIT) and
`TRADEMARK.md` are unchanged and still shipped.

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

## Official website plan

There is no 9PLAY website yet; the repository page is the official page.
A future site must be independent of `apps/website` (no copied upstream
text, screenshots, blog or store claims): a new folder (e.g.
`apps/9play-website`) or a separate repository, published to GitHub Pages
by a new workflow guarded with `if: github.repository == 'HEBISHY/9play'`,
with honest pages only — product definition (player for the user's own
sources), Windows download from GitHub Releases, screenshots, FAQ, support
links, and a license/attribution page ("Based on IPTVnator by 4gray,
MIT") with the same attribution in every footer. No macOS/Linux/Android/
TV/store download claims until such builds are actually published.

## Auto-update continuity (verified 2026-12-23)

Installed Windows copies (e.g. 0.26.37) update from GitHub Releases of
`HEBISHY/9play`, channel `latest`, prereleases and downgrades refused.
This round changes none of that: `publish` stays `github/HEBISHY/9play`
channel `latest`, `appId` stays `com.hebishy.tv`, and the Windows
artifact name stays `9PLAY-<version>-windows-x64-setup.exe`. The Windows
workflow on master stamps `0.26.<run_number>`, verifies `latest.yml`
matches the version and installer name, and publishes a non-prerelease
Release marked latest with installer, `latest.yml` and blockmap — so the
next master build is offered in-app to current users. Note that any push
to master triggers that workflow and publishes a release; merging is
therefore also a release decision. For 1.0.0, raise the base version in
the same change that publishes it (see below); never publish 1.0.0 while
the stamp still produces `0.26.x`, and never recreate the workflow
(reset run numbers would stop updates being offered).

## Proposed release

- Target: **9PLAY 1.0.0** after this identity round is reviewed and approved.
- Until approval, releases keep the current `0.26.<run>` auto-update scheme;
  the 1.0.0 stamp must be wired into the Windows workflow in the same change
  that publishes it, so installed apps keep updating.
