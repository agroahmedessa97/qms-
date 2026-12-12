# غلاف الأندرويد (WebView)

ده سورس الغلاف اللي بيتبني منه ملف `hse-1.0.0-release.apk` و`qms-1.0.0-release.apk`.

**إيه ده:** Activity واحدة فيها `WebView`، مفيش Capacitor ولا Cordova ولا TWA ولا أي SDK خارجي.
الصفحة بتتقرا من الموقع اللايف الأول، ولو النت فشل بترجع للنسخة المدمجة جوه الـAPK.

## الملفات

| الملف | إيه فيه |
|---|---|
| `MainActivity.java` | الغلاف: تحميل الصفحة (شبكة أولًا ثم المدمج)، جسر الطباعة/حفظ الملفات، الأذونات، insets، مسح كاش الـSW عند تغيّر النسخة |
| `AndroidManifest.xml` | الصلاحيات والنشاط الرئيسي |
| `styles.xml` | ثيم التطبيق (لون البراند + بدون ActionBar) |
| `shell/offline.js` | شريط «نسخة محفوظة — مش متصل» |
| `shell/update.js` | فحص `version.json` وإظهار «فيه تحديث» |
| `res/hse` و`res/qms` | الأيقونات والألوان وأسماء التطبيقات، جاهزة |
| `make_projects.py` | بينشئ مجلد المشروع الكامل لكل تطبيق من الملفات دي |
| `build_android.sh` | سكريبت البناء والتوقيع الكامل |

## المتغيرات اللي بتتبدل وقت البناء

`MainActivity.java` و`AndroidManifest.xml` فيهم علامات بتتبدل لكل تطبيق (السكريبت بيعمل ده):

| العلامة | معناها | السلامة | الجودة |
|---|---|---|---|
| `__PKG__` | اسم الحزمة | `com.agroahmedessa.hse` | `com.agroahmedessa.qms` |
| `__HOST__` | الدومين | `hse-app-8jr.pages.dev` | `qms-app-6gm.pages.dev` |
| `__BG__` | لون البراند | `165A4A` | `0E4F3C` |
| `__ALLOW_MIC__` | إذن الميك | `false` | `true` |
| `__MIC_PERMISSION__` | سطر إذن الميك في المانيفست | فاضي | `RECORD_AUDIO` |
| `__BUNDLED_BUILD__` | رقم البناء المدمج | من `index.html` | من `index.html` |

## إزاي تتبني

محتاج JDK 17 + Android SDK (build-tools 36 + platform 36) + `zip`.

```bash
python3 make_projects.py               # ١) ينشئ مجلدات hse/ و qms/
export KS_PW="<باسورد مفتاح التوقيع>"
bash build_android.sh hse 3 1.0.0      # ٢) <app> <versionCode> <versionName>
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

## تحديث التطبيق

رقم `versionCode` لازم يزيد مع كل نسخة تنزّل (١، ٢، ٣...). المستخدمين بيعملوا تحديث فوق التثبيت القديم،
**ما ينفعش يمسحوا التطبيق الأول** لأن ده بيمسح أي بيانات محلية مش متزامنة.
