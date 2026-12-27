# Licensed private fonts (Thmanyah Sans + Palestine)

Approved 2026-12-28: Thmanyah Sans for the whole program, Palestine for
Arabic movie/series/episode titles only (Latin titles and channel names
stay in Thmanyah; Palestine is registered with an Arabic unicode-range
so Latin falls back automatically).

## License mechanism

The Thmanyah license allows embedding only as part of a compiled,
packaged or obfuscated product, and forbids redistributing, hosting or
making the font extractable as standalone files. Therefore:

- Font files are **never committed** to this public repository and never
  hosted from it.
- At build time, `tools/fonts/inject-private-fonts.mjs` reads the faces
  from a private source (local `private-fonts/` dir, gitignored, or the
  `FONTS_PRIVATE_ARCHIVE_URL`/`FONTS_PRIVATE_ARCHIVE_TOKEN` secrets in
  the Windows workflow), AES-GCM-encrypts each face, and writes only
  ciphertext + a manifest into `apps/web/src/assets/private-fonts/`
  (gitignored), which the Angular build copies into the packaged app.
- `apps/web/src/app/private-fonts.ts` decrypts in memory and registers
  the faces with the FontFace API. No standalone font file exists in
  the installer or the installed app.
- Builds without the private assets (local/web/CI without the secret)
  proceed and fall back to IBM Plex Sans Arabic / Inter via the CSS
  stacks in `m3-theme.scss`.

Honest limit: the decryption key ships inside the app (split across the
inject script and the loader), so this is obfuscation as the license
wording contemplates, not a security boundary against the app's own
user. It prevents casual extraction/redistribution of standalone font
files; a determined owner of the binary could still recover the faces.
If stronger assurance is required, obtain written permission from
Thmanyah (ask@thmanyah.com) for the exact distribution form.

## Configuring a release build

1. Put `thmanyahsans-{Light,Regular,Medium,Bold,Black}.woff2` and
   `Palestine-Regular.ttf` in a private archive (tar.gz), hosted
   privately (not a public URL).
2. Set repository secrets `FONTS_PRIVATE_ARCHIVE_URL` (private download
   URL) and `FONTS_PRIVATE_ARCHIVE_TOKEN` (bearer token for it).
3. The Windows workflow injects them before the frontend build; a
   missing secret logs a warning and ships fallback fonts, so verify
   the injection log line before publishing a release.
