// CNN 2026 Extended Course — speech recognition & reading practice
// Headphone-required shadowing and read-aloud use ASR-based practice estimates.
'use strict';

let currentReadMode = 'readaloud';
const RecognitionEngine = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognition = null;
let recordingRequested = false;
let isRecording = false;
let stopRequested = false;
let cancelRequested = false;
let shadowingPlaying = false;
let sessionFinal = '';
let accumulatedFinal = '';
let retryCount = 0;
let lastRecognitionError = '';
let restartTimer = null;
let successAudioContext = null;
const HISTORY_KEY = 'cnn2026ReadingHistoryV2';

function readingStatus(message, error = false) {
    const el = document.getElementById('readingStatus');
    if (!el) return;
    el.textContent = message;
    el.style.color = error ? '#b71c1c' : '#5c4861';
}

function enableSuccessAudio() {
    try {
        const Context = window.AudioContext || window.webkitAudioContext;
        if (!Context) return;
        if (!successAudioContext) successAudioContext = new Context();
        if (successAudioContext.state === 'suspended') successAudioContext.resume().catch(() => {});
    } catch (_) { /* Nonessential sound must not block learning. */ }
}

function playSuccessChime() {
    if(window.psEffects){window.psEffects.play('correct');return;}
    if (!successAudioContext || successAudioContext.state !== 'running') return;
    const now = successAudioContext.currentTime;
    [523.25, 659.25, 783.99].forEach((frequency, index) => {
        try {
            const oscillator = successAudioContext.createOscillator();
            const gain = successAudioContext.createGain();
            oscillator.type = 'sine';
            oscillator.frequency.value = frequency;
            gain.gain.setValueAtTime(0.0001, now + index * 0.09);
            gain.gain.exponentialRampToValueAtTime(0.13, now + index * 0.09 + 0.025);
            gain.gain.exponentialRampToValueAtTime(0.0001, now + index * 0.09 + 0.32);
            oscillator.connect(gain);
            gain.connect(successAudioContext.destination);
            oscillator.start(now + index * 0.09);
            oscillator.stop(now + index * 0.09 + 0.34);
        } catch (_) {}
    });
}

function safeSpeechText(finalText, interimText = '') {
    const el = document.getElementById('userSpeechText');
    if (!el) return;
    el.replaceChildren();
    const strong = document.createElement('strong');
    strong.textContent = finalText;
    el.appendChild(strong);
    if (interimText) {
        const span = document.createElement('span');
        span.style.color = '#888';
        span.textContent = (finalText ? ' ' : '') + interimText;
        el.appendChild(span);
    }
}

