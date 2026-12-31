# 9PLAY — قواعد صارمة (Strict Rules)

اعتمدها أبو أحمد 2026-12-29: «عاوز المنظومة تتحسن وتنضبط بقواعد دقيقة
صارمة»، و«عاوزين نصدر النسخة 1.0.0 بقى ومش هنعمل كده غير مع المثالية».
كل قاعدة هنا ملزمة، ولكل قاعدة قابلة للاختبار اختبار يفشل عند كسرها.
لا تُكسر قاعدة لراحة تنفيذية؛ إن تعارضت قاعدة مع واقع، تُعدَّل الوثيقة
بموافقة أبو أحمد أولًا ثم الكود.

## 1. هوية القناة لا تختلط أبدًا

- هوية القناة = الشبكة + الرقم + النسخة (MAX/Plus/العادية). الجودة
  (SD/HD/FHD/4K) وحدها المتغير داخل الهوية الواحدة.
- رقم مختلف صريح = قناة مختلفة: beIN 2 لا تُفتح أبدًا لمباراة على
  beIN 1، ولو لم توجد غيرها؛ النتيجة «لا قناة» لا قناة خاطئة.
- نسخة مختلفة = قناة مختلفة: ON Sport العادية لا تُفتح لـMAX ولا
  العكس، وPlus كذلك.
- ناقل بلا رقم لا يفتح قناة رقمها 2 فأكثر؛ القناة 1 أو غير المرقمة
  فقط. النسخة غير المرقمة «غير محددة» لا «خاطئة»، وتخسر أمام المطابقة
  الصريحة دائمًا.
- الأرقام العربية المشرقية (١٢٣) والصفر البادئ (01) والجودة الملتصقة
  (1HD) هي نفس الهوية والجودة كصيغتها المعتادة.
- مطابقة الأسماء بحدود كلمات، لا بمقاطع داخل كلمات أخرى.

اختبارات: `matches.spec.ts` (STRICT: never substitutes…) و
`channel-quality-variants.spec.ts` (never groups…، STRICT: attached…).

## 2. الجودة: HD افتراضيًا، واختيار المستخدم يعلو

- عند فتح أي قناة أو الضغط على «شاهد»: HD أولًا إن وجدت، ثم FHD،
  ثم 4K، ثم غير المعلّمة، وSD أخيرًا فقط إن لم يوجد غيرها.
- اختيار المستخدم المحفوظ لكل قناة يعلو على الافتراضي، بما فيه اختيار
  النسخة غير المعلّمة (يُحفظ `NONE`، لا يُعامل كـ«لا اختيار»).
- إن اختفت الجودة المحفوظة من الاشتراك، الرجوع لترتيب الافتراضي.
- زر الجودة لا يظهر إن لم توجد نسخ أخرى؛ لا زر فارغ أبدًا.
- تبديل الجودة لا يمس قائمة القنوات ولا بحثها ولا فئتها ولا موضع
  تمريرها؛ نسخة الجودة قد تكون في فئة مزود أخرى، واختيار فئتها
  يُفرغ القائمة. بعد التبديل تغيير القناة كليًا من القائمة نفسها فورًا.

اختبارات: `channel-quality-variants.spec.ts` (opens HD…، saved…،
STRICT: saved unmarked…) و`matches.spec.ts` (opens the HD copy…).

## 3. العربية: اتجاه وترتيب سليمان

- الاتجاه العام LTR كما الأصلي، والنص العربي داخل عنصره باتجاهه
  الصحيح؛ لا انعكاس لترتيب التبويبات أو الكلمات.
- لا عنصر تحكم يحجب الفيديو: التبويبات والأزرار في مساحتها، لا
  عائمة فوق الصورة إلا عناصر المشغل نفسها المؤقتة.
- أسماء الفرق والقنوات كاملة بلا قص؛ تلتف على سطرين عند الحاجة.

## 4. الرئيسية والمباريات

- قسم المباريات في الرئيسية: صف واحد، 3 بطاقات كاملة، بلا تمرير
  وبلا قص، مباشرة أولًا وإلا الأقرب.
- لا بطاقة فارغة ولا زر بلا فعل: غياب البيانات يخفي القسم، وغياب
  القناة يعرض اسم الناقل نصًا/شارة، لا شعارًا مزيفًا ولا قناة خاطئة.
- المباشرة بالدقيقة الفعلية والاستراحة وبدل الضائع من المصدر،
  وتتحدث كل دقيقة؛ لا رقم مخترع أبدًا (المعلق مثالًا: يظهر فقط إن
  أعلنه مصدر).
