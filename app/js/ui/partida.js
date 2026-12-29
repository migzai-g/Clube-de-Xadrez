/* ============== JOGAR UM LANCE (humano ou bot) ============== */
function playMove(move, quiet){
  if(clock && !quiet){
    /* o lance só vale se quem joga ainda tem tempo; senão é queda de bandeira (e o lance não é feito) */
    const pr = clock.press(game.turn);
    if(!pr.ok){ handleFlag(pr.flagged); return; }
  }
  saveSnapshot();
  viewIdx = null;
  bestMoveHint = null;
  $('best-move-status').style.display='none';
  const piece = game.board[move.from.row][move.from.col];
  const capturedPiece = game.board[move.to.row][move.to.col] || (move.enPassantCapture ? {type:'p'} : null);
  const wasCapture = !!move.capture;
  const wasCastle = !!move.castle;
  const evalBefore = game.evaluate();
  const plyNumber = game.history.length+1;
  lastMove = {from:move.from, to:move.to};
  game.makeMove(move);
  if(clock && game.gameOver) clock.stop();
  const evalAfter = game.evaluate();
  evalHistory.push(evalAfter);
  pushTimeline();
  if(quiet) return;
  if(!gameSession.t0) gameSession.t0 = Date.now();

  const isCheck = !game.gameOver && game.isInCheck(game.turn);
  const isMate = game.gameOver && game.result==='checkmate';
  let text = generateMoveComment(piece, capturedPiece, move, evalBefore, evalAfter, isCheck, isMate, plyNumber);
  const op = currentOpening(game);
  if(op && op.opening && op.ply===game.history.length){
    text = `<b>${esc(op.opening.name)}</b> (${op.opening.eco}). ` + text;
  }
  showMoveComment(text);
  playMoveSound(wasCapture, wasCastle);
  updateUI();
  checkGameEnd();
}

function finalizeMove(move){
  playMove(move);
  maybeBotTurn();
}

function maybeBotTurn(){
  if(!game.gameOver && mode==='bot' && game.turn!==playerColor){
    const token = gameToken;
    setTimeout(()=>{ if(token===gameToken) botTurn(); }, clock ? 30 : 380);   // com relógio, cada ms conta
  }
}

function playMoveSound(wasCapture, wasCastle){
  if(game.gameOver){
    playSound('end');
  } else if(game.isInCheck(game.turn)){
    playSound('check');
  } else if(wasCastle){
    playSound('castle');
  } else if(wasCapture){
    playSound('capture');
  } else {
    playSound('move');
  }
}

function showPromotionModal(color){
  const modal = $('promo-modal');
  const box = $('promo-box');
  box.innerHTML='';
  ['q','r','b','n'].forEach(t=>{
    const d = document.createElement('div');
    d.innerHTML = glyph(color, t);
    d.addEventListener('click', ()=>{
      const mv = pendingPromotion;
      mv.promoteTo = t;
      pendingPromotion = null;
      modal.classList.remove('show');
      finalizeMove(mv);
    });
    box.appendChild(d);
  });
  modal.classList.add('show');
}

/* ============== BOT ============== */
/* SF_LEVELS (nível → Elo + ms por lance) e as funções de Elo ficam no trecho ELO (acima). */
const SF_HINTS = {
  1:'Stockfish limitado: joga sólido, mas erra como um iniciante.',
  2:'Stockfish limitado: pune erros táticos, cai em posições complicadas.',
  3:'Stockfish limitado: raramente erra — nível de jogador forte de clube.',
  4:'Stockfish sem limite de força. Boa sorte.'
};
function hasStockfish(){ return !!(window.stockfish && window.stockfish.bestMove); }
function hasStockfishAnalysis(){ return !!(window.stockfish && window.stockfish.analyze); }

/* Análise do Stockfish (instância própria, separada da que joga pelo bot).
   Devolve {depth, lines:[{move, cp, depth, pv}]} — `cp` já é do ponto de vista das BRANCAS (mate = ±(99999 - N*10)).
   Linhas cujo lance não seja legal na posição são descartadas. */
async function stockfishAnalyze(game, ms, multipv, purpose){
  const res = await window.stockfish.analyze({
    startFen: timeline[0].fen,
    moves: game.uciList.slice(),
    movetime: ms,
    multipv: multipv,
    purpose: purpose || 'eval'   // 'hint' = instância dedicada à dica (aquecida, não disputa com a avaliação)
  });
  const lines = [];
  for(const l of res.lines){
    const mv = findMoveByUci(game, l.uci);
    if(mv) lines.push({move:mv, cp:l.cp, depth:l.depth, pv:l.pv});
  }
  return {depth:res.depth, lines};
}

