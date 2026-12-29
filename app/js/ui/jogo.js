/* ============== CAPTURADAS / UI GERAL ============== */
function renderCaptured(){
  capWhiteEl.innerHTML = game.captured.w.map(p=>glyph('b',p.type)).join(' ');
  capBlackEl.innerHTML = game.captured.b.map(p=>glyph('w',p.type)).join(' ');
}

function updateUI(){
  renderBoard();
  renderHistory();
  renderCaptured();
  updateEvalDisplay();
  renderOpening();
  updateNav();
  $('undo-move').disabled = stateHistory.length===0 || !!clock;   // com relógio não há "voltar jogada" (seria tempo de graça)
  $('undo-move').title = clock ? 'desativado em partidas com relógio' : '';
  $('resign').disabled = game.gameOver;
  if(botThinking) return;
  if(game.gameOver){ checkGameEnd(); return; }
  if(viewIdx!==null){
    statusEl.innerHTML = `Revendo a partida — clique em <b>⏭</b> (ou pressione End) para voltar ao jogo.`;
    return;
  }
  const turnLabel = game.turn==='w' ? 'brancas' : 'pretas';
  if(mode==='self'){
    statusEl.innerHTML = `Vez das <b>${turnLabel}</b>.`;
  } else if(game.turn===playerColor){
    statusEl.innerHTML = `Sua vez — <b>${turnLabel}</b>.`;
  } else {
    statusEl.innerHTML = `Vez do bot (<b>${turnLabel}</b>)...`;
  }
  if(game.isInCheck(game.turn)){
    statusEl.innerHTML += ` <span style="color:var(--burgundy)">Xeque!</span>`;
  }
}

/* ============== DESFAZER / SNAPSHOTS ============== */
function saveSnapshot(){
  stateHistory.push({
    board: cloneBoard(game.board),
    turn: game.turn,
    castling: {...game.castling},
    enPassant: game.enPassant ? {...game.enPassant} : null,
    kingPos: {w:{...game.kingPos.w}, b:{...game.kingPos.b}},
    captured: {w:[...game.captured.w], b:[...game.captured.b]},
    gameOver: game.gameOver,
    result: game.result,
    history: [...game.history],
    moveLog: [...game.moveLog],
    uciList: [...game.uciList],
    posKeys: [...game.posKeys],
    bookKeys: [...game.bookKeys],
    halfmove: game.halfmove,
    lastMove: lastMove ? {from:{...lastMove.from}, to:{...lastMove.to}} : null,
    evalHistory: [...evalHistory]
  });
}

function restoreSnapshot(s){
  game.board = s.board;
  game.turn = s.turn;
  game.castling = s.castling;
  game.enPassant = s.enPassant;
  game.kingPos = s.kingPos;
  game.captured = s.captured;
  game.gameOver = s.gameOver;
  game.result = s.result;
  game.history = s.history;
  game.moveLog = s.moveLog;
  game.uciList = s.uciList;
  game.posKeys = s.posKeys;
  game.bookKeys = s.bookKeys;
  game.halfmove = s.halfmove;
  lastMove = s.lastMove;
  evalHistory = s.evalHistory;
  timeline.length = game.history.length+1;
  viewIdx = null;
}

function undoMove(){
  if(stateHistory.length===0 || clock) return;
  gameToken++; botThinking = false;
  let state = stateHistory.pop();
  // no modo vs bot, desfaz também a jogada do bot para devolver a vez ao jogador
  if(mode==='bot' && state.turn !== playerColor && stateHistory.length>0){
    state = stateHistory.pop();
  }
  restoreSnapshot(state);
  selected = null; legalTargets = [];
  bestMoveHint = null; pendingPromotion = null;
  $('promo-modal').classList.remove('show');
  $('best-move-status').style.display='none';
  $('move-comment').style.display='none';
  playSound('move');
  updateUI();
  maybeBotTurn();   // ex.: jogando de pretas e desfez até antes do 1º lance das brancas
}

function resign(){
  if(game.gameOver) return;
  if(!confirm('Desistir da partida?')) return;
  gameToken++; botThinking = false;
  saveSnapshot();
  game.gameOver = true;
  game.result = 'resign';
  game.loser = mode==='bot' ? playerColor : game.turn;
  viewIdx = null;
  selected = null; legalTargets = [];
  playSound('end');
  updateUI();
}

