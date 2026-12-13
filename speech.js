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

// Word-level Levenshtein distance: correct order and repetitions both matter.
function readingAccuracy(targetText, spokenText) {
    const target = spokenWords(targetText);
    const spoken = spokenWords(spokenText);
    if (!target.length || !spoken.length) return 0;
    let previous = Array.from({length: spoken.length + 1}, (_, i) => i);
    for (let i = 1; i <= target.length; i++) {
        const next = [i];
        for (let j = 1; j <= spoken.length; j++) {
            next[j] = Math.min(
                previous[j] + 1,
                next[j - 1] + 1,
                previous[j - 1] + (target[i - 1] === spoken[j - 1] ? 0 : 1)
            );
        }
        previous = next;
    }
    return Math.max(0, Math.min(100, Math.round(100 * (1 - previous[spoken.length] / target.length))));
}


function readHistory(){try{const o=JSON.parse(localStorage.getItem(HISTORY_KEY)||'{}');return o&&typeof o==='object'&&!Array.isArray(o)?o:{}}catch(e){return {}}}
function storeReadingResult(score,wpm,mode){try{const all=readHistory();if(!Array.isArray(all[currentFolder]))all[currentFolder]=[];all[currentFolder].push({score,wpm,mode,date:new Date().toISOString()});all[currentFolder]=all[currentFolder].slice(-30);localStorage.setItem(HISTORY_KEY,JSON.stringify(all))}catch(e){}renderReadingHistory()}
function renderReadingHistory(){const el=document.getElementById('readingHistory');el.replaceChildren();const records=(readHistory()[currentFolder]||[]).filter(r=>(r.mode||'readaloud')===currentReadMode);const heading=document.createElement('div');heading.className='history-heading';heading.textContent=records.length?'History · '+records.length+'回 · Best '+Math.max(...records.map(r=>Number(r.score)||0))+'%':'History · まだ記録がありません';el.append(heading);if(records.length){const bars=document.createElement('div');bars.className='history-bars';records.slice(-10).forEach(r=>{const bar=document.createElement('div'),fill=document.createElement('span');bar.className='history-bar';bar.title=r.score+'%'+(r.wpm!=null?' / '+r.wpm+' WPM':'');fill.style.height=Math.max(3,Math.min(100,Number(r.score)||0))+'%';bar.append(fill);bars.append(bar)});el.append(bars)}const note=document.createElement('small');note.textContent='同じ端末・ブラウザ内のみ';el.append(note)}
const readEl=id=>document.getElementById(id);
const micIcon="<svg viewBox=\"0 0 24 24\" width=\"22\" height=\"22\" aria-hidden=\"true\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect x=\"9\" y=\"2\" width=\"6\" height=\"12\" rx=\"3\"/><path d=\"M5 10v2a7 7 0 0 0 14 0v-2M12 19v3M9 22h6\"/></svg>",stopIcon="<svg viewBox=\"0 0 24 24\" width=\"22\" height=\"22\" aria-hidden=\"true\" fill=\"currentColor\" stroke=\"none\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect x=\"6\" y=\"6\" width=\"12\" height=\"12\" rx=\"1.8\"/></svg>",playIcon="<svg viewBox=\"0 0 24 24\" width=\"22\" height=\"22\" aria-hidden=\"true\" fill=\"currentColor\" stroke=\"none\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M8 5.5a1 1 0 0 1 1.5-.85l11 6.5a1 1 0 0 1 0 1.7l-11 6.5A1 1 0 0 1 8 18.5z\"/></svg>";
let run=null,elapsedTimer=null;
function setButton(active,waiting=false){const b=readEl('toggleMicBtn');b.disabled=waiting;b.innerHTML=(active?stopIcon:currentReadMode==='shadowing'?playIcon:micIcon)+(active?' Stop':currentReadMode==='shadowing'?' Start Shadowing':' Start Reading');b.setAttribute('aria-label',active?'停止して採点':'練習開始')}
function setClock(seconds){const n=Math.max(0,Math.floor(seconds));readEl('ps-r-elapsed').textContent=String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0')}
function stopTimer(){if(elapsedTimer!==null){clearInterval(elapsedTimer);elapsedTimer=null}}
function resetMetrics(){readEl('accuracyScore').textContent='—';readEl('ps-r-wpm').textContent='—';readEl('gaugeFill').style.strokeDashoffset='126';readEl('feedbackMsg').textContent='音読・発話の結果がここに表示されます。';readEl('ps-r-count').textContent='0 words';setClock(0);safeSpeechText('')}
function cancelReading(){const r=run;run=null;stopTimer();if(r){clearTimeout(r.retryTimer);clearTimeout(r.finalTimer);clearTimeout(r.audioEndTimer);if(r.audio){r.audio.removeEventListener('ended',r.onAudioEnd);r.audio.pause()}if(r.rec){try{r.rec.abort()}catch(e){}}}if(typeof stopAllAudio==='function')stopAllAudio();setButton(false)}
function openReadingMode(){cancelReading();if(typeof cnnStopVoice==='function')cnnStopVoice();readEl('readingModal').style.display='flex';readEl('targetText').textContent=newsData[currentFolder]?.transcript||'';setReadingMode('readaloud')}
function closeReadingModal(){cancelReading();readEl('readingModal').style.display='none'}
function setReadingMode(mode){if(!['readaloud','shadowing'].includes(mode))return;cancelReading();currentReadMode=mode;const shadow=mode==='shadowing';readEl('btn-readaloud').classList.toggle('active',!shadow);readEl('btn-shadowing').classList.toggle('active',shadow);readEl('shadowing-options').classList.toggle('hidden',!shadow);readEl('ps-shadow-guide').hidden=!shadow;readEl('targetText').hidden=shadow;readEl('ps-r-textbar').hidden=shadow;readEl('ps-headphones-confirm').checked=false;resetMetrics();renderReadingHistory();setButton(false);readingStatus(shadow?'イヤホンを装着して、音声を追いかけながら発声してください。':'Start Reading を押して音読し、Stop で判定します。')}
function fullSpeech(r){return [r.accumulated,r.final].filter(Boolean).join(' ').trim()}
function displayResult(score,wpm){readEl('accuracyScore').textContent=String(score);readEl('ps-r-wpm').textContent=String(wpm);readEl('gaugeFill').style.strokeDashoffset=String(126*(1-score/100));const msg=readEl('feedbackMsg');msg.textContent=score>=80?'Excellent!':score>=50?'Good progress. Keep practicing.':'Keep practicing at your own pace.';msg.style.color='#8e183c';if(score>=80){playSuccessChime();if(typeof confetti==='function')confetti({particleCount:45,spread:55,origin:{y:.7},zIndex:2000,colors:['#a51b42','#d4af6b','#fff1d2']})}}
function finish(r){if(run!==r)return;run=null;clearTimeout(r.finalTimer);clearTimeout(r.retryTimer);clearTimeout(r.audioEndTimer);stopTimer();if(r.rec&&!r.recActive){try{r.rec.abort()}catch(e){}}if(r.audio){r.audio.removeEventListener('ended',r.onAudioEnd);r.audio.pause()}const spoken=fullSpeech(r);const end=r.stoppedAt||performance.now();const secs=Math.max(1,(end-(r.speechAt||r.startedAt||end))/1000);setClock(secs);setButton(false);if(r.fatal){readingStatus(r.fatal,true);return}if(!spoken){readingStatus('発話が認識されませんでした。マイクを確認して再度お試しください。',true);return}const score=readingAccuracy(r.target,spoken),wpm=Math.round(spokenWords(spoken).length*60/secs);displayResult(score,wpm);storeReadingResult(score,wpm,r.mode);safeSpeechText(spoken);readingStatus(r.mode==='shadowing'?'採点完了。イヤホン使用時の音声認識に基づく参考値です。':'採点完了。単語一致率と認識された語数から算出しています。')}
function stopRun(r){if(run!==r||r.stopping)return;r.stopping=true;r.stoppedAt=performance.now();clearTimeout(r.retryTimer);clearTimeout(r.audioEndTimer);if(r.audio){r.audio.removeEventListener('ended',r.onAudioEnd);r.audio.pause()}stopTimer();setButton(false,true);readingStatus('Analyzing…');if(r.rec&&r.recActive){try{r.rec.stop()}catch(e){finish(r);return}r.finalTimer=setTimeout(()=>{if(run===r){try{r.rec.abort()}catch(e){}finish(r)}},2500)}else finish(r)}
function startAudio(r){if(run!==r||r.stopping||!r.audio||r.audioStarted)return;r.audioStarted=true;r.audio.currentTime=0;r.audio.play().catch(()=>{if(run!==r)return;r.fatal='お手本音声を再生できません。もう一度お試しください。';stopRun(r)})}
function startRecognition(r){if(run!==r||r.stopping)return;const rec=new RecognitionEngine();r.rec=rec;r.final='';r.recActive=false;rec.lang='en-US';rec.continuous=true;rec.interimResults=true;
rec.onstart=()=>{if(run!==r||r.rec!==rec)return;r.recActive=true;if(!r.startedAt){r.startedAt=performance.now();elapsedTimer=setInterval(()=>{if(run===r)setClock((performance.now()-(r.speechAt||r.startedAt))/1000)},200)}setButton(true);readingStatus(r.mode==='shadowing'?'お手本を追いかけて発声してください。':'音声を認識中… 終わったら Stop を押してください。');if(r.mode==='shadowing')startAudio(r)};
rec.onspeechstart=()=>{if(run===r&&!r.speechAt)r.speechAt=performance.now()};
rec.onresult=e=>{if(run!==r||r.rec!==rec)return;let final='',interim='';for(let i=0;i<e.results.length;i++){const t=e.results[i][0].transcript||'';if(e.results[i].isFinal)final+=(final?' ':'')+t;else interim+=(interim?' ':'')+t}r.final=final;if(!r.speechAt&&(final||interim))r.speechAt=r.startedAt||performance.now();const all=fullSpeech(r);safeSpeechText(all,interim);readEl('ps-r-count').textContent=spokenWords([all,interim].join(' ')).length+' words'};
rec.onerror=e=>{if(run!==r||r.rec!==rec)return;if(['aborted','no-speech'].includes(e.error))return;r.fatal=({'not-allowed':'マイクの使用を許可してください。','service-not-allowed':'このブラウザでは音声認識サービスを利用できません。','audio-capture':'マイクを利用できません。','network':'音声認識サービスへの接続に失敗しました。'})[e.error]||'音声認識エラー: '+e.error;stopRun(r)};
rec.onend=()=>{if(run!==r||r.rec!==rec)return;r.recActive=false;r.accumulated=fullSpeech(r);r.final='';if(r.stopping||r.fatal){finish(r);return}if(r.retries<3){r.retries++;r.retryTimer=setTimeout(()=>startRecognition(r),250)}else{r.fatal='音声認識が途中で停止しました。もう一度お試しください。';stopRun(r)}};
try{rec.start()}catch(e){r.fatal='音声認識を開始できません。';finish(r)}}
function toggleReading(){if(run){stopRun(run);return}if(!RecognitionEngine){readingStatus('このブラウザは音声認識に対応していません。対応する Safari / Chrome をお試しください。',true);return}if(currentReadMode==='shadowing'&&!readEl('ps-headphones-confirm').checked){readingStatus('採点するにはイヤホンを装着し、確認欄にチェックしてください。',true);return}if(typeof cnnStopVoice==='function')cnnStopVoice();if(typeof stopAllAudio==='function')stopAllAudio();enableSuccessAudio();resetMetrics();const mode=currentReadMode,r={mode,target:readEl('targetText').textContent,accumulated:'',final:'',retries:0,stopping:false,recActive:false,startedAt:0,speechAt:0,audio:null,audioStarted:false};run=r;
if(mode==='shadowing'){const type=document.querySelector('input[name="shadowSpeed"]:checked')?.value||'natural';r.audio=getAudioElement(type);if(!r.audio){r.fatal='お手本音声が見つかりません。';finish(r);return}r.onAudioEnd=()=>{if(run===r){readingStatus('最後の語を発声してください。');r.audioEndTimer=setTimeout(()=>stopRun(r),800)}};r.audio.addEventListener('ended',r.onAudioEnd)}
setButton(true);readingStatus('マイクを起動しています…');startRecognition(r)}
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&readEl('readingModal')?.style.display==='flex')closeReadingModal()});
