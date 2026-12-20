// Daily request counter in KV. The day rolls over at midnight US Eastern.
const NY_DATE = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' });

export function dayKey(now) {
  return NY_DATE.format(now);
}

export async function takeSlot(kv, now, cap) {
  const key = `count:${dayKey(now)}`;
  const used = Number((await kv.get(key)) ?? 0);
  if (used >= cap) return false;
  await kv.put(key, String(used + 1), { expirationTtl: 172800 });
  return true;
}
