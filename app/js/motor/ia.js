/* ============== AI (minimax + alpha-beta) ============== */
/* ============== ORDENAÇÃO DE JOGADAS (MVV-LVA) ============== */
function moveOrderScore(move, game){
  let s = 0;
  if(move.capture){
    const victim = game.board[move.to.row][move.to.col];
    const attacker = game.board[move.from.row][move.from.col];
    const victimVal = victim ? PIECE_VALUE[victim.type] : PIECE_VALUE.p; // en passant
    s += 1000 + victimVal*10 - PIECE_VALUE[attacker.type];
  }
  if(move.promotion) s += 900;
  if(move.castle) s += 50;
  return s;
}
function orderMoves(moves, game){
  return moves.slice().sort((a,b)=> moveOrderScore(b,game) - moveOrderScore(a,game));
}

/* ============== QUIESCENCE SEARCH ==============
   Depois de chegar à profundidade máxima, continua olhando só capturas/promoções
   até a posição "acalmar" — evita que o bot pare de procurar bem na hora em que
   uma troca de peças está no meio do caminho (efeito horizonte). */
function quiescence(game, alpha, beta, maximizing, qDepth){
  const standPat = game.evaluate();
  if(qDepth<=0 || game.gameOver) return standPat;

  if(maximizing){
    if(standPat >= beta) return standPat;
    if(standPat > alpha) alpha = standPat;
  } else {
    if(standPat <= alpha) return standPat;
    if(standPat < beta) beta = standPat;
  }

  const color = maximizing ? 'w' : 'b';
  const tactical = game.tacticalMoves(color);
  const ordered = orderMoves(tactical, game);

  for(const m of ordered){
    const g2 = fastClone(game);
    applyMoveToGame(g2, m);
    const score = quiescence(g2, alpha, beta, !maximizing, qDepth-1);
    if(maximizing){
      if(score > alpha) alpha = score;
      if(alpha >= beta) break;
    } else {
      if(score < beta) beta = score;
      if(beta <= alpha) break;
    }
  }
  return maximizing ? alpha : beta;
}

/* ============== MINIMAX + poda alfa-beta + quiescence nas folhas ============== */
function minimax(game, depth, alpha, beta, maximizing, deadline){
  if(deadline && Date.now() > deadline){
    return {score: game.evaluate(), timedOut:true};
  }
  if(depth===0 || game.gameOver){
    return {score: quiescence(game, alpha, beta, maximizing, 4)};
  }
  const color = maximizing ? 'w' : 'b';
  const moves = orderMoves(game.allLegalMoves(color), game);
  if(moves.length===0){
    if(game.isInCheck(color)) return {score: maximizing ? -99999+depth*10 : 99999-depth*10};
    return {score:0};
  }
  let best = null;
  let timedOut = false;
  if(maximizing){
    let value = -Infinity;
    for(const m of moves){
      const g2 = fastClone(game);
      applyMoveToGame(g2, m);
      const res = minimax(g2, depth-1, alpha, beta, false, deadline);
      if(res.timedOut) timedOut = true;
      if(res.score > value){ value = res.score; best = m; }
      alpha = Math.max(alpha, value);
      if(beta <= alpha) break;
      if(timedOut) break;
    }
    return {score:value, move:best, timedOut};
  } else {
    let value = Infinity;
    for(const m of moves){
      const g2 = fastClone(game);
      applyMoveToGame(g2, m);
      const res = minimax(g2, depth-1, alpha, beta, true, deadline);
      if(res.timedOut) timedOut = true;
      if(res.score < value){ value = res.score; best = m; }
      beta = Math.min(beta, value);
      if(beta <= alpha) break;
      if(timedOut) break;
    }
    return {score:value, move:best, timedOut};
  }
}

/* ============== APROFUNDAMENTO ITERATIVO ==============
   Em vez de uma profundidade fixa, busca profundidade 1, depois 2, depois 3...
   até acabar o tempo disponível ou atingir a profundidade máxima. Isso faz o bot
   "pensar mais à frente" quando a posição permite, e sempre ter uma jogada pronta
   (a da última profundidade completa) mesmo se o tempo acabar no meio de uma busca mais funda. */
