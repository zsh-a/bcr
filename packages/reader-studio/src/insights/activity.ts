const key = "bcr.reader.activity";
const date = new Intl.DateTimeFormat("sv-SE");

function readDays(): Record<string, number> {
  try {
    const days = JSON.parse(localStorage.getItem(key) ?? "{}");
    return Object.fromEntries(
      Object.entries(days).filter(([, v]) => Number.isSafeInteger(v) && Number(v) > 0),
    ) as Record<string, number>;
  } catch {
    return {};
  }
}

export function recordReadingMinute(minute: number) {
  const days = readDays();
  const today = date.format(new Date());
  // Store last minute alongside counts to deduplicate rapid book switches.
  if (days.last === minute) return;
  days.last = minute;
  days[today] = (days[today] ?? 0) + 1;
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 91);
  const min = date.format(cutoff);
  for (const d of Object.keys(days)) if (d < min) delete days[d];
  try {
    localStorage.setItem(key, JSON.stringify(days));
  } catch {
    /* Optional local statistics. */
  }
}

export function activity() {
  const counts = readDays(),
    today = new Date();
  return Array.from({ length: 84 }, (_, i) => {
    const day = new Date(today);
    day.setDate(today.getDate() - 83 + i);
    const label = date.format(day);
    return { label, count: counts[label] ?? 0 };
  });
}
