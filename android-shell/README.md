# غلاف الأندرويد (WebView)

ده كود الغلاف اللي بيبني ملف `hse-1.0.0-release.apk` و`qms-1.0.0-release.apk`.

**إيه ده:** Activity واحدة فيها `WebView`، مفيش Capacitor ولا Cordova ولا TWA ولا أي SDK خارجي.
الصفحة بتتقرا من الموقع اللايف، ولو النت فشل بترجع لنسخة مدمجة جوه الـAPK.

## الملفات

| الملف | إيه فيه |
|---|---|
| `MainActivity.java` | الغلاف: تحميل الصفحة (شبكة أولًا ثم المدمج)، جسر الطباعة/حفظ الملفات، الأذونات، insets، مسح كاش الـSW عند تغيّر النسخة |
| `AndroidManifest.xml` | الصلاحيات والنشاط الرئيسي |
| `styles.xml` | ثيم التطبيق (لون البراند + بدون ActionBar) |
| `shell/offline.js` | شريط «نسخة محفوظة — مش متصل» |
| `shell/update.js` | فحص `version.json` وإظهار «فيه تحديث» |
| `build_android.sh` | سكريبت البناء والتوقيع الكامل |

## المتغيرات اللي بتتبدل وقت البناء

`MainActivity.java` و`AndroidManifest.xml` فيهم علامات بتتبدل لكل تطبيق:

| العلامة | معناها | السلامة | الجودة |
|---|---|---|---|
| `__PKG__` | اسم الحزمة | `com.agroahmedessa.hse` | `com.agroahmedessa.qms` |
| `__HOST__` | الدومين | `hse-app-8jr.pages.dev` | `qms-app-6gm.pages.dev` |
| `__BG__` | لون البراند | `165A4A` | `0E4F3C` |
| `__ALLOW_MIC__` | إذن الميك | `false` | `true` |
| `__MIC_PERMISSION__` | سطر إذن الميك في المانيفست | فاضي | `RECORD_AUDIO` |
| `__BUNDLED_BUILD__` | رقم البناء المدمج | من `index.html` | من `index.html` |

## إزاي تتبني

محتاج JDK 17 + Android SDK (build-tools 36 + platform 36).

```bash
export KS_PW="<باسورد مفتاح التوقيع من الخزنة>"
bash build_android.sh hse 3 1.0.0      # <app> <versionCode> <versionName>
```

السكريبت بيعمل: `aapt2 → javac → d8 → zipalign → apksigner` للـAPK، و`aapt2 --proto-format → bundletool → jarsigner` للـAAB،
وبعدها **بوابة إجبارية**: لو الـdex ناقص `saveBase64/openBase64/printHtml/onDownloadStart/goOnline/applyUpdate` البناء بيفشل.

المفتاح: `instinct-apps-upload.jks` — فيه ٣ مفاتيح باسم `hse` و`qms` و`suite`، وكل تطبيق بيتوقّع بمفتاحه.
**المفتاح ده أهم ملف في المشروع: لو ضاع، تحديثات التطبيق على جوجل بلاي بتبقى مشكلة.**
