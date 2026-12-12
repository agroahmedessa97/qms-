# غلاف الأندرويد (WebView)

ده سورس الغلاف اللي بيتبني منه ملف `hse-1.0.0-release.apk` و`qms-1.0.0-release.apk`.

**إيه ده:** Activity واحدة فيها `WebView`، مفيش Capacitor ولا Cordova ولا TWA ولا Firebase ولا أي SDK خارجي.
الصفحة بتتقرا من الموقع اللايف الأول، ولو النت فشل بترجع للنسخة المدمجة جوه الـAPK.

## الملفات

| الملف | إيه فيه |
|---|---|
| `MainActivity.java` | الغلاف: تحميل الصفحة (شبكة أولًا ثم المدمج)، جسر الطباعة/حفظ الملفات، الأذونات، insets، مسح كاش الـSW عند تغيّر النسخة |
| `AndroidManifest.xml` | الصلاحيات والنشاط والخدمات |
| `styles.xml` | ثيم التطبيق (لون البراند + بدون ActionBar) |
| `HsePush.java` | الإشعارات: الجلسة، سؤال السيرفر كل ٦٠ ثانية، إشعار أندرويد لكل جديد |
| `PushService.java` | خدمة أمامية بتخلي الـpoll شغال والتطبيق مقفول |
| `PushJob.java` | JobScheduler كل ١٥ دقيقة كشبكة أمان لو الخدمة اتقتلت |
| `BootReceiver.java` | بيعيد جدولة الـjob بعد إعادة تشغيل التليفون أو تحديث التطبيق |
| `HseUpdate.java` | التحديث من جوه التطبيق: يسأل `version.json`، ينزّل الـAPK، ويفتح المثبّت |
| `ApkProvider.java` | بيقدّم ملف التحديث للمثبّت كـcontent:// (أندرويد مش بيقبل مسار ملف عادي) |
| `shell/offline.js` | شريط «نسخة محفوظة — مش متصل» |
| `shell/update.js` | مش مستخدم: التطبيق بيدير تحديث الويب بنفسه، فالغلاف مبقاش يحقن الشريط ده |
| `shell/installer.js` | شريط «تحديث جاهز» + زرار «تثبيت» |
| `res/hse` و`res/qms` | الأيقونات والألوان وأسماء التطبيقات، جاهزة |
| `make_projects.py` | بينشئ مجلد المشروع الكامل لكل تطبيق من الملفات دي |
| `build_android.sh` | سكريبت البناء والتوقيع الكامل |

## المتغيرات اللي بتتبدل وقت البناء

`MainActivity.java` و`AndroidManifest.xml` و`HsePush.java` و`HseUpdate.java` فيهم علامات بتتبدل لكل تطبيق:

| العلامة | معناها | السلامة | الجودة |
|---|---|---|---|
| `__PKG__` | اسم الحزمة | `com.agroahmedessa.hse` | `com.agroahmedessa.qms` |
| `__HOST__` | الدومين | `hse-app-8jr.pages.dev` | `qms-app-6gm.pages.dev` |
| `__BG__` | لون البراند | `165A4A` | `0E4F3C` |
| `__ALLOW_MIC__` | إذن الميك | `false` | `true` |
| `__MIC_PERMISSION__` | سطر إذن الميك في المانيفست | فاضي | `RECORD_AUDIO` |
| `__BUNDLED_BUILD__` | رقم البناء المدمج | من `index.html` | من `index.html` |
| `__SUPABASE_URL__` | مشروع Supabase | `xruxhqjcteaifgevwasr` | `dzfimacaatxmhsbznbgi` |
| `__SUPABASE_KEY__` | المفتاح العام (publishable) | من الوب | من الوب |
| `__PUSH_RPC__` | دالة الإشعارات | `hse_notifs_poll` | فاضي = الإشعارات مقفولة |
| `__SB_SESSION_KEY__` | مفتاح الجلسة في localStorage | `hse_sb_session` | فاضي |
| `__UPDATE_FEED__` | ملف الإصدارات | `.../hse/main/version.json` | `.../qms-/main/version.json` |

