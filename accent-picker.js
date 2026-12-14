/* Money Reboot rainbow accent picker — local display preference only. */
(() => {
"use strict";
const KEY="mr-accent-color-v1",DEFAULT="#25e39a";
const root=document.documentElement,actions=document.querySelector("#mr-top-account-actions");
if(!actions || document.querySelector("#mr-theme-open"))return;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const valid=v=>typeof v==="string"&&/^#[0-9a-f]{6}$/i.test(v);
const hexRgb=v=>[1,3,5].map(i=>parseInt(v.slice(i,i+2),16));
function toHsl(rgb){
 const [r,g,b]=rgb.map(v=>v/255),hi=Math.max(r,g,b),lo=Math.min(r,g,b),d=hi-lo,l=(hi+lo)/2;
 if(!d)return [0,0,l];
 const s=d/(1-Math.abs(2*l-1));
 const h=(hi===r?((g-b)/d)%6:hi===g?(b-r)/d+2:(r-g)/d+4)*60;
 return [(h+360)%360,s,l];
}
function toHex(h,s,l,alpha=""){
 h=(h+360)%360;s=clamp(s,0,1);l=clamp(l,0,1);
 const c=(1-Math.abs(2*l-1))*s,x=c*(1-Math.abs(h/60%2-1)),m=l-c/2;
 const v=h<60?[c,x,0]:h<120?[x,c,0]:h<180?[0,c,x]:h<240?[0,x,c]:h<300?[x,0,c]:[c,0,x];
 return "#"+v.map(a=>Math.round((a+m)*255).toString(16).padStart(2,"0")).join("")+alpha;
}
function parseToken(token){
 const raw=token.slice(1);
 if(![3,4,6,8].includes(raw.length))return null;
 const expanded=raw.length<=4?raw.split("").map(v=>v+v).join(""):raw;
 return {rgb:hexRgb("#"+expanded.slice(0,6)),alpha:expanded.length===8?expanded.slice(6):""};
}
function luminance(rgb){
 return rgb.map(v=>{const n=v/255;return n<=0.04045?n/12.92:Math.pow((n+0.055)/1.055,2.4)})
  .reduce((sum,v,i)=>sum+v*[0.2126,0.7152,0.0722][i],0);
}
const originHue=toHsl(hexRgb(DEFAULT))[0];
const hexPattern=/#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{4}|[0-9a-f]{3})(?![0-9a-f])/gi;
// Recognize emerald, teal, mint, subdued green text and dark green accents.
function isGreen(token){
 const data=parseToken(token);
 if(!data)return false;
 const [h,s,l]=toHsl(data.rgb);
 return h>=72&&h<=198&&s>=0.045&&l>=0.018&&l<=0.992;
}
// A custom theme changes EVERY original emerald color, including muted mint,
// green borders, green text, green-tinted cards, and green UI backgrounds.
// Brightness is preserved so dark surfaces remain dark, never a solid bright color.
// The only colors deliberately exempt are the rainbow wheel and its color swatches.
// Track chart and icon colors written directly into HTML/SVG by other screens.
// CSS rules alone cannot recolor inline styles and SVG stroke/fill attributes.
const inlineEntries=new Set(),inlineIndex=new WeakMap();
const inlineAttrs=["style","fill","stroke","stop-color","color","bgcolor"];
function inlineExcluded(el){
 return !!(el?.closest?.("#mr-theme-wheel, #mr-theme-presets, .mr-theme-trigger-dot")
   || el?.id==="mr-theme-preview" || el?.id==="mr-theme-native");
}
function hasGreen(value){
 return typeof value==="string"&&(value.match(hexPattern)||[]).some(isGreen);
}
function collectInline(el){
 if(!el||el.nodeType!==1||inlineExcluded(el)||!el.getAttribute)return;
 let known=inlineIndex.get(el);
 if(!known){known=new Map();inlineIndex.set(el,known)}
 for(const attr of inlineAttrs){
  const value=el.getAttribute(attr);
  if(value===null)continue;
  const record=known.get(attr);
  if(!record){
   if(hasGreen(value)){
    const entry={el,attr,original:value,applied:value};
    known.set(attr,entry);inlineEntries.add(entry);
   }
   continue;
  }
  if(value===record.applied||value===record.original)continue;
  // Restore our original green color tokens before treating a change to
  // unrelated properties (e.g. chart width) as a new author-defined color.
  // This also works when the selected hue is teal/green and still meets the
  // emerald detector; reset must always restore the real originals.
  const raw=(record.original.match(hexPattern)||[]);
  const painted=(record.applied.match(hexPattern)||[]);
  let reconstructed=value;
  for(let j=0;j<Math.min(raw.length,painted.length);j++){
   if(raw[j]!==painted[j])reconstructed=reconstructed.replace(painted[j],raw[j]);
  }
  if(reconstructed!==value&&hasGreen(reconstructed)){
   record.original=reconstructed;record.applied=value;
  }else if(hasGreen(value)){
   record.original=value;record.applied=value;
  }else{
   inlineEntries.delete(record);known.delete(attr);
  }
 }
}
function collectInlineTree(node){
 if(!node||node.nodeType!==1)return;
 collectInline(node);
 node.querySelectorAll?.('[style],[fill],[stroke],[stop-color],[color],[bgcolor]').forEach(collectInline);
}
function recolorInline(color){
 const colorHsl=toHsl(hexRgb(color));
 for(const record of inlineEntries){
  if(record.el.isConnected===false){inlineEntries.delete(record);continue}
  const actual=record.el.getAttribute(record.attr);
  if(actual===null){inlineEntries.delete(record);continue}
  const next=color===DEFAULT?record.original:
    record.original.replace(hexPattern,v=>isGreen(v)?rotate(v,...colorHsl):v);
  if(actual!==next)record.el.setAttribute(record.attr,next);
  record.applied=next;
 }
}
const rules=[];
function shouldTheme(selector,prop) {
 const sel=String(selector||"").toLowerCase();
 const name=String(prop||"").toLowerCase();
 if((sel.includes("#mr-theme-wheel")||sel.includes(".mr-theme-trigger-dot")||
     sel.includes(".mr-theme-presets button")) &&
     (/^background(?:-|$)/.test(name)||name==="--swatch"))return false;
 return true;
}
function scan(group){
 for(const rule of Array.from(group||[])){
  if(rule.style)for(const prop of Array.from(rule.style)){
   const original=rule.style.getPropertyValue(prop);
   if((original.match(hexPattern)||[]).some(isGreen) &&
      shouldTheme(rule.selectorText,prop))
    rules.push({style:rule.style,prop,original,priority:rule.style.getPropertyPriority(prop)});
  }
  try{if(rule.cssRules)scan(rule.cssRules)}catch(_){}
 }
}
for(const sheet of Array.from(document.styleSheets)){
 // The picker chrome is themed too; only the rainbow spectrum is protected.
 try{scan(sheet.cssRules)}catch(_){}
}
function rotate(token,hue,sat,light){
 const source=parseToken(token);
 if(!source)return token;
 const [h,s,l]=toHsl(source.rgb);
 if(h<72||h>198||s<0.045||l<0.018||l>0.992)return token;
 // The original primary emerald maps to the EXACT user-selected color.
 // All other emerald values become lighter/darker tones of that same hue.
 if(source.rgb.every((v,i)=>v===hexRgb(DEFAULT)[i]))
   return toHex(hue,sat,light,source.alpha);
 const outH=hue; // All emerald shades inherit the exact selected hue.
 const outS=clamp(s*(sat/0.79),0.10,1);
 const delta=(light-0.56)*(l>0.26&&l<0.86?0.34:0.12);
 let outputL=clamp(l+delta,0.022,0.98);
 // Blues and purples are much dimmer than greens at the same HSL lightness.
 // Preserve luminance on readable accents so buttons/labels do not become dark.
 const sourceLum=luminance(source.rgb);
 if(sourceLum>0.07 && luminance(hexRgb(toHex(outH,outS,outputL)))<sourceLum*0.83){
   let lo=outputL,hi=0.98;
   for(let step=0;step<11;step++){
     const mid=(lo+hi)/2;
     if(luminance(hexRgb(toHex(outH,outS,mid)))<sourceLum*0.91)lo=mid;
     else hi=mid;
   }
   outputL=hi;
 }
 return toHex(outH,outS,outputL,source.alpha);
}
// Some browser engines do not propagate CSSOM stylesheet edits to all
// already-computed themed surfaces. These explicit custom properties keep
// primary visible surfaces synchronized while preserving dark contrast.
const surfaceColors=Object.freeze({
 "--mr-theme-sidebar-top":"#0d1916",
 "--mr-theme-sidebar-bottom":"#08110e",
 "--mr-theme-sidebar-mobile":"#0b1913",
 "--mr-theme-panel-top":"#101b1c",
 "--mr-theme-panel-bottom":"#0d1517",
 "--mr-theme-logo":"#40ed9e",
 "--mr-theme-action":"#21df94",
 "--mr-theme-pro":"#24583b",
 "--mr-theme-login":"#155436",
 "--mr-theme-kicker":"#a1c3b0",
 "--mr-theme-plus-hero-glow":"#27774e33",
 "--mr-theme-plus-hero-top":"#13281d",
 "--mr-theme-plus-hero-bottom":"#0e1f17"
});
function recolor(color){
 if(color===DEFAULT){
  for(const rule of rules)rule.style.setProperty(rule.prop,rule.original,rule.priority);
  recolorInline(color);
  // Restore stylesheet defaults when the user resets the theme.
  root.style.removeProperty("--mr-theme-haze");
  root.style.removeProperty("--bg");
  for (const name of Object.keys(surfaceColors)) root.style.removeProperty(name);
  // The Plus navigation button has a separate component stylesheet; clear
  // its temporary inline override when returning to the original theme.
  document.querySelector("#mr-pro-sidebar-card .pro-nav-button")?.style.removeProperty("background-color");
  root.style.removeProperty("--mr-theme-picked");root.classList.remove("mr-theme-custom");
  return;
 }
 const [h,s,l]=toHsl(hexRgb(color));
 for(const rule of rules){
  rule.style.setProperty(rule.prop,rule.original.replace(hexPattern,v=>isGreen(v)?rotate(v,h,s,l):v),rule.priority);
 }
 recolorInline(color);
 // Keep the page-level dark canvas in sync even when CSSOM rule editing is
 // unavailable or deferred by a browser. Only dark surface shades rotate.
 root.style.setProperty("--mr-theme-haze",rotate("#103527",h,s,l));
 root.style.setProperty("--bg",rotate("#07100e",h,s,l));
 for (const [name,original] of Object.entries(surfaceColors)) {
   root.style.setProperty(name,rotate(original,h,s,l));
 }
 // Force the Plus sidebar CTA to follow the selected palette even when its
 // component background shorthand wins the browser's CSS cascade. This is
 // applied only for custom themes and removed entirely on reset.
 const plusButton=document.querySelector("#mr-pro-sidebar-card .pro-nav-button");
 plusButton?.style.setProperty("background-color",rotate("#24583b",h,s,l),"important");
 root.classList.add("mr-theme-custom");
 root.style.setProperty("--mr-theme-picked",color);
}
// Other app charts can reuse the same safe hue rotation for inline SVG fills.
window.moneyRebootAccentColor=token=>{
 if(current===DEFAULT||!isGreen(token))return token;
 const [h,s,l]=toHsl(hexRgb(current));
 return rotate(token,h,s,l);
};
const trigger=document.createElement("button");
trigger.id="mr-theme-open";trigger.type="button";
trigger.setAttribute("aria-label","Customize app colors");
trigger.setAttribute("aria-haspopup","dialog");
trigger.innerHTML='<span class="mr-theme-trigger-dot" aria-hidden="true"></span>';
// Place the single rainbow icon after the account + Future Planner controls.
actions.append(trigger);
const dialog=document.createElement("dialog");
dialog.id="mr-theme-dialog";dialog.setAttribute("aria-labelledby","mr-theme-heading");
dialog.innerHTML=
 '<div class="mr-theme-panel">'+
 '<button id="mr-theme-close" type="button" aria-label="Close color picker">×</button>'+
 '<div class="mr-theme-kicker">MAKE IT YOURS</div>'+
 '<h2 id="mr-theme-heading">Choose your colors</h2>'+
 '<p class="mr-theme-description">Change every emerald shade—buttons, text, borders, charts and green-tinted surfaces—to your chosen color. Dark areas stay dark. Saved on this device.</p>'+
 '<div class="mr-theme-wheel-wrap"><div id="mr-theme-wheel" class="mr-theme-wheel" role="slider" tabindex="0" aria-label="Accent color hue" aria-valuemin="0" aria-valuemax="359" aria-valuenow="158" aria-valuetext="Green">'+
 '<span id="mr-theme-thumb" class="mr-theme-wheel-thumb" aria-hidden="true"></span>'+
 '<span class="mr-theme-wheel-center" aria-hidden="true"><span id="mr-theme-preview"></span><small>PREVIEW</small></span>'+
 '</div></div>'+
 '<div class="mr-theme-custom-row"><label for="mr-theme-native">Fine-tune color</label>'+
 '<input id="mr-theme-native" type="color" value="'+DEFAULT+'" aria-label="Choose a precise accent color">'+
 '<output id="mr-theme-hex" for="mr-theme-native">'+DEFAULT.toUpperCase()+'</output></div>'+
 '<div class="mr-theme-preset-label">Quick colors</div>'+
 '<div id="mr-theme-presets" class="mr-theme-presets" role="group" aria-label="Accent color presets">'+
 '<button type="button" data-color="#25e39a" aria-label="Emerald green" title="Emerald" style="--swatch:#25e39a"></button>'+
 '<button type="button" data-color="#4c9dff" aria-label="Ocean blue" title="Ocean" style="--swatch:#4c9dff"></button>'+
 '<button type="button" data-color="#a778ff" aria-label="Violet purple" title="Violet" style="--swatch:#a778ff"></button>'+
 '<button type="button" data-color="#ff68ac" aria-label="Pink rose" title="Rose" style="--swatch:#ff68ac"></button>'+
 '<button type="button" data-color="#ff9a4d" aria-label="Sunset orange" title="Sunset" style="--swatch:#ff9a4d"></button>'+
 '<button type="button" data-color="#f8c64e" aria-label="Golden yellow" title="Gold" style="--swatch:#f8c64e"></button>'+
 '<button type="button" data-color="#46d8f0" aria-label="Sky cyan" title="Sky" style="--swatch:#46d8f0"></button>'+
 '</div>'+
 '<div class="mr-theme-footer"><span id="mr-theme-status" role="status" aria-live="polite">Original green theme</span>'+
 '<button id="mr-theme-reset" type="button">Reset to green</button></div>'+
 '</div>';
document.body.append(dialog);
const $=selector=>dialog.querySelector(selector);
const wheel=$("#mr-theme-wheel"),thumb=$("#mr-theme-thumb"),native=$("#mr-theme-native"),hex=$("#mr-theme-hex"),status=$("#mr-theme-status");
let current=DEFAULT,frame=null,pending=DEFAULT;
if(typeof MutationObserver!=="undefined" && document.documentElement?.nodeType===1){
 const observer=new MutationObserver(changes=>{
  let fresh=false;
  for(const change of changes){
   if(change.type==="attributes"){collectInline(change.target);fresh=true}
   else if(change.type==="childList"){
    for(const node of change.addedNodes||[]){collectInlineTree(node);fresh=true}
   }
  }
  if(fresh&&current!==DEFAULT)recolorInline(current);
 });
 observer.observe(document.documentElement,{
  subtree:true,childList:true,attributes:true,attributeFilter:inlineAttrs
 });
}
collectInlineTree(document.documentElement);
function nameOf(h){
 if(h<17||h>=347)return"Red";if(h<43)return"Orange";if(h<72)return"Yellow";
 if(h<165)return"Green";if(h<193)return"Teal";if(h<208)return"Cyan";
 if(h<257)return"Blue";if(h<290)return"Purple";if(h<326)return"Pink";return"Rose";
}
function updateUi(){
 const h=toHsl(hexRgb(current))[0],r=h*Math.PI/180;
 thumb.style.left=(50+42*Math.sin(r))+"%";thumb.style.top=(50-42*Math.cos(r))+"%";
 wheel.setAttribute("aria-valuenow",String(Math.round(h)%360));
 wheel.setAttribute("aria-valuetext",nameOf(h));
 native.value=current;hex.textContent=current.toUpperCase();
 $("#mr-theme-preview").style.background=current;
 status.textContent=current===DEFAULT?"Original green theme":"Saved on this device · "+nameOf(h);
 for(const button of $("#mr-theme-presets").querySelectorAll("[data-color]"))
  button.setAttribute("aria-pressed",String(button.dataset.color===current));
 trigger.title=current===DEFAULT?"Colors · Original green":"Colors · "+nameOf(h);
 trigger.style.setProperty("--mr-trigger-color",current);
}
function apply(value){
 if(!valid(value))return;
 current=value.toLowerCase();pending=current;updateUi();
 let storageAvailable=true;
 try{if(current===DEFAULT)localStorage.removeItem(KEY);else localStorage.setItem(KEY,current)}catch(_){storageAvailable=false}
 if(!storageAvailable)status.textContent="Preview only · This browser cannot save color preferences.";
 if(frame===null)frame=requestAnimationFrame(()=>{
  frame=null;recolor(pending);
  // SVGs and charts redraw with the same palette before the picker closes.
  try{window.render?.()}catch(_){}
 });
}
function move(event){
 const r=wheel.getBoundingClientRect(),x=event.clientX-r.left-r.width/2,y=event.clientY-r.top-r.height/2;
 if(!Number.isFinite(x)||!Number.isFinite(y)||(!x&&!y))return;
 const hue=(Math.atan2(x,-y)*180/Math.PI+360)%360;
 apply(toHex(hue,0.86,0.59));
}
let dragging=false;
wheel.addEventListener("pointerdown",event=>{
 if(event.button!==0&&event.pointerType!=="touch")return;
 event.preventDefault();dragging=true;
 try{wheel.setPointerCapture(event.pointerId)}catch(_){}
 move(event);
});
wheel.addEventListener("pointermove",event=>{if(dragging)move(event)});
for(const type of ["pointerup","pointercancel","lostpointercapture"])wheel.addEventListener(type,()=>{dragging=false});
wheel.addEventListener("keydown",event=>{
 const h=toHsl(hexRgb(current))[0];
 const speeds={ArrowUp:2,ArrowRight:2,ArrowDown:-2,ArrowLeft:-2,PageUp:15,PageDown:-15};
 let next=Object.prototype.hasOwnProperty.call(speeds,event.key)?h+speeds[event.key]:null;
 if(event.key==="Home")next=0;if(event.key==="End")next=359;
 if(next===null)return;
 event.preventDefault();apply(toHex((next+360)%360,0.86,0.59));
});
native.addEventListener("input",()=>apply(native.value));
$("#mr-theme-presets").addEventListener("click",event=>{
 const button=event.target.closest("button[data-color]");
 if(button)apply(button.dataset.color);
});
$("#mr-theme-reset").addEventListener("click",()=>apply(DEFAULT));
trigger.addEventListener("click",()=>{dialog.showModal();wheel.focus()});
$("#mr-theme-close").addEventListener("click",()=>dialog.close());
dialog.addEventListener("click",event=>{if(event.target===dialog)dialog.close()});
dialog.addEventListener("close",()=>{try{if(typeof window.render==="function")window.render()}catch(_){}});
let saved=null;try{saved=localStorage.getItem(KEY)}catch(_){}
if(valid(saved)&&saved.toLowerCase()!==DEFAULT){
 current=saved.toLowerCase();pending=current;recolor(current);
 try{window.render?.()}catch(_){/* App remains usable if a chart cannot repaint. */}
}
updateUi();
})();