async function stockfishMove(game, level, botElo, movetimeMs){
  const cfg = SF_LEVELS[level] || SF_LEVELS[2];
  const custom = typeof botElo==='number';    // Elo do slider; sem ele vale o nível (compatibilidade)
  const res = await window.stockfish.bestMove({
    startFen: timeline[0].fen,
    moves: game.uciList.slice(),
    elo: custom ? engineElo(botElo) : cfg.elo,
    movetime: typeof movetimeMs==='number' ? movetimeMs : (custom ? msForElo(botElo) : cfg.ms)   // com relógio: o orçamento do lance
  });
  return findMoveByUci(game, res.uci);   // null se o lance não for legal aqui
}

/* Igual ao chooseBotMove (lance forçado e livro de aberturas primeiro), mas a busca é do Stockfish. */
/* opts.budgetMs (só em partida com relógio): orçamento de tempo do lance. Lance forçado e de livro saem na hora; a busca usa o
   orçamento como tempo; o atraso artificial do estilo humano encolhe junto e nunca passa dele. Sem relógio, tudo como antes. */
async function chooseBotMoveAsync(game, level, opts){
  const legal = game.allLegalMoves(game.turn);
  if(!legal.length) return {move:null, delay:0, kind:'none'};
  const human = opts.style==='human';
  const timed = typeof opts.budgetMs==='number';
  const capDelay = r => { if(timed) r.delay = (r.kind==='book' || r.kind==='forced') ? 0 : botDelayWithin(r.delay||0, opts.budgetMs); return r; };
  const legacy = (lv, o) => capDelay(chooseBotMove(game, timed ? fallbackLevelForBudget(lv, opts.budgetMs) : lv, o));
  if(!hasStockfish()) return legacy(level, opts);
  if(legal.length===1) return {move:legal[0], delay: timed ? 0 : (human ? 350+Math.random()*250 : 0), kind:'forced'};
  if(opts.book){
    const bm = pickBookMove(game, level, human, legal);
    if(bm) return {move:bm, delay: timed ? 0 : (human ? 450+Math.random()*900 : 150), kind:'book'};
  }
  try {
    const mv = await stockfishMove(game, level, opts.botElo, timed ? opts.budgetMs : undefined);
    if(mv) return capDelay({move:mv, delay: human ? 300+Math.random()*700 : 0, kind:'stockfish'});
    console.warn('Stockfish devolveu um lance ilegal; usando o engine antigo.');
  } catch(err){
    if(opts.isStale && opts.isStale()) return {move:null, delay:0, kind:'stale'};  // partida já mudou: nada a fazer
    console.warn('Stockfish indisponível; usando o engine antigo.', err);
  }
  return legacy(level, {style:opts.style, book:false});
}

function botTurn(){
  if(game.gameOver) return;
  const token = gameToken;
  bestMoveHint = null;
  $('best-move-status').style.display='none';
  botThinking = true;
  statusEl.innerHTML = `<span class="thinking">Bot pensando</span>`;
  setTimeout(async ()=>{
    if(token!==gameToken) return;
    const t0 = Date.now();
    /* com relógio, o do bot corre enquanto ele pensa (a latência do IPC entra na conta): orçamento por lance */
    const budgetMs = clock ? botTimeBudget({remainingMs:clock.remaining(game.turn), incMs:clock.incMs, levelMs:msForElo(settings.botElo)}) : undefined;
    const choice = await chooseBotMoveAsync(game, difficulty, {style:settings.style, book:settings.book, botElo:settings.botElo, budgetMs, isStale:()=>token!==gameToken});
    if(token!==gameToken) return;
    const wait = Math.max(0, (choice.delay||0) - (Date.now()-t0));
    setTimeout(()=>{
      if(token!==gameToken) return;
      botThinking = false;
      if(choice.move){
        if(choice.move.promotion && !choice.move.promoteTo) choice.move.promoteTo = 'q';
        playMove(choice.move);
      } else {
        updateUI();
      }
    }, wait);
  }, clock ? 0 : 60);
}

