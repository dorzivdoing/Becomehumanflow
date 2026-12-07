import { createClientFromRequest } from 'npm:@base44/sdk@0.8.25';
import { Resend } from 'npm:resend@4.0.0';

const OWNER_EMAIL = 'dorzivbio@gmail.com';
const WINDOW_MS = 60 * 60 * 1000;
const MAX_PER_WINDOW = 5;
const recentCalls = new Map();

function isRateLimited(key) {
  const now = Date.now();
  const recent = (recentCalls.get(key) || []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= MAX_PER_WINDOW) {
    recentCalls.set(key, recent);
    return true;
  }
  recent.push(now);
  recentCalls.set(key, recent);
  if (recentCalls.size > 5000) recentCalls.clear();
  return false;
}

// Single line, no control characters: keeps user text out of mail headers.
function singleLine(value, max) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function multiline(value, max) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, max);
}

export default async function (req) {
  try {
    createClientFromRequest(req);
    const body = await req.json().catch(() => ({}));

    const name = singleLine(body.name, 100);
    const phone = singleLine(body.phone, 30);
    const email = singleLine(body.email, 254);
    const message = multiline(body.message, 5000);

    if (!name || !phone) {
      return Response.json({ success: false, error: 'נא למלא שם וטלפון' }, { status: 400 });
    }
    if (!/^\+?[0-9]{7,15}$/.test(phone.replace(/[\s\-()]/g, ''))) {
      return Response.json({ success: false, error: 'מספר טלפון לא תקין' }, { status: 400 });
    }
    if (email && !/^[^\s@<>]+@[^\s@<>]+\.[A-Za-z]{2,}$/.test(email)) {
      return Response.json({ success: false, error: 'כתובת אימייל לא תקינה' }, { status: 400 });
    }

    const ip =
      (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() ||
      req.headers.get('x-real-ip') ||
      'unknown';
    if (isRateLimited(ip)) {
      return Response.json({ success: false, error: 'נשלחו יותר מדי פניות. נא לנסות שוב מאוחר יותר.' }, { status: 429 });
    }

    const resend = new Resend(Deno.env.get('RESEND_API_KEY'));

    // Notification to Dor — fixed recipient, fixed subject.
    await resend.emails.send({
      from: 'onboarding@resend.dev',
      to: OWNER_EMAIL,
      subject: 'פנייה חדשה מהאתר',
      text: `שם: ${name}\nטלפון: ${phone}\nאימייל: ${email || 'לא הוזן'}\n\nהודעה:\n${message || 'לא הוזנה הודעה'}`,
    });

    // Confirmation to the sender, if they left an address.
    if (email) {
      await resend.emails.send({
        from: 'onboarding@resend.dev',
        to: email,
        subject: 'הפנייה שלך התקבלה',
        text: `שלום ${name},\n\nהפנייה שלך התקבלה. אצור קשר בהקדם.\n\nדור זיו\nפסיכותרפיה גופנית`,
      });
    }

    return Response.json({ success: true });
  } catch (error) {
    console.error('sendContactEmail failed:', error);
    return Response.json({ success: false, error: 'שליחה נכשלה, נא לנסות שוב מאוחר יותר' }, { status: 500 });
  }
}