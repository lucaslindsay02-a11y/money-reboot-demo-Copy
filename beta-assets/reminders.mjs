// Optional device reminders. Only an explicit tap can request push access.
const bell = '<svg aria-hidden="true" viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 10a6 6 0 0 1 12 0c0 5 2 5 2 7H4c0-2 2-2 2-7ZM10 20q2 2 4 0M12 2v2"/></svg>';
const days=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const hourLabel = h => (h%12||12)+':00 '+(h<12?'AM':'PM');
function vapidBytes(key){
  if(!/^B[A-Za-z0-9_-]{86}$/.test(key))throw Error();
  const bytes=Uint8Array.from(atob(key.replaceAll('-','+').replaceAll('_','/')+'='),c=>c.charCodeAt(0));
  if(bytes.length!==65||bytes[0]!==4)throw Error();
  return bytes;
}
export function mountReminders(pin,showSetup){
  if(!pin || document.querySelector('.reminder-entry'))return;
  const entry=document.createElement('button');
  entry.type='button';entry.className='reminder-entry';entry.setAttribute('aria-haspopup','dialog');
  entry.innerHTML=bell+'<span>Notifications</span>';
  pin.before(entry);
  entry.onclick=()=>{
    if(document.documentElement.hasAttribute('data-locked')||document.querySelector('dialog[open]'))return;
    const box=document.createElement('dialog');
    box.id='mr-reminders';box.setAttribute('aria-labelledby','mr-reminder-title');
    box.innerHTML='<div class="rem-heading">'+bell+'<strong>Notifications</strong><button type="button" aria-label="Close notifications">×</button></div>'+
      '<h2 id="mr-reminder-title">Bills &amp; check-ins</h2>'+
      '<p class="rem-intro">Choose when to get a private nudge. Your lock screen won’t show bill names or amounts.</p>'+
      '<div class="rem-fields" hidden><label>Unpaid bills<select name="bills"><option value="-1">Off</option><option value="0">On the due date</option><option value="1">1 day before + due date</option><option value="3">3 days before + due date</option></select></label>'+
      '<small class="rem-bill-note" hidden>Uses the Bills Calendar saved to Cloud. Mark bills paid and save to stop their reminders. Bills on the same day share one alert.</small>'+
      '<label>Budget check-in<select name="repeat"><option value="-2">Off</option><option value="-1">Every day</option></select></label>'+
      '<label>Time<select name="time"></select></label></div>'+
      '<small class="rem-zone"></small><p class="rem-state" role="status" aria-live="polite">Checking this device…</p>'+
      '<button type="button" class="rem-on" hidden>Turn on notifications</button>'+
      '<button type="button" class="rem-sample" hidden>Send a test notification</button>'+
      '<button type="button" class="rem-off" hidden>Turn off notifications</button>'+
      '<a href="/privacy.html#privacy-notifications" target="_blank" rel="noopener noreferrer">How reminders work</a>';
    const $=s=>box.querySelector(s),on=$('.rem-on'),off=$('.rem-off'),sample=$('.rem-sample');
    const fields=$('.rem-fields'),day=$('[name=repeat]'),hour=$('[name=time]'),note=$('.rem-state');
    const bills=$('[name=bills]'),billHelp=$('.rem-bill-note');
    const modes={'-1':'save','0':'save_due','1':'save_one','3':'save_three'};
    const enabled=()=>day.value!=='-2'||bills.value!=='-1';
    const zone=Intl.DateTimeFormat().resolvedOptions().timeZone;
    days.forEach((d,i)=>day.add(new Option('Every '+d,i)));
    for(let i=6;i<=22;i++)hour.add(new Option(hourLabel(i),i));
    const client=window.moneyRebootAuthClient;
    let reg, sub, key, busy=false, active=false,closed=false;
    const say=s=>note.textContent=s;
    const lock=v=>{busy=v;for(const el of [on,off,sample,day,hour,bills])el.disabled=v;};
    const isLocked=()=>document.documentElement.hasAttribute('data-locked')||window.moneyRebootRecoveryPending?.();
    async function api(op,extras={}){
      if(closed||isLocked())throw Error();
      const {data,error}=await client.rpc('mr_device_reminder',{op,...extras});
      if(error||typeof data?.active!=='boolean'||closed||isLocked())throw Error();
      return data;
    }
    function summary(){
      const options=[];
      if(bills.value!=='-1')options.push('Unpaid bills · '+bills.selectedOptions[0].text);
      if(day.value!=='-2')options.push(day.value==='-1'?'Daily check-in':'Check-in every '+days[+day.value]);
      say(options.join('. ')+'. Around '+hourLabel(+hour.value)+' on this device.');
    }
    function refresh(){
      billHelp.hidden=bills.value==='-1';
      on.textContent=active?'Save changes':'Turn on notifications';
      sample.hidden=!active||!sub;
      off.hidden=!active&&!sub;
      if(active)summary();else say('Off on this device. Allow notifications when prompted.');
    }
    function dirty(){
      billHelp.hidden=bills.value==='-1';
      if(!enabled())say(active?'Use Turn off notifications to remove this schedule.':'Choose a reminder first.');
      else say(active?'Save to update your reminders.':'Allow notifications when prompted.');
      $('.rem-zone').textContent='Times in '+zone.replaceAll('_',' ');
    }
    bills.onchange=day.onchange=hour.onchange=dirty;
    async function init(){
      const ios=/iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
      if(ios&&!navigator.standalone&&!matchMedia('(display-mode: standalone)').matches){
        say('On iPhone or iPad, add Money Reboot to your Home Screen first. Open the icon and return to More → Notifications. Requires iOS or iPadOS 16.4 or later.');
        on.textContent='Add to Home Screen';on.hidden=false;on.onclick=()=>{box.close();showSetup()};return;
      }
      if(!window.isSecureContext||!('serviceWorker' in navigator)||!window.PushManager||!window.Notification){
        say('Push notifications aren’t available in this browser. Open Money Reboot in a supported browser outside private mode.');return;
      }
      try{
        reg=await navigator.serviceWorker.register('/app-worker.js',{scope:'/app.html',updateViaCache:'none'});
        if(!reg.active)reg=await Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>setTimeout(reject,9000))]);
        sub=await reg.pushManager.getSubscription();
        off.hidden=!sub;
        const info=await api('status');
        off.hidden=!info.active&&!sub;
        if(Notification.permission==='denied'){
          say('Notifications are blocked. Allow Money Reboot in your device or browser notification settings, then reopen this panel.');return;
        }
        key=vapidBytes(info.key);
        active=info.active&&!!sub;
        day.value=String(info.day??-2);hour.value=String(info.hour??9);
        bills.value=String(info.billLead??(info.active?-1:1));
        if(!Object.hasOwn(modes,bills.value)||day.value==='')throw Error();
        $('.rem-zone').textContent='Times in '+(info.zone||zone).replaceAll('_',' ');
        fields.hidden=on.hidden=false;refresh();
        if(info.active&&!sub){off.hidden=false;say('This browser no longer has a subscription. Turn notifications back on or clear the old schedule.');}
        if(active&&info.zone!==zone)say('Your device time zone has changed. Save to use '+zone.replaceAll('_',' ')+'.');
      }catch{say('Couldn’t check this device. Check your connection, then reopen Notifications.')}
    }
    on.onclick=async()=>{
      if(busy||!key||isLocked())return;
      if(!enabled()){dirty();return;}
      lock(true);
      try{
        if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
        if(!sub||closed||isLocked())throw Error();
        const status=await api(modes[bills.value],{address:sub.endpoint,tz:zone,dow:+day.value,hr:+hour.value});
        if(!status.active || (status.billLead??-1)!==+bills.value || status.day!==+day.value || status.hour!==+hour.value)throw Error();
        active=true;dirty();refresh();
      }catch{
        if(!active&&sub){try{await sub.unsubscribe();sub=null}catch{}}
        say(Notification.permission==='denied'?'Permission is blocked. Allow notifications in settings to try again.':
          'Couldn’t save. Check your connection and notification permission, then try again.');
      }finally{lock(false)}
    };
    off.onclick=async()=>{
      if(busy)return;
      lock(true);
      try{
        const result=await api('off');
        if(result.active)throw Error();
        active=false;
        if(sub){await sub.unsubscribe();sub=null;}
        refresh();say('Notifications are off for this device.');
      }catch{say('Couldn’t confirm removal. Try again or block notifications in your device settings.')}
      finally{lock(false)}
    };
    sample.onclick=async()=>{
      if(!active||busy||isLocked())return;
      try{
        lock(true);await api('test');
        say('Test queued. Look for a private reminder on this device. You can test again in 10 minutes.');
      }catch{say('Couldn’t send a test. Allow 10 minutes between tests and check your connection.')}finally{lock(false)}
    };
    $('.rem-heading button').onclick=()=>box.close();
    const observer=new MutationObserver(()=>{if(isLocked())box.close()});
    observer.observe(document.documentElement,{attributes:true,attributeFilter:['data-locked']});
    box.addEventListener('close',()=>{closed=true;observer.disconnect();box.remove()},{once:true});
    document.body.append(box);box.showModal();init();
  };
}
