package __PKG__;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.view.KeyEvent;
import android.view.WindowInsets;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.content.ContentValues;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.DownloadListener;
import java.io.File;
import java.io.FileOutputStream;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Button;
import android.view.Gravity;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/**
 * Native Android shell for the app. The whole web app ships inside the APK
 * (assets/www) and is served to the WebView from the app's own origin, so it
 * opens with no network, keeps no browser UI, and its storage is the app's own.
 */
public class MainActivity extends Activity {

    private static final String HOST = "__HOST__";
    private static final String START_URL = "https://" + HOST + "/";
    private static final boolean ALLOW_MIC = __ALLOW_MIC__;
    private static final int REQ_FILE = 4401;
    private static final int REQ_MIC = 4402;
    private static final int REQ_NOTIF = 4403;
    private static final int REQ_CAM = 4404;
    private static final int REQ_CAMERA_PERM = 4405;
    private static final int REQ_PERM_FLOW = 4500;
    private static final String[] PERM_FLOW = {
            "android.permission.POST_NOTIFICATIONS",
            "android.permission.CAMERA",
            "android.permission.RECORD_AUDIO"};

    private WebView web;
    private boolean needCacheClear = false;
    /* online by default: the live site answers, so a page fix reaches the app on
       refresh. Flips to the bundled copy only when the network actually fails. */
    private volatile boolean offlineMode = false;
    private static final String BUNDLED_BUILD = "__BUNDLED_BUILD__";
    private String offlineJs, updateJs;
    private ValueCallback<Uri[]> fileCallback;
    private PermissionRequest micRequest;
    private PermissionRequest videoRequest;
    private Uri cameraOut;
    private View permScreen;
    private int permStep;
    private WebView printView;
    private FrameLayout root;
    private int lastInsetTop, lastInsetBottom;
    private int lastIme;
    private int lastL, lastR, lastPadTop, lastPadBottom;
    private String pendingUrl;
    private volatile boolean drawerOpen;