/* ============== RELÓGIO (interface) ==============
   A conta é do trecho CLOCK (por timestamps); aqui só se desenha (~10 Hz) e se encerra a partida na queda de bandeira. Como o
   resign(), a queda de bandeira fica na camada de UI: game.result = 'timeout', game.loser = quem estourou e
   game.timeoutDraw = true quando o adversário não tem material para dar mate (o ChessGame não foi alterado). O tempo não
   depende da aba nem da navegação pelos lances: o intervalo só redesenha. */
function bottomColor(){ return ((playerColor==='b') !== flipped) ? 'b' : 'w'; }   // a mesma conta do renderBoard
function startClockTimer(){ stopClockTimer(); clockTimer = setInterval(clockTick, 100); }
function stopClockTimer(){ if(clockTimer){ clearInterval(clockTimer); clockTimer = null; } }
function updateTcHint(){
  const tcv = parseTimeControl(settings.timeControl), live = clock ? clock.key : 'none';
  $('tc-hint').textContent = !tcv ? 'sem limite de tempo.' : `${tcv.minutes} min + ${tcv.incSec} s por lance`
    + (live!==settings.timeControl ? ' — vale a partir da próxima nova partida.' : '.');
}
function setClock(c){ stopClockTimer(); clock = c; if(c) startClockTimer(); renderClocks(); updateTcHint(); }
function clockTick(){
  if(!clock || game.gameOver){ stopClockTimer(); return; }
  const f = clock.flagged();
  if(f){ handleFlag(f); return; }
  const c = clock.running();
  if(c && (mode==='self' || c===playerColor) && clock.remaining(c)<=10000){
    clock.warned = clock.warned || {};
    if(!clock.warned[c]){ clock.warned[c] = true; playSound('lowtime'); }
  }
  renderClocks();
}
function handleFlag(color){
  if(game.gameOver) return;
  gameToken++; botThinking = false;                  // descarta a resposta do bot que estiver a caminho
  const o = flagOutcome(game.board, color);
  game.gameOver = true; game.result = o.result; game.loser = o.loser; game.timeoutDraw = o.draw;
  viewIdx = null; selected = null; legalTargets = []; pendingPromotion = null;
  $('promo-modal').classList.remove('show');
  if(clock) clock.stop();
  stopClockTimer();
  playSound('end');
  updateUI();
}
function renderClocks(){
  const top = $('pl-top'), bot = $('pl-bot');
  if(!clock){ top.style.display = 'none'; bot.style.display = 'none'; return; }
  const names = playerNames(), bc = bottomColor(), tc = bc==='w' ? 'b' : 'w', running = clock.running();
  [[top,tc],[bot,bc]].forEach(([el,c])=>{
    el.style.display = '';
    el.querySelector('.pl-dot').className = 'pl-dot ' + c;
    el.querySelector('.pl-name').textContent = c==='w' ? names.white : names.black;
    const ms = clock.remaining(c), ck = el.querySelector('.pl-clock'), txt = formatClock(ms);
    if(ck.textContent!==txt) ck.textContent = txt;
    ck.classList.toggle('low', ms>0 && ms<CLOCK_LOW_MS);
    ck.classList.toggle('flag', ms<=0);
    el.classList.toggle('active', !game.gameOver && game.turn===c);   // de quem é a vez (destaque)
    el.classList.toggle('running', running===c);                       // relógio de fato correndo
  });
}

function newGame(){
  gameToken++; botThinking = false;
  gameSession = newSession();
  game = new ChessGame();
  selected=null; legalTargets=[]; lastMove=null; pendingPromotion=null;
  evalHistory=[0]; bestMoveHint=null; stateHistory=[];
  resetTimeline();
  const tc = parseTimeControl(settings.timeControl);    // a escolha vale a partir daqui (não mexe na partida em curso)
  setClock(tc ? createClock({baseMs:tc.baseMs, incMs:tc.incMs, key:tc.key, now:()=>Date.now()}) : null);
  $('best-move-status').style.display='none';
  $('move-comment').style.display='none';
  $('promo-modal').classList.remove('show');
  updateUI();
  maybeBotTurn();
}