function spokenWords(text) {
    return String(text || '')
        .toLowerCase()
        .replace(/[\u2018\u2019]/g, "'")
        .replace(/([a-z])'([a-z])/g, '$1$2')
        .match(/[a-z]+|[0-9]+/g) || [];
}


const properNameLists=[["Disney","Mickey Mouse","United States","Steamboat Willie"],["US","November","The Atlantic","Princeton","University of Virginia"],["France","January"],["Rayne Beau","June","Yellowstone National Park","Wyoming","California"],["New York","Kathy Hochul","Thursday","Instagram","TikTok","US","Vivek Murthy"],["International Olympic Committee","Games","Oxford University","Olympic Games"],["Scrabble","Nigel Richards","Saturday","Richards"],["Venice","Pompeii","Pompeii Archaeological Park","Friday"],["US","US Fish and Wildlife Service","Endangered Species Act"],["Thursday","Science","Mount Everest","Yucatan Peninsula"],["Mars","International Space Station","SpaceX","Tuesday"],["Indonesia","Rakus"],["UN","World Water Day","Friday"],["South Africa","BRICS","Brazil","Russia","India","China","Egypt","Ethiopia","Iran","Saudi Arabia","United Arab Emirates","Argentina","US"],["Iceland","Mammoth","Climeworks"],["Elon Musk","Neuralink","Monday","X"],["Ganges River","India"],["World Food Prize","Global Seed Vault","Arctic Circle","Doomsday Vault"],["NHK","Iwao Hakamata"],["Oxfam","Davos"]];
function readTokens(text){return Array.from(String(text||'').matchAll(/[A-Za-z]+(?:[’'][A-Za-z]+)*|[0-9]+/g),m=>({raw:m[0],norm:m[0].toLowerCase().replace(/[’']/g,''),start:m.index,end:m.index+m[0].length}))}
function alignedReading(targetText,spokenText,folder,ignore=false){
const target=readTokens(targetText),heard=readTokens(spokenText),list=ignore?(properNameLists[Number(String(folder).slice(4))-1]||[]):[];
const patterns=list.map(x=>readTokens(x).map(t=>t.norm)).sort((a,b)=>b.length-a.length);
const units=[];for(let i=0;i<target.length;){const p=patterns.find(p=>p.every((v,j)=>{const norm=target[i+j]?.norm;return norm===v||(j===p.length-1&&norm===v+'s'&&/[’']s$/i.test(target[i+j].raw))}));if(p){units.push({start:i,len:p.length,skip:true});i+=p.length}else{units.push({start:i,len:1,skip:false});i++}}
const n=units.length,m=heard.length,dp=Array.from({length:n+1},()=>Array(m+1).fill(null));dp[0][0]={cost:0,prev:null};
function offer(i,j,cost,from,op){if(!dp[i][j]||cost<dp[i][j].cost-1e-8)dp[i][j]={cost,prev:from,op}}
for(let i=0;i<=n;i++)for(let j=0;j<=m;j++){const p=dp[i][j];if(!p)continue;const c=p.cost;if(i<n){const u=units[i];if(u.skip){for(let k=0;k<=Math.min(m-j,u.len+1);k++)offer(i+1,j+k,c+Math.abs(k-u.len)*.0001,[i,j],'ignore')}else{offer(i+1,j,c+1,[i,j],'miss');if(j<m){const match=target[u.start].norm===heard[j].norm;offer(i+1,j+1,c+(match?0:1),[i,j],match?'match':'replace')}}}if(j<m)offer(i,j+1,c+1,[i,j],'extra')}
let i=n,j=m,errors=0,matched=0,ignored=0;const targetState=target.map(()=> 'miss'),heardState=heard.map(()=> 'extra');while(i||j){const p=dp[i][j];if(!p||!p.prev)break;const [a,b]=p.prev;const u=units[a];if(p.op==='ignore'){for(let k=0;k<u.len;k++)targetState[u.start+k]='ignore';for(let k=b;k<j;k++)heardState[k]='ignore';ignored+=u.len}else if(p.op==='match'){targetState[u.start]='match';heardState[b]='match';matched++}else if(p.op==='replace'){targetState[u.start]='miss';heardState[b]='extra';errors++}else if(p.op==='miss'){targetState[u.start]='miss';errors++}else if(p.op==='extra'){heardState[b]='extra';errors++}i=a;j=b}
const total=target.length-ignored,score=total?Math.max(0,Math.min(100,Math.round(100*(1-errors/total)))):0;return {score,matched,ignored,total,errors,target,heard,targetState,heardState}}
function readingAccuracy(targetText,spokenText){return alignedReading(targetText,spokenText,'',false).score}
function markReading(el,text,tokens,states,recognized=false){el.replaceChildren();let last=0;tokens.forEach((t,i)=>{el.append(document.createTextNode(text.slice(last,t.start)));const span=document.createElement('span');span.textContent=t.raw;span.className='ps-read-'+(recognized&&states[i]==='miss'?'extra':states[i]);el.append(span);last=t.end});el.append(document.createTextNode(text.slice(last)))}
function readHistory(){try{const o=JSON.parse(localStorage.getItem(HISTORY_KEY)||'{}');return o&&typeof o==='object'&&!Array.isArray(o)?o:{}}catch(e){return {}}}
function storeReadingResult(score,wpm,mode,ignoreNames){try{const all=readHistory();if(!Array.isArray(all[currentFolder]))all[currentFolder]=[];all[currentFolder].push({score,wpm,mode,ignoreNames,date:new Date().toISOString()});all[currentFolder]=all[currentFolder].slice(-30);localStorage.setItem(HISTORY_KEY,JSON.stringify(all))}catch(e){}renderReadingHistory()}
function renderReadingHistory(){const el=document.getElementById('readingHistory');el.replaceChildren();const records=(readHistory()[currentFolder]||[]).filter(r=>(r.mode||'readaloud')===currentReadMode&&!!r.ignoreNames===readEl('ps-ignore-names').checked);const heading=document.createElement('div');heading.className='history-heading';heading.textContent=records.length?'History · '+records.length+'回 · Best '+Math.max(...records.map(r=>Number(r.score)||0))+'%':'History · まだ記録がありません';el.append(heading);if(records.length){const bars=document.createElement('div');bars.className='history-bars';records.slice(-10).forEach(r=>{const bar=document.createElement('div'),fill=document.createElement('span');bar.className='history-bar';bar.title=r.score+'%'+(r.wpm!=null?' / '+r.wpm+' WPM':'');fill.style.height=Math.max(3,Math.min(100,Number(r.score)||0))+'%';bar.append(fill);bars.append(bar)});el.append(bars)}const note=document.createElement('small');note.textContent='同じ端末・ブラウザ内のみ';el.append(note)}
const readEl=id=>document.getElementById(id);
const micIcon="<svg viewBox=\"0 0 24 24\" width=\"22\" height=\"22\" aria-hidden=\"true\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect x=\"9\" y=\"2\" width=\"6\" height=\"12\" rx=\"3\"/><path d=\"M5 10v2a7 7 0 0 0 14 0v-2M12 19v3M9 22h6\"/></svg>",stopIcon="<svg viewBox=\"0 0 24 24\" width=\"22\" height=\"22\" aria-hidden=\"true\" fill=\"currentColor\" stroke=\"none\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect x=\"6\" y=\"6\" width=\"12\" height=\"12\" rx=\"1.8\"/></svg>",playIcon="<svg viewBox=\"0 0 24 24\" width=\"22\" height=\"22\" aria-hidden=\"true\" fill=\"currentColor\" stroke=\"none\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M8 5.5a1 1 0 0 1 1.5-.85l11 6.5a1 1 0 0 1 0 1.7l-11 6.5A1 1 0 0 1 8 18.5z\"/></svg>";
let run=null,elapsedTimer=null;
function setButton(active,waiting=false){readEl('ps-ignore-names').disabled=active||waiting;const b=readEl('toggleMicBtn');b.disabled=waiting;b.innerHTML=(active?stopIcon:currentReadMode==='shadowing'?playIcon:micIcon)+(active?' Stop':currentReadMode==='shadowing'?' Start Shadowing':' Start Reading');b.setAttribute('aria-label',active?'停止して採点':'練習開始')}
function setClock(seconds){const n=Math.max(0,Math.floor(seconds));readEl('ps-r-elapsed').textContent=String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0')}
function stopTimer(){if(elapsedTimer!==null){clearInterval(elapsedTimer);elapsedTimer=null}}
let lastReadingResult=null;
function resetMetrics(){lastReadingResult=null;readEl('ps-r-match').textContent='';readEl('targetText').textContent=newsData[currentFolder]?.transcript||'';readEl('accuracyScore').textContent='—';readEl('ps-r-wpm').textContent='—';readEl('gaugeFill').style.strokeDashoffset='126';readEl('feedbackMsg').textContent='音読・発話の結果がここに表示されます。';readEl('ps-r-count').textContent='0 words';setClock(0);safeSpeechText('')}
function cancelReading(){const r=run;run=null;stopTimer();if(r){clearTimeout(r.retryTimer);clearTimeout(r.finalTimer);clearTimeout(r.audioEndTimer);if(r.audio){r.audio.removeEventListener('ended',r.onAudioEnd);r.audio.pause()}if(r.rec){try{r.rec.abort()}catch(e){}}}if(typeof stopAllAudio==='function')stopAllAudio();setButton(false)}
function openReadingMode(){cancelReading();if(typeof cnnStopVoice==='function')cnnStopVoice();readEl('readingModal').style.display='flex';readEl('targetText').textContent=newsData[currentFolder]?.transcript||'';setReadingMode('readaloud')}
function closeReadingModal(){cancelReading();readEl('readingModal').style.display='none'}
function setReadingMode(mode){if(!['readaloud','shadowing'].includes(mode))return;cancelReading();currentReadMode=mode;const shadow=mode==='shadowing';readEl('btn-readaloud').classList.toggle('active',!shadow);readEl('btn-shadowing').classList.toggle('active',shadow);readEl('shadowing-options').classList.toggle('hidden',!shadow);readEl('ps-shadow-guide').hidden=!shadow;readEl('targetText').hidden=shadow;readEl('ps-r-textbar').hidden=shadow;readEl('ps-headphones-confirm').checked=false;resetMetrics();renderReadingHistory();setButton(false);readingStatus(shadow?'イヤホンを装着して、音声を追いかけながら発声してください。':'Start Reading を押して音読し、Stop で判定します。')}
// Safari/iPad can replay cumulative transcripts on a new result index or recognition session.
// Preserve ordinary short repetitions; suppress only long, exact replayed token spans.
const REPLAY_MIN_WORDS=8;
function trimRecognitionReplay(text){
 let value=String(text||'').trim();
 for(let pass=0;pass<8;pass++){
  const t=readTokens(value);let removed=false;
  for(let at=0;at+REPLAY_MIN_WORDS*2<=t.length&&!removed;at++){
   const max=Math.min(200,Math.floor((t.length-at)/2));
   for(let len=max;len>=REPLAY_MIN_WORDS;len--){
    if(t[at].norm!==t[at+len].norm)continue;
    let k=1;while(k<len&&t[at+k].norm===t[at+len+k].norm)k++;
    if(k!==len)continue;
    const from=t[at+len-1].end,to=t[at+2*len-1].end;
    value=(value.slice(0,from)+value.slice(to)).trim();removed=true;break;
   }
  }
  if(!removed)break;
 }
 return value;
}
function appendRecognitionText(previous,incoming){
 const a=String(previous||'').trim(),b=trimRecognitionReplay(incoming);
 if(!a)return b;if(!b)return a;
 const x=readTokens(a),y=readTokens(b);let overlap=0;
 // A cumulative result can contain the entire earlier transcript, not just its tail.
 if(x.length>=REPLAY_MIN_WORDS&&y.length>=x.length&&x.every((v,j)=>v.norm===y[j].norm))return b;
 for(let n=Math.min(x.length,y.length,200);n>=REPLAY_MIN_WORDS;n--){
  if(y.slice(0,n).every((v,j)=>v.norm===x[x.length-n+j].norm)){overlap=n;break}
 }
 if(overlap===y.length)return a;
 const tail=overlap?b.slice(y[overlap].start):b;
 return trimRecognitionReplay(a+' '+tail);
}
function recognitionSnapshot(rows){
 let value='';for(const [,text] of [...rows.entries()].sort((a,b)=>a[0]-b[0]))value=appendRecognitionText(value,text);return value;
}
function fullSpeech(r){return appendRecognitionText(r.accumulated,r.final)}
function updateRecognitionSnapshot(r,rec,event){
 if(run!==r||r.rec!==rec)return;
 // Final slots are keyed by index within this recognition object, never appended on every event.
 const interim=new Map();
 for(let i=0;i<event.results.length;i++){
  const row=event.results[i],text=String(row?.[0]?.transcript||'').trim();
  if(row.isFinal){if(text)r.finalRows.set(i,text)}
  else if(text&&!r.finalRows.has(i))interim.set(i,text);
 }
 r.final=recognitionSnapshot(r.finalRows);
 const confirmed=fullSpeech(r),preview=appendRecognitionText(confirmed,recognitionSnapshot(interim));
 // Interim text is for display only. Do not count it toward final scores.
 if(!r.speechAt&&(confirmed||preview))r.speechAt=r.startedAt||performance.now();
 const extra=preview.startsWith(confirmed)?preview.slice(confirmed.length).trim():'';
 safeSpeechText(confirmed,extra);
 readEl('ps-r-count').textContent=readTokens(confirmed).length+' words'+(extra?' · 認識中':'');
}

function displayResult(score,wpm,celebrate=true){readEl('accuracyScore').textContent=String(score);readEl('ps-r-wpm').textContent=String(wpm);readEl('gaugeFill').style.strokeDashoffset=String(126*(1-score/100));const msg=readEl('feedbackMsg');msg.textContent=score>=80?'Excellent!':score>=50?'Good progress. Keep practicing.':'Keep practicing at your own pace.';msg.style.color='#8e183c';if(score>=80&&celebrate){playSuccessChime();if(typeof confetti==='function')confetti({particleCount:45,spread:55,origin:{y:.7},zIndex:2000,colors:['#a51b42','#d4af6b','#fff1d2']})}}
function showAligned(r,spoken,wpm,save){const a=alignedReading(r.target,spoken,r.folder,readEl('ps-ignore-names').checked);displayResult(a.score,wpm,save);readEl('ps-r-match').textContent=a.matched+' / '+a.total+' 語一致'+(a.ignored?' · '+a.ignored+' 語除外':'');if(r.mode==='readaloud')markReading(readEl('targetText'),r.target,a.target,a.targetState);markReading(readEl('userSpeechText'),spoken,a.heard,a.heardState,true);if(save)storeReadingResult(a.score,wpm,r.mode,readEl('ps-ignore-names').checked);lastReadingResult={r,spoken,wpm};}
function finish(r){if(run!==r)return;run=null;clearTimeout(r.finalTimer);clearTimeout(r.retryTimer);clearTimeout(r.audioEndTimer);stopTimer();if(r.rec){const rec=r.rec;r.rec=null;try{rec.abort()}catch(e){}}if(r.audio){r.audio.removeEventListener('ended',r.onAudioEnd);r.audio.pause()}const spoken=fullSpeech(r);const end=r.stoppedAt||performance.now();const secs=Math.max(1,(end-(r.speechAt||r.startedAt||end))/1000);setClock(secs);setButton(false);if(r.fatal){readingStatus(r.fatal,true);return}if(!spoken){safeSpeechText('');readEl('ps-r-count').textContent='0 words';readingStatus('確定した発話がありません。マイクを確認して再度お試しください。',true);return}const wordCount=readTokens(spoken).length;readEl('ps-r-count').textContent=wordCount+' words';const wpm=Math.round(wordCount*60/secs);showAligned(r,spoken,wpm,true);readingStatus(r.mode==='shadowing'?'採点完了。イヤホン使用時の音声認識に基づく参考値です。':'採点完了。単語一致率と認識された語数から算出しています。')}
function stopRun(r){if(run!==r||r.stopping)return;r.stopping=true;r.stoppedAt=performance.now();clearTimeout(r.retryTimer);clearTimeout(r.audioEndTimer);if(r.audio){r.audio.removeEventListener('ended',r.onAudioEnd);r.audio.pause()}stopTimer();setButton(false,true);readingStatus('Analyzing…');if(r.rec&&r.recActive){try{r.rec.stop()}catch(e){finish(r);return}if(run===r)r.finalTimer=setTimeout(()=>{if(run===r)finish(r)},2500)}else finish(r)}
function startAudio(r){if(run!==r||r.stopping||!r.audio||r.audioStarted)return;r.audioStarted=true;r.audio.currentTime=0;r.audio.play().catch(()=>{if(run!==r)return;r.fatal='お手本音声を再生できません。もう一度お試しください。';stopRun(r)})}
function startRecognition(r){if(run!==r||r.stopping)return;const rec=new RecognitionEngine();r.rec=rec;r.final='';r.finalRows=new Map();r.recActive=false;rec.lang='en-US';rec.continuous=true;rec.interimResults=true;rec.maxAlternatives=1;
rec.onstart=()=>{if(run!==r||r.rec!==rec){try{rec.abort()}catch(e){}return}if(r.stopping){try{rec.stop()}catch(e){finish(r)}return}r.recActive=true;if(!r.startedAt){r.startedAt=performance.now();elapsedTimer=setInterval(()=>{if(run===r)setClock((performance.now()-(r.speechAt||r.startedAt))/1000)},200)}setButton(true);readingStatus(r.mode==='shadowing'?'お手本を追いかけて発声してください。':'音声を認識中… 終わったら Stop を押してください。');if(r.mode==='shadowing')startAudio(r)};
rec.onspeechstart=()=>{if(run===r&&!r.speechAt)r.speechAt=performance.now()};
rec.onresult=e=>updateRecognitionSnapshot(r,rec,e);
rec.onerror=e=>{if(run!==r||r.rec!==rec)return;if(['aborted','no-speech'].includes(e.error))return;r.fatal=({'not-allowed':'マイクの使用を許可してください。','service-not-allowed':'このブラウザでは音声認識サービスを利用できません。','audio-capture':'マイクを利用できません。','network':'音声認識サービスへの接続に失敗しました。'})[e.error]||'音声認識エラー: '+e.error;stopRun(r)};
rec.onend=()=>{if(run!==r||r.rec!==rec)return;r.recActive=false;r.accumulated=fullSpeech(r);r.final='';r.finalRows.clear();r.rec=null;if(r.stopping||r.fatal){finish(r);return}if(r.retries<3){r.retries++;r.retryTimer=setTimeout(()=>startRecognition(r),250)}else{r.fatal='音声認識が途中で停止しました。もう一度お試しください。';stopRun(r)}};
try{rec.start()}catch(e){r.fatal='音声認識を開始できません。';finish(r)}}
function toggleReading(){if(run){stopRun(run);return}if(!RecognitionEngine){readingStatus('このブラウザは音声認識に対応していません。対応する Safari / Chrome をお試しください。',true);return}if(currentReadMode==='shadowing'&&!readEl('ps-headphones-confirm').checked){readingStatus('採点するにはイヤホンを装着し、確認欄にチェックしてください。',true);return}if(typeof cnnStopVoice==='function')cnnStopVoice();if(typeof stopAllAudio==='function')stopAllAudio();enableSuccessAudio();resetMetrics();const mode=currentReadMode,r={mode,folder:currentFolder,target:readEl('targetText').textContent,accumulated:'',final:'',retries:0,stopping:false,recActive:false,startedAt:0,speechAt:0,audio:null,audioStarted:false};run=r;
if(mode==='shadowing'){const type=document.querySelector('input[name="shadowSpeed"]:checked')?.value||'natural';r.audio=getAudioElement(type);if(!r.audio){r.fatal='お手本音声が見つかりません。';finish(r);return}r.onAudioEnd=()=>{if(run===r){readingStatus('最後の語を発声してください。');r.audioEndTimer=setTimeout(()=>stopRun(r),800)}};r.audio.addEventListener('ended',r.onAudioEnd)}
setButton(true);readingStatus('マイクを起動しています…');startRecognition(r)}
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&readEl('readingModal')?.style.display==='flex')closeReadingModal()});

document.addEventListener('DOMContentLoaded',()=>{document.getElementById('ps-ignore-names').addEventListener('change',()=>{if(run)return;if(lastReadingResult){const {r,spoken,wpm}=lastReadingResult;showAligned(r,spoken,wpm,false)}renderReadingHistory()})});
