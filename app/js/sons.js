/* ============== SONS ==============
   Usa os áudios do chess.com direto do CDN deles (não são copiados para o repositório).
   Sem internet, ou se o arquivo falhar, cai nos sons sintetizados (Web Audio). */
let audioCtx = null;
function getCtx(){
  if(!audioCtx){
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  }
  if(audioCtx.state === 'suspended') audioCtx.resume();
  return audioCtx;
}
function tone(freq, start, dur, type='sine', gainPeak=0.18){
  const ctx = getCtx();
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, ctx.currentTime+start);
  gain.gain.setValueAtTime(0, ctx.currentTime+start);
  gain.gain.linearRampToValueAtTime(gainPeak, ctx.currentTime+start+0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime+start+dur);
  osc.connect(gain).connect(ctx.destination);
  osc.start(ctx.currentTime+start);
  osc.stop(ctx.currentTime+start+dur+0.02);
}
const SOUND_BASE = 'https://images.chesscomfiles.com/chess-themes/sounds/_MP3_/default/';
const SOUND_FILES = {
  move:'move-self', opponent:'move-opponent', capture:'capture', castle:'castle', check:'move-check',
  promote:'promote', start:'game-start', end:'game-end', illegal:'illegal', notify:'notify', lowtime:'tenseconds'
};
const soundCache = {};
function soundEl(kind){
  if(!soundCache[kind]){
    const a = new Audio(SOUND_BASE + SOUND_FILES[kind] + '.mp3');
    a.preload = 'auto';
    soundCache[kind] = a;
  }
  return soundCache[kind];
}
if(typeof Audio!=='undefined') Object.keys(SOUND_FILES).forEach(soundEl);

/* reserva sintetizada: [frequência, início, duração, onda, volume] */
const SYNTH = {
  move:    [[420,0,.09,'triangle',.14]],
  opponent:[[360,0,.09,'triangle',.14]],
  capture: [[260,0,.07,'square',.13],[180,.03,.09,'square',.11]],
  castle:  [[340,0,.08,'triangle',.13],[470,.06,.08,'triangle',.13]],
  check:   [[700,0,.09,'sawtooth',.12],[880,.08,.12,'sawtooth',.12]],
  promote: [[523,0,.08,'triangle',.13],[784,.07,.12,'triangle',.13]],
  start:   [[392,0,.1,'triangle',.13],[523,.09,.14,'triangle',.13]],
  end:     [[523,0,.14,'triangle',.16],[392,.12,.14,'triangle',.16],[261,.24,.22,'triangle',.16]],
  illegal: [[140,0,.14,'square',.1]],
  notify:  [[660,0,.12,'sine',.1]],
  lowtime: [[900,0,.06,'square',.1],[900,.12,.06,'square',.1]]
};
function playSynth(kind){
  try{ SYNTH[kind].forEach(n=>tone(...n)); }catch(e){ /* áudio indisponível, ignora */ }
}
function playSound(kind){
  if(!settings.sound || !SOUND_FILES[kind]) return;
  try{
    const a = soundEl(kind);
    if(a.error){ playSynth(kind); return; }
    a.currentTime = 0;
    const p = a.play();
    if(p) p.catch(err=>{ if(err.name!=='AbortError') playSynth(kind); });
  }catch(e){ playSynth(kind); }
}
/* Escolhe o som pelo SAN do lance (+, #, x, O-O, =); vale para lances ao vivo e para navegação/revisão. */
function playSanSound(san, opponent){
  if(!san) return playSound('move');
  if(/[+#]/.test(san)) playSound('check');
  else if(san.includes('=')) playSound('promote');
  else if(san.startsWith('O-O')) playSound('castle');
  else if(san.includes('x')) playSound('capture');
  else playSound(opponent ? 'opponent' : 'move');
  if(san.includes('#')) setTimeout(()=>playSound('end'), 300);
}
