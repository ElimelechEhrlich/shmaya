// src/utils/guessDeviceName.ts
// ניחוש שם התחלתי למכשיר, לשלב הקוד בכניסה. העובד יכול לשנות אותו — הניחוש לא אמין:
// Chrome בטלפון במצב "אתר למחשב" מדווח שהוא מחשב Linux. לכן בודקים גם מסך מגע,
// ואם הדפדפן תומך (Chrome/Edge) — גם את דגם המכשיר (User-Agent Client Hints).

interface UAData {
  mobile?: boolean;
  platform?: string;
  getHighEntropyValues?: (hints: string[]) => Promise<{ model?: string; platform?: string }>;
}

export async function guessDeviceName(): Promise<string> {
  const ua = navigator.userAgent;
  const touch = (navigator.maxTouchPoints ?? 0) > 0;
  const shortSide = Math.min(window.screen.width, window.screen.height);
  const uaData = (navigator as Navigator & { userAgentData?: UAData }).userAgentData;

  let model = '';
  try {
    const hints = await uaData?.getHighEntropyValues?.(['model']);
    model = (hints?.model ?? '').trim();
  } catch { /* not supported */ }

  const browser = /Edg\//.test(ua) ? 'Edge' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /Chrome\//.test(ua) ? 'Chrome'
    : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : '';

  let kind: string;
  if (/iPhone/.test(ua)) kind = 'אייפון';
  else if (/iPad/.test(ua) || (/Macintosh/.test(ua) && touch)) kind = 'אייפד';
  else if (/Android/.test(ua) || (/Linux/.test(ua) && touch) || uaData?.mobile) kind = shortSide <= 600 ? 'טלפון אנדרואיד' : 'טאבלט אנדרואיד';
  else if (/Windows/.test(ua)) kind = 'מחשב Windows';
  else if (/Mac OS X/.test(ua)) kind = 'מחשב Mac';
  else if (/Linux/.test(ua)) kind = 'מחשב Linux';
  else kind = 'מכשיר';

  const parts = [kind, model, browser].filter(Boolean);
  return parts.length > 1 ? `${parts[0]} (${parts.slice(1).join(', ')})` : parts[0];
}