- شعارات الناقلات المعروفة مضمّنة في البرنامج وتظهر دائمًا؛ شعار
  الاشتراك بديل لغير المضمّنة، ثم شارة اسم. نسخة الشعار تتبع الثيم
  فعليًا: على البطاقة الداكنة النسخة الفاتحة حتمًا، لا داكن على داكن.
  وأي صورة شعار تفشل في التحميل تتحول لشارة اسم أو تُخفى، ولا
  أيقونة صورة مكسورة أبدًا. والثيم الفاتح ثيم كامل في كل الصفحات
  والبطاقات والقائمة، لا شريط علوي فاتح وباقي البرنامج داكن؛ الأسطح
  من رموز الثيم لا ألوان داكنة صلبة.
- «مباشر الآن» قسم ثابت ظاهر دائمًا في الأعلى في الصفحة والرئيسية
  مهما كان زر اليوم المختار؛ أزرار أمس/اليوم/غدًا اختصارات تنقل
  سريعة لا تخفي المباشرة أبدًا.
- مباراة بدأت أمس (23:00 مثلًا) ولسه مباشرة بعد منتصف الليل تظهر
  في «مباشر الآن»؛ مباشرة أمس تُدمج في اليوم بلا تكرار.

## 5. قائمة تحقق 1.0.0 — لا إصدار إلا مع المثالية

لا يُرقَّى رقم الإصدار إلى 1.0.0 حتى تتحقق كل البنود، وكل بند بدليل
لا بادعاء:

- [ ] كل ميزة معلنة مختبَرة على جهاز Windows حقيقي واشتراك حقيقي،
      بنتيجة مسجلة (تاريخ، إصدار، من اختبر).
- [ ] صفر عيوب معروفة في المسارات الأساسية: فتح، دخول اشتراك، بث
      مباشر، مباريات وشاهد، جودة، أفلام/مسلسلات، بحث، مفضلة،
      متابعة، مزامنة، تحديث تلقائي، HD TO USB.
- [ ] لا مواصفة تسويقية بلا دليل: كل ادعاء في README/الإصدار يقابله
      اختبار أو لقطة من التطبيق شغالًا.
- [ ] اختبارات الوحدات والبناء الإنتاجي خضراء على كوميت الإصدار
      نفسه، لا على فرع قبله.
- [ ] استرجاع المزامنة على جهاز ثانٍ ناجح ومؤكد، وتصدير D1
      واستعادته مختبَران قبل فتح التجربة للأهل والأصدقاء.
- [ ] لا رسائل خطأ غامضة في الاستعمال اليومي (مصدر Xtream على
      الفرعي مثالًا: سببها معروف ومصلح أو مشروح باسم المصدر).
- [ ] قرار شهادة التوقيع محسوم، أو تحذير SmartScreen موثق للمستخدم.
- [ ] اعتماد أبو أحمد الصريح على نسخة مرشحة بعد تجربته، لا قبلها.

### ما ينقص المثالية حاليًا (2026-12-29، بصراحة)

- تبويبا «المباريات/القنوات» أُصلحا في PR #52 (شريط محجوز فوق
  المشغل بترتيب عربي) وبانتظار تأكيد أبو أحمد على جهازه.
- استرجاع مزامنة الجهاز الفرعي بعد إصلاح v0.26.52 بلا نتيجة مؤكدة.
- رسالة تحديث مصدر Xtream كل مرة على الفرعي بلا سبب معروض.
- المعلق: فُحص حيًا 2026-12-30 — مركز مباريات يلا كورة و365Scores
  وكووورة بلا حقل معلق منظّم؛ في الجول مقالات يومية غير منظّمة
  وأحيانًا بلا معلق؛ elgoal.net عنده جدول معلقين يومي لكن صفحته
  محجوبة آليًا (رد بلا جدول) ولا API. لا مصدر منظّمًا موثوقًا بلا
  مفتاح اليوم؛ المحلّل والعرض جاهزان ويظهر متى أعلنه مصدر، ولا
  يُخترع اسم أبدًا.
- تصدير D1 الحقيقي واستعادته لم يُختبرا.
- النسخة غير موقّعة (SmartScreen).
- اختبار Windows الحقيقي لكل ميزة جديدة يعتمد على تجربة أبو أحمد؛
  لا مصفوفة اختبار آلية على Windows.

## 6. التذكير: مرة واحدة، في وقته، وزر شاهد يفتح HD

