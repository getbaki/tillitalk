import demoLessons from './demoLessons.json';
import recordedAudio from './recordedAudio.json';
import { supabase } from './supabase';
import './TilliTalkFun.css';
import { useEffect, useMemo, useRef, useState } from 'react';

const DB_NAME = 'tillitalk-media-v2';
const STORE = 'media';
const LIBRARY_KEY = 'tillitalk-library-v2';
const sample = []; // Built-in demo lessons removed; only your lessons appear.

const OFFLINE_DB_NAME = 'tillitalk-offline-lessons-v1';
const OFFLINE_STORE = 'language-packs';
const BUNDLED_LESSONS_MANIFEST = '/lessons/manifest.json';

// A language pack contains approved question data and actual picture/video Blobs.
// Expiring Supabase signed URLs are deliberately NOT stored as offline media.
function openOfflineDb(){
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open(OFFLINE_DB_NAME,1);
    request.onupgradeneeded=()=>request.result.createObjectStore(OFFLINE_STORE);
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
}
async function readOfflinePack(language){
  const db=await openOfflineDb();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(OFFLINE_STORE,'readonly');
    const request=tx.objectStore(OFFLINE_STORE).get(language);
    request.onsuccess=()=>resolve(request.result||null);
    request.onerror=()=>reject(request.error);
    tx.oncomplete=()=>db.close();
    tx.onabort=()=>db.close();
  });
}
async function writeOfflinePack(language,lessons){
  const db=await openOfflineDb();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(OFFLINE_STORE,'readwrite');
    tx.objectStore(OFFLINE_STORE).put({savedAt:Date.now(),lessons},language);
    tx.oncomplete=()=>{db.close();resolve();};
    tx.onerror=()=>{db.close();reject(tx.error);};
    tx.onabort=()=>{db.close();reject(tx.error||new Error('Offline save was cancelled'));};
  });
}


async function fetchAll(query){
  const rows=[];
  for(let offset=0;;offset+=500){
    const {data,error}=await query().range(offset,offset+499).abortSignal(AbortSignal.timeout(20000));
    if(error)throw error;
    rows.push(...(data||[]));
    if(!data || data.length<500)return rows;
  }
}
function id(){return crypto.randomUUID?.() || `${Date.now()}-${Math.random()}`;}
function loadLibrary(){try{const x=JSON.parse(localStorage.getItem(LIBRARY_KEY));return Array.isArray(x)?x:[];}catch{return [];}}
function openDb(){return new Promise((resolve,reject)=>{const req=indexedDB.open(DB_NAME,1);req.onupgradeneeded=()=>req.result.createObjectStore(STORE);req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});}
async function dbPut(key,file){const db=await openDb();return new Promise((resolve,reject)=>{const tx=db.transaction(STORE,'readwrite');tx.objectStore(STORE).put(file,key);tx.oncomplete=()=>{db.close();resolve();};tx.onerror=()=>{db.close();reject(tx.error);};});}
async function dbGet(key){const db=await openDb();return new Promise((resolve,reject)=>{const tx=db.transaction(STORE);const req=tx.objectStore(STORE).get(key);req.onsuccess=()=>{db.close();resolve(req.result);};req.onerror=()=>{db.close();reject(req.error);};});}
async function dbDelete(key){const db=await openDb();return new Promise((resolve,reject)=>{const tx=db.transaction(STORE,'readwrite');tx.objectStore(STORE).delete(key);tx.oncomplete=()=>{db.close();resolve();};tx.onerror=()=>{db.close();reject(tx.error);};});}
function shuffle(arr){const a=[...arr];for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;}

