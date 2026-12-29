---
type: fix
area: matches
highlight: Strict channel identity, never a wrong channel
---

Channel identity is now strict everywhere (documented in
`docs/9play-strict-rules.md`, with a 1.0.0 perfection checklist): a
different channel number or edition (MAX/Plus/plain) is a different
channel and is never opened as a fallback — beIN 2 no longer opens for
a beIN 1 match, and plain ON Sport no longer opens for MAX. Arabic-Indic
digits, leading zeros and attached quality markers (1HD) resolve to the
same identity, and a saved unmarked quality choice now beats the HD
default instead of being forgotten.
