---
type: fix
scope: ui
---

Match cards now pick the bundled broadcaster logo variant for the
actual theme: on the dark card beIN Sports and SSC use their light
variants instead of dark-on-dark marks, and a channel or team logo
that fails to load falls back to a name badge or hides instead of
showing a broken-image icon. The light theme is now a full theme:
the rail, matches page, dashboard matches band and match cards paint
from theme tokens instead of hardcoded dark surfaces, so switching to
light lightens the whole app, not just the top bar. The whole matches section (page, cards, dashboard band, rail tab) now uses Rubik (Google Fonts, SIL OFL 1.1).

- شعارات beIN Sports وSSC بقت واضحة على البطاقة الداكنة بلون فاتح حسب الثيم، وأي شعار يفشل تحميله يتحول لشارة اسم بدل أيقونة صورة مكسورة. والثيم الفاتح بقى ثيم كامل: القائمة الجانبية وصفحة المباريات وبطاقاتها بتفتح كلها، مش الشريط العلوي بس. وقسم المباريات كله بقى بخط Rubik.
