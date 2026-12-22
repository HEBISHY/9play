# 9PLAY auto-update

9PLAY updates itself from GitHub Releases of `HEBISHY/9play` through
electron-updater. One channel only: **stable**, read through the `latest`
channel file (`latest.yml`). There is no nightly feed; a stored `nightly`
setting from an earlier build is migrated to `stable`
(`normalizeAppUpdateChannel`), and the settings page no longer offers a
channel choice.

## Why it never worked before

Four independent breaks, each enough on its own:

1. **No `latest.yml` in the Release.** The Windows workflow uploaded only
   the `.exe` to the GitHub Release; `latest.yml` and the `.blockmap` went
   to the workflow artifact. electron-updater reads `latest.yml` from the
   Release to learn the version, file name and SHA-512 — without it there
   is nothing to offer.
2. **Every Release was a prerelease.** The stable channel
   (`allowPrerelease: false`) ignores prereleases entirely.
3. **Tag/channel mismatch.** Tags looked like `v0.26.0-9play.20`, which
   matches no updater channel; the updater was looking for the `latest`
   channel of a non-prerelease release.
4. **Fixed version.** `package.json` stayed `0.26.0`, and a prerelease of
   `0.26.0` is semver-*smaller* than the installed `0.26.0`, so even a
   visible release would not have been offered as an update.

## Version scheme

`tools/release/9play-version.mjs` stamps each workflow run:

```
package.json 0.26.0 + run 21  ->  version 0.26.21, tag v0.26.21
package.json 0.26.0 + run 22  ->  version 0.26.22, tag v0.26.22
```

- Major.minor come from `package.json`; the patch is the workflow run
  number, which only grows. Every run is semver-greater than the previous
  install, including the old fixed `0.26.0` installs.
- The base patch must stay `0`. If an upstream merge raises it, the script
  fails and asks for a minor bump (`0.27.0`) so stamped versions keep
  ordering above installed ones.
- `--apply` also pins electron-builder's publish entry to
  `github / HEBISHY / 9play / channel: latest`, which names the metadata
  `latest.yml` and embeds the matching `app-update.yml` in the installer.
- A re-run reuses the run number. If the first attempt already published,
  `gh release create` fails on the existing tag instead of overwriting a
  release users may have downloaded. Ship a fix as a fresh workflow run.

## Release contents (all three, every time)

| Asset | Purpose |
| --- | --- |
| `9PLAY-<version>-windows-x64-setup.exe` | NSIS installer |
| `latest.yml` | version + file name + SHA-512 the updater verifies |
| `9PLAY-<version>-windows-x64-setup.exe.blockmap` | differential download |

The Release must **not** be a prerelease, and the tag must be exactly
`v<version>`.

## How an update reaches the user

1. On launch (and every 6 hours while running, unless the user turned the
   startup check off) the main process points electron-updater at
   `HEBISHY/9play`, channel `latest`, `allowPrerelease: false`,
   `allowDowngrade: false`, and checks.
2. electron-updater reads the newest non-prerelease Release's
   `latest.yml`. If its version is greater than the running one, the app
   shows the card: «يتوفر تحديث جديد: الإصدار …» with **تحديث الآن** and
   **تجاهل**.
3. **تجاهل** hides the card for that version across restarts; a newer
   version shows it again. The update stays installable from Settings.
4. **تحديث الآن** downloads the installer (differentially, via the
   blockmap, when possible), verifies its SHA-512 against `latest.yml`,
   then installs silently (`quitAndInstall(true, true)`) and relaunches.
   One click, no installer wizard.
5. Settings → About keeps the manual check / download / restart path and
   the release-notes view.

The last manually installed build already contains the updater pointed at
this feed, so the first stable stamped Release is offered in-app to those
installs too; nobody has to install by hand again after it.

## Workflow changes still required

`.github/workflows/build-9play-windows.yml` cannot be edited through the
GitHub connector (Workflows permission), so the exact changes are prepared
here for whoever applies them with that permission. Nothing in the app
depends on any other workflow edit.

### 1. Stamp the version — insert after the `Install dependencies` step

```yaml
            - name: Stamp 9PLAY release version
              id: version
              shell: bash
              run: |
                  VERSION="$(node tools/release/9play-version.mjs --apply --run-number "${{ github.run_number }}")"
                  echo "version=${VERSION}" >> "${GITHUB_OUTPUT}"
                  echo "9PLAY version: ${VERSION}"
```

This must run before `Build frontend` / `Build backend` /
`Make 9PLAY installer` so the stamped version is what gets packaged.

### 2. Verify the updater metadata — replace the `Verify installer` step

```yaml
            - name: Verify installer
              shell: bash
              run: |
                  set -euo pipefail
                  ls -lh dist/executables/
                  EXE="$(find dist/executables -maxdepth 2 -name '*-setup.exe' | head -n 1)"
                  LATEST_YML="$(find dist/executables -maxdepth 2 -name 'latest.yml' | head -n 1)"
                  BLOCKMAP="$(find dist/executables -maxdepth 2 -name '*.blockmap' | head -n 1)"
                  test -n "${EXE}" && test -s "${EXE}"
                  test -n "${LATEST_YML}" && test -s "${LATEST_YML}"
                  test -n "${BLOCKMAP}" && test -s "${BLOCKMAP}"
                  grep -q "^version: ${{ steps.version.outputs.version }}$" "${LATEST_YML}"
                  grep -q "$(basename "${EXE}")" "${LATEST_YML}"
                  echo "Installer: ${EXE}"
                  sha256sum "${EXE}"
                  cat "${LATEST_YML}"
```

### 3. Publish a stable release with all three assets — replace the `Publish installer release` step

```yaml
            - name: Publish installer release
              shell: bash
              env:
                  GH_TOKEN: ${{ github.token }}
              run: |
                  set -euo pipefail
                  VERSION="${{ steps.version.outputs.version }}"
                  TAG="v${VERSION}"
                  EXE="$(find dist/executables -maxdepth 2 -name '*-setup.exe' | head -n 1)"
                  LATEST_YML="$(find dist/executables -maxdepth 2 -name 'latest.yml' | head -n 1)"
                  BLOCKMAP="$(find dist/executables -maxdepth 2 -name '*.blockmap' | head -n 1)"
                  gh release create "${TAG}" "${EXE}" "${LATEST_YML}" "${BLOCKMAP}" \
                      --title "9PLAY ${VERSION} Windows" \
                      --notes "9PLAY ${VERSION} Windows x64 installer built from ${{ github.sha }}. Installed copies update from inside the app." \
                      --latest
```

The three deliberate differences from the old step: tag `v<version>`
instead of `v0.26.0-9play.<run>`, `latest.yml` + blockmap attached to the
Release, and `--latest` instead of `--prerelease`.

## Limits

- **Unsigned installer.** There is no code-signing certificate, so Windows
  SmartScreen may warn on the manually installed build and can warn again
  when the updater launches a downloaded installer. The SHA-512 in
  `latest.yml` is verified before install, but electron-updater's
  publisher-name signature check has nothing to check against until the
  installer is signed. Signing is a separate decision (certificate cost);
  nothing in this scheme changes when it happens.
- **Windows x64 only**, matching the workflow. Other platforms keep the
  manual-download fallback.
- The differential download needs the previous install's blockmap
  relationship; a full download is the automatic fallback.
- Old `v0.26.0-9play.*` prereleases can stay: the stable channel ignores
  them and `/releases/latest` never resolves to them.