## إزاي تتبني

محتاج JDK 17 + Android SDK (build-tools 36 + platform 36) + `zip`.

```bash
python3 make_projects.py               # ١) ينشئ مجلدات hse/ و qms/
export KS_PW="<باسورد مفتاح التوقيع>"
bash build_android.sh hse 5 1.0.0-rc5  # ٢) <app> <versionCode> <versionName>
```

لو عايز نسخة محفوظة من التطبيق جوه الـAPK (بتشتغل بدون نت)، هات نسخة من ملفات الموقع في
مجلدين `hse/` و`qms/` ومرّر مسارهم:

```bash
WWW=/path/to/site-copy python3 make_projects.py
```

من غير `WWW` التطبيق بيبني عادي، بس النسخة المحفوظة بتكون صفحة بديلة بسيطة.

السكريبت بيعمل: `aapt2 → javac → d8 → zipalign → apksigner` للـAPK، و`aapt2 --proto-format → bundletool → jarsigner` للـAAB،
وبعدها **بوابة إجبارية**: لو الـdex ناقص `saveBase64/openBase64/printHtml/onDownloadStart/goOnline/applyUpdate` البناء بيفشل.
للـAAB محتاج `bundletool.jar` (من جوجل) وتحدد مساره: `BTJAR=/path/bundletool.jar`.

المفتاح: `instinct-apps-upload.jks` — فيه ٣ مفاتيح باسم `hse` و`qms` و`suite`، وكل تطبيق بيتوقّع بمفتاحه.
**المفتاح ده أهم ملف في المشروع: لو ضاع، تحديثات التطبيق على جوجل بلاي بتبقى مشكلة.**

## الإشعارات

الويب بينادي ٣ دوال على `HSEPushNative`:

```js
HSEPushNative.setSession(accessToken, refreshToken, companyId)  // بعد الدخول وبعد كل تجديد
HSEPushNative.clearSession()                                    // عند الخروج
HSEPushNative.lastSeq()                                         // للتشخيص
```

لو الويب ما ناداش `setSession`، الغلاف بياخد الجلسة اللي الويب حافظها في `localStorage` بنفسه.

الغلاف بيسأل السيرفر كل ٦٠ ثانية (`POST /rest/v1/rpc/hse_notifs_poll` بالتوكن)، وبيعرض إشعار
لأندرويد لكل عنصر جديد، والدوس عليه بيفتح التطبيق على `url` اللي جاي في العنصر (`#permits` مثلًا).
الـcursor بيتخزن، فأول تشغيل مش بيطلع إشعارات قديمة.

الصلاحيات المطلوبة: `POST_NOTIFICATIONS` (أندرويد ١٣+)، `FOREGROUND_SERVICE` و`FOREGROUND_SERVICE_DATA_SYNC`
(أندرويد ١٤+)، و`RECEIVE_BOOT_COMPLETED`. السجل بيتكتب باسم `HSE_PUSH`.

## التحديث من جوه التطبيق

`version.json` في جذر الريبو هو مصدر الحقيقة:

```json
{ "versionCode": 6, "versionName": "1.0.0-rc6", "url": "https://github.com/.../x.apk" }
```

الغلاف بيقراه أول ما يفتح (وكل ٣٠ دقيقة على الأكثر)، ولو `versionCode` أحدث من المثبَّت بينزّل الـAPK
في الكاش، ويعرض شريط «تحديث جاهز» + زرار «تثبيت» جوه التطبيق، ويفتح شاشة التثبيت. بعد التثبيت
الملف بيتمسح لوحده. أول مرة أندرويد هيطلب «السماح بتثبيت التطبيقات من المصدر ده» — الزرار بيوديه
للإعدادات دي مباشرة.

**مهم:** رقم `versionCode` لازم يزيد مع كل نسخة (١، ٢، ٣...). المستخدمين بيعملوا تحديث فوق التثبيت
القديم، **ما ينفعش يمسحوا التطبيق الأول** لأن ده بيمسح أي بيانات محلية مش متزامنة.
