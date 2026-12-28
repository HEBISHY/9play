---
type: fix
area: live
highlight: Matches actually load, including tomorrow
---

The matches page could come up empty: the Yallakora parser did not
match the site's real markup and the ESPN fallback used a date range
ESPN rejects. Matches now load from 365Scores (all leagues including
the Egyptian league, no key), enriched with the broadcaster and
commentator from Yallakora, with Yallakora and ESPN as fallbacks.