function iterativeDeepeningSearch(game, maxDepth, timeBudgetMs){
  const deadline = Date.now() + timeBudgetMs;
  let bestMove = null, bestScore = 0, depthReached = 0;
  for(let depth=1; depth<=maxDepth; depth++){
    const res = minimax(game, depth, -Infinity, Infinity, game.turn==='w', deadline);
    if(res.timedOut){
      break; // descarta busca parcial/incompleta; fica com a última profundidade concluída
    }
    if(res.move){
      bestMove = res.move;
      bestScore = res.score;
      depthReached = depth;
    }
    if(Date.now() > deadline) break;
    // se já achou um caminho de mate, não precisa procurar mais fundo
    if(Math.abs(res.score) > 90000) break;
  }
  return {move:bestMove, score:bestScore, depth:depthReached};
}

function shuffled(arr){
  const a = arr.slice();
  for(let i=a.length-1;i>0;i--){
    const j = Math.floor(Math.random()*(i+1));
    [a[i],a[j]]=[a[j],a[i]];
  }
  return a;
}

function fastClone(game){
  const g = Object.create(ChessGame.prototype);
  g.board = game.board.map(row=>row.slice()); // peças são imutáveis (applyMove cria cópia), então cópia rasa basta
  g.turn = game.turn;
  g.castling = {...game.castling};
  g.enPassant = game.enPassant ? {...game.enPassant} : null;
  g.kingPos = {w:{...game.kingPos.w}, b:{...game.kingPos.b}};
  g.captured = {w:[],b:[]};
  g.gameOver = false;
  g.result = null;
  g.history = [];
  g.moveLog = [];
  return g;
}

function applyMoveToGame(game, move){
  const piece = game.board[move.from.row][move.from.col];
  game.applyMove(move, game.board);
  if(piece.type==='k') game.kingPos[piece.color] = {row:move.to.row,col:move.to.col};
  if(piece.type==='k'){ if(piece.color==='w'){game.castling.wk=false;game.castling.wq=false;} else {game.castling.bk=false;game.castling.bq=false;} }
  if(piece.type==='r'){
    if(move.from.row===7&&move.from.col===0) game.castling.wq=false;
    if(move.from.row===7&&move.from.col===7) game.castling.wk=false;
    if(move.from.row===0&&move.from.col===0) game.castling.bq=false;
    if(move.from.row===0&&move.from.col===7) game.castling.bk=false;
  }
  if(move.to.row===7&&move.to.col===0) game.castling.wq=false;
  if(move.to.row===7&&move.to.col===7) game.castling.wk=false;
  if(move.to.row===0&&move.to.col===0) game.castling.bq=false;
  if(move.to.row===0&&move.to.col===7) game.castling.bk=false;
  if(move.doubleStep){
    const dir = piece.color==='w'?-1:1;
    game.enPassant = {row:move.from.row+dir, col:move.from.col};
  } else {
    game.enPassant = null;
  }
  game.turn = game.turn==='w'?'b':'w';
}

/* Profundidade máxima e orçamento de tempo por dificuldade (modo "Máquina") — aprofundamento
   iterativo dentro desse orçamento, então o bot olha o quanto conseguir da árvore de jogadas. */
const DIFFICULTY_SETTINGS = {
  2: {maxDepth:4, timeMs:700},
  3: {maxDepth:6, timeMs:1600},
  4: {maxDepth:8, timeMs:3200}
};

