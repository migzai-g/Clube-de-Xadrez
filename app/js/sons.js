/* ============== SONS (Web Audio, sintetizado) ============== */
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
function playSound(kind){
  if(!settings.sound) return;
  try{
    if(kind==='move'){
      tone(420, 0, 0.09, 'triangle', 0.14);
    } else if(kind==='capture'){
      tone(260, 0, 0.07, 'square', 0.13);
      tone(180, 0.03, 0.09, 'square', 0.11);
    } else if(kind==='castle'){
      tone(340,0,0.08,'triangle',0.13);
      tone(470,0.06,0.08,'triangle',0.13);
    } else if(kind==='check'){
      tone(700, 0, 0.09, 'sawtooth', 0.12);
      tone(880, 0.08, 0.12, 'sawtooth', 0.12);
    } else if(kind==='end'){
      tone(523,0,0.14,'triangle',0.16);
      tone(392,0.12,0.14,'triangle',0.16);
      tone(261,0.24,0.22,'triangle',0.16);
    } else if(kind==='select'){
      tone(600,0,0.05,'sine',0.08);
    }
  }catch(e){ /* audio indisponível, ignora */ }
}