- تذكير المباراة/البرنامج ينطلق مرة واحدة فقط داخل نافذة الوقت المضبوط
  (5–60 دقيقة، الافتراضي 10)؛ إن كان البرنامج مغلقًا وقت التنبيه ينطلق
  بعد البدء بحد أقصى 15 دقيقة، لا بعد ساعات.
- إلغاء التذكير يمنع انطلاقه نهائيًا، والتذكيرات المنتهية تُحذف ولا
  تتراكم.
- التذكير يعمل على مستوى البرنامج كله أثناء تشغيله (ولو مصغّرًا)، لا
  داخل صفحة المباريات فقط؛ والبرنامج المغلق تمامًا لا ينبّه، ويُقال ذلك
  بصراحة.
- زر «شاهد» في تنبيه المباراة يفتح قناة الناقل HD بقواعد الهوية
  والجودة نفسها (§1 و§2).

اختبارات: `reminders.spec.ts` (STRICT: fires exactly once…، toggled-off…). 
- زر التذكير جرس واضح مفهوم في الحالتين (خطي غير مفعّل، ذهبي ممتلئ
  مفعّل) في الرئيسية وصفحة المباريات والدليل؛ لا نجوم أهمية ولا رموز
  ملتبسة في بطاقة المباراة، وأسماء الفرق كاملة داخل البطاقة تلتف بلا
  خروج ولا قص، والمساحة الوسطى للأسماء والنتيجة بلا فراغ مهدر.

## 7. «ما الجديد» يكتب الجديد فعلًا بالعربية

- صفحة «ما الجديد» عند التحديث تعرض مميزات الإصدار الحقيقية بالعربية،
  مولّدة من ملاحظات `.changes/` منذ الوسم السابق
  (`tools/release/9play-whats-new.mjs`)، لا نصًا إنجليزيًا عامًا عن
  المثبّت أو الكوميت أبدًا.
- كل ملاحظة `.changes/` جديدة تحمل سطرًا عربيًا للمستخدم؛ ملاحظة بلا
  سطر عربي يظهر جسمها كما هو ولا تُحذف صامتًا.

## 8. المشغل: بلا قص افتراضيًا وبلا بلور، وشعارات البطولات

- وضع الفيديو الافتراضي الصورة كاملة (`original`/contain)؛ القص
  (`crop`) اختيار صريح من المستخدم فقط، ولا يُفرض افتراضيًا أبدًا.
- خلفية شريط التحكم السفلي تدرج قصير عند القاعدة فقط، بلا
  `backdrop-filter` يمتد لنص الشاشة عند تحريك الماوس.
- شعار البطولة يظهر جنب اسمها في بطاقة المباراة وعنوان التجميع من
  مصدر المباريات، ويختفي نظيفًا عند فشل تحميله بلا أيقونة مكسورة.
- شعار SSC المضمّن يتبع الثيم: فاتح `#8FB8FF` على البطاقة الداكنة.

## 9. قناة المباراة: كلمات كاملة وناقل احتياطي دائمًا

- مطابقة قناة الاشتراك بكلمات كاملة فقط في الاقتراح والفلترة معًا:
  «ssc» داخل Tagesschau قناة أخبار ألمانية، لا ناقل سعودي أبدًا.
  الأرقام الملتصقة (SSC1) وأسماء الشبكات الملتصقة الطويلة
  (beINSPORTS/ONTIME) وحدها الاستثناء.
- ترتيب البحث ملزم: الدوري السعودي ثمانية أولًا ثم SSC.
- كل بطولة ينتجها المصدر لها مدخل في `MATCH_LEAGUES` بناقل احتياطي
  (`fallbackBroadcaster`): كأس مصر ON Sport دائمًا، والسعودي ثمانية.
  غياب ناقل المصدر وغياب قناة الاشتراك يعرض الاسم والشعار المضمّن
  بلا زر شاهد، ولا بطاقة بلا قناة أبدًا.
- بطاقة مباريات الرئيسية: أسماء الفرق كاملة تلتف عند حدود الكلمات،
  لا تكسير حرفًا حرفًا (`overflow-wrap: anywhere` ممنوع فيها).


## §10 Match card design (2026-12-30)

- The broadcaster logo IS the channel name; only the number/variant
  the logo lacks is printed beside it (beIN Sports 4 → logo + "4").
  The full name stays as title/aria-label. No logo → name badge.
- Card height and club-name size are fixed; a long name clips on one
  line with an ellipsis (full name as title), never wraps the card
  taller or breaks letter by letter.