/* ============== PERFIL "HUMANO" ==============
   Em vez de sempre jogar o melhor lance, o bot enxerga uma janela de candidatos e escolhe entre
   eles com probabilidade (softmax) — como uma pessoa: normalmente joga bem, às vezes escolhe o 2º/3º
   melhor, ocasionalmente tem um "deslize", prefere capturas/desenvolvimento/roque, nem sempre vê
   um mate, esquece a teoria cedo (níveis baixos) e demora mais nas posições complicadas.
     depth/timeMs : quão fundo "calcula"
     margin       : só considera lances até X centipeões piores que o melhor (nunca um absurdo)
     temp         : temperatura do softmax (maior = mais aleatório)
     slip         : chance de um deslize (escolhe um lance inferior de propósito)
     mateSight    : chance de enxergar um mate forçado
     bookPlies    : até quantos meios-lances ele segue o livro de aberturas                        */
const HUMAN_PROFILE = {
  1: {depth:2, timeMs:350,  margin:600, temp:170, slip:0.22,  mateSight:0.55, bookPlies:5,  elo:'≈ 800'},
  2: {depth:3, timeMs:800,  margin:450, temp:95,  slip:0.10,  mateSight:0.85, bookPlies:10, elo:'≈ 1200'},
  3: {depth:4, timeMs:1500, margin:300, temp:48,  slip:0.04,  mateSight:0.97, bookPlies:18, elo:'≈ 1600'},
  4: {depth:5, timeMs:2600, margin:220, temp:22,  slip:0.012, mateSight:1,    bookPlies:40, elo:'≈ 2000'}
};
const MACHINE_BOOK_PLIES = {1:4, 2:12, 3:24, 4:40};

function pickWeighted(items, weightFn){
  let total = 0;
  const ws = items.map(it=>{ const w = Math.max(1e-9, weightFn(it)); total += w; return w; });
  let x = Math.random()*total;
  for(let i=0;i<items.length;i++){ x -= ws[i]; if(x<=0) return items[i]; }
  return items[items.length-1];
}

/* Pontua TODOS os lances da raiz até uma profundidade (perspectiva de quem joga: + = bom).
   Usa uma janela em torno do melhor já encontrado: lances muito piores que "margin" saem rápido
   (e ficam com um valor limite, o que é suficiente porque serão descartados). */
function rootScores(game, depth, deadline, margin, prevOrder){
  const maximizing = game.turn==='w';
  const sign = maximizing ? 1 : -1;
  let moves = orderMoves(game.allLegalMoves(game.turn), game);
  if(prevOrder){
    moves = moves.map(m=>({m, k:prevOrder.get(moveToUci(m))})).sort((a,b)=>(b.k===undefined?-1e9:b.k)-(a.k===undefined?-1e9:a.k)).map(x=>x.m);
  }
  const out = [];
  let best = -Infinity;
  for(const m of moves){
    const g2 = fastClone(game);
    applyMoveToGame(g2, m);
    let alpha = -Infinity, beta = Infinity;
    if(best>-Infinity){
      if(maximizing) alpha = best - margin;
      else beta = -(best - margin);
    }
    const res = minimax(g2, depth-1, alpha, beta, !maximizing, deadline);
    if(res.timedOut) return null;
    const sc = sign*res.score;
    out.push({move:m, score:sc, uci:moveToUci(m)});
    if(sc>best) best = sc;
  }
  out.sort((a,b)=>b.score-a.score);
  return out;
}

function searchRoot(game, maxDepth, timeMs, margin){
  const deadline = Date.now()+timeMs;
  let result = null, depth = 0, order = null;
  for(let d=1; d<=maxDepth; d++){
    const r = rootScores(game, d, d===1 ? 0 : deadline, margin, order);
    if(!r) break;
    result = r; depth = d;
    order = new Map(r.map(x=>[x.uci, x.score]));
    if(r[0].score>90000) break;
    if(Date.now()>deadline) break;
  }
  return {list:result, depth};
}

function humanBias(game, m, ply){
  const p = game.board[m.from.row][m.from.col];
  let b = 0;
  if(m.capture) b += 14;
  if(m.promotion) b += 40;
  if(m.castle && ply<30) b += 30;
  if(ply<20 && (p.type==='n'||p.type==='b') && (m.from.row===0||m.from.row===7)) b += 12;
  if(ply<16 && p.type==='q') b -= 18;
  if(ply<20 && p.type==='k' && !m.castle) b -= 25;
  const g2 = fastClone(game);
  applyMoveToGame(g2, m);
  if(g2.isInCheck(g2.turn)) b += 12;
  return b;
}

