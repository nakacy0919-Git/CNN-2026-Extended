
(function(){
'use strict';
const $=id=>document.getElementById(id);
const reduce=()=>window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
let enabled=true,ctx=null,lastTap=0;
try{enabled=localStorage.getItem('ps-effects-enabled')!=='0'}catch(e){}
function unlock(){if(!enabled)return;try{const C=window.AudioContext||window.webkitAudioContext;if(!C)return;ctx=ctx||new C();if(ctx.state==='suspended')ctx.resume().catch(()=>{})}catch(e){}}
function play(kind='tap'){
 if(!enabled)return;unlock();if(!ctx||ctx.state!=='running')return;
 const now=ctx.currentTime;
 if(kind==='tap'){if(now-lastTap<.045)return;lastTap=now}
 const seq={tap:[880],correct:[659.25,880,1174.66],combo:[523.25,659.25,783.99,1046.5,1318.5],wrong:[330,277.18],open:[392,523.25,659.25]}[kind]||[880];
 const step=kind==='tap'?0:.065,tail=kind==='tap'?.065:kind==='wrong'?.16:.23,volume=kind==='tap'?.022:kind==='wrong'?.04:.065;
 for(let i=0;i<seq.length;i++){try{const osc=ctx.createOscillator(),gain=ctx.createGain(),at=now+i*step;osc.type='sine';osc.frequency.value=seq[i];gain.gain.setValueAtTime(.0001,at);gain.gain.exponentialRampToValueAtTime(volume,at+.009);gain.gain.exponentialRampToValueAtTime(.0001,at+tail);osc.connect(gain);gain.connect(ctx.destination);osc.start(at);osc.stop(at+tail+.01)}catch(e){}}
}
window.psEffects={play,unlock,get enabled(){return enabled}};
const speaker=(on)=>'<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M3 9v6h4l5 4V5L7 9z"/>'+(on?'<path d="M16 9a4 4 0 0 1 0 6M19 6a8 8 0 0 1 0 12"/>':'<path d="m16 10 5 5m0-5-5 5"/>')+'</svg>';
const soundButton=$('ps-sound-master');
function syncSound(){soundButton.innerHTML=speaker(enabled)+'<span>Sound</span>';soundButton.setAttribute('aria-pressed',String(enabled));soundButton.setAttribute('aria-label',enabled?'効果音をオフ':'効果音をオン');soundButton.title=enabled?'効果音 ON':'効果音 OFF'}
syncSound();
soundButton.onclick=()=>{enabled=!enabled;try{localStorage.setItem('ps-effects-enabled',enabled?'1':'0')}catch(e){}syncSound();if(enabled){unlock();play('tap')}};
document.addEventListener('click',e=>{
 const button=e.target.closest?.('button,[role="button"],input[type=button]');if(!button||button.disabled||button===soundButton)return;
 // Keep recording / model audio starts silent so effects never enter a microphone or mask a word.
 if(button.closest('#readingModal')||button.closest('#ps-speak-studio')||button.matches('#ps-unified-play,#wr-replay,#ps-speak-word,#ps-v-listen')||button.closest('#ps-legacy-controls'))return;
 if(button.closest('#wr-dialog')&&!$('wr-sound')?.checked)return;
 if(button.closest('#ps-practice')&&!$('ps-q-sound')?.checked)return;
 play('tap');
},true);
// Floating points of light are lightweight CSS animations, not canvas or external media.
const field=$('wr-field');
if(field){const stars=document.createElement('div');stars.className='wr-lustre-stars';stars.setAttribute('aria-hidden','true');for(let k=0;k<30;k++){const p=document.createElement('i');p.style.setProperty('--x',((k*37+11)%97+1)+'%');p.style.setProperty('--y',((k*61+7)%94+2)+'%');p.style.setProperty('--s',(k%5===0?5:2+(k%3))+'px');p.style.setProperty('--d',(5+(k%7)*.7)+'s');p.style.setProperty('--delay',(-k*.61)+'s');stars.append(p)}field.prepend(stars)}
// Speak Studio: one microphone recognition session at a time.
const mic='<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="17" y="5" width="14" height="25" rx="7"/><path d="M10 23v2a14 14 0 0 0 28 0v-2M24 39v5m-7 0h14"/></svg>';
const studio=document.createElement('dialog');studio.id='ps-speak-studio';studio.className='ps-speak-studio';studio.setAttribute('aria-labelledby','ps-studio-title');
studio.innerHTML='<header class="ps-lustre-head"><div><span>POWERSLIDE · SPEAK STUDIO</span><h2 id="ps-studio-title">Speak Studio</h2></div><button id="ps-sp-close" type="button" aria-label="閉じる">×</button></header><div class="ps-sp-body"><div class="ps-sp-meta"><span id="ps-sp-progress"></span><span id="ps-sp-score">0 matched</span></div><div class="ps-sp-track"><i id="ps-sp-progress-bar"></i></div><div class="ps-sp-word"><h3 id="ps-sp-word"></h3><p id="ps-sp-meaning"></p><button id="ps-sp-listen" type="button">'+speaker(true)+' Listen</button></div><div class="ps-sp-mic-zone"><div class="ps-sp-orbit"></div><button id="ps-sp-mic" type="button" aria-label="マイクを開始">'+mic+'</button></div><div class="ps-sp-wave" aria-hidden="true"></div><p id="ps-sp-status" role="status" aria-live="polite">マイクをタップして発声</p><div class="ps-sp-heard"><span>YOUR SPEECH</span><strong id="ps-sp-heard">—</strong></div><p class="ps-sp-note">音声認識による単語の一致確認です。発音の精密な採点ではありません。</p><div class="ps-sp-footer"><button id="ps-sp-prev" type="button">‹ Previous</button><button id="ps-sp-next" type="button">Next word ›</button></div></div>';
document.body.append(studio);
for(let i=0;i<25;i++){const bar=document.createElement('i');bar.style.setProperty('--n',i);bar.style.setProperty('--h',(9+((i*13)%23))+'px');studio.querySelector('.ps-sp-wave').append(bar)}
let words=[],index=0,matched=new Set(),recognizer=null,token=0,timer=0,recording=false;
const normalize=s=>String(s||'').toLowerCase().replace(/[’']/g,'').replace(/[^a-z0-9]+/g,' ').trim();
function setRecording(active){recording=active;studio.classList.toggle('ps-sp-recording',active);$('ps-sp-mic').setAttribute('aria-label',active?'マイクを停止':'マイクを開始');$('ps-sp-listen').disabled=active}
function cancelRecording(){token++;clearTimeout(timer);const rec=recognizer;recognizer=null;if(rec){rec.onresult=rec.onerror=rec.onend=rec.onstart=null;try{rec.abort()}catch(e){}}setRecording(false)}
function stopModel(){if(typeof cnnStopVoice==='function')cnnStopVoice();try{window.speechSynthesis?.cancel()}catch(e){}}
function render(){cancelRecording();stopModel();const w=words[index];if(!w)return;$('ps-sp-word').textContent=w.word;$('ps-sp-meaning').textContent=w.japanese;$('ps-sp-progress').textContent='WORD '+(index+1)+' / '+words.length;$('ps-sp-score').textContent=matched.size+' matched';$('ps-sp-progress-bar').style.width=((index+1)*100/words.length)+'%';$('ps-sp-heard').textContent='—';$('ps-sp-status').textContent='マイクをタップして発声';studio.classList.remove('ps-sp-matched','ps-sp-mismatch');$('ps-sp-prev').disabled=index===0;$('ps-sp-next').textContent=index===words.length-1?'Finish':'Next word ›'}
function open(){words=(newsData[currentFolder]?.vocabulary||[]).filter(w=>w.word&&w.japanese);if(!words.length)return;if(typeof stopAllAudio==='function')stopAllAudio();stopModel();index=0;matched=new Set();render();if(!studio.open)studio.showModal()}
function recognize(){
 if(recording){try{recognizer?.stop()}catch(e){cancelRecording();$('ps-sp-status').textContent='もう一度お試しください。'}return}
 const Engine=window.SpeechRecognition||window.webkitSpeechRecognition;if(!Engine){$('ps-sp-status').textContent='このブラウザは音声認識に対応していません。';return}
 stopModel();cancelRecording();studio.classList.remove('ps-sp-matched','ps-sp-mismatch');$('ps-sp-heard').textContent='—';$('ps-sp-status').textContent='マイクを準備中…';const id=token,w=words[index];let rec;
 try{rec=new Engine();recognizer=rec;rec.lang='en-US';rec.interimResults=false;rec.continuous=false;rec.maxAlternatives=1}catch(e){$('ps-sp-status').textContent='マイクを利用できません。';return}
 let got=false;
 const valid=()=>id===token&&recognizer===rec&&studio.open;
 rec.onstart=()=>{if(!valid())return;setRecording(true);$('ps-sp-status').textContent='Listening…'};
 rec.onresult=e=>{if(!valid()||got)return;let heard='';for(let k=0;k<e.results.length;k++)if(e.results[k].isFinal)heard+=(heard?' ':'')+e.results[k][0].transcript;if(!heard)return;got=true;$('ps-sp-heard').textContent=heard;const ok=normalize(heard)===normalize(w.word);studio.classList.toggle('ps-sp-matched',ok);studio.classList.toggle('ps-sp-mismatch',!ok);if(ok){matched.add(index);$('ps-sp-score').textContent=matched.size+' matched';$('ps-sp-status').textContent='Excellent! 一致しました。'}else $('ps-sp-status').textContent='もう一度、またはお手本を確認しましょう。';// chime only after recognition ends
 };
 rec.onerror=e=>{if(!valid())return;got=true;$('ps-sp-status').textContent=({'not-allowed':'マイクの使用を許可してください。','no-speech':'発話が認識されませんでした。','audio-capture':'マイクが利用できません。','network':'音声認識への接続に失敗しました。'})[e.error]||'音声認識をもう一度お試しください。';cancelRecording()};
 rec.onend=()=>{if(!valid())return;const success=studio.classList.contains('ps-sp-matched');cancelRecording();if(success)play('correct');else if(!got)$('ps-sp-status').textContent='発話が認識されませんでした。もう一度お試しください。'};
 setRecording(true);try{rec.start();timer=setTimeout(()=>{if(valid()){cancelRecording();$('ps-sp-status').textContent='認識が終了しました。もう一度お試しください。'}},12000)}catch(e){cancelRecording();$('ps-sp-status').textContent='マイクを開始できませんでした。'}
}
$('ps-v-speak').onclick=open;$('ps-sp-mic').onclick=()=>{unlock();recognize()};$('ps-sp-listen').onclick=()=>{if(!recording&&words[index]&&typeof cnnSpeak==='function')cnnSpeak(words[index].word)};
$('ps-sp-prev').onclick=()=>{if(index>0){index--;render();play('tap')}};$('ps-sp-next').onclick=()=>{if(index+1>=words.length){studio.close();return}index++;render();play('tap')};$('ps-sp-close').onclick=()=>studio.close();studio.addEventListener('close',()=>{cancelRecording();stopModel()});document.addEventListener('visibilitychange',()=>{if(document.hidden&&studio.open){cancelRecording();stopModel();$('ps-sp-status').textContent='マイクをタップして再開'}});
// Short, skippable, once-per-tab opening. No attempt to autoplay audio.
let seen=false;try{seen=sessionStorage.getItem('ps-lustre-intro')==='1';sessionStorage.setItem('ps-lustre-intro','1')}catch(e){}
if(!seen&&!reduce()){
 const splash=document.createElement('div');splash.id='ps-lustre-opening';splash.setAttribute('role','dialog');splash.setAttribute('aria-label','PowerSlide オープニング');splash.setAttribute('aria-modal','true');
 const mark=document.querySelector('.ps-mark svg')?.outerHTML||'';
 splash.innerHTML='<div class="ps-opening-rays"></div><div class="ps-opening-dust"></div><div class="ps-opening-content"><div class="ps-opening-logo">'+mark+'</div><div class="ps-opening-name">PowerSlide</div><div class="ps-opening-line"></div><div class="ps-opening-sub">CNN WORKBOOK · EXTENDED COURSE 2026</div></div><button type="button" id="ps-opening-skip">Skip <span>›</span></button>';
 document.body.append(splash);const inert=[];for(const child of [...document.body.children])if(child!==splash&&child.tagName!=='SCRIPT'&&!child.inert){child.inert=true;inert.push(child)}
 const dust=splash.querySelector('.ps-opening-dust');for(let i=0;i<24;i++){const p=document.createElement('i');p.style.setProperty('--x',((i*47+6)%96)+'%');p.style.setProperty('--y',((i*31+3)%93)+'%');p.style.setProperty('--d',(3+i%5)+'s');p.style.setProperty('--delay',(-i*.24)+'s');dust.append(p)}
 let closed=false;function close(){if(closed)return;closed=true;clearTimeout(auto);splash.classList.add('ps-opening-out');setTimeout(()=>{splash.remove();inert.forEach(el=>el.inert=false)},240)}
 const auto=setTimeout(close,1800);$('ps-opening-skip').onclick=close;splash.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();close()}});
}
})();
