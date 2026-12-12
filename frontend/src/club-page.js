const defaults = {address:"вул. Піксельного Сяйва, 27",metro:"Демонстраційна адреса",hoursNote:"Щодня, без вихідних",phone:"+380 00 482 73 16",showHours:true,promos:[{id:"free-hour",tag:"Перший візит",big:"+1 год",title:"Година в подарунок",text:"Перший раз у QRBIX? Забронюй будь-яку послугу — і отримай +1 годину безкоштовно.",tone:"signal"},{id:"gta6",tag:"Новинка",big:"GTA 6",title:"Новинка на PlayStation 5",text:"Нова гра на наших PlayStation 5. Забронюй консоль і грай одним із перших.",tone:"ice"}]};

export const hourText = hour => String(hour).padStart(2, "0") + ":00";

export function clubPage(settings = {}) {
  let raw = settings.workingHours;
  if (typeof raw === "string") {
    try { raw = JSON.parse(raw); } catch { raw = null; }
  }
  const start = Number(raw?.open?.split?.(":")[0] ?? 10);
  const end = raw?.close === "00:00" ? 24 : Number(raw?.close?.split?.(":")[0] ?? 22);
  const valid = Number.isInteger(start) && Number.isInteger(end) && start >= 0 && start < end && end <= 24;
  const open = valid ? start : 10;
  const close = valid ? end : 22;
  const home = raw?.home ?? defaults;
  return {
    open, close, hours: hourText(open) + " – " + hourText(close),
    address: String(home.address ?? ""), metro: String(home.metro ?? ""),
    phone: String(home.phone ?? ""), hoursNote: String(home.hoursNote ?? ""),
    showHours: home.showHours !== false,
    promos: Array.isArray(home.promos) ? home.promos.filter(p => p && typeof p.title === "string") : [],
    enabled: settings.bookingEnabled !== false,
    min: settings.minHours ?? 1, max: settings.maxHours ?? 12, days: settings.maxDaysAhead ?? 30,
  };
}

export function timeOptions(page, rate, choice, duration) {
  const min = Math.max(1, page.min, rate?.minHours ?? 1);
  const max = Math.min(page.max, rate?.maxHours ?? 24);
  const times = Array.from({length: max < min ? 0 : page.close - page.open - min + 1}, (_, i) => hourText(page.open + i));
  const time = times.includes(choice) ? choice : times[0] ?? hourText(page.open);
  const limit = Math.min(max, page.close - Number(time.split(":")[0]));
  const durations = Array.from({length: limit - min + 1}, (_, i) => i + min);
  return {times, time, durations, hours: Math.max(min, Math.min(duration, limit))};
}