    private static final String SHIM =
        "(function(){\n" +
        "  function __shellBoot(){\n" +
        "    if(window.__shellShim) return; window.__shellShim=1;\n" +
        "    window.__nativeShell='android';\n" +
        "    var A=window.AndroidApp||{};\n" +
        "    function T(m){try{A.toast(String(m))}catch(e){}}\n" +
        "\n" +
        "    /* ---- 1) print: the page itself ---- */\n" +
        "    window.print=function(){try{A.printPage()}catch(e){}};\n" +
        "\n" +
        "    /* ---- 2) files: blob:/data: get written to the phone's Downloads ---- */\n" +
        "    function send(u,name,mode){\n" +
        "      if(!u) return;\n" +
        "      if(u.indexOf('blob:')!==0&&u.indexOf('data:')!==0){ try{A.openExternal(u)}catch(e){} return; }\n" +
        "      var nm=name||'file';\n" +
        "      fetch(u).then(function(r){return r.blob()}).then(function(bl){\n" +
        "        var fr=new FileReader();\n" +
        "        fr.onload=function(){\n" +
        "          try{\n" +
        "            var s=String(fr.result), i=s.indexOf(','), mime=bl.type||'application/octet-stream';\n" +
        "            var payload=s.slice(i+1);\n" +
        "            if(!payload){T('الملف فاضي');return}\n" +
        "            if(mode==='open') A.openBase64(nm,mime,payload); else A.saveBase64(nm,mime,payload);\n" +
        "          }catch(e){T('مش قادر أحفظ الملف على الجهاز')}\n" +
        "        };\n" +
        "        fr.onerror=function(){T('مش قادر أقرأ الملف')};\n" +
        "        fr.readAsDataURL(bl);\n" +
        "      }).catch(function(){T('مش قادر أجهّز الملف')});\n" +
        "    }\n" +
        "    window.__shellSaveFile=send;\n" +
        "\n" +
        "    /* ---- side drawer: mirror its state so the back key can close it ---- */\n" +
        "    function __wrapDrawer(){\n" +
        "      if(window.__drawerWrapped) return;\n" +
        "      var U=window.HSEUI;\n" +
        "      function mark(v){ try{ if(U) U.drawer(!!v); }catch(e){} }\n" +
        "      function wrap(o,c){\n" +
        "        var a=window[o], b=window[c];\n" +
        "        if(typeof a==='function') window[o]=function(){ mark(true); return a.apply(this,arguments); };\n" +
        "        if(typeof b==='function') window[c]=function(){ mark(false); return b.apply(this,arguments); };\n" +
        "        return typeof a==='function'||typeof b==='function';\n" +
        "      }\n" +
        "      var one=wrap('hseOpenDrawer','hseCloseDrawer');\n" +
        "      var two=wrap('openDr','closeDr');\n" +
        "      if(one||two) window.__drawerWrapped=1;\n" +
        "    }\n" +
        "    window.__shellWrapDrawer=__wrapDrawer;\n" +
        "    __wrapDrawer();\n" +
        "\n" +
        "    /* a real tap on a download link */\n" +
        "    document.addEventListener('click',function(ev){\n" +
        "      var a=null;\n" +
        "      try{ a=ev.target&&ev.target.closest?ev.target.closest('a[download]'):null; }catch(e){}\n" +
        "      if(!a) return;\n" +
        "      var href=a.getAttribute('href')||'';\n" +
        "      if(href.indexOf('blob:')!==0&&href.indexOf('data:')!==0) return;\n" +
        "      ev.preventDefault(); ev.stopPropagation();\n" +
        "      send(href,a.getAttribute('download')||'file','save');\n" +
        "    },true);\n" +
        "\n" +
        "    /* a scripted a.click() on a detached anchor never bubbles to document */\n" +
        "    try{\n" +
        "      var AC=HTMLAnchorElement.prototype.click;\n" +
        "      HTMLAnchorElement.prototype.click=function(){\n" +
        "        var href=this.getAttribute('href')||'';\n" +
        "        if(this.hasAttribute('download')&&(href.indexOf('blob:')===0||href.indexOf('data:')===0)){\n" +
        "          send(href,this.getAttribute('download')||'file','save'); return;\n" +
        "        }\n" +
        "        return AC.apply(this,arguments);\n" +
        "      };\n" +
        "    }catch(e){}\n" +
        "\n" +
        "    /* ---- 3) popups: print windows and file viewers, handled natively ---- */\n" +
        "    function fakeWin(){\n" +
        "      var buf=[], printed=false;\n" +
        "      function once(fn){ if(printed) return; printed=true; setTimeout(fn,0); }\n" +
        "      function flush(){\n" +
        "        var html=buf.join('');\n" +
        "        if(!html) return;\n" +
        "        var b=html.match(/src\\s*=\\s*[\"'](blob:[^\"']+)[\"']/i);\n" +
        "        if(b&&b[1]){ send(b[1],'file','open'); return; }\n" +
        "        try{ A.printHtml(html,location.href); }catch(e){ T('الطباعة مش متاحة على الجهاز ده'); }\n" +
        "      }\n" +
        "      return {\n" +
        "        document:{\n" +
        "          write:function(s){buf.push(String(s==null?'':s))},\n" +
        "          writeln:function(s){buf.push(String(s==null?'':s)+'\\n')},\n" +
        "          open:function(){}, close:function(){ once(flush) },\n" +
        "          body:null, documentElement:null,\n" +
        "          createElement:function(){return {style:{},appendChild:function(){},setAttribute:function(){}}},\n" +
        "          addEventListener:function(){}, removeEventListener:function(){}\n" +
        "        },\n" +
        "        focus:function(){}, blur:function(){}, print:function(){ once(flush) }, close:function(){},\n" +
        "        postMessage:function(){}, addEventListener:function(){}, removeEventListener:function(){},\n" +
        "        closed:false, opener:null, location:{href:'about:blank',assign:function(){},replace:function(){}}\n" +
        "      };\n" +
        "    }\n" +
        "    window.open=function(u){\n" +
        "      if(!u||u==='about:blank'||String(u).indexOf('about:')===0) return fakeWin();\n" +
        "      var nm='file';\n" +
        "      try{ nm=String(u).split('?')[0].split('/').pop()||'file'; }catch(e){}\n" +
        "      send(String(u),nm,'open');\n" +
        "      return fakeWin();\n" +
        "    };\n" +
        "\n" +
        "    /* ---- 4) the same shim inside same-origin iframes (print buttons there) ---- */\n" +
        "    try{\n" +
        "      document.addEventListener('load',function(ev){\n" +
        "        var t=ev.target;\n" +
        "        if(!t||t.tagName!=='IFRAME') return;\n" +
        "        try{ if(!t.contentWindow.__shellShim) t.contentWindow.eval(window.__shellShimSrc); }catch(e){}\n" +
        "      },true);\n" +
        "    }catch(e){}\n" +
        "\n" +
        "    /* ---- 5) things this shell cannot do: say so instead of failing quietly ---- */\n" +
        "    try{\n" +
        "      if(!window.PublicKeyCredential){\n" +
        "        var ids=/^(gwa|waOn|waYes|waNo|drWaOn|drWaOff|drLock|waBtn|bioBtn)$/;\n" +
        "        document.addEventListener('click',function(ev){\n" +
        "          var t=ev.target, n=0;\n" +
        "          while(t&&n++<4){\n" +
        "            if(t.id&&ids.test(t.id)){\n" +
        "              ev.preventDefault(); ev.stopPropagation();\n" +
        "              T('الدخول بالبصمة شغال في المتصفح بس. هنا سجّل دخولك بالإيميل والباسورد.');\n" +
        "              return;\n" +
        "            }\n" +
        "            t=t.parentNode;\n" +
        "          }\n" +
        "        },true);\n" +
        "        function hideBio(){\n" +
        "          try{\n" +
        "            var all=document.querySelectorAll('button,a,[role=button],input[type=button]');\n" +
        "            for(var i=0;i<all.length;i++){\n" +
        "              var el=all[i];\n" +
        "              var id=(el.id||'');\n" +
        "              var txt=(el.textContent||'')+' '+(el.getAttribute&&(el.getAttribute('aria-label')||''));\n" +
        "              if(/bio|finger/i.test(id)||/بصمة|بصمه/.test(txt)){\n" +
        "                if(el.style) el.style.display='none';\n" +
        "                el.setAttribute&&el.setAttribute('data-shell-hidden','1');\n" +
        "              }\n" +
        "            }\n" +
        "          }catch(e){}\n" +
        "        }\n" +
        "        var note=null, timer=null;\n" +
        "        function scan(){\n" +
        "          hideBio();\n" +
        "          try{\n" +
        "            var p=document.querySelector('input[type=password]');\n" +
        "            if(!p){ if(note){note.remove();note=null} return; }\n" +
        "            if(note&&note.isConnected&&note.parentNode) return;\n" +
        "            note=document.createElement('div');\n" +
        "            note.setAttribute('dir','rtl');\n" +
        "            note.style.cssText='font-size:12px;line-height:1.7;opacity:.75;text-align:center;margin:8px 4px 0';\n" +
        "            note.textContent='البصمة شغالة من المتصفح — افتح المنظومة من كروم.';\n" +
        "            if(p.parentNode) p.parentNode.insertBefore(note,p.nextSibling);\n" +
        "          }catch(e){}\n" +
        "        }\n" +
        "        document.addEventListener('DOMContentLoaded',scan);\n" +
        "        try{\n" +
        "          new MutationObserver(function(){ if(timer) return; timer=setTimeout(function(){timer=null;scan()},400); })\n" +
        "            .observe(document.documentElement,{childList:true,subtree:true});\n" +
        "        }catch(e){}\n" +
        "        scan();\n" +
        "      }\n" +
        "    }catch(e){}\n" +
        "  }\n" +
        "  var src='('+__shellBoot.toString()+')();';\n" +
        "  window.__shellShimSrc=src;\n" +
        "  if(!window.__shellShim){ try{ (new Function(src))(); }catch(e){} }\n" +
        "})();\n";


    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);

        root = new FrameLayout(this);
        root.setBackgroundColor(0xFF__BG__);
        web = new WebView(this);
        web.setLayoutParams(new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        web.setBackgroundColor(0xFF__BG__);
        root.addView(web);
        setContentView(root);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setSupportMultipleWindows(false);
        s.setJavaScriptCanOpenWindowsAutomatically(false);
        s.setUseWideViewPort(false);
        s.setLoadWithOverviewMode(false);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setTextZoom(100);

        web.addJavascriptInterface(new Bridge(), "AndroidApp");
        web.addJavascriptInterface(new PushBridge(), "HSEPushNative");
        web.addJavascriptInterface(new UpdateBridge(), "HSEUpdate");
        web.addJavascriptInterface(new UiBridge(), "HSEUI");
        web.setWebViewClient(new ShellClient());
        web.setWebChromeClient(new ShellChrome());
        web.setDownloadListener(new ShellDownload());

        applyInsets();
        needCacheClear = isNewBuild();
        maybeShowPermissionIntro();

        pendingUrl = state == null ? pushUrl(getIntent()) : null;
        HsePush.createChannels(this);
        PushJob.schedule(this);
        askNotifPermission();
        HsePush.ensureService(this);

        HseUpdate.cleanup(this);
        HseUpdate.onChange = new Runnable() {
            public void run() {
                final WebView w = web;
                if (w == null) return;
                w.post(new Runnable() {
                    public void run() {
                        w.evaluateJavascript(
                                "window.__shellUpdateReady&&window.__shellUpdateReady()", null);
                    }
                });
            }
        };
        HseUpdate.check(this, false);

        if (state != null) {
            web.restoreState(state);
        } else {
            web.loadUrl(START_URL);
        }
    }

    private static String pushUrl(Intent i) {
        if (i == null) return null;
        String u = i.getStringExtra("push_url");
        return u == null || u.length() == 0 ? null : u;
    }

    private void askNotifPermission() {
        if (Build.VERSION.SDK_INT < 33) return;
        try {
            if (checkSelfPermission("android.permission.POST_NOTIFICATIONS")
                    != PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, REQ_NOTIF);
            }
        } catch (Throwable ignored) {
        }
    }

    /** Called from the web panel: asks for the notification permission and reports back. */
    String requestPushPermission() {
        if (HsePush.permissionGranted(this)) return "granted";
        askNotifPermission();
        return "asked";
    }

    private void reportPushPermission() {
        final String st = HsePush.permissionGranted(this) ? "granted" : "denied";
        if ("granted".equals(st)) HsePush.ensureService(this);
        final WebView w = web;
        if (w == null) return;
        w.post(new Runnable() {
            public void run() {
                w.evaluateJavascript("window.__hsePushPerm&&window.__hsePushPerm("
                        + JSONObject.quote(st) + ")", null);
            }
        });
    }

    /** A notification tap carries the screen to open (#permits, #risk ...). */
    private void openPushTarget(WebView view, String target) {
        if (view == null || target == null) return;
        String t = target.trim();
        if (t.startsWith("#")) t = t.substring(1);
        if (t.length() == 0) return;
        try {
            view.evaluateJavascript("try{location.hash=" + JSONObject.quote(t) + "}catch(e){}", null);
        } catch (Throwable ignored) {
        }
    }

    /**
     * Before the web app calls HSEPushNative.setSession, take the session it
     * already keeps in localStorage, so notifications work without a web change.
     */
    private void harvestSession(WebView view) {
        if (!HsePush.needsSession(this)) return;
        String key = HsePush.SESSION_KEY;
        if (key == null || key.length() == 0) return;
        try {
            view.evaluateJavascript(
                    "(function(){try{return localStorage.getItem(" + JSONObject.quote(key)
                            + ")||''}catch(e){return ''}})()",
                    new ValueCallback<String>() {
                        public void onReceiveValue(String v) {
                            HsePush.adoptSession(MainActivity.this, v);
                        }
                    });
        } catch (Throwable ignored) {
        }
    }

    /**
     * The web app may log in long after the page finished loading, and the session
     * only shows up in its storage at that moment. Re-read it a few times so the
     * poll starts by itself without waiting for the next page load.
     */
    private void harvestSessionSoon() {
        final long[] delays = {3000L, 15000L, 45000L, 120000L};
        for (final long d : delays) {
            final WebView w = web;
            if (w == null) return;
            w.postDelayed(new Runnable() {
                public void run() {
                    if (HsePush.needsSession(MainActivity.this)) harvestSession(w);
                    w.evaluateJavascript("window.__shellWrapDrawer&&window.__shellWrapDrawer()", null);
                }
            }, d);
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        openPushTarget(web, pushUrl(intent));
    }

    /**
     * The page registers a service worker that caches its own files. Inside this
     * shell those files come from the APK, so after an app update the worker would
     * keep serving the previous build's copy. Wipe the worker and its caches once
     * per new versionCode - never the app's own stored data (IndexedDB/localStorage
     * hold the user's records and must survive an update).
     */
    private boolean isNewBuild() {
        try {
            SharedPreferences sp = getSharedPreferences("shell", MODE_PRIVATE);
            long now = Build.VERSION.SDK_INT >= 28
                    ? getPackageManager().getPackageInfo(getPackageName(), 0).getLongVersionCode()
                    : getPackageManager().getPackageInfo(getPackageName(), 0).versionCode;
            long last = sp.getLong("versionCode", -1L);
            if (last != now) {
                sp.edit().putLong("versionCode", now).apply();
                return last != -1L;   /* first ever run has nothing stale to clear */
            }
        } catch (Throwable ignored) {
        }
        return false;
    }


    private static final String CLEAR_JS =
        "(async function(){try{var rs=await navigator.serviceWorker.getRegistrations();" +
        "for(var i=0;i<rs.length;i++){await rs[i].unregister();}}catch(e){}" +
        "try{var ks=await caches.keys();for(var j=0;j<ks.length;j++){await caches.delete(ks[j]);}}" +
        "catch(e){}return 'cleared';})()";

    /**
     * Android 15/16 draw edge to edge whether or not the app asks for it, so the
     * WebView would sit under the status bar, the navigation bar and the keyboard.
     * Pad the WebView by the system bars, the display cutout and the keyboard.
     */
    /**
     * The page owns the safe area. It ships viewport-fit=cover and reserves the system
     * bars itself with env(safe-area-inset-*), so the shell keeps the WebView edge to
     * edge and adds no padding anywhere: padding here as well is the doubled gap that
     * kept showing up on the phone. The numbers stay in __shellInfo for diagnosis only.
     */
    /**
     * One screen on the first launch after install: what the app needs and why, with a
     * single button that asks for them one after another. Android never lets an install
     * grant the dangerous ones, so this is the closest thing to asking at install time.
     * It shows once per install and never again.
     */
    private void maybeShowPermissionIntro() {
        final SharedPreferences sp = getSharedPreferences("shell", MODE_PRIVATE);
        if (sp.getBoolean("permDone", false)) return;
        if (Build.VERSION.SDK_INT < 23) {
            sp.edit().putBoolean("permDone", true).apply();
            return;
        }
        try {
            LinearLayout box = new LinearLayout(this);
            box.setOrientation(LinearLayout.VERTICAL);
            box.setBackgroundColor(0xFFF7F7F5);
            box.setGravity(Gravity.CENTER_HORIZONTAL);
            box.setPadding(dp(24), dp(48), dp(24), dp(24));

            TextView title = new TextView(this);
            title.setText("محتاجين الصلاحيات دي عشان التطبيق يشتغل");
            title.setTextSize(19);
            title.setGravity(Gravity.CENTER);
            title.setTextColor(0xFF16323A);
            box.addView(title);

            TextView why = new TextView(this);
            why.setText("\n• الإشعارات: عشان يوصلك تنبيه بالتصاريح والمخاطر أول ما تتنشر."
                    + "\n• الكاميرا: عشان تصوّر وتقرا كود QR من الشاشة."
                    + "\n• المايكروفون: عشان تسجّل ملاحظة صوتية بدل ما تكتب."
                    + "\n\nلو رفضت واحدة، التطبيق بيفضل شغال والباقي زي ما هو.");
            why.setTextSize(15);
            why.setTextColor(0xFF33484F);
            why.setPadding(0, dp(16), 0, dp(20));
            box.addView(why);

            Button go = new Button(this);
            go.setText("تمام، اطلبها");
            go.setTextSize(16);
            go.setOnClickListener(new View.OnClickListener() {
                public void onClick(View v) {
                    permStep = 0;
                    requestNextPerm();
                }
            });
            box.addView(go);

            root.addView(box, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            permScreen = box;
        } catch (Throwable t) {
            sp.edit().putBoolean("permDone", true).apply();
        }
    }

    private void requestNextPerm() {
        while (permStep < PERM_FLOW.length) {
            String perm = PERM_FLOW[permStep];
            if ("android.permission.POST_NOTIFICATIONS".equals(perm) && Build.VERSION.SDK_INT < 33) {
                permStep++;
                continue;
            }
            try {
                if (checkSelfPermission(perm) == PackageManager.PERMISSION_GRANTED) {
                    permStep++;
                    continue;
                }
                requestPermissions(new String[]{perm}, REQ_PERM_FLOW + permStep);
                return;
            } catch (Throwable t) {
                permStep++;
            }
        }
        finishPermFlow();
    }

    private void finishPermFlow() {
        try {
            getSharedPreferences("shell", MODE_PRIVATE).edit().putBoolean("permDone", true).apply();
            if (permScreen != null && permScreen.getParent() instanceof ViewGroup) {
                ((ViewGroup) permScreen.getParent()).removeView(permScreen);
            }
            permScreen = null;
            HsePush.ensureService(this);
            HseUpdate.check(this, true);
        } catch (Throwable ignored) {
        }
    }

    /** A permission was refused and something needs it: say why, offer the settings. */
    private void explainRefused(final String perm) {
        String what = "android.permission.CAMERA".equals(perm) ? "الكاميرا"
                : "android.permission.RECORD_AUDIO".equals(perm) ? "المايكروفون" : "الإشعارات";
        runOnUiThread(new Runnable() {
            public void run() {
                try {
                    new android.app.AlertDialog.Builder(MainActivity.this)
                            .setTitle(what + " مش مسموح")
                            .setMessage("عشان تستخدم " + what + " لازم تسمح بيه من إعدادات التطبيق.")
                            .setPositiveButton("افتح الإعدادات", new android.content.DialogInterface.OnClickListener() {
                                public void onClick(android.content.DialogInterface d, int w) {
                                    openAppSettings();
                                }
                            })
                            .setNegativeButton("مش دلوقتي", null)
                            .show();
                } catch (Throwable ignored) {
                }
            }
        });
    }

    private void openAppSettings() {
        try {
            Intent i = new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.parse("package:" + getPackageName()));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(i);
        } catch (Throwable ignored) {
        }
    }

    private void applyInsets() {
        if (root != null) root.setPadding(0, 0, 0, 0);
        if (web != null) web.setPadding(0, 0, 0, 0);
        pushShellInfo();
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }

    private int sysDimen(String name) {
        try {
            int id = getResources().getIdentifier(name, "dimen", "android");
            return id > 0 ? getResources().getDimensionPixelSize(id) : 0;
        } catch (Throwable t) {
            return 0;
        }
    }

    private String versionName() {
        try {
            return String.valueOf(getPackageManager().getPackageInfo(getPackageName(), 0).versionName);
        } catch (Throwable t) {
            return "";
        }
    }

    /**
     * What the page can read to tell which shell it runs inside and how much padding
     * the bars actually got: window.__shellVersion and window.__shellInfo (JSON).
     */
    private String shellInfoJson() {
        JSONObject o = new JSONObject();
        try {
            o.put("versionCode", HseUpdate.myCode(this));
            o.put("versionName", versionName());
            o.put("sdk", Build.VERSION.SDK_INT);
            if (web != null) {
                o.put("padT", root == null ? 0 : root.getPaddingTop());
                o.put("padB", root == null ? 0 : root.getPaddingBottom());
                o.put("padTop", root == null ? 0 : root.getPaddingTop());
                o.put("padBottom", root == null ? 0 : root.getPaddingBottom());
                o.put("padLeft", root == null ? 0 : root.getPaddingLeft());
                o.put("padRight", root == null ? 0 : root.getPaddingRight());
            }
            o.put("insT", lastInsetTop);
            o.put("insB", lastInsetBottom);
            o.put("insetTop", lastInsetTop);
            o.put("insetBottom", lastInsetBottom);
            o.put("statusBarRes", sysDimen("status_bar_height"));
            o.put("navBarRes", sysDimen("navigation_bar_height"));
            o.put("drawerOpen", drawerOpen);
        } catch (Throwable ignored) {
        }
        return o.toString();
    }

    private void pushShellInfo() {
        final WebView w = web;
        if (w == null) return;
        final String js = "window.__shellVersion=" + JSONObject.quote(versionName()) + ";"
                + "window.__shellInfo=" + JSONObject.quote(shellInfoJson()) + ";";
        w.post(new Runnable() {
            public void run() {
                try {
                    w.evaluateJavascript(js, null);
                } catch (Throwable ignored) {
                }
            }
        });
    }

    /** Rotation, keyboard shown/hidden, or the user switching navigation mode. */
    @Override
    public void onConfigurationChanged(android.content.res.Configuration cfg) {
        super.onConfigurationChanged(cfg);
        if (web == null) return;
        applyInsets();
    }

    /* ---------------- serving the bundled app ---------------- */

    private static final Map<String, String> MIME = new HashMap<>();
    static {
        MIME.put("html", "text/html");
        MIME.put("js", "application/javascript");
        MIME.put("mjs", "application/javascript");
        MIME.put("css", "text/css");
        MIME.put("json", "application/json");
        MIME.put("webmanifest", "application/manifest+json");
        MIME.put("png", "image/png");
        MIME.put("jpg", "image/jpeg");
        MIME.put("jpeg", "image/jpeg");
        MIME.put("webp", "image/webp");
        MIME.put("svg", "image/svg+xml");
        MIME.put("ico", "image/x-icon");
        MIME.put("woff", "font/woff");
        MIME.put("woff2", "font/woff2");
        MIME.put("ttf", "font/ttf");
        MIME.put("otf", "font/otf");
        MIME.put("pdf", "application/pdf");
        MIME.put("wasm", "application/wasm");
        MIME.put("txt", "text/plain");
    }

    private static String ext(String path) {
        int dot = path.lastIndexOf('.');
        int slash = path.lastIndexOf('/');
        if (dot < 0 || dot < slash) return "";
        return path.substring(dot + 1).toLowerCase(Locale.US);
    }

    private static boolean looksLikeFile(String path) {
        return ext(path).length() > 0;
    }

    private WebResourceResponse serve(InputStream in, String path) {
        String e = ext(path);
        String mime = MIME.get(e);
        if (mime == null) mime = "application/octet-stream";
        String charset = null;
        if (mime.startsWith("text/") || mime.equals("application/javascript")
                || mime.equals("application/json") || mime.equals("application/manifest+json")) {
            charset = "utf-8";
        }
        Map<String, String> headers = new HashMap<>();
        headers.put("Access-Control-Allow-Origin", "*");
        if (mime.equals("text/html")) {
            headers.put("Cache-Control", "no-cache");
        }
        return new WebResourceResponse(mime, charset, 200, "OK", headers, in);
    }

    private class ShellClient extends WebViewClient {

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri u = request.getUrl();
            if (u == null) return null;
            if (!"https".equals(u.getScheme())) return null;
            if (!HOST.equals(u.getHost())) return null;
            if (!offlineMode) return null;   /* online: let the real site answer */

            String path = u.getPath();
            if (path == null || path.length() == 0 || path.equals("/")) path = "/index.html";
            String rel = path.startsWith("/") ? path.substring(1) : path;

            try {
                return serve(getAssets().open("www/" + rel), rel);
            } catch (IOException notBundled) {
                /* a real page/asset we did not bundle: let the network answer */
                if (looksLikeFile(rel) && !rel.endsWith(".html")) return null;
                try {
                    return serve(getAssets().open("www/index.html"), "index.html");
                } catch (IOException fatal) {
                    return null;
                }
            }
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            return route(request.getUrl());
        }

        @Override
        @SuppressWarnings("deprecation")
        public boolean shouldOverrideUrlLoading(WebView view, String url) {
            return route(Uri.parse(url));
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request,
                                    android.webkit.WebResourceError error) {
            if (request != null && request.isForMainFrame() && !offlineMode) {
                offlineMode = true;
                view.post(new Runnable() {
                    public void run() { view.reload(); }
                });
            }
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            if (needCacheClear) {
                needCacheClear = false;
                view.evaluateJavascript(CLEAR_JS, new ValueCallback<String>() {
                    public void onReceiveValue(String v) {
                        /* reload once so the page is built from this APK's files */
                        view.post(new Runnable() {
                            public void run() { view.reload(); }
                        });
                    }
                });
                return;
            }
            view.evaluateJavascript(SHIM, null);
            view.evaluateJavascript("window.__shellWrapDrawer&&window.__shellWrapDrawer()", null);
            pushShellInfo();
            /* The web app keeps its own update banner (hse_upd + service-worker update),
               so the shell no longer injects shell/update.js: it compared the build
               bundled in the APK with the live build, so it announced an update right
               after a fresh APK was installed, and its button reloaded the page. */
            if (offlineMode) {
                String extra = assetText("shell/offline.js");
                if (extra.length() > 0) view.evaluateJavascript(extra, null);
            }
            String rf = assetText("shell/refresh.js");
            if (rf.length() > 0) view.evaluateJavascript(rf, null);
            String inst = assetText("shell/installer.js");
            if (inst.length() > 0) view.evaluateJavascript(inst, null);
            harvestSession(view);
            harvestSessionSoon();
            if (pendingUrl != null) {
                String u = pendingUrl;
                pendingUrl = null;
                openPushTarget(view, u);
            }
        }
    }

    private boolean route(Uri u) {
        if (u == null) return false;
        String scheme = u.getScheme() == null ? "" : u.getScheme().toLowerCase(Locale.US);
        if (scheme.equals("https") && HOST.equals(u.getHost())) return false;
        if (scheme.equals("http") || scheme.equals("https") || scheme.equals("tel")
                || scheme.equals("mailto") || scheme.equals("sms") || scheme.equals("whatsapp")
                || scheme.equals("intent")) {
            try {
                Intent i = new Intent(Intent.ACTION_VIEW, u);
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(i);
            } catch (ActivityNotFoundException e) {
                toast("مفيش تطبيق على الجهاز يفتح الرابط ده");
            }
            return true;
        }
        return false;
    }

    /* ---------------- chrome: files, mic, print ---------------- */

    private class ShellChrome extends WebChromeClient {

        @Override
        public boolean onShowFileChooser(WebView view, final ValueCallback<Uri[]> callback,
                                         final FileChooserParams params) {
            if (fileCallback != null) {
                fileCallback.onReceiveValue(null);
            }
            fileCallback = callback;
            boolean images = false;
            String[] acc = params == null ? null : params.getAcceptTypes();
            if (acc != null) {
                for (String a : acc) {
                    if (a != null && a.toLowerCase(Locale.US).contains("image")) images = true;
                }
            }
            if (images) {
                /* a photo can come from the camera or from the phone, and the page cannot
                   ask for the camera itself, so both are offered here */
                new android.app.AlertDialog.Builder(MainActivity.this)
                        .setTitle("الصورة من فين؟")
                        .setItems(new String[]{"الكاميرا", "من ملفات الجهاز"},
                                new android.content.DialogInterface.OnClickListener() {
                                    public void onClick(android.content.DialogInterface d, int which) {
                                        if (which == 0) openCamera();
                                        else openPicker(params);
                                    }
                                })
                        .setOnCancelListener(new android.content.DialogInterface.OnCancelListener() {
                            public void onCancel(android.content.DialogInterface d) {
                                if (fileCallback != null) {
                                    fileCallback.onReceiveValue(null);
                                    fileCallback = null;
                                }
                            }
                        })
                        .show();
                return true;
            }
            return openPicker(params);
        }
        @Override
        public void onPermissionRequest(final PermissionRequest request) {
            runOnUiThread(new Runnable() {
                public void run() {
                    boolean wantsAudio = false, wantsVideo = false;
                    for (String r : request.getResources()) {
                        if ("android.webkit.resource.AUDIO_CAPTURE".equals(r)) wantsAudio = true;
                        if ("android.webkit.resource.VIDEO_CAPTURE".equals(r)) wantsVideo = true;
                    }
                    java.util.ArrayList<String> grant = new java.util.ArrayList<String>();
                    if (wantsAudio && ALLOW_MIC) {
                        if (checkSelfPermission(android.Manifest.permission.RECORD_AUDIO)
                                == PackageManager.PERMISSION_GRANTED) {
                            grant.add("android.webkit.resource.AUDIO_CAPTURE");
                        } else {
                            micRequest = request;
                            requestPermissions(
                                    new String[]{android.Manifest.permission.RECORD_AUDIO}, REQ_MIC);
                            explainRefused("android.permission.RECORD_AUDIO");
                            return;
                        }
                    }
                    if (wantsVideo) {
                        if (checkSelfPermission(android.Manifest.permission.CAMERA)
                                == PackageManager.PERMISSION_GRANTED) {
                            grant.add("android.webkit.resource.VIDEO_CAPTURE");
                        } else {
                            videoRequest = request;
                            requestPermissions(
                                    new String[]{android.Manifest.permission.CAMERA}, REQ_CAMERA_PERM);
                            explainRefused("android.permission.CAMERA");
                            return;
                        }
                    }
                    if (grant.isEmpty()) {
                        request.deny();
                        return;
                    }
                    request.grant(grant.toArray(new String[0]));
                }
            });
        }

        @Override
        public void onGeolocationPermissionsShowPrompt(String origin,
                android.webkit.GeolocationPermissions.Callback callback) {
            callback.invoke(origin, false, false);
        }

    }

    private boolean openPicker(android.webkit.WebChromeClient.FileChooserParams params) {
        try {
            Intent intent = params.createIntent();
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            startActivityForResult(intent, REQ_FILE);
            return true;
        } catch (Throwable first) {
            try {
                Intent i = new Intent(Intent.ACTION_GET_CONTENT);
                i.setType("*/*");
                i.addCategory(Intent.CATEGORY_OPENABLE);
                startActivityForResult(i, REQ_FILE);
                return true;
            } catch (Throwable second) {
                if (fileCallback != null) {
                    fileCallback.onReceiveValue(null);
                    fileCallback = null;
                }
                toast("مفيش تطبيق على الجهاز يختار منه ملف");
                return false;
            }
        }
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] results) {
        super.onRequestPermissionsResult(code, perms, results);
        if (code >= REQ_PERM_FLOW && code < REQ_PERM_FLOW + 10) {
            permStep++;
            requestNextPerm();
            return;
        }
        if (code == REQ_NOTIF) {
            reportPushPermission();
            return;
        }
        if (code == REQ_CAMERA_PERM && videoRequest != null) {
            if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) {
                videoRequest.grant(new String[]{"android.webkit.resource.VIDEO_CAPTURE"});
            } else {
                videoRequest.deny();
            }
            videoRequest = null;
            return;
        }
        if (code == REQ_MIC && micRequest != null) {
            if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) {
                micRequest.grant(new String[]{"android.webkit.resource.AUDIO_CAPTURE"});
            } else {
                micRequest.deny();
            }
            micRequest = null;
        }
    }

    private void openCamera() {
        try {
            File dir = new File(getCacheDir(), "capture");
            if (!dir.exists()) dir.mkdirs();
            File f = new File(dir, "photo-" + System.currentTimeMillis() + ".jpg");
            cameraOut = Uri.parse("content://" + getPackageName() + ".files/" + f.getName());
            Intent i = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
            i.putExtra(MediaStore.EXTRA_OUTPUT, cameraOut);
            i.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            startActivityForResult(i, REQ_CAM);
        } catch (Throwable t) {
            cameraOut = null;
            toast("مش قادر أفتح الكاميرا على الجهاز ده");
            if (fileCallback != null) {
                fileCallback.onReceiveValue(null);
                fileCallback = null;
            }
        }
    }

    protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code == REQ_CAM) {
            if (fileCallback != null) {
                fileCallback.onReceiveValue(result == RESULT_OK && cameraOut != null
                        ? new Uri[]{cameraOut} : null);
                fileCallback = null;
            }
            return;
        }
        if (code != REQ_FILE || fileCallback == null) return;
        Uri[] out = null;
        if (result == RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                int n = data.getClipData().getItemCount();
                out = new Uri[n];
                for (int i = 0; i < n; i++) out[i] = data.getClipData().getItemAt(i).getUri();
            } else if (data.getData() != null) {
                out = new Uri[]{data.getData()};
            }
        }
        fileCallback.onReceiveValue(out);
        fileCallback = null;
    }


    /* ---------------- downloads: every file the app produces ---------------- */

    private class ShellDownload implements DownloadListener {
        public void onDownloadStart(String url, String userAgent, String contentDisposition,
                                    String mimeType, long contentLength) {
            if (url == null) return;
            if (url.startsWith("data:")) {
                try {
                    int comma = url.indexOf(',');
                    if (comma < 0) throw new IOException("bad data url");
                    String meta = url.substring(5, comma);
                    String mime = meta.split(";")[0];
                    if (mime == null || mime.length() == 0) mime = "application/octet-stream";
                    byte[] data = Base64.decode(url.substring(comma + 1), Base64.DEFAULT);
                    saveBytes(fileName(contentDisposition, "file"), mime, data, false);
                } catch (Throwable t) {
                    toast("مش قادر أحفظ الملف");
                }
                return;
            }
            openExternal(url);
        }
    }

    private static String fileName(String cd, String fallback) {
        String name = fallback == null ? "file" : fallback;
        if (cd != null) {
            java.util.regex.Matcher m = java.util.regex.Pattern
                    .compile("filename\\*?=(?:UTF-8'')?\"?([^\";]+)\"?").matcher(cd);
            if (m.find()) name = m.group(1);
        }
        name = name.replaceAll("[\\\\/:*?\"<>|]", "_").trim();
        if (name.length() == 0) name = "file";
        return name;
    }

    private void decodeAndStore(String name, String mime, String b64, boolean openAfter) {
        try {
            if (b64 == null || b64.length() == 0) {
                toastUi("الملف فاضي");
                return;
            }
            byte[] data = Base64.decode(b64, Base64.DEFAULT);
            saveBytes(fileName(null, name == null ? "file" : name),
                    (mime == null || mime.length() == 0) ? "application/octet-stream" : mime,
                    data, openAfter);
        } catch (Throwable t) {
            toastUi("مش قادر أحفظ الملف على الجهاز");
        }
    }

    private void saveBytes(final String name0, final String mime0, final byte[] data,
                           final boolean openAfter) {
        runOnUiThread(new Runnable() {
            public void run() {
                String name = fileName(null, name0);
                String mime = (mime0 == null || mime0.length() == 0)
                        ? "application/octet-stream" : mime0;
                try {
                    if (Build.VERSION.SDK_INT >= 29) {
                        ContentValues cv = new ContentValues();
                        cv.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
                        cv.put(MediaStore.MediaColumns.MIME_TYPE, mime);
                        cv.put(MediaStore.MediaColumns.RELATIVE_PATH,
                                Environment.DIRECTORY_DOWNLOADS + "/" + getString(R.string.app_name));
                        Uri uri = getContentResolver()
                                .insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
                        if (uri == null) throw new IOException("insert failed");
                        java.io.OutputStream os = getContentResolver().openOutputStream(uri);
                        if (os == null) throw new IOException("no stream");
                        os.write(data);
                        os.flush();
                        os.close();
                        if (openAfter) {
                            Intent i = new Intent(Intent.ACTION_VIEW);
                            i.setDataAndType(uri, mime);
                            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION
                                    | Intent.FLAG_ACTIVITY_NEW_TASK);
                            try {
                                startActivity(i);
                            } catch (ActivityNotFoundException e) {
                                toast("اتحفظ في التنزيلات: " + name);
                            }
                        } else {
                            toast("اتحفظ في مجلد التنزيلات: " + name);
                        }
                    } else {
                        File dir = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                        if (dir == null) throw new IOException("no storage");
                        if (!dir.exists()) dir.mkdirs();
                        File f = new File(dir, name);
                        FileOutputStream fo = new FileOutputStream(f);
                        fo.write(data);
                        fo.flush();
                        fo.close();
                        toast("اتحفظ في: " + f.getAbsolutePath());
                    }
                } catch (Throwable t) {
                    toast("مش قادر أحفظ الملف على الجهاز");
                }
            }
        });
    }

    private void openExternal(String url) {
        if (url == null || url.length() == 0) return;
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(i);
        } catch (Throwable t) {
            toastUi("مفيش تطبيق على الجهاز يفتح الرابط ده");
        }
    }

    private void toastUi(final String msg) {
        runOnUiThread(new Runnable() {
            public void run() {
                toast(msg);
            }
        });
    }

    /** Print a document the app built in a popup window (WebView has no popups). */
    private void printHtml(final String html, final String base) {
        if (html == null || html.length() == 0) return;
        runOnUiThread(new Runnable() {
            public void run() {
                try {
                    final WebView pv = new WebView(MainActivity.this);
                    WebSettings ps = pv.getSettings();
                    ps.setJavaScriptEnabled(false);
                    ps.setAllowFileAccess(false);
                    pv.setWebViewClient(new WebViewClient() {
                        @Override
                        public void onPageFinished(WebView v, String url) {
                            try {
                                PrintManager pm = (PrintManager) getSystemService(PRINT_SERVICE);
                                String job = getString(R.string.app_name);
                                pm.print(job, v.createPrintDocumentAdapter(job),
                                        new PrintAttributes.Builder().build());
                            } catch (Throwable t) {
                                toast("الطباعة مش متاحة على الجهاز ده");
                            }
                        }
                    });
                    printView = pv;
                    String b = (base == null || base.length() == 0) ? "about:blank" : base;
                    pv.loadDataWithBaseURL(b, html, "text/html", "utf-8", null);
                } catch (Throwable t) {
                    toast("الطباعة مش متاحة على الجهاز ده");
                }
            }
        });
    }

    private String assetText(String name) {
        if ("shell/offline.js".equals(name) && offlineJs != null) return offlineJs;
        if ("shell/update.js".equals(name) && updateJs != null) return updateJs;
        try {
            InputStream in = getAssets().open(name);
            java.io.ByteArrayOutputStream b = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) b.write(buf, 0, n);
            in.close();
            String t = b.toString("UTF-8");
            if ("shell/offline.js".equals(name)) offlineJs = t;
            else if ("shell/update.js".equals(name)) updateJs = t;
            return t;
        } catch (IOException e) {
            return "";
        }
    }

    private void reloadOnline() {
        offlineMode = false;
        runOnUiThread(new Runnable() {
            public void run() { if (web != null) web.reload(); }
        });
    }

    private void printPage() {
        runOnUiThread(new Runnable() {
            public void run() {
                try {
                    PrintManager pm = (PrintManager) getSystemService(PRINT_SERVICE);
                    String job = getString(R.string.app_name);
                    pm.print(job, web.createPrintDocumentAdapter(job),
                            new PrintAttributes.Builder().build());
                } catch (Throwable t) {
                    toast("الطباعة مش متاحة على الجهاز ده");
                }
            }
        });
    }

    public class Bridge {
        @JavascriptInterface
        public void printPage() {
            MainActivity.this.printPage();
        }

        @JavascriptInterface
        public void share(String text) {
            if (text == null) return;
            Intent i = new Intent(Intent.ACTION_SEND);
            i.setType("text/plain");
            i.putExtra(Intent.EXTRA_TEXT, text);
            try {
                startActivity(Intent.createChooser(i, getString(R.string.app_name)));
            } catch (ActivityNotFoundException ignored) {
            }
        }


        @JavascriptInterface
        public void saveBase64(String name, String mime, String b64) {
            decodeAndStore(name, mime, b64, false);
        }

        @JavascriptInterface
        public void openBase64(String name, String mime, String b64) {
            decodeAndStore(name, mime, b64, true);
        }

        @JavascriptInterface
        public void toast(String msg) {
            toastUi(msg);
        }

        @JavascriptInterface
        public void openExternal(String url) {
            MainActivity.this.openExternal(url);
        }

        @JavascriptInterface
        public void printHtml(String html, String base) {
            MainActivity.this.printHtml(html, base);
        }

        @JavascriptInterface
        public void goOnline() {
            reloadOnline();
        }

        @JavascriptInterface
        public void applyUpdate() {
            reloadOnline();
        }

        @JavascriptInterface
        public String platform() {
            return "android";
        }
    }

    /** The page reports when its side drawer opens or closes. */
    public class UiBridge {
        @JavascriptInterface
        public void drawer(boolean open) {
            drawerOpen = open;
        }


        @JavascriptInterface
        public String info() {
            return shellInfoJson();
        }

        @JavascriptInterface
        public String version() {
            return versionName();
        }
    }

    /** The three push hooks the web app calls. Nothing else in the bridge changes. */
    public class PushBridge {
        @JavascriptInterface
        public void setSession(String accessToken, String refreshToken, String companyId) {
            HsePush.setSession(MainActivity.this, accessToken, refreshToken, companyId);
        }

        @JavascriptInterface
        public void clearSession() {
            HsePush.clearSession(MainActivity.this);
        }

        @JavascriptInterface
        public String lastSeq() {
            return HsePush.lastSeqStr(MainActivity.this);
        }

        /** "granted" | "asked" (the system dialog is up; the answer arrives on
         *  window.__hsePushPerm("granted"|"denied")). */
        @JavascriptInterface
        public String requestPermission() {
            return requestPushPermission();
        }

        /** True only when a notification can really arrive right now. */
        @JavascriptInterface
        public boolean isEnabled() {
            return HsePush.isEnabled(MainActivity.this);
        }

        @JavascriptInterface
        public String state() {
            return HsePush.stateJson(MainActivity.this);
        }
    }

    /** In-app update hooks used by the injected installer banner. */
    public class UpdateBridge {
        @JavascriptInterface
        public String state() {
            return HseUpdate.stateJson(MainActivity.this);
        }

        @JavascriptInterface
        public boolean install() {
            return HseUpdate.install(MainActivity.this);
        }

        @JavascriptInterface
        public void check() {
            HseUpdate.check(MainActivity.this, true);
        }
    }

    private void toast(String msg) {
        Toast.makeText(this, msg, Toast.LENGTH_SHORT).show();
    }

    @Override
    protected void onResume() {
        super.onResume();
        HseUpdate.cleanup(this);
        HseUpdate.check(this, false);
        if (web != null) harvestSessionSoon();
    }

    /* ---------------- lifecycle ---------------- */

    @Override
    public boolean onKeyDown(int key, KeyEvent event) {
        if (key == KeyEvent.KEYCODE_BACK) {
            if (closeDrawerIfOpen()) return true;
            if (web != null && web.canGoBack()) {
                web.goBack();
                return true;
            }
        }
        return super.onKeyDown(key, event);
    }

    @Override
    public void onBackPressed() {
        if (closeDrawerIfOpen()) return;
        if (web != null && web.canGoBack()) {
            web.goBack();
            return;
        }
        super.onBackPressed();
    }

    /**
     * Back closes the side drawer before anything else. The page's own functions are
     * used when present; when the page has none, nothing happens and back behaves as
     * it always did, so an older web build can never break the key.
     */
    private boolean closeDrawerIfOpen() {
        if (!drawerOpen) return false;
        drawerOpen = false;
        if (web != null) {
            web.evaluateJavascript(
                    "try{if(typeof hseCloseDrawer==='function'){hseCloseDrawer();}" +
                    "else if(typeof closeDr==='function'){closeDr();}}catch(e){}", null);
        }
        return true;
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        if (web != null) web.saveState(out);
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            web.setWebChromeClient(null);
            web.destroy();
        }
        super.onDestroy();
    }
}