let activeRecording = null;
function stopVoice() {
  if (activeRecording) { activeRecording.pause(); activeRecording = null; }
  window.speechSynthesis?.cancel();
}
function say(text, language = 'en', volume = 1, onDone = () => {}, forceSpeech = false, explicitPath = null) {
  stopVoice();
  const key = text.replace(/’/g, "'").toLowerCase().replace(/[^\p{L}\p{N}_\s']/gu, '').trim();
  const path = forceSpeech ? null : (explicitPath || (language === 'en' && Object.hasOwn(recordedAudio, key) ? recordedAudio[key] : null));
  if (path) {
    const audio = new Audio(path);
    activeRecording = audio;
    audio.volume = Math.max(0, Math.min(1, volume));
    const clear = () => { if (activeRecording === audio) activeRecording = null; };
    const fallback = () => { if (activeRecording !== audio) return; clear(); say(text, language, volume, onDone, true); };
    audio.onended = () => { if (activeRecording === audio) { clear(); onDone(); } };
    audio.onerror = fallback;
    audio.play().catch(fallback);
    return;
  }
  if (!('speechSynthesis' in window)) { onDone(); return; }

  const speechLanguages = {
    en: 'en-GB',
    nl: 'nl-NL',
    fr: 'fr-FR',
    es: 'es-ES',
    de: 'de-DE',
    pt: 'pt-BR',
    ar: 'ar-SA',
    sw: 'sw-KE',
    ig: 'ig-NG',
    yo: 'yo-NG',
    ha: 'ha-NG',
    zh: 'zh-CN',
    ru: 'ru-RU'
  };

  stopVoice();

  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = speechLanguages[language] || 'en-GB';
  // A gentle, clear pace for early language learners.
  utterance.rate = 0.72;
  utterance.pitch = 1.08;

  // Voice names vary by Android device and browser. Prefer a natural-sounding
  // female voice in the selected language, falling back to any matching voice.
  const voices = window.speechSynthesis.getVoices();
  const target = utterance.lang.toLowerCase();
  const base = target.split('-')[0];
  const candidates = voices.filter(v => v.lang.toLowerCase().split('-')[0] === base);
  const femaleHints = /female|woman|samantha|victoria|karen|moira|tessa|zira|aria|jenny|susan|ava|serena|sonia|natasha|google uk english female/i;
  const preferred = candidates.find(v => femaleHints.test(v.name) && v.lang.toLowerCase() === target)
    || candidates.find(v => femaleHints.test(v.name))
    || candidates.find(v => v.lang.toLowerCase() === target)
    || candidates[0];
  if (preferred) utterance.voice = preferred;
  utterance.volume = Math.max(0, Math.min(1, volume));

  utterance.onend = onDone;
  utterance.onerror = onDone;
  try { window.speechSynthesis.speak(utterance); } catch { onDone(); }
}


const correctMessages = ["Wonderful!", "Good job!", "You did it!", "You're doing so well!", "Fantastic!", "Clever thinking!", "Brilliant!", "Amazing work!", "Keep shining!", "Excellent!", "Well done!", "Superb!", "Awesome!", "Hooray!", "That's correct!", "You got it right!", "Absolutely brilliant!", "You're a superstar!", "Look at you go!", "That's amazing!", "I'm proud of you!", "Give yourself a clap!", "What a great answer!", "You've got it!", "Magnificent!", "Outstanding!", "Terrific!", "Splendid!", "Fabulous!", "You're doing great!", "Keep up the great work!", "You're learning so much!", "Great thinking!", "That's impressive!", "You worked that out!", "Hip hip hooray!", "Tilli is proud of you!", "Tilli is cheering for you!", "High five!", "Take a bow superstar!"];
const tryAgainMessages = ["Don't worry you'll get it!", "Good try! Have another go!", "Keep going! You can do it!", "You're learning! Try again!", "Take your time! You can do this!", "Every try helps you learn!"];


function newQuestion(){return {id:id(),question:'',answer:'',distractors:''};}
function makePlan(items){const queues=shuffle(items.filter(x=>x.questions?.some(q=>q.question.trim()&&q.answer.trim()))).map(item=>({item,questions:shuffle(item.questions.filter(q=>q.question.trim()&&q.answer.trim()))}));const plan=[];while(queues.some(x=>x.questions.length)){for(const q of queues){const count=Math.min(q.questions.length,Math.random()<.5?1:2);for(let i=0;i<count;i++)plan.push({mediaId:q.item.id,question:q.questions.shift()});}}return plan;}
// Production daily learning allowance.
const WARNING_MINUTES = 5;
const DAILY_KEY = 'tillitalk-daily-learning-v1';
function localDay(){const d=new Date();return `${d.getFullYear()}-${d.getMonth()+1}-${d.getDate()}`;}
// Silent analogue countdown, driven by the existing daily allowance.
const PIN_KEY='tillitalk-parent-pin-v1';
async function pinHash(value,salt){const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(value),'PBKDF2',false,['deriveBits']);const bits=await crypto.subtle.deriveBits({name:'PBKDF2',salt:new TextEncoder().encode(salt),iterations:100000,hash:'SHA-256'},key,256);return Array.from(new Uint8Array(bits),x=>x.toString(16).padStart(2,'0')).join('');}
function GrownUpGate({onUnlock}){
 const [saved,setSaved]=useState(()=>readSaved(PIN_KEY,null));const [mode,setMode]=useState(saved?'unlock':'setup');const [pin,setPin]=useState('');const [confirm,setConfirm]=useState('');const [question,setQuestion]=useState('');const [response,setResponse]=useState('');const [error,setError]=useState('');const [busy,setBusy]=useState(false);
 const normalize=v=>v.trim().toLowerCase();
 async function submit(e){e.preventDefault();if(busy)return;setBusy(true);setError('');try{
 if(mode==='unlock'||mode==='recover'){const lock=readSaved(PIN_KEY+'-attempts',{});if(Date.now()<(lock.until||0)){setError('Too many attempts. Try again in five minutes.');return;}const valid=mode==='unlock'?await pinHash(pin,saved.salt)===saved.pin:await pinHash(normalize(response),saved.salt)===saved.answer;if(!valid){const count=(lock.until?0:lock.count||0)+1;localStorage.setItem(PIN_KEY+'-attempts',JSON.stringify(count>=5?{until:Date.now()+300000}:{count}));setError('Incorrect answer. Please try again.');setPin('');setResponse('');return;}localStorage.removeItem(PIN_KEY+'-attempts');if(mode==='unlock'){onUnlock();return;}setMode('reset');setPin('');setConfirm('');return;}
 if(!/^\d{4}$/.test(pin)||pin!==confirm){setError('Enter matching four-digit PINs.');return;}
 if(mode==='setup'&&(!question.trim()||!response.trim())){setError('Enter a security question and answer.');return;}
 const salt=mode==='reset'?saved.salt:Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');const record={salt,pin:await pinHash(pin,salt),question:mode==='reset'?saved.question:question.trim(),answer:mode==='reset'?saved.answer:await pinHash(normalize(response),salt)};localStorage.setItem(PIN_KEY,JSON.stringify(record));setSaved(record);onUnlock();
 }catch{setError('Unable to verify or save your PIN. Please try again.');}finally{setBusy(false);}}
 return <form className="tt-grownup tt-pin-form" onSubmit={submit}><span className="tt-gate-lock" aria-hidden="true">🔒</span><h2>{mode==='setup'?'Grown-ups: create your PIN':mode==='recover'?'Forgot your PIN?':mode==='reset'?'Create a new PIN':'Parents only'}</h2>{mode!=='recover'&&<label>Four-digit PIN<input type="password" inputMode="numeric" autoComplete="off" maxLength={4} pattern="[0-9]{4}" required value={pin} onChange={e=>setPin(e.target.value.replace(/[^0-9]/g,''))}/></label>}{['setup','reset'].includes(mode)&&<label>Confirm PIN<input type="password" inputMode="numeric" maxLength={4} pattern="[0-9]{4}" required value={confirm} onChange={e=>setConfirm(e.target.value.replace(/[^0-9]/g,''))}/></label>}{mode==='setup'&&<><p>Choose a private question your child cannot easily answer.</p><label>Security question<textarea rows={3} required maxLength={150} placeholder="What was my first teacher's name?" value={question} onChange={e=>setQuestion(e.target.value)}/></label></>}{['setup','recover'].includes(mode)&&<label>{mode==='recover'?saved.question:'Private answer'}<input type="text" required maxLength={150} autoComplete="off" value={response} onChange={e=>setResponse(e.target.value)}/></label>}<p role="status">{error}</p><button className="primary" disabled={busy} type="submit">{mode==='unlock'?'Unlock':mode==='recover'?'Verify answer':'Save PIN'}</button>{['unlock','recover'].includes(mode)&&<button type="button" disabled={busy} onClick={()=>{setMode(mode==='unlock'?'recover':'unlock');setPin('');setResponse('');setError('');}}>{mode==='unlock'?'Forgot your PIN?':'Back to PIN'}</button>}</form>;
}
const TRIAL_KEY='tillitalk-trial-days-v1';
function trialDays(){return readSaved(TRIAL_KEY,{});}
function registerTrialDay(day=localDay()){const days=trialDays();if(!Object.hasOwn(days,day)&&Object.keys(days).length<3){days[day]=0;localStorage.setItem(TRIAL_KEY,JSON.stringify(days));}return days;}
function trialExpired(){const days=trialDays();return Object.keys(days).length>=3&&(!Object.hasOwn(days,localDay())||days[localDay()]>=1200000);}
function DailyClock({remaining, allowance}){
  const fraction=Math.max(0,Math.min(1,remaining/Math.max(1,allowance)));
  const seconds=Math.ceil(remaining/1000);
  const label=`${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`;
  const color=remaining<=WARNING_MINUTES*60000?'#e46d66':fraction<=0.25?'#efb94d':'#83c99a';
  return <div role="img" aria-label={`${Math.floor(seconds/60)} minutes ${seconds%60} seconds of learning time left today`} style={{display:'inline-flex',flexDirection:'column',alignItems:'center',flexShrink:0,lineHeight:1,gap:2,color:'#7952a3'}}>
    <svg aria-hidden="true" viewBox="0 0 100 100" style={{width:48,height:48,display:'block'}}>
      <circle cx="50" cy="50" r="46" fill="white" stroke="#7952a3" strokeWidth="3"/>
      <circle cx="50" cy="50" r="34" fill="none" stroke="#eee3fa" strokeWidth="12"/>
      <circle cx="50" cy="50" r="34" fill="none" stroke={color} strokeWidth="12" strokeDasharray={`${fraction*2*Math.PI*34} ${2*Math.PI*34}`} transform="rotate(-90 50 50)" style={{transition:'stroke-dasharray 0.4s linear'}}/>
      {Array.from({length:12},(_,i)=><line key={i} x1="50" y1="7" x2="50" y2={i%3===0?15:11} stroke="#7952a3" strokeWidth="2" transform={`rotate(${i*30} 50 50)`}/>)}
      <line x1="50" y1="50" x2="50" y2="22" stroke="#7952a3" strokeWidth="3" strokeLinecap="round" transform={`rotate(${fraction*360} 50 50)`}/>
      <circle cx="50" cy="50" r="4" fill="#7952a3"/>
    </svg>
    <span aria-hidden="true" style={{fontSize:11,fontWeight:700,fontVariantNumeric:'tabular-nums',whiteSpace:'nowrap'}}>{label} left</span>
  </div>;
}
const PROFILES_KEY = 'tillitalk-child-profiles-v1';
const PROGRESS_KEY = 'tillitalk-child-progress-v1';
const AVATARS = ['🦊','🐻','🐰','🦁','🐼','🐸','🐨','🦋'];
function readSaved(key, fallback){try{const value=JSON.parse(localStorage.getItem(key));return value && typeof value==='object'?value:fallback;}catch{return fallback;}}
function questionKey(item){return `${item.mediaId}:${item.question.id || item.question.question + '|' + item.question.answer}`;}
function levelStats(plan, outcomes){
  const unique=new Set(plan.map(questionKey));
  const attempts=[...unique].filter(key=>outcomes[key]);
  const firstCorrect=attempts.filter(key=>outcomes[key]==='correct').length;
  return {total:unique.size,attempted:attempts.length,firstCorrect,percent:unique.size?Math.round(firstCorrect/unique.size*100):0};
}

function Media({item,src}){if(!src)return <div className="media-placeholder">🖼️ Add a picture or video</div>;return item.type==='video'?<video key={src} src={src} controls playsInline preload="metadata" className="lesson-media"/>:<img className="lesson-media" src={src} alt={item.title}/>;}
export default function App(){
  const billing=window.Capacitor?.Plugins?.TilliBilling;
  const [owned,setOwned]=useState(false);
  const [billingBusy,setBillingBusy]=useState(false);
  const [billingMessage,setBillingMessage]=useState('');
  const FULL_ACCESS=owned || (import.meta.env.DEV && import.meta.env.VITE_TILLITALK_TEST_FULL === 'true');
  const DEMO_MINUTES=20;
  const LIMITS_KEY="tillitalk-child-limits-v1";
  function dailyMinutes(child){const n=readSaved(LIMITS_KEY,{})[child];return FULL_ACCESS?([30,60,90,120,1440].includes(n)?n:60):DEMO_MINUTES;}
function dailyRecord(child){if(!FULL_ACCESS)return {day:localDay(),used:trialDays()[localDay()]||0,extra:0};const r=readSaved(DAILY_KEY,{})[child];return r?.day===localDay()?r:{day:localDay(),used:0,extra:0};}
function saveDaily(child,r){if(!FULL_ACCESS){const days=trialDays();if(!Object.hasOwn(days,r.day)&&Object.keys(days).length>=3)return;days[r.day]=Math.min(1200000,r.used);localStorage.setItem(TRIAL_KEY,JSON.stringify(days));return;}const all=readSaved(DAILY_KEY,{});all[child]=r;localStorage.setItem(DAILY_KEY,JSON.stringify(all));}
function remainingDaily(r,child){if(!FULL_ACCESS&&trialExpired())return 0;return Math.max(0,dailyMinutes(child)*60000+(FULL_ACCESS?(r.extra||0):0)-r.used);}


  useEffect(()=>{
    if(!billing)return;
    let live=true;
    const refresh=async()=>{try{const r=await billing.restore();if(live)setOwned(r.owned===true);}catch{}};
    billing.cached().then(r=>{if(live)setOwned(r.owned===true);return refresh();}).catch(()=>{});
    window.addEventListener('focus',refresh);window.addEventListener('online',refresh);
    return()=>{live=false;window.removeEventListener('focus',refresh);window.removeEventListener('online',refresh);};
  },[]);
  async function purchase(action){
    if(!billing){setBillingMessage('Purchases are available in the Google Play Android app.');return;}
    setBillingBusy(true);setBillingMessage('');
    try{const r=await billing[action]();setOwned(r.owned===true);setBillingMessage(r.message||'');if(r.owned){setPage('home');setBreakUnlocked(false);}}
    catch{setBillingMessage('Google Play could not complete the request. Please try again.');}
    finally{setBillingBusy(false);}
  }

  const [intro,setIntro]=useState(true);
  const introRef=useRef(null);
  const musicRef=useRef(null);
  const [musicOn,setMusicOn]=useState(()=>localStorage.getItem('tillitalk-music')!=='off');
  const [stars,setStars]=useState(0);
  const [library,setLibrary]=useState(loadLibrary);
  const [session,setSession]=useState(null);
  const [adminAllowed,setAdminAllowed]=useState(false);
  const [adminChecking,setAdminChecking]=useState(true);
  const [email,setEmail]=useState('');
  const [password,setPassword]=useState('');
  const [adminMessage,setAdminMessage]=useState('');
  const [cloudMedia,setCloudMedia]=useState([]);
  const [cloudCounts,setCloudCounts]=useState({});
  const [approvedCounts,setApprovedCounts]=useState(null);
  const [cloudPreviews,setCloudPreviews]=useState({});
  const [selectedForDelete,setSelectedForDelete]=useState([]);
  const [librarySearch,setLibrarySearch]=useState('');
  const [uploadFiles,setUploadFiles]=useState([]);
  const [uploadStatus,setUploadStatus]=useState([]);
  const [uploading,setUploading]=useState(false);
  const [dragActive,setDragActive]=useState(false);
  const [selectedMedia,setSelectedMedia]=useState(null);
  const [mediaPreview,setMediaPreview]=useState('');
  const [cloudQuestions,setCloudQuestions]=useState([]);
  const [lessonLanguage,setLessonLanguage]=useState('en');
  const [learnerLanguage,setLearnerLanguage]=useState('en');
  const [voiceMuted, setVoiceMuted] = useState(() => localStorage.getItem('tillitalk-voice-muted') === 'true');
  const [voiceVolume, setVoiceVolume] = useState(() => {
    const raw = localStorage.getItem('tillitalk-voice-volume');
    const saved = raw === null ? 1 : Number(raw);
    return Number.isFinite(saved) && saved >= 0 && saved <= 1 ? saved : 1;
  });
  function speak(text, language = learnerLanguage, onDone = () => {}, path = null) {
    if (!voiceMuted && voiceVolume > 0) say(text, language, voiceVolume, onDone, false, path);
    else onDone();
  }
  const [feedbackText, setFeedbackText] = useState('');
  function playFeedback(kind, after = () => {}) {
    const messages = kind === 'praise' ? correctMessages : tryAgainMessages;
    const index = Math.floor(Math.random() * messages.length);
    setFeedbackText(messages[index]);
    stopVoice();
    if (voiceMuted || voiceVolume <= 0) { after(); return; }
    const audio = new Audio(`/audio/nova-feedback/${kind}-${String(index + 1).padStart(2, '0')}.mp3`);
    activeRecording = audio;
    audio.volume = voiceVolume;
    const clear = () => { if (activeRecording === audio) activeRecording = null; };
    const finish = () => { if (activeRecording === audio) { clear(); after(); } };
    audio.onended = finish;
    audio.onerror = finish;
    audio.play().catch(finish);
  }
  function toggleMute() {
    setVoiceMuted(previous => {
      if (!previous) stopVoice();
      return !previous;
    });
  }
  useEffect(() => { localStorage.setItem('tillitalk-voice-muted', String(voiceMuted)); }, [voiceMuted]);
  useEffect(() => { localStorage.setItem('tillitalk-voice-volume', String(voiceVolume)); }, [voiceVolume]);
  const [lessonMode,setLessonMode]=useState('helper');
  const [helperLanguage,setHelperLanguage]=useState('en');
  const [lessonBusy,setLessonBusy]=useState(false);
  const [lessonMessage,setLessonMessage]=useState('');
  const [publishedLessons,setPublishedLessons]=useState([]);
  const offlineObjectUrls=useRef([]);
  const syncJobs=useRef(new Map());
  const [publicLoading,setPublicLoading]=useState(false);
  const [publicError,setPublicError]=useState('');
  
const languages = [
  ['en', 'English'],
  ['nl', 'Dutch'],
  ['fr', 'French'],
  ['es', 'Spanish'],
  ['de', 'German'],
  ['pt', 'Portuguese'],
  ['ar', 'Arabic'],
  ['sw', 'Swahili'],
  ['ig', 'Igbo'],
  ['yo', 'Yoruba'],
  ['ha', 'Hausa'],
  ['zh', 'Mandarin Chinese (Pinyin)'],
  ['ru', 'Russian']
];

  const [urls,setUrls]=useState({});
  const [page,setPage]=useState('home');
  const settingsReturn=useRef('home');
  const questionTimer=useRef(null);
  const [editing,setEditing]=useState(null);
  const [draft,setDraft]=useState(null);
  const [file,setFile]=useState(null);
  const [error,setError]=useState('');
  const [plan,setPlan]=useState([]);
  const [step,setStep]=useState(0);
  const [picked,setPicked]=useState([]);
  const [checked,setChecked]=useState(false);
  const [hintVisible,setHintVisible]=useState(false);
  const [profiles,setProfiles]=useState(()=>{const saved=readSaved(PROFILES_KEY,[]);return Array.isArray(saved)?saved:[];});
  const [activeChildId,setActiveChildId]=useState(()=>localStorage.getItem('tillitalk-active-child-v1')||'');
  const [newChildName,setNewChildName]=useState('');
  const [newChildAvatar,setNewChildAvatar]=useState('🦊');
  const [progress,setProgress]=useState(()=>readSaved(PROGRESS_KEY,{}));
  const [usedHint,setUsedHint]=useState(false);
  const [firstAttemptMade,setFirstAttemptMade]=useState(false);
  const [failed,setFailed]=useState(false);
  const [retryMessage,setRetryMessage]=useState(false);
  const [parentMilestone,setParentMilestone]=useState(false);
  const [parentGateAnswer,setParentGateAnswer]=useState('');
  const [parentGate,setParentGate]=useState(()=>({a:Math.floor(Math.random()*7)+7,b:Math.floor(Math.random()*7)+4}));
  const [parentUnlocked,setParentUnlocked]=useState(false);
  const activeChild=profiles.find(p=>p.id===activeChildId);
  const childProgress=progress[activeChildId]||{};
  const childOutcomes=childProgress[learnerLanguage]?.outcomes||{};
  useEffect(()=>{localStorage.setItem(PROFILES_KEY,JSON.stringify(profiles));},[profiles]);
  useEffect(()=>{localStorage.setItem(PROGRESS_KEY,JSON.stringify(progress));},[progress]);
  useEffect(()=>{localStorage.setItem('tillitalk-active-child-v1',activeChildId);},[activeChildId]);
  function addChild(){
    const name=newChildName.trim().slice(0,30);
    if(!name)return;
    const child={id:id(),name,avatar:newChildAvatar};
    setProfiles(old=>[...old,child]);setActiveChildId(child.id);setNewChildName('');
  }
  function recordOutcome(outcome){if(!FULL_ACCESS)return;
    if(!activeChildId||!current)return;
    const key=questionKey(current);
    setProgress(old=>{
      const child=old[activeChildId]||{};
      const language=child[learnerLanguage]||{};
      if(language.outcomes?.[key])return old;
      return {...old,[activeChildId]:{...child,[learnerLanguage]:{...language,outcomes:{...language.outcomes,[key]:outcome}}}};
    });
  }
  function saveRoundAnswer(){
    if(!activeChildId||!current)return;
    const key=questionKey(current);
    setProgress(old=>{
      const child=old[activeChildId]||{}, language=child[learnerLanguage]||{};
      return {...old,[activeChildId]:{...child,[learnerLanguage]:{...language,[FULL_ACCESS?"roundCorrect":"demoRoundCorrect"]:{...language[FULL_ACCESS?"roundCorrect":"demoRoundCorrect"],[key]:true}}}};
    });
  }
  function resetRound(){
    setProgress(old=>{
      const child=old[activeChildId]||{}, language=child[learnerLanguage]||{};
      return {...old,[activeChildId]:{...child,[learnerLanguage]:{...language,[FULL_ACCESS?"roundCorrect":"demoRoundCorrect"]:{}}}};
    });
  }
  function resetQuestionState(){setFailed(false);setRetryMessage(false);setPicked([]);setChecked(false);setHintVisible(false);setUsedHint(false);setFirstAttemptMade(false);}
  function closeMilestone(){
    setProgress(old=>{
      const child=old[activeChildId]||{};const language=child[learnerLanguage]||{};
      return {...old,[activeChildId]:{...child,[learnerLanguage]:{...language,milestone85Seen:true}}};
    });
    setParentMilestone(false);setParentUnlocked(false);setParentGateAnswer('');
    setParentGate({a:Math.floor(Math.random()*7)+7,b:Math.floor(Math.random()*7)+4});
  }
  const [wordOrder,setWordOrder]=useState([]);
  
  const [correctCount, setCorrectCount] = useState(0);
  const [celebration, setCelebration] = useState('');
  useEffect(()=>{setCorrectCount(0);setCelebration('');},[activeChildId]);
  useEffect(()=>{if(page!=='play')setCelebration('');},[page]);
  
useEffect(() => {
  if (!celebration) return;

  const timer = setTimeout(() => {
    setCelebration('');
  }, celebration === 'fox' ? 5000 : celebration === 'streamers' ? 6100 : 5000);

  return () => clearTimeout(timer);
}, [celebration]);

  const all=useMemo(()=>FULL_ACCESS?[...sample,...library,...publishedLessons]:demoLessons, [library,publishedLessons,FULL_ACCESS]);
  useEffect(()=>{localStorage.setItem(LIBRARY_KEY,JSON.stringify(library));},[library]);
  useEffect(()=>{let active=true;const made=[];(async()=>{const map={};for(const item of library){try{const blob=await dbGet(item.id);if(blob){const url=URL.createObjectURL(blob);made.push(url);map[item.id]=url;}}catch{}}if(active)setUrls(map);else made.forEach(URL.revokeObjectURL);})();return()=>{active=false;made.forEach(URL.revokeObjectURL);};},[library]);
  useEffect(()=>{
    let mounted=true;
    async function applySession(nextSession){
      if(!mounted)return;
      setSession(nextSession);
      setAdminAllowed(false);
      setAdminChecking(!!nextSession);
      if(!nextSession){setCloudMedia([]);return;}
      const {data,error}=await supabase.from('app_admins').select('user_id').eq('user_id',nextSession.user.id).maybeSingle();
      if(!mounted)return;
      setAdminAllowed(!error && !!data);
      setAdminChecking(false);
      if(error)setAdminMessage('Could not check administrator access: '+error.message);
    }
    supabase.auth.getSession().then(({data})=>applySession(data.session));
    const {data:{subscription}}=supabase.auth.onAuthStateChange((_event,nextSession)=>{
      // Defer Supabase queries until after the auth event callback returns.
      setTimeout(()=>applySession(nextSession),0);
    });
    return()=>{mounted=false;subscription.unsubscribe();};
  },[]);
  useEffect(()=>{
    if(!adminAllowed)return;
    let cancelled=false;
    supabase.from('media').select('id,title,media_type,storage_path,is_published,created_at')
      .order('created_at',{ascending:false}).then(({data,error})=>{
        if(cancelled)return;
        if(error)setAdminMessage('Could not load library: '+error.message);
        else setCloudMedia(data||[]);
      });
    return()=>{cancelled=true;};
  },[adminAllowed]);
  useEffect(()=>{
    if(!adminAllowed || !cloudMedia.length){setCloudCounts({});setCloudPreviews({});setApprovedCounts(adminAllowed?{}:null);return;}
    let cancelled=false;
    (async()=>{
      const ids=cloudMedia.map(m=>m.id);
      setApprovedCounts(null);
      try {
        const rows=await fetchAll(()=>supabase.from('questions').select('id,media_id,is_published,language,question_text,correct_answer').order('id'));
        if(!cancelled){
          const counts={}, approved={};
          for(const q of rows){
            counts[q.media_id]=(counts[q.media_id]||0)+1;
            if(q.is_published && q.language==='en' && q.question_text?.trim() && q.correct_answer?.trim()) approved[q.media_id]=(approved[q.media_id]||0)+1;
          }
          setCloudCounts(counts);setApprovedCounts(approved);
        }
      }catch(e){if(!cancelled)setAdminMessage('Could not load question counts: '+e.message);}
      // Signed thumbnails are private and expire after one hour.
      const previews={};
      for(let i=0;i<cloudMedia.length;i+=15){
        const batch=cloudMedia.slice(i,i+15);
        await Promise.all(batch.map(async m=>{
          const {data}=await supabase.storage.from('lesson-media').createSignedUrl(m.storage_path,3600);
          if(data?.signedUrl)previews[m.id]=data.signedUrl;
        }));
        if(cancelled)return;
        setCloudPreviews({...previews});
      }
    })();
    return()=>{cancelled=true;};
  },[adminAllowed,cloudMedia,page]);

  async function deleteSelectedCloudMedia(){
    if(lessonBusy||uploading||!selectedForDelete.length)return;
    const targets=cloudMedia.filter(m=>selectedForDelete.includes(m.id));
    if(!window.confirm(`Permanently delete ${targets.length} selected picture(s)/video(s) and ALL their questions? This cannot be undone.`))return;
    setLessonBusy(true);
    let done=0;const failed=[];
    for(const item of targets){
      try{
        const {error:qe}=await supabase.from('questions').delete().eq('media_id',item.id);
        if(qe)throw qe;
        const {data,error:me}=await supabase.from('media').delete().eq('id',item.id).select('id');
        if(me)throw me;
        if(!data?.length)throw new Error('Deletion blocked by database permissions');
        done++;
        setCloudMedia(old=>old.filter(m=>m.id!==item.id));
        setPublishedLessons(old=>old.filter(m=>m.id!==item.id));
        setSelectedForDelete(old=>old.filter(x=>x!==item.id));
        const {error:se}=await supabase.storage.from('lesson-media').remove([item.storage_path]);
        if(se)failed.push(`${item.title}: database deleted but storage cleanup failed`);
      }catch(e){failed.push(`${item.title}: ${e.message||String(e)}`);}
    }
    setAdminMessage(`${done} of ${targets.length} selected items deleted.${failed.length?' Problems: '+failed.join('; '):''}`);
    setLessonBusy(false);
  }

  async function openCloudEditor(item){
    setSelectedMedia(item);setCloudQuestions([]);setMediaPreview('');setLessonMessage('Loading lesson…');setPage('cloud-edit');
    const [{data:questions,error:questionError},{data:preview,error:previewError}]=await Promise.all([
      supabase.from('questions').select('id,question_text,correct_answer,distractors,tense,category,presentation_mode,is_published,language').eq('media_id',item.id).order('created_at'),
      supabase.storage.from('lesson-media').createSignedUrl(item.storage_path,3600)
    ]);
    if(questionError)setLessonMessage('Cannot load questions: '+questionError.message);
    else {setCloudQuestions(questions||[]);setLessonMessage('');}
    if(previewError)setLessonMessage('Cannot preview media: '+previewError.message);
    else setMediaPreview(preview?.signedUrl||'');
  }
  function blankCloudQuestion(){return {id:'new-'+id(),question_text:'',correct_answer:'',distractors:[],tense:'present_continuous',category:'what',presentation_mode:'visible',is_published:false,language:lessonLanguage};}
  function changeCloudQuestion(qid,field,value){setCloudQuestions(old=>old.map(q=>q.id===qid?{...q,[field]:value}:q));}
  async function saveCloudQuestions(){
    if(!selectedMedia||lessonBusy)return;
    if(cloudQuestions.some(q=>!q.question_text.trim()||!q.correct_answer.trim())){setLessonMessage('Please fill in every question and answer, or remove empty questions.');return;}
    setLessonBusy(true);setLessonMessage('Saving questions…');
    try{
      const existing=cloudQuestions.filter(q=>!q.id.startsWith('new-'));
      const added=cloudQuestions.filter(q=>q.id.startsWith('new-'));
      const toRecord=q=>({media_id:selectedMedia.id,question_text:q.question_text.trim(),correct_answer:q.correct_answer.trim(),distractors:Array.isArray(q.distractors)?q.distractors:q.distractors.split(',').map(x=>x.trim()).filter(Boolean),tense:q.tense,category:q.category,presentation_mode:q.presentation_mode,language:q.language,is_published:!!q.is_published});
      for(const q of existing){const {error}=await supabase.from('questions').update(toRecord(q)).eq('id',q.id);if(error)throw error;}
      if(added.length){const {error}=await supabase.from('questions').insert(added.map(toRecord));if(error)throw error;}
      const {data,error}=await supabase.from('questions').select('id,question_text,correct_answer,distractors,tense,category,presentation_mode,is_published,language').eq('media_id',selectedMedia.id).order('created_at');
      if(error)throw error;setCloudQuestions(data||[]);setCloudCounts(old=>({...old,[selectedMedia.id]:(data||[]).length}));setLessonMessage('Questions saved.');
    }catch(e){setLessonMessage('Could not save: '+e.message);}finally{setLessonBusy(false);}
  }
  async function deleteCloudQuestion(question){
    if(lessonBusy || !selectedMedia) return;
    if(!window.confirm(`Delete this question permanently?\n\n${question.question_text || '(New question)'}`)) return;
    if(question.id.startsWith('new-')){
      setCloudQuestions(old=>old.filter(q=>q.id!==question.id));
      setLessonMessage('Unsaved question removed.');
      return;
    }
    setLessonBusy(true);
    setLessonMessage('Deleting question…');
    try{
      const {data,error}=await supabase.from('questions').delete().eq('id',question.id).eq('media_id',selectedMedia.id).select('id');
      if(error)throw error;
      if(!data?.length)throw new Error('The question was not deleted. Check administrator permissions.');
      setCloudQuestions(old=>old.filter(q=>q.id!==question.id));
      setCloudCounts(old=>({...old,[selectedMedia.id]:Math.max(0,(old[selectedMedia.id]||0)-1)}));
      setLessonMessage('Question deleted permanently.');
    }catch(e){setLessonMessage('Could not delete question: '+(e.message||String(e)));}
    finally{setLessonBusy(false);}
  }
  async function deleteCloudMedia(item){
    if(lessonBusy || uploading) return;
    if(!window.confirm(`Permanently delete “${item.title}” and ALL its questions? This cannot be undone.`))return;
    setLessonBusy(true);
    setAdminMessage('Deleting picture/video and its questions…');
    try{
      // Delete the database records before removing the stored file.
      const {error:questionError}=await supabase.from('questions').delete().eq('media_id',item.id);
      if(questionError)throw questionError;
      const {data:deleted,error:mediaError}=await supabase.from('media').delete().eq('id',item.id).select('id');
      if(mediaError)throw mediaError;
      if(!deleted?.length)throw new Error('The picture was not deleted. Check administrator permissions.');
      setCloudMedia(old=>old.filter(m=>m.id!==item.id));
      setPublishedLessons(old=>old.filter(m=>m.id!==item.id));
      if(selectedMedia?.id===item.id){setSelectedMedia(null);setCloudQuestions([]);setPage('admin');}
      const {error:storageError}=await supabase.storage.from('lesson-media').remove([item.storage_path]);
      setAdminMessage(storageError ? 'Picture and questions deleted from the library, but the stored file could not be removed: '+storageError.message : 'Picture/video and its questions deleted permanently.');
    }catch(e){setAdminMessage('Could not finish deletion: '+(e.message||String(e))+'. Some questions may already have been deleted.');}
    finally{setLessonBusy(false);}
  }
  async function generateCloudQuestions(){
    if(!selectedMedia||lessonBusy)return;
    if(selectedMedia.media_type==='video'){setLessonMessage('AI analysis of videos is not available yet. You can still add questions manually.');return;}
    setLessonBusy(true);setLessonMessage('AI is examining the picture. This may take a moment…');
    try{
      const {data,error}=await supabase.functions.invoke('generate-questions',{body:{media_id:selectedMedia.id,language:lessonLanguage}});
      if(error)throw new Error(data?.error||error.message);
      if(data?.error)throw new Error(data.error);
      if(!Array.isArray(data?.questions)||!data.questions.length)throw new Error('No questions returned.');
      const suggestions=data.questions.map(q=>({...blankCloudQuestion(),question_text:q.question_text||'',correct_answer:q.correct_answer||'',distractors:Array.isArray(q.distractors)?q.distractors:[],tense:q.tense||'present_continuous',category:q.category||'what',presentation_mode:q.presentation_mode||'visible',language:lessonLanguage}));
      setCloudQuestions(old=>[...old,...suggestions]);setLessonMessage(`${suggestions.length} AI suggestions added. Review and save them before publishing.`);
    }catch(e){setLessonMessage('AI generation unavailable: '+e.message+' Check the Edge Function setup instructions.');}
    finally{setLessonBusy(false);}
  }
  async function publishCloudLesson(){
    if(!selectedMedia||lessonBusy)return;
    if(cloudQuestions.some(q=>q.id.startsWith('new-'))){setLessonMessage('Save your questions before publishing.');return;}
    const approved=cloudQuestions.filter(q=>q.is_published);
    if(!approved.length){setLessonMessage('Tick at least one approved question before publishing.');return;}
    setLessonBusy(true);
    const {error}=await supabase.from('media').update({is_published:true}).eq('id',selectedMedia.id);
    if(error)setLessonMessage('Could not publish: '+error.message);
    else{setSelectedMedia(m=>({...m,is_published:true}));setCloudMedia(old=>old.map(m=>m.id===selectedMedia.id?{...m,is_published:true}:m));setLessonMessage('Lesson published! Approved questions can now be used by learners.');}
    setLessonBusy(false);
  }
  // Revoke only the previous offline preview URLs. Session URLs are created
  // again when a new session starts; avoid retaining expired signed URLs.
  function showDownloadedLessons(downloaded){
    offlineObjectUrls.current.forEach(URL.revokeObjectURL);
    const urls=[];
    const ready=downloaded.map(item=>{
      const url=URL.createObjectURL(item.blob);
      urls.push(url);
      return {id:item.id,title:item.title,type:item.type,url,questions:item.questions};
    });
    offlineObjectUrls.current=urls;
    setPublishedLessons(ready);
    return ready;
  }
  // Bundled media and questions are shipped in public/lessons and copied into
  // the installed Android application by the Vite/Capacitor build.
  // An absent manifest means this is still the web/offline-cache edition.
  async function loadBundledLessons(language){
    const response=await fetch(BUNDLED_LESSONS_MANIFEST,{cache:'no-store'});
    if(response.status===404)return null;
    if(!response.ok)throw new Error('The bundled lesson manifest could not be opened');
    const manifest=await response.json();
    if(!Array.isArray(manifest.lessons))throw new Error('The bundled lesson manifest is invalid');
    const usable=manifest.lessons.map(item=>({
      ...item,
      questions:(item.questions||[]).filter(q=>q.language===language && q.question?.trim() && q.answer?.trim())
    })).filter(item=>item.questions.length);
    // All bundled media must be local assets, never signed or remote URLs.
    const downloaded=await Promise.all(usable.map(async item=>{
      if(typeof item.media!=='string' || !/^\/lessons\/media\/[a-zA-Z0-9._-]+$/.test(item.media))
        throw new Error('Invalid bundled media path');
      const mediaResponse=await fetch(item.media);
      if(!mediaResponse.ok)throw new Error('Missing bundled picture: '+item.title);
      return {id:item.id,title:item.title,type:item.type,questions:item.questions,
        blob:await mediaResponse.blob()};
    }));
    return downloaded;
  }
  async function syncPublishedLessons(language, base){
    if(!navigator.onLine)return base;
    if(syncJobs.current.has(language))return syncJobs.current.get(language);
    const job=(async()=>{
      const media=await fetchAll(()=>supabase.from('media').select('id,title,media_type,storage_path').eq('is_published',true).order('id'));
      const questions=await fetchAll(()=>supabase.from('questions').select('id,media_id,question_text,correct_answer,distractors,language').eq('is_published',true).eq('language',language).order('id'));
      const usable=media.map(m=>({...m,questions:questions.filter(q=>q.media_id===m.id && q.question_text?.trim() && q.correct_answer?.trim()).map(q=>({id:q.id,question:q.question_text,answer:q.correct_answer,distractors:Array.isArray(q.distractors)?q.distractors.join(', '):String(q.distractors||'')}))})).filter(m=>m.questions.length);
      // Retain the installed pack if the server unexpectedly returns no content.
      if(!usable.length && base.length)throw new Error('No published lessons returned');
      const old=new Map(base.map(m=>[m.id,m]));
      const downloaded=[];
      for(let i=0;i<usable.length;i+=6){
        const batch=await Promise.all(usable.slice(i,i+6).map(async m=>{
          let blob=old.get(m.id)?.blob;
          if(!blob?.size){
            const response=await fetch(import.meta.env.VITE_SUPABASE_URL+'/functions/v1/smart-worker',{method:'POST',headers:{'Content-Type':'application/json',apikey:import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY},body:JSON.stringify({media_id:m.id}),signal:AbortSignal.timeout(20000)});
            if(!response.ok)throw new Error('A published picture could not be accessed');
            const payload=await response.json();
            if(!payload?.url)throw new Error('Missing published picture link');
            const file=await fetch(payload.url,{signal:AbortSignal.timeout(30000)});
            if(!file.ok)throw new Error('A published picture could not be downloaded');
            blob=await file.blob();if(!blob.size)throw new Error('Empty media file');
          }
          return {id:m.id,title:m.title,type:m.media_type,questions:m.questions,blob};
        }));
        downloaded.push(...batch);
      }
      await writeOfflinePack(language,downloaded);
      return downloaded;
    })();
    syncJobs.current.set(language,job);
    try{return await job;}finally{syncJobs.current.delete(language);}
  }
  async function localLessons(language){
    try{const saved=await readOfflinePack(language);if(saved?.lessons?.length)return saved.lessons;}catch{}
    try{return await loadBundledLessons(language)||[];}catch{return [];}
  }
  async function loadPublishedLessons(){
    setPublicLoading(true);setPublicError('');
    try{
      const language=learnerLanguage;
      let lessons=await localLessons(language);
      if(lessons.length){
        // Start immediately with local content; the next round uses the refreshed pack.
        syncPublishedLessons(language,lessons).catch(e=>console.warn('Lesson sync deferred',e));
      }else if(navigator.onLine){
        try{lessons=await syncPublishedLessons(language,lessons);}catch(e){console.warn('Lesson sync failed',e);}
      }
      if(!lessons.length)setPublicError('No lessons available yet. Connect to Wi-Fi and try again.');
      return showDownloadedLessons(lessons);
    }finally{setPublicLoading(false);}
  }
  useEffect(()=>{
    // Background refresh never replaces the active round.
    let cancelled=false;
    async function refresh(){
      if(!FULL_ACCESS||!navigator.onLine)return;
      const base=await localLessons(learnerLanguage);
      if(!cancelled)syncPublishedLessons(learnerLanguage,base).catch(e=>console.warn('Lesson sync deferred',e));
    }
    refresh();window.addEventListener('online',refresh);window.addEventListener('focus',refresh);
    return()=>{cancelled=true;window.removeEventListener('online',refresh);window.removeEventListener('focus',refresh);};
  },[page,learnerLanguage,FULL_ACCESS]);
  async function signIn(e){
    e.preventDefault();setAdminMessage('Signing in…');
    const {error}=await supabase.auth.signInWithPassword({email:email.trim(),password});
    setPassword('');
    setAdminMessage(error?'Sign-in failed: '+error.message:'Signed in. Checking administrator access…');
  }
  async function signOut(){await supabase.auth.signOut();setAdminMessage('Signed out.');}
  function selectUploadFiles(files){
    if(uploading)return;
    const accepted=Array.from(files||[]).filter(f=>f.type.startsWith('image/')||f.type.startsWith('video/')||/\.(gif|png|jpe?g|webp|bmp|avif|mp4|webm|mov|m4v)$/i.test(f.name));
    setUploadFiles(old=>{
      const seen=new Set(old.map(f=>`${f.name}:${f.size}:${f.lastModified}`));
      return [...old,...accepted.filter(f=>!seen.has(`${f.name}:${f.size}:${f.lastModified}`))];
    });
    setUploadStatus([]);
    setAdminMessage(accepted.length===0?'No supported pictures or videos found.':'');
  }
  async function uploadAll(){
    if(!adminAllowed||uploading||!uploadFiles.length)return;
    setUploading(true);setAdminMessage('Uploading files. Keep this tab open.');
    const statuses=uploadFiles.map(f=>({name:f.name,status:'Waiting'}));
    setUploadStatus([...statuses]);let successes=0;
    for(let i=0;i<uploadFiles.length;i++){
      const file=uploadFiles[i];
      statuses[i]={name:file.name,status:'Uploading…'};setUploadStatus([...statuses]);
      try{
        if(!file.type.startsWith('image/')&&!file.type.startsWith('video/'))throw new Error('Only images and videos are supported');
        if(file.size>50*1024*1024)throw new Error('File exceeds the 50 MB uploader limit');
        const ext=(file.name.split('.').pop()||'bin').replace(/[^a-z0-9]/gi,'').toLowerCase().slice(0,10);
        const path=`library/${crypto.randomUUID()}.${ext||'bin'}`;
        const {error:storageError}=await supabase.storage.from('lesson-media').upload(path,file,{contentType:file.type||'application/octet-stream',upsert:false});
        if(storageError)throw storageError;
        const title=file.name.replace(/\.[^.]+$/,'').replace(/[_-]+/g,' ').trim()||'Untitled media';
        const {data,error:dbError}=await supabase.from('media').insert({title,media_type:file.type.startsWith('video/')?'video':'image',storage_path:path,is_published:false,owner_id:null}).select('id,title,media_type,storage_path,is_published,created_at').single();
        if(dbError){await supabase.storage.from('lesson-media').remove([path]);throw dbError;}
        setCloudMedia(prev=>[data,...prev]);successes++;
        statuses[i]={name:file.name,status:'Uploaded as draft'};
      }catch(err){statuses[i]={name:file.name,status:'Failed: '+(err.message||String(err))};}
      setUploadStatus([...statuses]);
    }
    setUploading(false);setUploadFiles([]);
    setAdminMessage(`${successes} of ${statuses.length} files uploaded. Drafts are private and not yet visible in the learning game.`);
  }
  const srcFor=item=>item.url||urls[item.id];
  const current=plan[step];const currentItem=all.find(x=>x.id===current?.mediaId);
  const answerWords=current?.question.answer.trim().split(/\s+/).filter(Boolean)||[];
  const correct=checked&&picked.length===answerWords.length&&picked.every((x,i)=>x.word===answerWords[i]);
  useEffect(() => { setHintVisible(false);setUsedHint(false);setFirstAttemptMade(false); }, [step, plan]);
  useEffect(()=>{if(!failed||page!=='play'||!current)return;
    clearTimeout(questionTimer.current);
    let live=true, timer; const started=Date.now();
    const advance=()=>{if(!live)return;live=false;stopVoice();resetQuestionState();setPlan(p=>[...p.slice(0,step),...p.slice(step+1),p[step]]);};
    const watchdog=setTimeout(advance,30000);
    speak(current.question.answer,learnerLanguage,()=>{if(live)timer=setTimeout(advance,Math.max(500,5000-(Date.now()-started)));});
    return ()=>{live=false;clearTimeout(timer);clearTimeout(watchdog);};
  },[failed,page,step,plan]);
  const [daily,setDaily]=useState(()=>dailyRecord(activeChildId));
  useEffect(()=>{if(FULL_ACCESS&&page==='purchase')setPage('home');},[FULL_ACCESS,page]);
  const [breakAnswer,setBreakAnswer]=useState('');
  const [breakGate,setBreakGate]=useState(()=>({a:12+Math.floor(Math.random()*8),b:7+Math.floor(Math.random()*8)}));
  const [breakUnlocked,setBreakUnlocked]=useState(false);
  const [showSound,setShowSound]=useState(false);
  useEffect(()=>{setBreakUnlocked(false);setBreakAnswer('');},[page]);
  const remaining=remainingDaily(dailyRecord(activeChildId),activeChildId);
  const dailyBlocked=(!FULL_ACCESS||!!activeChildId) && remaining===0;
  useEffect(()=>{
    setDaily(dailyRecord(activeChildId));setBreakUnlocked(false);setBreakAnswer('');
    setBreakGate({a:12+Math.floor(Math.random()*8),b:7+Math.floor(Math.random()*8)});
  },[activeChildId,FULL_ACCESS]);
  useEffect(()=>{
    if(!FULL_ACCESS)return;
    if(!activeChildId)return;
    let last=performance.now();
    let running=page==='play' && !!current && !parentMilestone && !document.hidden;
    function tick(){
      const now=performance.now();const elapsed=Math.max(0,now-last);last=now;
      const r=dailyRecord(activeChildId);
      if(running && elapsed>0 && remainingDaily(r,activeChildId)>0){r.used+=Math.min(elapsed,remainingDaily(r,activeChildId));saveDaily(activeChildId,r);}
      setDaily(r);
      running=page==='play' && !!current && !parentMilestone && !document.hidden;
    }
    const timer=setInterval(tick,1000);
    document.addEventListener('visibilitychange',tick);window.addEventListener('pagehide',tick);
    return ()=>{clearInterval(timer);document.removeEventListener('visibilitychange',tick);window.removeEventListener('pagehide',tick);tick();};
  },[activeChildId,page,!!current,parentMilestone,FULL_ACCESS]);
  // Free allowance is shared across profiles and counts all foreground app time.
  useEffect(()=>{
    if(FULL_ACCESS)return;
    let last=Date.now(), running=!document.hidden, day=localDay();
    if(running)registerTrialDay(day);
    function tick(event){
      const now=Date.now(), today=localDay();
      if(running){
        const days=registerTrialDay(day);
        if(Object.hasOwn(days,day)){
          const midnight=new Date(now);midnight.setHours(0,0,0,0);
          const end=day===today?now:Math.min(now,midnight.getTime());
          days[day]=Math.min(1200000,(days[day]||0)+Math.max(0,end-last));
          localStorage.setItem(TRIAL_KEY,JSON.stringify(days));
        }
      }
      const visible=!document.hidden&&event?.type!=='pagehide';
      if(visible){
        const days=registerTrialDay(today);
        if(running&&day!==today&&Object.hasOwn(days,today)){
          const midnight=new Date(now);midnight.setHours(0,0,0,0);
          days[today]=Math.min(1200000,(days[today]||0)+Math.max(0,now-Math.max(last,midnight.getTime())));
          localStorage.setItem(TRIAL_KEY,JSON.stringify(days));
        }
      }
      day=today;last=now;running=visible;
      setDaily(dailyRecord(activeChildId));
    }
    tick();
    const timer=setInterval(tick,1000);
    document.addEventListener('visibilitychange',tick);
    window.addEventListener('pagehide',tick);window.addEventListener('pageshow',tick);window.addEventListener('focus',tick);
    return ()=>{clearInterval(timer);document.removeEventListener('visibilitychange',tick);window.removeEventListener('pagehide',tick);window.removeEventListener('pageshow',tick);window.removeEventListener('focus',tick);};
  },[FULL_ACCESS]);
  useEffect(()=>{
    if(!FULL_ACCESS&&dailyBlocked&&page!=='purchase'&&page!=='break'){
      stopVoice();setCelebration('');setHintVisible(false);setIntro(false);setPage('break');
    }
    if(!FULL_ACCESS&&!dailyBlocked&&page==='break')setPage('home');
  },[FULL_ACCESS,dailyBlocked,page]);
  useEffect(()=>{
    if(dailyBlocked && page==='play'){stopVoice();setCelebration('');setHintVisible(false);setPage('break');}
  },[dailyBlocked,page]);
  function closeTimeSettings(){setBreakUnlocked(false);setBreakAnswer('');setBreakGate({a:12+Math.floor(Math.random()*8),b:7+Math.floor(Math.random()*8)});setPage(settingsReturn.current==='play' && remainingDaily(dailyRecord(activeChildId),activeChildId)>0?'play':settingsReturn.current==='break'&&remainingDaily(dailyRecord(activeChildId),activeChildId)===0?'break':'home');}
  function openTimeSettings(){if(!FULL_ACCESS||!activeChildId)return;settingsReturn.current=page;stopVoice();setBreakUnlocked(false);setBreakAnswer('');setBreakGate({a:12+Math.floor(Math.random()*8),b:7+Math.floor(Math.random()*8)});setPage('time-settings');}
  function allowExtra(minutes){if(!FULL_ACCESS||!breakUnlocked||!activeChildId||![15,30,60].includes(minutes))return;const r=dailyRecord(activeChildId);r.extra=(r.extra||0)+minutes*60000;saveDaily(activeChildId,r);setDaily({...r});closeTimeSettings();}
  function changeDailyLimit(minutes){if(!FULL_ACCESS||!breakUnlocked||!activeChildId||![30,60,90,120,1440].includes(minutes))return;const limits=readSaved(LIMITS_KEY,{});limits[activeChildId]=minutes;localStorage.setItem(LIMITS_KEY,JSON.stringify(limits));setDaily({...dailyRecord(activeChildId)});closeTimeSettings();}

  const stats=levelStats(plan,childOutcomes);
  // Real mastery: every unique question attempted, with at least 85% correct on first attempt.
  // milestone85Seen is separate from the earlier 5% test flag, so testers can verify it.
  const masteryReached=false && stats.total>0 && stats.attempted===stats.total && stats.firstCorrect/stats.total>=0.85;
  useEffect(()=>{
    if(!activeChildId||!plan.length||parentMilestone||childProgress[learnerLanguage]?.milestone85Seen)return;
    if(masteryReached){
      setParentMilestone(true);setParentUnlocked(false);setParentGateAnswer('');
      stopVoice();
    }
  },[activeChildId,plan,progress,learnerLanguage,parentMilestone]);
  useEffect(() => {
    if (!hintVisible) return;
    const timer = setTimeout(() => setHintVisible(false), 5000);
    return () => clearTimeout(timer);
  }, [hintVisible, step, plan]);
  async function start(){if(!activeChildId){setPage('profiles');return;}if(remainingDaily(dailyRecord(activeChildId),activeChildId)===0){setPage('break');return;}const lessons=FULL_ACCESS?(await loadPublishedLessons()||[]):demoLessons;const unique=new Map();for(const entry of makePlan(FULL_ACCESS?[...sample,...library,...lessons]:lessons))unique.set(questionKey(entry),entry);const p=[...unique.values()];if(!p.length)return;const done=childProgress[learnerLanguage]?.[FULL_ACCESS?"roundCorrect":"demoRoundCorrect"]||{};const completed=p.filter(q=>done[questionKey(q)]);const pending=p.filter(q=>!done[questionKey(q)]);if(!pending.length){resetRound();setPlan(p);setStep(0);}else{setPlan([...completed,...pending]);setStep(completed.length);}setPicked([]);setChecked(false);resetQuestionState();setWordOrder([]);const greetings=readSaved('tillitalk-greetings-v1',{});if(greetings[activeChildId]!==localDay()){greetings[activeChildId]=localDay();localStorage.setItem('tillitalk-greetings-v1',JSON.stringify(greetings));setPage('greeting');}else setPage('play');}
  useEffect(()=>{if(!current)return;const words=current.question.answer.trim().split(/\s+/).filter(Boolean).map((word,i)=>({id:`a${i}`,word}));const extra=current.question.distractors.split(',').map(x=>x.trim()).filter(Boolean).map((word,i)=>({id:`e${i}`,word}));setWordOrder(shuffle([...words,...extra]));},[step,plan]);
  
useEffect(() => {
  if (page !== 'play' || !current || dailyBlocked || parentMilestone || failed || correct) return;

  const timer = setTimeout(() => {
    speak(current.question.question, learnerLanguage);
  }, 400);
  questionTimer.current=timer;

  return () => {
    clearTimeout(timer);
    stopVoice();
  };
}, [page, step, plan, learnerLanguage, dailyBlocked, parentMilestone]);

  useEffect(()=>{
    if(page!=='greeting' || !activeChildId)return;
    const timer=setTimeout(()=>setPage('play'),1800);return ()=>clearTimeout(timer);
  },[page,activeChildId]);
  function openEditor(item){setEditing(item?.id||null);setDraft(item?{...item,questions:item.questions.map(q=>({...q}))}:{id:id(),title:'',type:'image',questions:[newQuestion()]});setFile(null);setError('');setPage('edit');}
  function updateQuestion(qid,field,value){setDraft(d=>({...d,questions:d.questions.map(q=>q.id===qid?{...q,[field]:value}:q)}));}
  async function save(){if(!draft.title.trim()){setError('Please give this picture or video a title.');return;}if(!draft.questions.length||draft.questions.some(q=>!q.question.trim()||!q.answer.trim())){setError('Every question needs both a question and a correct answer.');return;}if(!editing&&!file){setError('Please choose a picture or video.');return;}try{if(file)await dbPut(draft.id,file);const entry={id:draft.id,title:draft.title.trim(),type:file?(file.type.startsWith('video/')?'video':'image'):draft.type,questions:draft.questions,url:undefined};setLibrary(old=>[...old.filter(x=>x.id!==entry.id),entry]);setPage('admin');setError('');}catch(e){setError('Could not save this file. Your browser storage may be full. Try a smaller video.');}}
  async function remove(item){if(!window.confirm(`Delete “${item.title}” and all its questions?`))return;try{await dbDelete(item.id);}catch{}setLibrary(x=>x.filter(y=>y.id!==item.id));}
  useEffect(()=>{
    if(!intro)return;
    const video=introRef.current;
    let active=true;
    const previousOverflow=document.body.style.overflow;
    document.body.style.overflow='hidden';
    const t=setTimeout(()=>setIntro(false),6250);
    const unlockIntro=()=>{
      if(!active||!video||!musicOn)return;
      video.muted=false;
      video.play().catch(()=>{if(active){video.muted=true;video.play().catch(()=>{});}});
    };
    document.addEventListener('pointerup',unlockIntro,true);
    document.addEventListener('click',unlockIntro,true);
    document.addEventListener('keydown',unlockIntro,true);
    if(video){
      video.muted=!musicOn;
      video.play().catch(()=>{
        if(!active)return;
        video.muted=true;
        video.play().catch(()=>{});
      });
    }
    return()=>{active=false;clearTimeout(t);document.removeEventListener('pointerup',unlockIntro,true);document.removeEventListener('click',unlockIntro,true);document.removeEventListener('keydown',unlockIntro,true);document.body.style.overflow=previousOverflow;};
  },[intro]);
  useEffect(()=>{localStorage.setItem('tillitalk-music',musicOn?'on':'off');},[musicOn]);
  useEffect(()=>{
    const audio=musicRef.current;
    if(!audio)return;
    const allowed=()=>musicOn&&!intro&&!document.hidden&&['home','profiles','play'].includes(page)&&!parentMilestone&&(page!=='play'||!dailyBlocked);
    const targetVolume=()=>page==='play'?((activeRecording||window.speechSynthesis?.speaking||window.speechSynthesis?.pending)?0.025:0.09):0.20;
    if(audio.paused)audio.volume=targetVolume();
    const update=()=>{if(!allowed()){audio.pause();return;}if(audio.paused)audio.play().catch(()=>{});};
    const tick=setInterval(()=>{
      const target=targetVolume();
      audio.volume=Math.max(0,Math.min(1,audio.volume+(target-audio.volume)*0.22));
    },80);
    const events=['pointerdown','pointerup','click','touchend','keydown'];
    update();document.addEventListener('visibilitychange',update);
    events.forEach(event=>document.addEventListener(event,update,true));
    window.addEventListener('focus',update);
    return()=>{clearInterval(tick);document.removeEventListener('visibilitychange',update);events.forEach(event=>document.removeEventListener(event,update,true));window.removeEventListener('focus',update);};
  },[intro,musicOn,page,parentMilestone,dailyBlocked]);
  useEffect(()=>()=>{musicRef.current?.pause();},[]);
  useEffect(()=>{if(!stars)return;const t=setTimeout(()=>setStars(0),2900);return()=>clearTimeout(t);},[stars]);
  useEffect(()=>{setStars(0);},[page,step,activeChildId]);
  const approvedMedia=cloudMedia.filter(m=>m.is_published && approvedCounts?.[m.id]>0);
  const approvedTotal=approvedMedia.reduce((sum,m)=>sum+approvedCounts[m.id],0);
 
return <div className="app">
  <audio ref={musicRef} src="/TilliTalk-Woodland-Loop.ogg" loop preload="auto" />
  {intro&&<div className="tt-intro" role="dialog" aria-label="Welcome to TilliTalk">
    <audio ref={introRef} src="/animations/intro.ogg" preload="auto" />
    <img className="tt-intro-animation" src="/animations/intro.webp" alt="" onError={()=>setIntro(false)} />
    <div className="tt-intro-title" aria-hidden="true">TilliTalk</div>
  </div>}
  {page==='play'&&stars>0&&!parentMilestone&&<img key={stars} className="tt-star-sprinkles" src="/animations/stars.webp" style={{width:'min(82vw, 1000px)',maxHeight:'58vh',top:'15%'}} alt="" aria-hidden="true" onError={()=>setStars(0)} />}

  {page === 'play' && celebration === 'streamers-fallback' && (
    <div className="streamer-celebration" aria-label="Celebration!" role="status">
      <span>🎊</span>
      <span>🎉</span>
      <span>✨</span>
      <span>🎊</span>
      <span>🎉</span>
      <strong>Hooray! You're a star!</strong>
    </div>
  )}

 
{page === 'play' && (['fox','streamers'].includes(celebration)) && (
  <div role="status" aria-label={celebration === 'fox' ? 'Tilly dances for you!' : 'Hooray! You are a star!'} style={{position:'fixed',inset:0,zIndex:9999,display:'flex',alignItems:'center',justifyContent:'center',pointerEvents:'auto',background:'transparent'}}>
    <img key={celebration} src={celebration === 'fox' ? '/animations/fox.webp' : '/animations/streamers.webp'} alt="" onError={()=>setCelebration('streamers-fallback')} style={{width:celebration === 'fox' ? 'min(65vw, 480px)' : 'min(95vw, 960px)',maxHeight:'80vh',objectFit:'contain',pointerEvents:'none'}} />
    <button type="button" onClick={()=>setCelebration('')} style={{position:'absolute',right:16,bottom:16}}>Continue ➜</button>
  </div>
)}


  
    <header className="topbar">
  {['home','play','break'].includes(page)&&<button type="button" onClick={()=>{if(FULL_ACCESS){if(activeChildId)openTimeSettings();else setPage('profiles');}else{stopVoice();setBreakGate({a:12+Math.floor(Math.random()*8),b:7+Math.floor(Math.random()*8)});setPage('purchase');}}}>🔒 Parents</button>}
  <button className="brand" onClick={()=>setPage('home')}>
    <img
      src="/tillitalk-logo.png"
      alt="TilliTalk"
      className="tillitalk-brand-logo"
    />
  </button>
 <span style={{background:"#eee3fa",color:"#7952a3",borderRadius:20,padding:"5px 10px",fontWeight:700,fontSize:14,whiteSpace:"nowrap"}}>{FULL_ACCESS?'Level 1':`Free demo · Day ${Math.min(3,Math.max(1,Object.keys(trialDays()).length))} of 3`}</span>
 <nav>
  {(!FULL_ACCESS||activeChild) && ['home','play','break','profiles','greeting'].includes(page) && <DailyClock remaining={remaining} allowance={dailyMinutes(activeChildId)*60000+(FULL_ACCESS?(dailyRecord(activeChildId).extra||0):0)}/>}
  <button onClick={()=>setPage('home')}>Home</button>
  <button aria-label={musicOn?'Turn music off':'Turn music on'} aria-pressed={musicOn} onClick={()=>setMusicOn(v=>!v)}>{musicOn?'🎵':'🔇'}</button>
  <button hidden onClick={()=>setPage('admin')}>Pictures & Admin</button>
</nav>
</header>
    <main>
      {page==='profiles'&&(FULL_ACCESS||!dailyBlocked)&&<section className="hero" style={{maxWidth:580,margin:'auto'}}>
        <h1>🦊 Who is learning today?</h1>
        <p>Choose your own animal and nickname. Everyone's progress stays separate on this device.</p>
        <div style={{display:'flex',gap:10,flexWrap:'wrap',justifyContent:'center',marginBottom:20}}>
          {profiles.map(child=><button key={child.id} type="button" className={child.id===activeChildId?'primary':''} onClick={()=>{setActiveChildId(child.id);setPage('home');}} style={{fontSize:18,padding:14}}>{child.avatar} {child.name}</button>)}
        </div>
        <h2>Add a child</h2>
        <label>Nickname <input maxLength={30} value={newChildName} onChange={e=>setNewChildName(e.target.value)} placeholder="First name or nickname" /></label>
        <div style={{display:'flex',gap:8,flexWrap:'wrap',justifyContent:'center',margin:'14px 0'}}>
          {AVATARS.map(avatar=><button key={avatar} type="button" aria-label={`Choose ${avatar}`} aria-pressed={newChildAvatar===avatar} onClick={()=>setNewChildAvatar(avatar)} style={{fontSize:25,border:newChildAvatar===avatar?'3px solid #8a65b5':undefined}}>{avatar}</button>)}
        </div>
        <button className="primary" type="button" disabled={!newChildName.trim()} onClick={()=>{addChild();setPage('home');}}>Add child</button>
        <button type="button" onClick={()=>setPage('home')}>Back home</button>
      </section>}
      {page==='home'&&(FULL_ACCESS||!dailyBlocked)&&<section className="hero"><div className="hero-emoji">🐶 💬 🌟</div><h1>Let's talk!</h1><p>Look, listen, and make sentences with words.</p><div className="language-picker" hidden={!FULL_ACCESS}><label>Learning language <select value={learnerLanguage} onChange={e=>setLearnerLanguage(e.target.value)}>{languages.map(([code,name])=><option key={code} value={code}>{name}</option>)}</select></label></div><div style={{margin:'14px 0'}}><button type="button" onClick={()=>setPage('profiles')}>{activeChild?`${activeChild.avatar} ${activeChild.name} · Switch child`:'🐻 Choose or add a child'}</button></div><button className="primary big" disabled={publicLoading} onClick={start}>{publicLoading?'Loading lessons…':'▶ Start learning'}</button>{publicError&&<p className="hint" role="status">{publicError}</p>}<div className="hint">{FULL_ACCESS?"Questions switch pictures after 1–2 turns, then revisit earlier pictures.":"Enjoy 20 minutes of app time on each of 3 days you open TilliTalk."}</div>{FULL_ACCESS&&activeChild&&<button onClick={openTimeSettings}>🔒 Grown-ups: learning time</button>}{!FULL_ACCESS&&<button onClick={()=>{setBreakUnlocked(false);setBreakAnswer('');setPage('purchase');}}>Grown-ups: unlock Level 1</button>}</section>}
      {page==='greeting'&&(FULL_ACCESS||!dailyBlocked)&&<section className="hero"><div className="hero-emoji">🦊 🌟</div><h1>Hi, {activeChild?.name}!</h1><p>Ready to learn?</p><button className="primary" onClick={()=>setPage('play')}>Start learning →</button></section>}
      {page==='break'&&<section className="hero" style={{maxWidth:580,margin:'auto'}}>
        <div className="hero-emoji">🦊 🌙 ⭐</div><h1>{FULL_ACCESS?'Time for a little break!':(trialExpired()?'Your free trial has ended':'Your 20 minutes are up for today')}</h1>
        {dailyBlocked&&(FULL_ACCESS||!trialExpired())&&<>{activeChild?.name&&<h2>See you tomorrow, {activeChild.name}!</h2>}<p>Wonderful learning today! Rest your eyes and stretch your legs.</p></>}
        {!FULL_ACCESS?<><p>{trialExpired()?"Unlock the complete TilliTalk Level 1 learning experience with a one-time payment.":"Come back tomorrow, or ask a grown-up to purchase the full app."}</p><button className="primary" onClick={()=>{setBreakUnlocked(false);setBreakAnswer('');setPage('purchase');}}>Grown-ups: unlock Level 1</button></>:!dailyBlocked?<button className="primary" onClick={()=>setPage('home')}>Back to learning</button>:<>
          <p>Come back tomorrow, or ask a grown-up.</p><button onClick={openTimeSettings}>🔒 More time options</button><button onClick={()=>{setBreakUnlocked(false);setPage('profiles');}}>Switch child</button>
          {!breakUnlocked?<GrownUpGate gate={breakGate} answer={breakAnswer} setAnswer={setBreakAnswer} onUnlock={()=>setBreakUnlocked(true)}/>:<button className="primary" onClick={()=>allowExtra(15)}>Allow 15 extra minutes</button>}
        </>}
        <button onClick={()=>{setBreakUnlocked(false);setBreakAnswer('');setPage('home');}}>Home</button>
      </section>}
      {page==='time-settings'&&FULL_ACCESS&&activeChild&&<section className="hero" style={{maxWidth:580,margin:'auto'}}>
        <h1>🔒 Learning time for {activeChild.name}</h1>
        {!breakUnlocked?<GrownUpGate gate={breakGate} answer={breakAnswer} setAnswer={setBreakAnswer} onUnlock={()=>setBreakUnlocked(true)}/>:<>
          <p>{Math.ceil(remaining/60000)} minutes remaining today.</p><h2>Daily allowance</h2><p>Changes apply to this child every day until changed again.</p>
          <div style={{display:'flex',flexWrap:'wrap',gap:8,justifyContent:'center'}}>{[30,60,90,120,1440].map(n=><button key={n} className={dailyMinutes(activeChildId)===n?'primary':''} onClick={()=>changeDailyLimit(n)}>{n===1440?'No daily limit':`${n} minutes`}</button>)}</div>
          <h2>Extra time for today</h2><p>Extra time applies to this child today only and expires at midnight.</p><div style={{display:'flex',gap:8,justifyContent:'center',flexWrap:'wrap'}}>{[15,30,60].map(n=><button key={n} onClick={()=>allowExtra(n)}>+{n} minutes</button>)}</div>
        </>}<button onClick={closeTimeSettings}>Back</button>
      </section>}
      {page==='purchase'&&!FULL_ACCESS&&<section className="hero"><h1>Unlock Level 1</h1>{!breakUnlocked?<GrownUpGate gate={breakGate} answer={breakAnswer} setAnswer={setBreakAnswer} onUnlock={()=>setBreakUnlocked(true)}/>:<><p>One-time purchase. Enjoy 60 minutes of learning daily per child, adjustable by a grown-up.</p><button className="primary" disabled={billingBusy} onClick={()=>purchase('buy')}>Buy Level 1</button><button disabled={billingBusy} onClick={()=>purchase('restore')}>Restore purchase</button><p role="status">{billingBusy?'Connecting to Google Play…':billingMessage}</p></>}<button onClick={()=>{setBreakUnlocked(false);setBreakAnswer('');setPage('home');}}>Home</button></section>}
      {page === 'play' && !dailyBlocked && (
        <section className="play-area">
          <div style={{display:'flex',justifyContent:'flex-end',gap:8}}>
            <button type="button" aria-label="Sound settings" aria-expanded={showSound} onClick={()=>setShowSound(v=>!v)}>{voiceMuted?'🔇':'🔊'}</button>
          </div>
          {showSound&&<div style={{display:'flex',gap:10,alignItems:'center',justifyContent:'flex-end',flexWrap:'wrap'}}>
            <button onClick={toggleMute}>{voiceMuted?'Unmute':'Mute'}</button>
            <label>Volume <input type="range" min="0" max="100" step="5" value={Math.round(voiceVolume*100)} onChange={e=>{const v=Number(e.target.value)/100;setVoiceVolume(v);if(!v)stopVoice();}}/></label>
          </div>}
          {remaining>0&&remaining<=WARNING_MINUTES*60000&&<p className="hint" role="status">🌙 Almost time for a little break!</p>}
          {parentMilestone ? (
            <div className="hero" role="dialog" aria-modal="true" aria-label="Grown-up time">
              <h1>🌟 Wonderful learning!</h1>
              <h2>Please give the tablet to a grown-up.</h2>
              {!parentUnlocked ? <>
                <GrownUpGate gate={parentGate} answer={parentGateAnswer} setAnswer={setParentGateAnswer} onUnlock={()=>setParentUnlocked(true)}/>
              </> : <>
                <p>{activeChild?.name} has completed every Level 1 question and answered at least 85% correctly on the first try!</p>
                <p>Level 2 purchasing is not available yet. No payment will be taken. Level 1 can always be replayed.</p>
                <button className="primary" onClick={closeMilestone}>Not now — keep practising</button>
              </>}
            </div>
          ) : !current ? (
            <div className="hero">
              <h1>🎉 Amazing work!</h1>
              <p>You finished this round.</p>
              <button className="primary" onClick={start}>Play again</button>
              <button onClick={() => setPage('home')}>Home</button>
            </div>
          ) : (
            <>
              <div className="play-card">
                <Media item={currentItem} src={srcFor(currentItem)} />
                <div className="question-line">
                  <h2>{current.question.question}</h2>
                  <button aria-label="Hear question" className="sound" onClick={() => speak(current.question.question, learnerLanguage)}>🔊</button>
                </div>
                <div className="answer-zone" aria-label="Your answer" style={{minHeight:48}}>
                  {picked.length ? picked.map(x => (
                    <button key={x.id} className="word selected" disabled={correct||failed} onClick={() => {
                      setPicked(p => p.filter(w => w.id !== x.id));
                      setChecked(false);
                    }}>{x.word}</button>
                  )) : null}
                </div>
                <div className="word-bank">
                  {wordOrder.filter(x => !picked.some(p => p.id === x.id)).map(x => (
                    <button key={x.id} className="word" disabled={correct||failed} onClick={() => {
                      setPicked(p => [...p, x]);
                      setChecked(false);
                      speak(x.word, learnerLanguage);
                    }}>{x.word}</button>
                  ))}
                </div>
                {(checked||retryMessage) && (
                  <div role="status" className={'feedback ' + (correct ? 'good' : 'try')}>
                    {failed ? "💛 Let’s try this one again later!" : feedbackText}
                  </div>
                )}
                {(hintVisible||failed) && !correct && (
                  <div className="hint" role="status" aria-live="polite">
                    💡 {current.question.answer}
                  </div>
                )}
                <div className="actions">
                  <button type="button" onClick={() => {setHintVisible(true);setUsedHint(true);}} disabled={correct||failed}>💡 Hint</button>
                  <button disabled={correct||failed} onClick={() => { setPicked([]); setChecked(false); }}>Clear</button>
                  {correct ? (
                    <button className="primary" onClick={() => {
                      stopVoice();
                      setStep(s => s + 1);
                      resetQuestionState();
                    }}>Next ➜</button>
                  ) : (
                    <button className="primary" disabled={!picked.length||failed} onClick={() => {
                      const isCorrect = picked.length === answerWords.length &&
                        picked.every((x, i) => x.word === answerWords[i]);
                      clearTimeout(questionTimer.current);
                      setChecked(true);
                      if (!firstAttemptMade) {recordOutcome(isCorrect && !usedHint ? 'correct' : usedHint ? 'hint' : 'wrong');setFirstAttemptMade(true);}
                      if (!isCorrect) {if(firstAttemptMade){setFailed(true);}else{setPicked([]);setChecked(false);setRetryMessage(true);playFeedback('encouragement');}return;}
                      if (isCorrect) {
                        setRetryMessage(false);saveRoundAnswer();
                        const nextCount = correctCount + 1;
                        setCorrectCount(nextCount);
                        if (nextCount % 29 === 0) {setStars(0);setCelebration('fox');}
                        else if (nextCount % 9 === 0) {setStars(0);setCelebration('streamers');}
                        else setStars(Date.now());
                        playFeedback('praise',()=>speak(current.question.answer,learnerLanguage));
                      }
                    }}>Check answer</button>
                  )}
                </div>
              </div>
            </>
          )}
        </section>
      )}
       {page==='admin'&&<section className="parent"><h1>🔒 TilliTalk administrator</h1>
         {!session?<form className="admin-panel" onSubmit={signIn}><h2>Sign in</h2><p className="muted">Use the administrator account you created in Supabase.</p><label>Email<input type="email" autoComplete="username" required value={email} onChange={e=>setEmail(e.target.value)}/></label><label>Password<input type="password" autoComplete="current-password" required value={password} onChange={e=>setPassword(e.target.value)}/></label><button className="primary" type="submit">Sign in</button></form>:
         <><div className="heading-row"><p className="muted">Signed in as {session.user.email}</p><button onClick={signOut}>Sign out</button></div>
           {adminChecking?<p>Checking administrator access…</p>:!adminAllowed?<div className="warning">This account is not on the TilliTalk administrator list. Sign in with the account you registered in Supabase.</div>:
           <><div className="admin-panel"><h2>Bulk upload pictures, GIFs and videos</h2><p className="muted">Choose multiple files together. Each file is saved as a private draft. Nothing is published automatically.</p><div className={'upload-dropzone'+(dragActive?' is-dragging':'')+(uploading?' is-disabled':'')}
             onDragEnter={e=>{e.preventDefault();e.stopPropagation();if(!uploading)setDragActive(true);}}
             onDragOver={e=>{e.preventDefault();e.stopPropagation();if(!uploading)setDragActive(true);}}
             onDragLeave={e=>{e.preventDefault();e.stopPropagation();if(!e.currentTarget.contains(e.relatedTarget))setDragActive(false);}}
             onDrop={e=>{e.preventDefault();e.stopPropagation();setDragActive(false);selectUploadFiles(e.dataTransfer.files);}}>
             <div className="upload-dropzone-icon" aria-hidden="true">📂</div>
             <strong>Drag pictures, GIFs or videos here</strong>
             <span>or choose files from your computer</span>
             <label className="upload-choose-button">Choose files<input type="file" accept="image/*,video/*,.mov,.m4v" multiple disabled={uploading} onChange={e=>{selectUploadFiles(e.target.files);e.target.value='';}}/></label>
           </div><p>{uploadFiles.length} files selected {uploadFiles.length>0&&<button type="button" disabled={uploading} onClick={()=>{setUploadFiles([]);setUploadStatus([]);}}>Clear selection</button>}</p><button className="primary" disabled={!uploadFiles.length||uploading} onClick={uploadAll}>{uploading?'Uploading…':`Upload ${uploadFiles.length} files`}</button><p className="muted">Upload files up to 50 MB each. Your Supabase project may have a lower storage upload limit. Keep this tab open until uploads finish.</p></div>
           {!!uploadStatus.length&&<div className="admin-panel"><h2>Upload results</h2><ul className="upload-results">{uploadStatus.map((x,i)=><li key={i}><span>{x.name}</span><span>{x.status}</span></li>)}</ul></div>}
           <div className="admin-panel">
             <h2>Level 1 — English content target</h2>
             {approvedCounts===null?<p>Loading approved counts…</p>:<><p><strong>{approvedTotal} / 500 approved questions</strong> · {approvedMedia.length} published pictures &amp; videos</p><progress value={Math.min(500,approvedTotal)} max={500} style={{width:'100%'}}/><p>{Math.max(0,500-approvedTotal)} questions remaining</p></>}
             <div className="heading-row"><div><h2>🖼️ Your picture library — {cloudMedia.length} items</h2><p className="muted">See each picture, edit its questions, or select several to delete. Drafts stay private until published.</p></div></div>
             <div className="manage-toolbar">
               <input aria-label="Search pictures" placeholder="🔎 Search pictures by title…" value={librarySearch} onChange={e=>setLibrarySearch(e.target.value)}/>
               <button type="button" disabled={!cloudMedia.length||lessonBusy||uploading} onClick={()=>setSelectedForDelete(cloudMedia.filter(m=>m.title.toLowerCase().includes(librarySearch.toLowerCase())).map(m=>m.id))}>Select all shown</button>
               <button type="button" disabled={!selectedForDelete.length} onClick={()=>setSelectedForDelete([])}>Clear selection</button>
               <button type="button" className="danger" disabled={!selectedForDelete.length||lessonBusy||uploading} onClick={deleteSelectedCloudMedia}>🗑 Delete selected ({selectedForDelete.length})</button>
             </div>
             <div className="manage-grid">
               {cloudMedia.filter(m=>m.title.toLowerCase().includes(librarySearch.toLowerCase())).map(m=>(
                 <article key={m.id} className={'manage-card'+(selectedForDelete.includes(m.id)?' is-selected':'')}>
                   <div className="manage-thumb">
                     {cloudPreviews[m.id] ? (m.media_type==='video' ? <video src={cloudPreviews[m.id]} muted playsInline preload="metadata"/> : <img src={cloudPreviews[m.id]} alt={m.title} loading="lazy"/>) : <span>🖼️ Picture preview</span>}
                   </div>
                   <div className="manage-details"><strong>{m.title}</strong><p>{cloudCounts[m.id]??'…'} questions · {m.is_published?'✅ Published':'📝 Draft'}</p></div>
                   <div className="manage-actions">
                     <button type="button" className="primary" disabled={lessonBusy||uploading} onClick={()=>openCloudEditor(m)}>✏️ Edit / Generate Questions</button>
                     <label className="manage-select"><input type="checkbox" checked={selectedForDelete.includes(m.id)} onChange={e=>setSelectedForDelete(old=>e.target.checked?[...old,m.id]:old.filter(x=>x!==m.id))}/> Select to delete</label>
                   </div>
                 </article>
               ))}
             </div>
             {!cloudMedia.length&&<p className="muted">No uploaded pictures yet. Upload pictures above to get started.</p>}
           </div></>}
         </>}
         {adminMessage&&<p role="status" className="hint">{adminMessage}</p>}
       </section>}
      {page==='cloud-edit'&&selectedMedia&&<section className="parent lesson-editor">
        <div className="heading-row"><div><h1>✏️ Lesson editor</h1><p className="muted">Review AI suggestions, save, then publish approved questions.</p></div><button onClick={()=>setPage('admin')}>← Back to admin</button></div>
        <div className="admin-panel"><h2>{selectedMedia.title}</h2>
          {mediaPreview?<Media item={{title:selectedMedia.title,type:selectedMedia.media_type}} src={mediaPreview}/>:<p>Loading private media preview…</p>}
          <p className="muted">Status: {selectedMedia.is_published?'Published':'Private draft'}</p>
          <div className="heading-row"><label>Language for questions <select value={lessonLanguage} onChange={e=>setLessonLanguage(e.target.value)}>{languages.map(([code,name])=><option key={code} value={code}>{name}</option>)}</select></label>
          <button className="primary" disabled={lessonBusy} onClick={generateCloudQuestions}>✨ Generate 8 questions with AI</button></div>
          <p className="muted">AI works with images after the secure Supabase Edge Function is installed. Videos need a later update. Review every suggestion.</p>
        </div>
        <div className="admin-panel"><div className="heading-row"><h2>Questions ({cloudQuestions.length})</h2><button disabled={lessonBusy} onClick={()=>setCloudQuestions(old=>[...old,blankCloudQuestion()])}>+ Add question</button></div>
          {cloudQuestions.map((q,i)=><div className="question-editor" key={q.id}>
            <div className="heading-row"><h3>Question {i+1} · {languages.find(x=>x[0]===q.language)?.[1]||q.language}</h3><label className="approve-toggle"><input type="checkbox" checked={!!q.is_published} onChange={e=>changeCloudQuestion(q.id,'is_published',e.target.checked)}/> Approved for learners</label></div>
            <label>Question<input value={q.question_text} onChange={e=>changeCloudQuestion(q.id,'question_text',e.target.value)}/></label>
            <label>Correct answer<input value={q.correct_answer} onChange={e=>changeCloudQuestion(q.id,'correct_answer',e.target.value)}/></label>
            <label>Extra wrong words (comma-separated)<input value={Array.isArray(q.distractors)?q.distractors.join(', '):q.distractors} onChange={e=>changeCloudQuestion(q.id,'distractors',e.target.value)}/></label>
            <div className="lesson-fields"><label>Grammar level<select value={q.tense} onChange={e=>changeCloudQuestion(q.id,'tense',e.target.value)}><option value="present_continuous">Present / current action</option><option value="past_continuous">Past continuous</option><option value="simple_past">Past</option><option value="future_will">Future</option><option value="future_going_to">Prediction</option></select></label>
            <label>Question type<select value={q.category} onChange={e=>changeCloudQuestion(q.id,'category',e.target.value)}>{['who','what','where','which','why','yes_no','when','how'].map(c=><option key={c} value={c}>{c}</option>)}</select></label>
            <label>Media display<select value={q.presentation_mode} onChange={e=>changeCloudQuestion(q.id,'presentation_mode',e.target.value)}><option value="visible">Keep visible</option><option value="hide_after_view">Hide after viewing</option><option value="pause_before_end">Pause before ending</option></select></label></div>
            <button type="button" className="danger" disabled={lessonBusy} onClick={()=>deleteCloudQuestion(q)}>🗑 Delete question</button>
          </div>)}
          {lessonMessage&&<p role="status" className="hint">{lessonMessage}</p>}
          <div className="actions"><button className="primary" disabled={lessonBusy} onClick={saveCloudQuestions}>{lessonBusy?'Working…':'Save questions'}</button><button disabled={lessonBusy} onClick={publishCloudLesson}>Publish approved lesson</button></div>
        </div>
      </section>}
{page==='edit'&&draft&&<section className="parent editor"><div className="heading-row"><h1>{editing?'Edit media':'Add picture or video'}</h1><button onClick={()=>setPage('admin')}>← Back</button></div><label>Title<input value={draft.title} placeholder="e.g. Brown dog running" onChange={e=>setDraft(d=>({...d,title:e.target.value}))}/></label><label>{editing?'Replace picture/video (optional)':'Picture or video'}<input type="file" accept="image/*,video/mp4,video/webm,video/quicktime" onChange={e=>{const f=e.target.files?.[0];setFile(f||null);setError('');}}/></label>{file&&<p className="muted">Selected: {file.name} ({(file.size/1024/1024).toFixed(1)} MB). Large videos may exceed browser storage limits.</p>}<div className="heading-row"><h2>Questions and answers</h2><button onClick={()=>setDraft(d=>({...d,questions:[...d.questions,newQuestion()]}))}>+ Add question</button></div>{draft.questions.map((q,i)=><div className="question-editor" key={q.id}><div className="heading-row"><h3>Question {i+1}</h3><button className="danger" onClick={()=>setDraft(d=>({...d,questions:d.questions.filter(x=>x.id!==q.id)}))}>Remove</button></div><label>Question<input value={q.question} placeholder="Who is running?" onChange={e=>updateQuestion(q.id,'question',e.target.value)}/></label><label>Correct answer<input value={q.answer} placeholder="The dog" onChange={e=>updateQuestion(q.id,'answer',e.target.value)}/></label><label>Extra wrong words (separate with commas)<input value={q.distractors} placeholder="cat, man, sleeping" onChange={e=>updateQuestion(q.id,'distractors',e.target.value)}/></label></div>)}{error&&<p className="error" role="alert">{error}</p>}<div className="actions"><button onClick={()=>setPage('admin')}>Cancel</button><button className="primary" onClick={save}>Save to library</button></div></section>}
   </main>
{page==='home'&&<footer style={{padding:'8px 12px',margin:0,fontSize:12,lineHeight:1.4,textAlign:'center'}}>
  <a href="/privacy.html" style={{fontSize:12}}>Privacy Policy</a>
  {' · '}
  <a href="/contact.html" style={{fontSize:12}}>Contact</a>
  <span style={{display:'block',fontSize:11}}>© 2026 Tales by Moonlight</span>
</footer>}
  </div>;
}