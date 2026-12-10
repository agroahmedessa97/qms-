/* منظومة إدارة الجودة — دالة إرسال Web Push (qms-push)
   نفس دور hse-push في منظومة السلامة، لكن على مشروع الجودة:
   - بتتحقق من هيدر x-push-key (نفس السر اللي في vault باسم qms_push_key)
   - بتقرأ اشتراكات الأجهزة من qms_push_subs وبتشيل أي اشتراك ميت (404/410)
   - بتحترم إعدادات كل مستخدم في qms_notif_prefs (لو النوع مقفول عنده ماتبعتلوش)
   - نفس مفاتيح VAPID العامة للمنظومتين، فالاشتراك واحد والـservice worker واحد

   الأسرار المطلوبة في المشروع (مش في الكود):
     VAPID_PUBLIC_KEY   المفتاح العام
     VAPID_PRIVATE_KEY  المفتاح الخاص
     PUSH_KEY           نفس قيمة hse_push_key (بتتقارن مع الهيدر)
     SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY  (موجودين تلقائيًا)
*/
import webpush from 'npm:web-push@3.6.7';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type,x-push-key',
  'Access-Control-Allow-Methods': 'POST,OPTIONS',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);

  const PUB = Deno.env.get('VAPID_PUBLIC_KEY') || '';
  const PRIV = Deno.env.get('VAPID_PRIVATE_KEY') || '';
  const PUSH_KEY = Deno.env.get('PUSH_KEY') || PRIV;
  const SB = Deno.env.get('SUPABASE_URL') || '';
  const SRV = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';

  if (!PUB || !PRIV || !SB || !SRV) return json({ error: 'missing env' }, 500);

  const got = req.headers.get('x-push-key') || '';
  if (!PUSH_KEY || got !== PUSH_KEY) return json({ error: 'bad key' }, 401);

  let body: any = {};
  try { body = await req.json(); } catch (_) { return json({ error: 'bad json' }, 400); }
  const company = String(body.company_id || '');
  if (!company) return json({ error: 'no company' }, 400);

  webpush.setVapidDetails('mailto:qms@instinct.local', PUB, PRIV);

  const h = { apikey: SRV, Authorization: `Bearer ${SRV}` };

  // الاشتراكات + إعدادات المستخدم
  const subsRes = await fetch(
    `${SB}/rest/v1/qms_push_subs?company_id=eq.${company}&select=endpoint,p256dh,auth,user_id,fail_count`,
    { headers: h },
  );
  if (!subsRes.ok) return json({ error: 'subs', detail: await subsRes.text() }, 500);
  const subs: any[] = await subsRes.json();

  const kind = body.kind ? String(body.kind) : '';
  let allowed = new Set<string>(subs.map((s) => s.user_id));
  if (kind) {
    const prefRes = await fetch(
      `${SB}/rest/v1/qms_notif_prefs?company_id=eq.${company}&kind=eq.${encodeURIComponent(kind)}&select=user_id,enabled`,
      { headers: h },
    );
    if (prefRes.ok) {
      const prefs: any[] = await prefRes.json();
      const off = new Set(prefs.filter((p) => p.enabled === false).map((p) => p.user_id));
      allowed = new Set([...allowed].filter((u) => !off.has(u)));
    }
  }

  const payload = JSON.stringify({
    title: String(body.title || 'منظومة إدارة الجودة'),
    body: String(body.body || ''),
    url: String(body.url || '#notif'),
    tag: String(body.tag || kind || 'qms'),
    kind,
  });

  let sent = 0, failed = 0, gone = 0;
  for (const s of subs) {
    if (!allowed.has(s.user_id)) continue;
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        payload,
        { TTL: 3600, urgency: kind === 'risk_high' || kind === 'rec_nc' || kind === 'rec_deleted' ? 'high' : 'normal' },
      );
      sent++;
      await fetch(`${SB}/rest/v1/qms_push_subs?endpoint=eq.${encodeURIComponent(s.endpoint)}`, {
        method: 'PATCH', headers: { ...h, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
        body: JSON.stringify({ last_ok_at: new Date().toISOString(), fail_count: 0 }),
      });
    } catch (e: any) {
      const code = e?.statusCode || 0;
      if (code === 404 || code === 410) {
        gone++;
        await fetch(`${SB}/rest/v1/qms_push_subs?endpoint=eq.${encodeURIComponent(s.endpoint)}`, {
          method: 'DELETE', headers: { ...h, Prefer: 'return=minimal' },
        });
      } else {
        failed++;
        await fetch(`${SB}/rest/v1/qms_push_subs?endpoint=eq.${encodeURIComponent(s.endpoint)}`, {
          method: 'PATCH', headers: { ...h, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
          body: JSON.stringify({ fail_count: (s.fail_count || 0) + 1 }),
        });
      }
    }
  }
  return json({ sent, failed, gone, subs: subs.length });
});