/* Carrega uma linha de abertura (lista de SAN) e deixa o usuário jogar a partir dela. */
function loadLine(sans, color){
  mode = 'bot';
  playerColor = color;
  gameToken++; botThinking = false;
  gameSession = newSession();
  game = new ChessGame();
  selected=null; legalTargets=[]; lastMove=null; pendingPromotion=null;
  evalHistory=[0]; bestMoveHint=null; stateHistory=[];
  resetTimeline();
  setClock(null);                      // linhas de abertura e posições soltas são sem relógio
  for(const san of sans){
    const mv = sanToMove(game, san);
    if(!mv) break;
    playMove(mv, true);
  }
  $('best-move-status').style.display='none';
  $('move-comment').style.display='none';
  $('promo-modal').classList.remove('show');
  syncButtons();
  switchTab('jogar');
  updateUI();
  const op = currentOpening(game);
  if(op && op.opening) showMoveComment(`Linha carregada: <b>${esc(op.opening.name)}</b> (${op.opening.eco}).`);
  maybeBotTurn();
  window.scrollTo({top:0, behavior:'smooth'});
}

/* Carrega uma posição solta (lista de linhas de 8 chars; maiúscula = brancas, '.' = vazio). */
function loadPositionFromRows(rows, turnColor){
  const board = rows.map(row=>row.split('').map(ch=>{
    if(ch==='.') return null;
    const lower = ch.toLowerCase();
    return {type: lower, color: ch===lower ? 'b' : 'w'};
  }));
  gameToken++; botThinking = false;
  gameSession = newSession();
  game = new ChessGame();
  game.board = board;
  game.turn = turnColor;
  game.kingPos = {w:game.findKing('w'), b:game.findKing('b')};
  const homeKing = c=>{ const k = board[c==='w'?7:0][4]; return !!(k && k.type==='k' && k.color===c); };
  const homeRook = (c,col)=>{ const r = board[c==='w'?7:0][col]; return !!(r && r.type==='r' && r.color===c); };
  game.castling = {
    wk: homeKing('w') && homeRook('w',7), wq: homeKing('w') && homeRook('w',0),
    bk: homeKing('b') && homeRook('b',7), bq: homeKing('b') && homeRook('b',0)
  };
  game.customStart = true;
  game.posKeys = [game.positionKey()];
  game.bookKeys = [game.bookKey()];
  selected=null; legalTargets=[]; lastMove=null; pendingPromotion=null;
  evalHistory=[game.evaluate()]; bestMoveHint=null; stateHistory=[];
  resetTimeline();
  setClock(null);
  switchTab('jogar');
  updateUI();
  maybeBotTurn();
}

/* ============== DIGITAR LANCE ============== */
function setInputMsg(text, cls){
  const el = $('input-msg');
  el.textContent = text || '';
  el.className = 'input-msg' + (cls ? ' '+cls : '');
}

