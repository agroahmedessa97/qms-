#!/usr/bin/env python3
"""Generate the two Android projects (hse/ and qms/) from the shell sources in this folder.

    python3 make_projects.py            # builds ./hse and ./qms
    WWW=/path/to/app python3 make_projects.py   # also bundles a copy of the web app

Without WWW the app still works (it loads the live site first); it just has no
bundled offline fallback.
"""
import os
import re
import shutil

KIT = os.path.dirname(os.path.abspath(__file__))
WWW = os.environ.get("WWW", "")
ONLY = [x for x in (os.environ.get("APPS_ONLY") or "").replace(" ", ",").split(",") if x]

APPS = [
    {"key": "hse", "pkg": "com.agroahmedessa.hse", "host": "hse-app-8jr.pages.dev",
     "bg": "165A4A", "mic": True,
     "sb_url": "https://xruxhqjcteaifgevwasr.supabase.co",
     "sb_key": "sb_publishable_FZOqct9wTRV29l0QlEEgQA_DnHXu4r0",
     "rpc": "hse_notifs_poll", "session_key": "hse_sb_session",
     "feed": "https://raw.githubusercontent.com/agroahmedessa97/hse/main/version.json"},
    {"key": "qms", "pkg": "com.agroahmedessa.qms", "host": "qms-app-6gm.pages.dev",
     "bg": "0E4F3C", "mic": True,
     "sb_url": "https://dzfimacaatxmhsbznbgi.supabase.co",
     "sb_key": "sb_publishable_Nt72qJDvee05TR6DBCJmzA_OtXKpjZb",
     "rpc": "", "session_key": "",
     "feed": "https://raw.githubusercontent.com/agroahmedessa97/qms-/main/version.json"},
]

STUB = """<!doctype html>
<html lang="ar" dir="rtl"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>محتاج اتصال بالنت</title>
<body style="font-family:system-ui;padding:40px;text-align:center;color:#333">
<h2>محتاج اتصال بالنت</h2>
<p>النسخة دي مش فيها نسخة محفوظة من التطبيق. اتصل بالنت وافتحه تاني.</p>
</body></html>
"""


def write(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)


def main():
    for app in APPS:
        if ONLY and app["key"] not in ONLY:
            continue
        root = os.path.join(KIT, app["key"])
        if os.path.isdir(root):
            shutil.rmtree(root)
        src = os.path.join(root, "src", *app["pkg"].split("."))
        os.makedirs(src, exist_ok=True)

        # the bundled build string comes from the web app's own index.html
        idx = ""
        if WWW:
            try:
                idx = open(os.path.join(WWW, app["key"], "index.html"), encoding="utf-8",
                           errors="ignore").read()
            except OSError:
                idx = ""
        m = (re.search(r"(hse-\d{4}-\d{2}-\d{2}-v\d+)", idx)
             or re.search(r"QMS_BUILD\s*=\s*'([^']+)'", idx)
             or re.search(r"(\d{4}-\d{2}-\d{2}-\d{2,4})", idx))
        bundled = m.group(1) if m else ""

        java = open(os.path.join(KIT, "MainActivity.java"), encoding="utf-8").read()
        java = (java.replace("__PKG__", app["pkg"])
                    .replace("__HOST__", app["host"])
                    .replace("__ALLOW_MIC__", "true" if app["mic"] else "false")
                    .replace("__BG__", app["bg"])
                    .replace("__BUNDLED_BUILD__", bundled))
        write(os.path.join(src, "MainActivity.java"), java)

        # the push classes: same sources for both apps, per-app endpoints
        push = open(os.path.join(KIT, "HsePush.java"), encoding="utf-8").read()
        push = (push.replace("__PKG__", app["pkg"])
                    .replace("__SUPABASE_URL__", app["sb_url"])
                    .replace("__SUPABASE_KEY__", app["sb_key"])
                    .replace("__PUSH_RPC__", app["rpc"])
                    .replace("__SB_SESSION_KEY__", app["session_key"]))
        write(os.path.join(src, "HsePush.java"), push)
        for name in ("PushService.java", "PushJob.java", "BootReceiver.java", "ApkProvider.java"):
            text = open(os.path.join(KIT, name), encoding="utf-8").read()
            write(os.path.join(src, name), text.replace("__PKG__", app["pkg"]))

        upd = open(os.path.join(KIT, "HseUpdate.java"), encoding="utf-8").read()
        write(os.path.join(src, "HseUpdate.java"),
              upd.replace("__PKG__", app["pkg"]).replace("__UPDATE_FEED__", app["feed"]))

        man = open(os.path.join(KIT, "AndroidManifest.xml"), encoding="utf-8").read()
        man = man.replace("__PKG__", app["pkg"])
        man = man.replace("__MIC_PERMISSION__",
                          '    <uses-permission android:name="android.permission.RECORD_AUDIO" />'
                          if app["mic"] else "")
        write(os.path.join(root, "AndroidManifest.xml"), man)

        # res/ (values + launcher icons) ships ready-made next to this script
        shutil.copytree(os.path.join(KIT, "res", app["key"]), os.path.join(root, "res"))

        shell_dir = os.path.join(root, "assets", "shell")
        os.makedirs(shell_dir, exist_ok=True)
        for js in ("offline.js", "update.js", "installer.js", "refresh.js"):
            shutil.copy(os.path.join(KIT, "shell", js), os.path.join(shell_dir, js))

        www_out = os.path.join(root, "assets", "www")
        if WWW and os.path.isdir(os.path.join(WWW, app["key"])):
            shutil.copytree(os.path.join(WWW, app["key"]), www_out)
            n = sum(len(f) for _, _, f in os.walk(www_out))
            print(app["key"], "bundled build:", bundled or "(unknown)", "| www files:", n)
        else:
            write(os.path.join(www_out, "index.html"), STUB)
            print(app["key"], "no WWW copy given - offline fallback is a placeholder page")


if __name__ == "__main__":
    main()
