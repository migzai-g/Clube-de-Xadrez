/* ============== CONTROLES ============== */
function syncButtons(){
  $('mode-bot').classList.toggle('active', mode==='bot');
  $('mode-self').classList.toggle('active', mode==='self');
  $('difficulty-block').style.display = mode==='bot' ? '' : 'none';
  $('color-white').classList.toggle('active', playerColor==='w');
  $('color-black').classList.toggle('active', playerColor==='b');
  const sf = hasStockfish();
  [1,2,3,4].forEach(d=>$('diff-'+d).classList.toggle('active', sf ? settings.botElo===LEVEL_ELOS[d] : d===difficulty));
  $('elo-block').style.display = sf ? '' : 'none';
  $('elo-slider').value = settings.botElo;
  $('elo-value').textContent = eloText(settings.botElo);
  $('style-human').classList.toggle('active', settings.style==='human');
  $('style-machine').classList.toggle('active', settings.style==='machine');
  const hint = hasStockfish()
    ? `<b>${sfEloLabel(settings.botElo)}</b> — ${SF_HINTS[difficulty]}`
    : settings.style==='human'
      ? `<b>${HUMAN_PROFILE[difficulty].elo}</b> — ${LEVEL_HINTS_HUMAN[difficulty]}`
      : LEVEL_HINTS_MACHINE[difficulty];
  $('level-hint').innerHTML = hint;
  /* seletor de controle de tempo */
  const tcv = parseTimeControl(settings.timeControl);
  const isPreset = !!tcv && TIME_PRESETS.some(p=>p.key===tcv.key);
  const showCustom = tcCustomOpen || (!!tcv && !isPreset);
  $('tc-select').value = showCustom ? 'custom' : (tcv ? tcv.key : 'none');
  $('tc-custom').style.display = showCustom ? '' : 'none';
  if(tcv && showCustom && document.activeElement!==$('tc-min') && document.activeElement!==$('tc-inc')){ $('tc-min').value = tcv.minutes; $('tc-inc').value = tcv.incSec; }
  updateTcHint();
  $('opt-book').classList.toggle('active', settings.book);
  $('opt-book').textContent = settings.book ? 'ligado' : 'desligado';
  $('opt-sound').classList.toggle('active', settings.sound);
  $('opt-sound').textContent = settings.sound ? 'ligado' : 'desligado';
  $('not-pt').classList.toggle('active', settings.notation==='pt');
  $('not-en').classList.toggle('active', settings.notation==='en');
  $('move-input').placeholder = settings.notation==='pt' ? 'Ex.: e4, Cf3, O-O, e7e5' : 'Ex.: e4, Nf3, O-O, e7e5';
  saveSettings();
}