function parseTypedMove(text){
  let t = text.trim().replace(/\s+/g,'').replace(/[+#!?]/g,'').replace(/0/g,'O'); // "0-0" -> "O-O"
  if(!t) return {error:'Digite um lance.'};
  const legal = game.allLegalMoves(game.turn);
  const promoMap = {q:'q',d:'q',r:'r',t:'r',b:'b',n:'n',c:'n'};

  // notação de coordenadas: e2e4, e2-e4, e7e8q
  let m = t.match(/^([a-h][1-8])[-x]?([a-h][1-8])=?([qrbndtcQRBNDTC])?$/);
  if(m){
    const f = {col:'abcdefgh'.indexOf(m[1][0]), row:8-parseInt(m[1][1],10)};
    const to = {col:'abcdefgh'.indexOf(m[2][0]), row:8-parseInt(m[2][1],10)};
    const mv = legal.find(x=>x.from.row===f.row && x.from.col===f.col && x.to.row===to.row && x.to.col===to.col);
    if(!mv) return {error:`Lance ilegal: ${m[1]}–${m[2]}.`};
    const res = {...mv};
    if(res.promotion && m[3]) res.promoteTo = promoMap[m[3].toLowerCase()];
    return {move:res};
  }

  // roque
  const norm = t.replace(/[-]/g,'');
  if(/^O{2}$/i.test(norm)) t = 'O-O';
  else if(/^O{3}$/i.test(norm)) t = 'O-O-O';

  // SAN (inglesa ou portuguesa)
  let promo = null;
  const pm = t.match(/^(.*[18])=?([QRBNDTCqrbndtc])$/);
  if(pm && /^[a-h]/.test(pm[1])){ promo = promoMap[pm[2].toLowerCase()]; t = pm[1]; }
  if(/^[CTD]/.test(t)) t = ({C:'N',T:'R',D:'Q'})[t[0]] + t.slice(1);
  else if(settings.notation==='pt' && /^R/.test(t)) t = 'K' + t.slice(1);
  const strip = s => s.replace(/x/g,'').replace(/=[QRBN]/,'');
  const target = strip(t);
  const hits = legal.filter(x=>{
    const p = game.board[x.from.row][x.from.col];
    return strip(game.toAlgebraic(x, p, legal)) === target;
  });
  if(hits.length===1){
    const res = {...hits[0]};
    if(res.promotion && promo) res.promoteTo = promo;
    return {move:res};
  }
  if(hits.length>1) return {error:'Lance ambíguo — especifique a coluna ou linha da peça (ex.: Cbd7).'};
  return {error:`Lance ilegal ou não reconhecido: “${text.trim()}”.`};
}

function submitTypedMove(){
  const input = $('move-input');
  if(!humanCanMove()){
    setInputMsg(viewIdx!==null ? 'Volte à posição atual para jogar.' : (game.gameOver ? 'A partida terminou.' : 'Aguarde a sua vez.'), 'err');
    return;
  }
  const r = parseTypedMove(input.value);
  if(r.error){ playSound('illegal'); setInputMsg(r.error, 'err'); return; }
  input.value = '';
  setInputMsg('', '');
  selected = null; legalTargets = [];
  doHumanMove(r.move);
}

/* ============== PGN / FEN ============== */
function resultToken(){
  if(game.result==='checkmate') return game.turn==='w' ? '0-1' : '1-0';
  if(game.result==='resign') return game.loser==='w' ? '0-1' : '1-0';
  if(game.result==='timeout') return game.timeoutDraw ? '1/2-1/2' : (game.loser==='w' ? '0-1' : '1-0');
  if(['stalemate','threefold','fifty','insufficient'].includes(game.result)) return '1/2-1/2';
  return '*';
}
function playerNames(){
  const botName = `Bot (${eloText(settings.botElo)}, ${settings.style==='human'?'humano':'máquina'})`;
  return {
    white: mode==='self' ? 'Jogador 1' : (playerColor==='w' ? 'Jogador' : botName),
    black: mode==='self' ? 'Jogador 2' : (playerColor==='b' ? 'Jogador' : botName)
  };
}
function buildPGN(){
  const d = new Date();
  const p2 = n=>String(n).padStart(2,'0');
  const {white, black} = playerNames();
  const res = resultToken();
  const op = currentOpening(game);
  const head = [
    ['Event','Clube de Xadrez'], ['Site','Desktop'],
    ['Date',`${d.getFullYear()}.${p2(d.getMonth()+1)}.${p2(d.getDate())}`],
    ['White',white], ['Black',black], ['Result',res]
  ];
  if(mode==='bot') head.push([playerColor==='w' ? 'BlackElo' : 'WhiteElo', String(settings.botElo)]);   // Elo só do lado do bot (3200 = máximo)
  if(clock) head.push(['TimeControl', pgnTimeControl(clock.key)]);
  if(game.result==='timeout') head.push(['Termination', 'Time forfeit']);
  if(op && op.opening){ head.push(['ECO', op.opening.eco], ['Opening', op.opening.name]); }
  let text = head.map(([k,v])=>`[${k} "${v}"]`).join('\n') + '\n\n';
  let moves = '';
  let afterComment = false;
  for(let i=0;i<game.history.length;i++){
    if(i%2===0) moves += `${i/2+1}. `;
    else if(afterComment) moves += `${(i-1)/2+1}... `;       // depois de um comentário o lance das pretas repete o número
    moves += game.history[i] + ' ';
    afterComment = !!(clock && clock.log[i]!==undefined);
    if(afterComment) moves += `{[%clk ${formatPgnClk(clock.log[i])}]} `;
  }
  return text + (moves + res).replace(/(.{1,78})(\s|$)/g, '$1\n').trim() + '\n';
}
function copyText(text, btn){
  const done = ()=>{ const o = btn.textContent; btn.textContent = 'copiado'; setTimeout(()=>btn.textContent = o, 1200); };
  const fallback = ()=>{
    const ta = document.createElement('textarea');
    ta.value = text; document.body.appendChild(ta); ta.select();
    try{ document.execCommand('copy'); done(); }catch(e){}
    ta.remove();
  };
  if(navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(text).then(done, fallback);
  } else fallback();
}
function downloadText(name, text){
  const blob = new Blob([text], {type:'application/x-chess-pgn'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href), 2000);
}

