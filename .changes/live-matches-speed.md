---
type: perf
area: live-matches
highlight: Matches page loads much faster
---

The matches page, home section and sidebar live badge now share one
cached request per day instead of refetching on every navigation, the
365Scores feed is filtered to the approved leagues at the source
(~730 KB down to ~18 KB), matches render as soon as they arrive with
broadcaster/commentator merging in afterwards, and the subscription
channel list is cached instead of reloading the full live catalog.
