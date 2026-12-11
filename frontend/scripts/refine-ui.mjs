// Source for the intentional component changes to the supplied compiled UI.
import {readFileSync,writeFileSync} from 'node:fs';
const path=new URL('../app.js',import.meta.url);
let bundle=readFileSync(path,'utf8');
function component(name,source){
  const start=bundle.indexOf(`function ${name}(`);
  if(start<0) throw new Error(`Missing component ${name}`);
  let end=bundle.indexOf('function ',start+9);
  const constants=bundle.indexOf('const ',start+9);
  // Components followed by module constants need a balanced function boundary.
  let depth=0,quote='',escape=false,finish=-1;
  const open=bundle.indexOf('{',start);
  for(let i=open;i<bundle.length;i++){
    const c=bundle[i];
    if(quote){if(escape)escape=false;else if(c==='\\')escape=true;else if(c===quote)quote='';continue;}
    if(c==='"'||c==="'"||c==='`'){quote=c;continue;}
    if(c==='{')depth++;if(c==='}'&&--depth===0){finish=i+1;break;}
  }
  if(finish<0)throw new Error('Unclosed component');
  bundle=bundle.slice(0,start)+source+bundle.slice(finish);
}
// Use a parser to find original boundaries, since parameter destructuring has braces.
// The three target components have no destructured parameters.
component('lV', `function lV(){
 const [active,setActive]=ft.useState(0),drag=ft.useRef(null);
 return f.jsxs("section",{className:"mt-10 qrbix-bonuses",children:[
 f.jsx("div",{className:"px-4",children:f.jsx(Xn,{index:"01",title:"Бонуси",aside:f.jsx("span",{className:"qrbix-carousel-count",children:(active+1)+" / "+Gp.length})})}),
 f.jsx("div",{className:"qrbix-promos",role:"region","aria-label":"Бонуси — гортай свайпом або клавішами зі стрілками",tabIndex:0,
 onScroll:e=>{const el=e.currentTarget,step=(el.firstElementChild?.getBoundingClientRect().width||1)+12;setActive(Math.min(Gp.length-1,Math.max(0,Math.round(el.scrollLeft/step))))},
 onPointerDown:e=>{if(e.pointerType!=="mouse"||e.button!==0)return;drag.current={x:e.clientX,left:e.currentTarget.scrollLeft};e.currentTarget.style.scrollSnapType="none";e.currentTarget.setPointerCapture(e.pointerId)},
 onPointerMove:e=>{if(!drag.current)return;e.currentTarget.scrollLeft=drag.current.left-(e.clientX-drag.current.x)},
 onPointerUp:e=>{drag.current=null;e.currentTarget.style.scrollSnapType="";if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId)},
 onPointerCancel:e=>{drag.current=null;e.currentTarget.style.scrollSnapType=""},
 onKeyDown:e=>{if(e.key!=="ArrowRight"&&e.key!=="ArrowLeft")return;e.preventDefault();const el=e.currentTarget;el.scrollBy({left:(e.key==="ArrowRight"?1:-1)*((el.firstElementChild?.getBoundingClientRect().width||1)+12),behavior:"smooth"})},
 children:Gp.map((a,r)=>f.jsx(cV,{promo:a,i:r},a.id))}),
 f.jsx("div",{className:"qrbix-carousel-dots","aria-hidden":true,children:Gp.map((a,i)=>f.jsx("span",{className:i===active?"is-active":""},a.id))})]})}
`);
component('dV',`function dV(){
 const colors={standard:"#c99aff",vip:"#edb9ff",racing:"#57e5ef",ps5:"#75caff",vr:"#b69aff",lounge:"#f29ce0"};
 return f.jsxs("section",{className:"mt-10 px-4 qrbix-pricing",children:[
 f.jsx(Xn,{index:"02",title:"Прайс",aside:"за 1 місце / година"}),
 f.jsx("div",{className:"qrbix-price-list",children:Kv.map((zone,i)=>f.jsxs(Yn,{to:"/booking",search:{zone:zone.id},className:"qrbix-price-card",style:{"--zone-accent":colors[zone.id]},children:[
 f.jsxs("div",{className:"qrbix-price-copy",children:[f.jsxs("div",{className:"qrbix-price-heading",children:[f.jsx("span",{className:"qrbix-zone-name",children:zone.name}),f.jsx("span",{className:"qrbix-zone-hall",children:zone.hall})]}),f.jsx("p",{className:"qrbix-zone-specs",children:zone.specs.map(s=>s.value).join(" · ")})]}),
 f.jsxs("div",{className:"qrbix-price-value",children:[f.jsxs("span",{children:[zone.price,f.jsx("small",{children:" ₴"})]}),f.jsx("span",{className:"qrbix-price-unit",children:"за годину"})]}),
 f.jsx("span",{className:"qrbix-price-arrow","aria-hidden":true,children:f.jsx(yo,{size:16})})]},zone.id))})]})}
`);
component('pV',`function pV(){return f.jsx("footer",{className:"qrbix-footer",children:"QRBIX © 2026"})}`);
bundle=bundle.replace('rise w-[78%] shrink-0 snap-start','rise qrbix-promo shrink-0 snap-start');
const newbie='f.jsx(Fi,{label:"Новачок",children:f.jsxs("label",{className:"flex items-center gap-2",children:[f.jsx("input",{type:"checkbox",checked:fv,onChange:e=>setFv(e.target.checked),style:{accentColor:"#a78bfa"}}),f.jsx("span",{children:fv?`перший візит · +1 год до ${jo(d,p+1)}`:"це мій перший візит"})]})}),';
bundle=bundle.replace(newbie,'').replace('[fv,setFv]=ft.useState(!0)','[fv,setFv]=ft.useState(!1)');
bundle=bundle.replace('f.jsx("span",{className:"text-acid",children:".if"})','null');
bundle=bundle.replace(/f\.jsx\("p",\{className:"absolute right-1 top-28[^}]+children:"\.if"\}\)/,'null');
bundle=bundle.replaceAll('QRBIX.if','QRBIX').replaceAll('QRBIX.IF','QRBIX');
writeFileSync(path,bundle);