$('mode-bot').addEventListener('click', ()=>{ mode='bot'; syncButtons(); newGame(); });
$('mode-self').addEventListener('click', ()=>{ mode='self'; syncButtons(); newGame(); });
$('color-white').addEventListener('click', ()=>{ playerColor='w'; flipped=false; syncButtons(); newGame(); });
$('color-black').addEventListener('click', ()=>{ playerColor='b'; flipped=false; syncButtons(); newGame(); });
[1,2,3,4].forEach(d=>{
  $('diff-'+d).addEventListener('click', ()=>{ setBotElo(LEVEL_ELOS[d]); syncButtons(); });
});
$('elo-slider').addEventListener('input', ()=>{ setBotElo($('elo-slider').value); syncButtons(); });
/* controle de tempo: vale na próxima "nova partida" (não mexe na partida em curso) */
let tcCustomOpen = false;
function tcFromInputs(clampIt){
  let m = parseFloat($('tc-min').value), i = parseInt($('tc-inc').value, 10);
  if(clampIt){
    m = isFinite(m) ? Math.min(CLOCK_MAX_MIN, Math.max(CLOCK_MIN_MIN, m)) : 5;
    i = isFinite(i) ? Math.min(CLOCK_MAX_INC, Math.max(0, i)) : 0;
  }
  return normalizeTimeControl(m + '+' + i);
}
$('tc-select').addEventListener('change', ()=>{
  const v = $('tc-select').value;
  if(v==='custom'){
    tcCustomOpen = true;
    const cur = parseTimeControl(settings.timeControl);
    if(cur){ $('tc-min').value = cur.minutes; $('tc-inc').value = cur.incSec; }
    settings.timeControl = tcFromInputs(true);
  } else { tcCustomOpen = false; settings.timeControl = normalizeTimeControl(v); }
  syncButtons();
});
['input','change'].forEach(ev=>['tc-min','tc-inc'].forEach(id=>$(id).addEventListener(ev, ()=>{
  const k = tcFromInputs(ev==='change');
  if(k!=='none'){ settings.timeControl = k; syncButtons(); }
})));
if(hasStockfish()){
  $('style-human').title = 'Demora um pouco para responder, como uma pessoa';
  $('style-machine').title = 'Responde na hora com o lance do Stockfish';
}
$('style-human').addEventListener('click', ()=>{ settings.style='human'; syncButtons(); });
$('style-machine').addEventListener('click', ()=>{ settings.style='machine'; syncButtons(); });
$('opt-book').addEventListener('click', ()=>{ settings.book = !settings.book; syncButtons(); });
$('opt-sound').addEventListener('click', ()=>{ settings.sound = !settings.sound; syncButtons(); if(settings.sound) playSound('notify'); });
$('not-pt').addEventListener('click', ()=>{ settings.notation='pt'; syncButtons(); updateUI(); if(openingsRendered) renderOpeningsTab(); });
$('not-en').addEventListener('click', ()=>{ settings.notation='en'; syncButtons(); updateUI(); if(openingsRendered) renderOpeningsTab(); });
$('new-game').addEventListener('click', ()=>{ newGame(); playSound('start'); });
$('undo-move').addEventListener('click', undoMove);
$('resign').addEventListener('click', resign);
$('best-move').addEventListener('click', showBestMove);
$('flip-board').addEventListener('click', ()=>{ flipped = !flipped; renderBoard(); });
$('nav-first').addEventListener('click', ()=>gotoPly(0));
$('nav-prev').addEventListener('click', ()=>gotoPly(currentPlyIndex()-1));
$('nav-next').addEventListener('click', ()=>gotoPly(currentPlyIndex()+1));
$('nav-last').addEventListener('click', ()=>gotoPly(timeline.length-1));
$('copy-pgn').addEventListener('click', e=>copyText(buildPGN(), e.currentTarget));
$('copy-fen').addEventListener('click', e=>copyText(game.toFEN(), e.currentTarget));
$('save-pgn').addEventListener('click', ()=>downloadText('partida.pgn', buildPGN()));
$('move-input-go').addEventListener('click', submitTypedMove);
$('move-input').addEventListener('keydown', e=>{ if(e.key==='Enter') submitTypedMove(); e.stopPropagation(); });

document.addEventListener('keydown', e=>{
  if(e.target.closest && e.target.closest('input,textarea')) return;
  if(e.ctrlKey || e.metaKey || e.altKey) return;
  if($('tab-aberturas').classList.contains('active')){
    if(ox.train || ox.sel===null) return;
    if(e.key==='ArrowLeft'){ oxGoto(ox.ply-1); e.preventDefault(); }
    else if(e.key==='ArrowRight'){ oxGoto(ox.ply+1); e.preventDefault(); }
    else if(e.key==='Home'){ oxGoto(0); e.preventDefault(); }
    else if(e.key==='End'){ oxGoto(1e9); e.preventDefault(); }
    else if(e.key==='f' || e.key==='F'){ ox.flip = !ox.flip; oxRenderBoard(); }
    return;
  }
  if(!$('tab-jogar').classList.contains('active')) return;
  if(e.key==='ArrowLeft'){ gotoPly(currentPlyIndex()-1); e.preventDefault(); }
  else if(e.key==='ArrowRight'){ gotoPly(currentPlyIndex()+1); e.preventDefault(); }
  else if(e.key==='Home'){ gotoPly(0); e.preventDefault(); }
  else if(e.key==='End'){ gotoPly(timeline.length-1); e.preventDefault(); }
  else if(e.key==='f' || e.key==='F'){ flipped = !flipped; renderBoard(); }
  else if(e.key==='Escape'){ selected=null; legalTargets=[]; renderBoard(); }
});

syncButtons();
newGame();