function chooseHumanMove(game, level, legal){
  const prof = HUMAN_PROFILE[level] || HUMAN_PROFILE[2];
  const res = searchRoot(game, prof.depth, prof.timeMs, prof.margin);
  if(!res.list){
    return {move:legal[Math.floor(Math.random()*legal.length)], delay:700, kind:'random', depth:0};
  }
  const list = res.list.map(x=>({...x}));
  const seesMate = Math.random()<prof.mateSight;
  if(!seesMate) list.forEach(x=>{ if(x.score>90000) x.score = 700; });
  list.sort((a,b)=>b.score-a.score);
  const best = list[0].score;
  let chosen;
  if(best>90000){
    chosen = list[0];               // viu um mate forçado: joga
  } else {
    const ply = game.history.length;
    const cands = list.filter(x=>x.score>=best-prof.margin);
    cands.forEach(x=>{ x.bonus = humanBias(game, x.move, ply); });
    if(cands.length>1 && Math.random()<prof.slip){
      chosen = pickWeighted(cands.slice(1), x=>Math.exp((x.score+x.bonus-best)/(prof.temp*3)));
    } else {
      chosen = pickWeighted(cands, x=>Math.exp((x.score+x.bonus-best)/prof.temp));
    }
  }

  // tempo de "reflexão": mais lento em posições complexas, rápido em recapturas/lances óbvios
  let base = 600 + Math.min(legal.length,40)*22;
  const last = game.moveLog[game.moveLog.length-1];
  if(last && last.capture && chosen.move.capture && last.to.row===chosen.move.to.row && last.to.col===chosen.move.to.col) base *= 0.55;
  if(game.isInCheck(game.turn)) base *= 0.8;
  if(list.length>1 && list[0].score-list[1].score>300) base *= 0.6;
  if(level===1) base *= 0.75;
  let delay = base*(0.6+Math.random()*0.9);
  delay = Math.max(350, Math.min(2600, delay));
  return {move:chosen.move, delay, kind:'search', depth:res.depth};
}

/* lance mais provável de um jogador humano (mesmos pesos do bot "humano"), a partir da lista da busca */
function likelyHumanMove(game, level, list){
  const prof = HUMAN_PROFILE[level] || HUMAN_PROFILE[2];
  const best = list[0].score, ply = game.history.length;
  const cands = list.filter(x=>x.score>=best-Math.max(prof.margin,120));
  const ws = cands.map(x=>Math.exp((x.score+humanBias(game, x.move, ply)-best)/prof.temp));
  const tot = ws.reduce((a,b)=>a+b,0);
  let k = 0; ws.forEach((w,i)=>{ if(w>ws[k]) k=i; });
  return {move:cands[k].move, score:cands[k].score, prob:ws[k]/tot, isBest:k===0};
}

/* ============== MODO "MÁQUINA" (sempre o melhor lance que achar) ============== */
function machineMove(game, difficulty, legal){
  const color = game.turn;
  if(difficulty===1){
    // fácil: 65% jogada aleatória, 35% melhor jogada rasa (1 lance à frente)
    if(Math.random() < 0.65){
      return legal[Math.floor(Math.random()*legal.length)];
    }
    let best=null,bestScore = color==='w'?-Infinity:Infinity;
    for(const m of shuffled(legal)){
      const g2 = fastClone(game);
      applyMoveToGame(g2,m);
      const s = g2.evaluate();
      if(color==='w' ? s>bestScore : s<bestScore){bestScore=s;best=m;}
    }
    return best;
  }
  const settings = DIFFICULTY_SETTINGS[difficulty] || DIFFICULTY_SETTINGS[2];
  const res = iterativeDeepeningSearch(game, settings.maxDepth, settings.timeMs);
  return res.move || legal[0];
}

