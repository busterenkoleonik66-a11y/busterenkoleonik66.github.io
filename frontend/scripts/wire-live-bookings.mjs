import { readFileSync, writeFileSync } from "node:fs";

const path = new URL("../app.js", import.meta.url);
let bundle = readFileSync(path, "utf8");
function replace(before, after) {
  if (!bundle.includes(before)) throw new Error(`Missing bundle fragment: ${before}`);
  bundle = bundle.replace(before, after);
}

const homeHook = bundle.slice(bundle.indexOf("function _T(){"), bundle.indexOf("function $T(){"));
replace(homeHook, `function useQrbixAvailability(zone, date, time, hours) {
  const live = window.qrbixAvailability;
  const key = zone ? JSON.stringify([zone, date, time, hours]) : "home";
  const snapshot = ft.useSyncExternalStore(live.subscribe, live.snapshot);
  ft.useEffect(() => live.select(key, zone, date, time, hours), [live, key, zone, date, time, hours]);
  return snapshot?.key === key ? snapshot : null;
}
function _T(){return useQrbixAvailability()}`);
replace('children:a??"··"', 'children:a?.free??"—"');
replace('children:["/",oa.totalPcs]', 'children:["/",a?.total??"—"]');

const selectionStart = bundle.indexOf('b=ma(F=>F.bookings),H=ma(F=>F.nick),V=Qt(i),z=');
const selectionEnd = bundle.indexOf(',M=BT(W.price', selectionStart);
if (selectionStart < 0 || selectionEnd < 0) throw new Error("Missing booking selection");
bundle = bundle.slice(0, selectionStart) + `H=ma(F=>F.nick),V=Qt(i),live=useQrbixAvailability(r,V,d,p),z=F=>live?.busy.has(F)===true,W=qr[r]` + bundle.slice(selectionEnd);
replace('children:[f.jsx("span",{className:to[r],children:A}),"/",N.length," вільно"]', 'children:[f.jsx("span",{className:to[r],children:live?.free??"—"}),"/",live?.total??"—"," вільно"]');
replace('[298,170,"up"]', '[274,170,"up"],[322,170,"up"]');
replace('{id:"X01",zone:"vr",x:298,y:240,w:70,h:14,face:"up"}', '{id:"X01",zone:"vr",x:273,y:240,w:40,h:14,face:"up"},{id:"X02",zone:"vr",x:320,y:240,w:40,h:14,face:"up"}');

replace('cancelBooking(a){Sc({bookings:Ke.bookings.map(r=>r.id===a?{...r,status:"declined",note:"Скасовано гравцем"}:r)})}', 'cancelBooking(a){Sc({bookings:Ke.bookings.filter(r=>r.id!==a)})}');
replace('function RV(){const', `function useQrbixBookings() {
  ft.useEffect(() => {
    let active = true;
    let request = 0;
    const refresh = async () => {
      const id = ++request;
      try {
        const bookings = await window.qrbixLoadBookings?.();
        if (active && id === request && bookings) Sc({ bookings });
      } catch (error) {
        console.warn("[QRBIX] Мої бронювання:", error.message);
      }
    };
    void refresh();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, 15000);
    window.addEventListener("qrbix-bookings-changed", refresh);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("qrbix-bookings-changed", refresh);
    };
  }, []);
}
function RV(){useQrbixBookings();const`);
replace('j=i.filter(h=>h.player===c)', 'j=window.qrbixLoadBookings?i:i.filter(h=>h.player===c)');
replace('onClick:()=>{fs.cancelBooking(h.id),Se.tap(),Xr("Бронь скасовано",{description:`${h.code} · місця звільнено`})}', 'onClick:async e=>{const button=e.currentTarget;button.disabled=true;try{Se.tap();if(await window.qrbixCancelBooking(h.id)){fs.cancelBooking(h.id);window.dispatchEvent(new Event("qrbix-bookings-changed"));Xr("Бронь скасовано",{description:`${h.code} · місця звільнено`})}}finally{button.disabled=false}}');
replace('address:"вул. Залізнична, 13"', 'address:"вул. Піксельного Сяйва, 27"');
replace('Центр · друга локація: Галицька, 94 (Пасічна)', 'Демонстраційна адреса');
replace('+380 50 444 56 22', '+380 00 482 73 16');
bundle = bundle.replaceAll('Залізнична 13, ', '').replaceAll(', вул. Залізнична, 13.', '.');
replace('f.jsxs("a",{href:`tel:${oa.phone.replace(/\\s/g,"")}`,className:"rise press col-span-5', 'f.jsxs("div",{className:"rise col-span-5');
replace('children:"подзвонити"', 'children:"Демо-номер"');
replace('f.jsx("a",{href:`tel:${oa.phone.replace(/\\s/g,"")}`,"aria-label":"Подзвонити в клуб",className:"press clip-btn flex w-14 items-center justify-center bg-surface-2 text-acid",children:f.jsx(a1,{size:18})})', 'null');
writeFileSync(path, bundle);