function checkGameEnd(){
  if(!game.gameOver) return;
  const winner = game.turn==='w' ? 'Pretas' : 'Brancas';
  const msgs = {
    checkmate: `♛ <b>Xeque-mate!</b> ${winner} vencem.`,
    stalemate: `<b>Empate</b> por afogamento (stalemate).`,
    threefold: `<b>Empate</b> por repetição tripla da posição.`,
    fifty: `<b>Empate</b> pela regra dos 50 lances (sem capturas nem lances de peão).`,
    insufficient: `<b>Empate</b> por material insuficiente para dar mate.`,
    resign: `<b>${game.loser==='w'?'Brancas':'Pretas'} desistiram.</b> ${game.loser==='w'?'Pretas':'Brancas'} vencem.`,
    timeout: game.timeoutDraw
      ? `<b>Empate.</b> O tempo ${game.loser==='w'?'das brancas':'das pretas'} acabou, mas ${game.loser==='w'?'as pretas':'as brancas'} não têm material para dar mate.`
      : `⏱ <b>${game.loser==='w'?'Brancas':'Pretas'} perderam por tempo.</b> ${game.loser==='w'?'Pretas':'Brancas'} vencem.`
  };
  statusEl.innerHTML = msgs[game.result] || 'Fim de jogo.';
  if(clock) clock.stop();
  stopClockTimer();
  renderClocks();
  saveFinishedGame();
  updateEndOverlay();
}

/* Salva a partida concluída no histórico (idempotente: mesma sessão + mesmo desfecho = não regrava;
   se o jogador desfaz o final e conclui de outro jeito, o registro da sessão é atualizado). */
function saveFinishedGame(){
  if(!game.gameOver || game.history.length===0) return;
  const key = game.uciList.join(' ') + '|' + game.result + '|' + (game.loser || '') + '|' + (game.timeoutDraw ? 'd' : '');
  if(gameSession.savedKey === key) return;
  const names = playerNames();
  const rec = {
    v: 1,
    id: gameSession.id,
    date: new Date().toISOString(),
    white: names.white, black: names.black,
    result: resultToken(), termination: game.result,
    mode,                                                   // 'bot' | 'self'
    playerColor: mode==='bot' ? playerColor : null,
    botLevel: mode==='bot' ? difficulty : null,             // nível 1–4 mais próximo (registros antigos só têm este)
    botElo: mode==='bot' ? settings.botElo : null,          // 1320–3190, ou 3200 = máximo; ausente em registros antigos
    botStyle: mode==='bot' ? settings.style : null,
    timeControl: clock ? clock.key : 'none',                // '5+3' (minutos+incremento em s) ou 'none'
    durationMs: gameSession.t0 ? Date.now() - gameSession.t0 : 0,
    startFen: timeline[0].fen,
    pgn: buildPGN(),
    moves: game.history.map((san,i)=>{ const m = {san, uci:game.uciList[i]}; if(clock && clock.log[i]!==undefined) m.clk = Math.round(clock.log[i]); return m; }),   // clk = ms restantes de quem jogou, já com o incremento
    positions: timeline.map(t=>t.fen)                       // positions[i] = posição após i meios-lances
  };
  if(GameHistory.save(rec)) gameSession.savedKey = key;
}
let endDismissed = false;
function updateEndOverlay(){
  const frame = boardEl.parentNode;
  const old = frame.querySelector('.end-overlay');
  if(!game.gameOver){ endDismissed=false; if(old) old.remove(); return; }
  if(viewIdx!==null){ if(old) old.remove(); return; }
  /* "revisar partida" só existe quando a partida já entrou no histórico (o overlay pode nascer antes do salvamento) */
  const addReview = o => {
    if(o.querySelector('.rv-open') || !GameHistory.get(gameSession.id)) return;
    const rb = document.createElement('button');
    rb.type = 'button'; rb.className = 'btn-main alt rv-open'; rb.textContent = 'revisar partida';
    rb.onclick = ()=>{ switchTab('partidas'); rvOpen(gameSession.id); };
    o.appendChild(rb);
  };
  if(old){ addReview(old); return; }
  if(endDismissed) return;
  const o = document.createElement('div');
  o.className = 'end-overlay';
  o.innerHTML = `<div>${statusEl.innerHTML}</div><button class="btn-main" type="button">nova partida</button><button class="btn-main ghost" type="button">ver tabuleiro</button>`;
  const [nb, vb] = o.querySelectorAll('button');
  nb.onclick = ()=>$('new-game').click();
  vb.onclick = ()=>{ endDismissed=true; o.remove(); };
  addReview(o);
  frame.appendChild(o);
}