- Foreign teams (eng/esp/ita/ger/fra/ucl) are shown in English;
  Arab leagues keep Arabic names.
- Both teams are symmetric: logo above name, centred; time/score
  clear in the middle; competition logo+name at readable size;
  card border clearly readable against the page background.

## §11 No two simultaneous matches on one channel (2026-12-30)

- Broadcaster enrichment joins sources by league + kickoff + both
  clubs similar, never exact spelling only (نوتنجهام/نوتينجهام).
- A broadcaster claimed by two overlapping matches is kept only for
  the most important one and cleared on the rest.
- Channel assignment is resolved for all matches at once: exact
  broadcaster first, and a league suggestion never takes a channel
  an overlapping match claims. No free channel = no Watch.

## §12 Reminder notifications actually arrive (2026-12-31)

- The OS notification is shown by the main process over IPC
  (`SHOW_SYSTEM_NOTIFICATION`), never only by the renderer web
  Notification API: Windows silently drops renderer notifications when
  the process has no AppUserModelID matching the installer shortcut.
  Main sets `app.setAppUserModelId('com.hebishy.tv')` on win32, equal
  to the electron-builder `appId`.
- Enabling a bell inside the lead window notifies immediately, and
  returning to the window re-checks due reminders (timers throttle
  while minimized). A reminder still fires exactly once.

## §13 Tray residence + start with Windows (2026-12-31)

- The app opens with Windows hidden beside the clock (`--hidden`
  login launch loads everything, shows no window); Settings has the
  toggle, on by default. Closing the window returns it beside the
  clock; quitting for real is only from the tray menu.
- The match notification is the small navy card beside the clock
  (style #1) with both team logos; clicking it opens the window on
  the stored HD channel. Logo URLs are http(s) only and text is
  escaped; native OS notification is the fallback only.

## §14 Full navy tray menu (2026-12-31)

- Right-clicking the tray icon opens the full navy menu beside the
  clock (next match + time, matches, last played channel,
  notifications on/off, start-with-Windows on/off, settings, open,
  quit) — never the bare native two-item menu, which is fallback only.
- Renderer-owned facts arrive over `TRAY:STATE_UPDATE` and are
  normalized in main; menu actions are an allowlist
  (`9play-tray://action/<id>`), never arbitrary navigation.
- Notifications off in the tray menu silences reminder alerts
  entirely; last played channel is recorded on real playback and
  reopens that channel.

## §15 Visual test before release (2026-12-31)

- Before a release, the **9PLAY Visual Test (Windows)** workflow
  (manual, separate from the release workflow, publishes nothing)
  installs the built app on `windows-latest`, proves the `--hidden`
  tray launch shows no window, proves start-with-Windows registration
  carries `--hidden`, and photographs every section, the tray menu and
  the notification card.
- Screenshots are full-screen, lossless PNG at native resolution —
  never compressed, never cropped; the runner display is raised to
  1920×1080 when allowed. They are uploaded as the
  `9play-visual-shots` artifact.
- The same complete, subscription-free shot set is the source for the
  project README screenshots (`docs/screenshots/`): distinctive and
  complete for every section, regenerated from the artifact, never
  hand-mocked and never carrying subscription data.
- Limits, honestly: the runner is Windows Server and temporary, so a
  real reboot/login and the native toast on a user machine still need
  the final check on Abu Ahmed's device.

## §16 League and club logos everywhere a match shows (2026-12-31)

- Every surface that shows a match carries the competition logo and
  both club logos: match cards, home strip, matches page group
  headings, tray menu next match, and the tray notification card.
  A missing/failed logo hides cleanly — never a broken-image icon.
- Logo URLs from the renderer are untrusted: main keeps http(s) only
  and escapes them; anything else is dropped.

## §17 Tray menu design + no lost tray action (2026-12-31)

- The tray menu is a designed navy surface in the app identity, not a
  plain list: brand header, next-match hero (competition + both club
  logos + broadcaster logo/name + time), quick tiles (matches / live /
  favorites), last channel with its logo, switch toggles, and a footer
  (settings / open / quit). Every button works; a dead button is a bug.
- STRICT: a tray navigation action picked before the renderer
  subscribed (hidden login launch) is held in main and flushed exactly
  once when the renderer first pushes tray state — never sent into the
  void («زر الاعدادات مبيفتحش»). Toggles are never replayed stale.
- Broadcaster logos are the bundled assets only: main accepts a
  file:// URL into assets/channel-logos/*.svg or http(s), nothing else.

## §18 Tray buttons actually work, no blank window (2026-12-31)

- STRICT: tray menu buttons never use custom-protocol links.
  Chromium blocks an unknown scheme from the menu's data: page before
  will-navigate fires, so every button was dead and the click stranded
  a blank navy window («كلهم مش شغالين»). Buttons report through an
  allowlisted console message; any navigation is prevented and a
  failed load closes the menu — a blank tray window must never remain.
- Every tray button is clicked for real in the Windows visual test
  before a release: each click must deliver its action, close the
  menu, and leave the main window visible at a normal landscape size.
  A screenshot of the open menu alone proves nothing about buttons.
- Saved main-window bounds below the app minimums (900×600) or
  portrait are corrupt state and are dropped, never restored.

## §19 Match card icon alignment + Saudi Watch (2026-12-31)

- STRICT: competition logo+name and broadcaster logo+suffix sit on
  ONE line in every match card, icons vertically centred on the same
  axis at a fixed height. A tall mark (ثمانية) keeps its natural
  width at that height — never centred alone in a wide empty box on
  its own row («محاذاة الأيقونات؟»). A missing competition logo
  leaves a same-size spacer so names never shift card to card, and
  Watch buttons are one fixed size so they line up down the list.
- A quality number is not a channel number: «ON Sport 720» prints
  nothing beside the logo, never «720».
- STRICT: ثمانية spelling variants in a subscription (Thamaniah,
  Thamaniyah, الثمانية, THMANYAH1) are the same Saudi broadcaster in
  exact matching, league suggestion, channel filtering and the
  bundled logo alike — the Saudi card must not lose its Watch over
  spelling («زر شاهد غايب في الدوري السعودي»). Whole-word/glued
  matching only; Tagesschau is still never SSC.

## §20 Fourteen owner-screenshot fixes (2026-12-31)

- STRICT: ثمانية spellings Thamanya/Thmanayah fold to one network
  everywhere (Watch, suggestion, filter, bundled logo, channel list).
  A known network's bundled logo wins over a provider icon in the
  channel list — never a black rectangle or generic TV.
- STRICT: finished wins over live words («انتهت بعد الوقت الإضافي»);
  never still running at 120'.
- STRICT: competition appears once — group head OR card, never both.
  MAX/PLUS inside the bundled logo is never repeated beside it.
  Fixed centre/meta/action columns: score centred, broadcaster axis
  and bell/Watch axis identical card after card.
- Channel rows: number + playing indicator on the selected row, no
  repeated «لا تتوفر معلومات عن البرنامج» line, scrollbar in its own
  gutter away from favourite hearts. Category title bidi-isolated,
  count labelled «N قناة». Subscription badge one compact line
  (date in tooltip) so search keeps its width.

## §21 365Scores day strip + full-strength tomorrow (2026-12-31)

- STRICT: no yesterday/today/tomorrow buttons («مش عاوز زر مباريات
  اليوم وغدا وأمس عاوزها بطريقة 365 سكور») — one horizontally
  scrollable strip of day chips (weekday over date, a week back and
  a week ahead), selected day filled, today marked, selected chip
  scrolled into view.
- STRICT: tomorrow is the same strength as today («قائمة مباريات
  غداً مش بنفس قوة مباراة اليوم») — every match, league-grouped
  with competition heads, broadcaster-enriched, channels assigned
  with the rest; never a top-3 teaser list.

## §22 No top strip — title + live-now toggle only (2026-12-31)

- STRICT: the matches page has NO top band and NO day strip
  («مش عاوز شريط المباريات العلوي ده») — this supersedes the
  §21 day-strip rule; tomorrow at full strength (§21) stays.
- STRICT: a distinctive title («عاوز عنوان مميز») and ONE button
  that activates live-now only («يدوب عاوز زر يفعل المباشر الآن
  فقط»): pressed = live section alone (with an honest empty
  message when nothing is live), released = the full approved
  list back. Everything else is perfect and untouched
  («أما الباقي كله مثالي»).
- STRICT (365Scores spirit, owner clarification + video
  2026-12-31): ONE continuous list — wheel/scroll up loads the
  previous days («لما الف البكره لفوق تجيب السابق أمس وغيره»),
  scroll down loads tomorrow and the coming days («ولما الف لتحت
  تجيب غدا والقادم وهكذا»), each day under a sticky heading with
  its name, date and match count, a floating «اليوم» button
  returns to today, the Live button filters live only, and NO
  odds anywhere. Prepending a past day never makes today jump.
