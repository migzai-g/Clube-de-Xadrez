/* ============== ANÁLISE DE PARTIDAS ==============
   Reaproveita a busca do bot (rootScores / minimax / quiescence) em profundidade FIXA e sem limite de
   tempo, então o resultado é reproduzível. Para cada lance jogado, na posição ANTES dele:
     1) rootScores (aprofundamento iterativo) dá o melhor lance e a nota exata dele;
     2) o lance jogado é avaliado na MESMA profundidade (nota exata, janela cheia quando preciso);
     3) perda = diferença de chance de vitória (curva logística) entre os dois;
     4) a melhor continuação vem de minimax, seguindo o melhor lance de cada posição.
   Notas: centipeões; internamente "de quem joga" (+ = bom p/ quem joga), no relatório "das brancas". */
const ANALYSIS_VERSION = 3;   // 2: + classificações especiais (brilhante, grande, livro, forçado); 3: + Stockfish em profundidade fixa (campo engine)
const ANALYSIS_DEPTH = 4;        // profundidade da busca do engine antigo (minimax; também o plano B da análise)
const SF_ANALYSIS_DEPTH = 16;    // profundidade FIXA do Stockfish na análise (medido: ~0,65 s/posição, partida de 40 lances ≈ 1 min)
const SF_MULTIPV = 2;            // linhas por posição: 1ª = melhor, 2ª = melhor "outro lance" (basta p/ lance único e othersBelow; MultiPV 3 trava em posições perdidas)
const SF_PV_PLIES = 8;           // lances da variação principal do Stockfish usados para medir sacrifícios
const ENGINE_SF = 'stockfish-19', ENGINE_MINIMAX = 'minimax';   // valores do campo `engine` do relatório
const ANALYSIS_MARGIN = 150;     // rootScores: lances até 150 cp abaixo do melhor têm nota exata
const ANALYSIS_PV_PLIES = 4;     // tamanho da melhor continuação (inclui o melhor lance)
// perda de chance de vitória (pontos percentuais) até a qual cada classe vale; acima do último = capivarada
const MOVE_CLASS_LIMITS = [['excelente',2], ['bom',5], ['imprecisao',10], ['erro',20]];
const MISS_MIN_LOSS = 10;        // oportunidade perdida: lance foi pelo menos uma imprecisão...
const MISS_MIN_WIN = 70;         // ...e o melhor lance mantinha/dava vantagem clara (≥ 70% de vitória)
const CRITICAL_GAP = 15;         // "lance único": todo outro lance é ≥ 15 pp (chance de vitória) pior que o melhor
const MATE_SCORE = 90000;        // |nota| acima disso = mate forçado

/* Classificações especiais (campo `special` de cada lance, SEPARADO da classe por perda `cls`, que não muda).
   Prioridade: forçado > livro > brilhante > grande. Tudo sai das notas da própria análise (mesma busca). */
const SPECIAL_LABELS  = {brilhante:'Lance brilhante', grande:'Lance excelente (grande)', livro:'Melhor do livro', forcado:'Lance forçado'};
const SPECIAL_SYMBOLS = {brilhante:'!!', grande:'!', livro:'livro', forcado:'□'};
const SAC_MIN = 200;             // brilhante: material cedido (cp) que segue cedido ao fim da continuação (≈ peça menor por peão)
const BRILLIANT_MIN_WIN = 50;    // brilhante: depois do sacrifício a posição não pode ser pior que igual (≥ 50% de vitória)
const BRILLIANT_GAP = 8;         // brilhante: o sacrifício vence o 2º melhor lance por ≥ 8 pp de chance de vitória...
const BRILLIANT_ALT_MAX = 90;    // ...e o 2º melhor lance NÃO já vence com folga (≤ 90%): se não precisava sacrificar, não é brilhante
const GREAT_MIN_WIN = 25;        // grande: não vale em posição já perdida (< 25% de vitória)
const GREAT_GAP = 20;            // grande: o 2º melhor lance fica ≥ 20 pp abaixo (além do critério de lance único, 15 pp)
const SAC_SETTLE_PLIES = 6;      // máx. de meios-lances extras para a troca "acalmar" ao medir o sacrifício

function gameFromFEN(fen){
  const [pl, turn, cast, ep, half] = fen.trim().split(/\s+/);
  const g = new ChessGame();
  g.board = pl.split('/').map(r=>{
    const row = [];
    for(const ch of r){
      if(/\d/.test(ch)) for(let i=0;i<+ch;i++) row.push(null);
      else row.push({type:ch.toLowerCase(), color: ch===ch.toLowerCase() ? 'b' : 'w'});
    }
    return row;
  });
  g.turn = turn;
  g.castling = {wk:cast.includes('K'), wq:cast.includes('Q'), bk:cast.includes('k'), bq:cast.includes('q')};
  g.enPassant = (!ep || ep==='-') ? null : {row:8-(+ep[1]), col:'abcdefgh'.indexOf(ep[0])};
  g.kingPos = {w:g.findKing('w'), b:g.findKing('b')};
  g.halfmove = +half || 0;
  g.customStart = pl !== 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR' || turn!=='w';
  g.posKeys = [g.positionKey()];
  g.bookKeys = [g.bookKey()];
  return g;
}

// chance de vitória (0–100) para uma nota em centipeões (mesma curva do Lichess); mate vira ±10000
function winPct(cp){
  const c = Math.max(-10000, Math.min(10000, cp));
  return 50 + 50*(2/(1+Math.exp(-0.00368208*c)) - 1);
}
// precisão de UM lance (0–100) a partir da perda de chance de vitória (fórmula do Lichess)
function moveAccuracy(lossPct){
  return Math.max(0, Math.min(100, 103.1668100711649*Math.exp(-0.04354415386753951*lossPct) - 3.166924740191411));
}
function classifyLoss(lossPct){
  if(lossPct <= 0) return 'melhor';
  for(const [name, lim] of MOVE_CLASS_LIMITS) if(lossPct <= lim) return name;
  return 'capivarada';
}
// inverso de winPct: chance de vitória (0–100) -> centipeões
function cpFromWinPct(w){
  const x = (Math.max(0.5, Math.min(99.5, w)) - 50)/50;
  return Math.log((1+x)/(1-x))/0.00368208;
}
// nota de mate -> nº de lances até o mate (a busca de profundidade d dá 99999 - 10*profundidade_restante)
function mateInMoves(score, depth){
  if(Math.abs(score) <= MATE_SCORE) return null;
  const plies = depth - Math.round((99999 - Math.abs(score))/10);
  return Math.max(1, Math.ceil(plies/2));
}

// nº de lances até o mate com sinal das brancas (+ = brancas dão mate, − = pretas dão mate); null se não há mate
function signedMate(score, moverSign, depth){
  const n = mateInMoves(score, depth);
  return n===null ? null : moverSign*Math.sign(score)*n;
}

// Melhor lance + notas (de quem joga) de todos os lances legais, aprofundando de 1 até `depth`.
// Sem prazo (deadline 0): nunca devolve busca incompleta. Para cedo se achar mate (como o bot).
function analyzePosition(game, depth){
  let list = null, reached = 0, order = null;
  for(let d=1; d<=depth; d++){
    const r = rootScores(game, d, 0, ANALYSIS_MARGIN, order);
    list = r; reached = d;
    order = new Map(r.map(x=>[x.uci, x.score]));
    if(Math.abs(r[0].score) > MATE_SCORE) break;
  }
  return {list, depth:reached};
}

// nota exata (de quem joga) de um lance, na profundidade dada, com janela cheia
function exactMoveScore(game, move, depth){
  const mover = game.turn==='w';
  const g2 = fastClone(game);
  applyMoveToGame(g2, move);
  const res = minimax(g2, depth-1, -Infinity, Infinity, !mover, 0);
  return (mover ? 1 : -1) * res.score;
}

// "Lance único": nenhum outro lance chega a CRITICAL_GAP pp do melhor. Lances a menos de 150 cp do melhor
// (a margem do rootScores) nunca bastam (150 cp < 15 pp); se não há nenhum, refaz a busca final com a
// janela larga o bastante para dar nota exata a todo lance que chegue perto — o resto fica abaixo do limite.
function isOnlyMove(game, r){
  const best = r.list[0].score;
  if(r.list.length < 2 || r.list[1].score > best - ANALYSIS_MARGIN) return false;
  const wBest = winPct(best);
  if(wBest - CRITICAL_GAP < 1) return false;
  const limit = Math.floor(cpFromWinPct(wBest - CRITICAL_GAP));   // inteiro: a cota do rootScores cai exatamente nele
  const order = new Map(r.list.map(x=>[x.uci, x.score]));
  const wide = rootScores(game, r.depth, 0, best - limit, order);
  return wide.length > 1 && wide[1].score <= limit;
}

// material (cp, peões inclusos, sem rei) de `color` menos o do adversário
function materialBalance(game, color){
  let d = 0;
  for(let r=0;r<8;r++) for(let c=0;c<8;c++){
    const p = game.board[r][c];
    if(p && p.type!=='k') d += (p.color===color ? 1 : -1) * PIECE_VALUE[p.type];
  }
  return d;
}

// Todo lance diferente de `uci` fica a `limitWin`% de vitória ou menos? (mesma técnica do isOnlyMove: refaz a busca
// final com janela larga o bastante para dar nota exata a qualquer lance que passe do limite). Só roda nos poucos
// casos que já passaram nos testes baratos, pois a nota "exata" do 2º lance da lista pode ser só um teto.
function othersBelow(game, r, score, uci, limitWin){
  if(limitWin < 1) return false;
  const limit = Math.floor(cpFromWinPct(limitWin));
  const order = new Map(r.list.map(x=>[x.uci, x.score]));
  const wide = rootScores(game, r.depth, 0, Math.max(1, score - limit), order);
  const other = wide.find(x=>x.uci!==uci);
  return !other || other.score <= limit;
}

// quanto material (cp) `color` já perderia se passasse a vez: o adversário joga o melhor lance e a troca segue
// enquanto o melhor lance for captura. Serve para não chamar de sacrifício um lance que só ignora uma peça
// que já estava pendurada. Posição em xeque não tem lance nulo (devolve 0; brilhante já exclui esse caso).
function threatLoss(game, color){
  if(game.isInCheck(color)) return 0;
  const pg = game.clone(), base = materialBalance(pg, color);
  pg.turn = color==='w' ? 'b' : 'w'; pg.enPassant = null;
  for(let k=0; k<SAC_SETTLE_PLIES && !pg.gameOver; k++){
    const m = minimax(pg, 1, -Infinity, Infinity, pg.turn==='w', 0).move;
    if(!m || !m.capture) break;
    pg.makeMove(m);
  }
  return Math.max(0, base - materialBalance(pg, color));
}

// melhor continuação, começando pelo melhor lance (o engine joga o melhor lance de cada posição).
// Devolve {san:[...], mat:[...]} com o saldo de material (de quem fez o 1º lance) depois de cada lance.
// settle>0: se a continuação termina numa captura, segue (melhor lance a profundidade 1, que já inclui a
// quiescence) até a troca acalmar — só para medir material; esses lances extras não entram em `san`.
function principalLineDetail(game, firstMove, depth, maxPlies, settle){
  const pg = game.clone(), mover = game.turn;
  const san = [], mat = [];
  let m = firstMove, d = depth, last = null;
  for(let k=0; k<maxPlies && m; k++){
    pg.makeMove(m); last = m;
    san.push(pg.history[pg.history.length-1]); mat.push(materialBalance(pg, mover));
    if(pg.gameOver || --d < 1) break;
    m = minimax(pg, d, -Infinity, Infinity, pg.turn==='w', 0).move;
  }
  let end = mat.length ? mat[mat.length-1] : 0;
  for(let k=0; k<(settle||0) && last && last.capture && !pg.gameOver; k++){
    const nx = minimax(pg, 1, -Infinity, Infinity, pg.turn==='w', 0).move;
    if(!nx) break;
    pg.makeMove(nx); last = nx; end = materialBalance(pg, mover);
  }
  return {san, mat, end, mate: pg.result==='checkmate'};
}
function principalLine(game, firstMove, depth, maxPlies){
  return principalLineDetail(game, firstMove, depth, maxPlies, 0).san;
}

// ---- livro de aberturas: consulta à base do app (BOOK_POS/OPEN_BY_POS), nunca à qualidade do lance ----
// Mesmo critério de posição do currentOpening(): o lance é teoria quando TODAS as posições da partida até aqui e a
// posição depois do lance constam na base (então transposições contam; uma posição do livro alcançada depois de
// sair dele, não). Devolve {eco, name} (a abertura reconhecida depois do lance, se houver) ou null.
// Posição inicial customizada nunca é livro. Um lance bom que a base não conhece → null.
function bookInfo(game, uci){
  if(game.customStart) return null;
  for(const key of game.bookKeys) if(!BOOK_POS.has(key)) return null;     // já saiu do livro antes
  const gg = fastClone(game); applyMoveToGame(gg, findMoveByUci(game, uci));
  const key = gg.bookKey();
  if(!BOOK_POS.has(key)) return null;
  const o = OPEN_BY_POS.get(key);
  return {eco: o ? o.eco : null, name: o ? o.name : null};
}

// Decisão pura (testável sem motor): recebe os fatos já medidos e devolve a classificação especial.
//   f: {legal, inCheck, only, bookHit, isBest, mate, recapture, obvious, wPlayed, sac, altBrilliant, altGreat, confirmed}
//   obvious: captura que leva peça de valor ≥ ao da peça que captura (peça pendurada, troca, recaptura) ou promoção
//   altBrilliant / altGreat: os outros lances ficam abaixo do limite exigido (ver othersBelow)
function decideSpecial(f){
  if(f.legal===1 || (f.inCheck && f.only && f.isBest)) return 'forcado';   // a posição só admite uma resposta
  if(f.bookHit) return 'livro';
  if(f.mate) return null;                                      // dar mate nunca é "brilhante" nem "grande"
  if(f.isBest && !f.inCheck && f.sac >= SAC_MIN && f.wPlayed >= BRILLIANT_MIN_WIN && f.altBrilliant && f.confirmed!==false) return 'brilhante';
  if(f.isBest && f.only && !f.recapture && !f.obvious && f.wPlayed >= GREAT_MIN_WIN && f.altGreat) return 'grande';
  return null;
}

function findMoveByUci(game, uci){
  const f = 'abcdefgh';
  const fc = f.indexOf(uci[0]), fr = 8-(+uci[1]), tc = f.indexOf(uci[2]), tr = 8-(+uci[3]);
  for(const m of game.allLegalMoves(game.turn)){
    if(m.from.row===fr && m.from.col===fc && m.to.row===tr && m.to.col===tc){
      if(m.promotion) m.promoteTo = uci[4] || 'q';
      return m;
    }
  }
  return null;
}

// Analisa UM lance: `game` está na posição antes do lance e é avançado até depois dele.
function analyzePly(game, uci, depth, ply){
  const color = game.turn, sign = color==='w' ? 1 : -1;
  const played = findMoveByUci(game, uci);
  if(!played) throw new Error('lance ilegal na partida salva: '+uci+' (lance '+ply+')');

  const r = analyzePosition(game, depth);
  const best = r.list[0];

  let sc;                                   // nota do lance jogado, mesma profundidade da do melhor
  if(best.uci===uci) sc = best.score;
  else {
    const e = r.list.find(x=>x.uci===uci);
    sc = (e && e.score > best.score - ANALYSIS_MARGIN) ? e.score : exactMoveScore(game, played, r.depth);
  }
  const bestScore = Math.max(best.score, sc);
  const wBest = winPct(bestScore), wPlayed = winPct(sc);
  const loss = Math.max(0, wBest - wPlayed);
  const cls = (sc >= bestScore) ? 'melhor' : classifyLoss(Math.max(loss, 1e-9));

  // oportunidade perdida: deixou escapar mate forçado, ou desperdiçou vantagem clara
  let missed = null;
  if(sc < bestScore){
    if(bestScore > MATE_SCORE && sc <= MATE_SCORE) missed = 'mate';
    else if(loss >= MISS_MIN_LOSS && wBest >= MISS_MIN_WIN) missed = 'vantagem';
  }

  // momento crítico: lance único (o 2º melhor é bem pior) e/ou erro grave
  const only = isOnlyMove(game, r);
  const critical = [];
  if(only) critical.push('unico');
  if(cls==='erro' || cls==='capivarada') critical.push('erro');

  const isBest = sc >= best.score;                           // empate de nota: o lance jogado já é o melhor
  const bestMove = isBest ? played : best.move;

  // fatos para a classificação especial (decideSpecial); os caros só são medidos quando ainda podem valer
  const legal = game.allLegalMoves(color).length, inCheck = game.isInCheck(color);
  const bookHit = bookInfo(game, uci);
  const lastMv = game.moveLog.length ? game.moveLog[game.moveLog.length-1] : null;
  const recapture = !!(lastMv && lastMv.capture && lastMv.to.row===played.to.row && lastMv.to.col===played.to.col);
  const mover = game.board[played.from.row][played.from.col];
  const victim = played.capture ? (game.board[played.to.row][played.to.col] || {type:'p'}) : null;   // en passant: peão
  const obvious = !!played.promotion || !!(victim && PIECE_VALUE[victim.type] >= PIECE_VALUE[mover.type]);
  const facts = {legal, inCheck, only, bookHit:!!bookHit, isBest, mate:false, recapture, obvious,
                 wPlayed, sac:0, altBrilliant:false, altGreat:false, confirmed:true};
  const settled = isBest && legal>1 && !bookHit;               // forçado e livro não chegam a brilhante/grande
  const tryBrilliant = settled && !inCheck && wPlayed >= BRILLIANT_MIN_WIN;
  const base = tryBrilliant ? materialBalance(game, color) : 0;
  const already = tryBrilliant ? threatLoss(game, color) : 0;  // o que se perderia de qualquer jeito (peça já pendurada)

  const det = principalLineDetail(game, bestMove, r.depth, ANALYSIS_PV_PLIES, tryBrilliant ? SAC_SETTLE_PLIES : 0);
  const pv = det.san;
  const bestSan = pv[0];
  if(tryBrilliant) facts.sac = Math.max(0, base - det.end - already);
  if(isBest){ const t = game.clone(); t.makeMove(played); facts.mate = t.result==='checkmate'; }
  if(!facts.mate){
    if(facts.sac >= SAC_MIN) facts.altBrilliant = othersBelow(game, r, sc, uci, Math.min(wPlayed - BRILLIANT_GAP, BRILLIANT_ALT_MAX));
    if(settled && only && !recapture && !obvious && wPlayed >= GREAT_MIN_WIN) facts.altGreat = othersBelow(game, r, sc, uci, wPlayed - GREAT_GAP);
  }

  let special = decideSpecial(facts), specialInfo = null;
  if(special==='brilhante'){
    // confirmação: uma profundidade a mais não pode desmentir o sacrifício (evita ruído de horizonte)
    facts.confirmed = winPct(exactMoveScore(game, played, r.depth+1)) >= BRILLIANT_MIN_WIN;
    special = decideSpecial(facts);
    if(special==='brilhante') specialInfo = {sacrificio: Math.round(facts.sac)};
  } else if(special==='livro' && bookHit.name) specialInfo = {eco: bookHit.eco, abertura: bookHit.name};

  const out = {
    ply, color, san:null, uci,
    evalBefore: Math.max(-10000, Math.min(10000, sign*bestScore)),   // brancas, cp
    evalAfter:  Math.max(-10000, Math.min(10000, sign*sc)),
    mateBefore: signedMate(bestScore, sign, r.depth),
    mateAfter:  signedMate(sc, sign, r.depth),
    bestUci: moveToUci(bestMove), bestSan, pv,
    loss: Math.round(loss*10)/10,           // pontos percentuais de chance de vitória
    accuracy: Math.round(moveAccuracy(loss)*10)/10,
    cls, missed, critical: critical.length ? critical : null,
    special, specialInfo,
    depth: r.depth
  };
  game.makeMove(played);
  out.san = game.history[game.history.length-1];
  return out;
}

/* ---- Análise com Stockfish (profundidade fixa). A decisão é PURA: recebe as buscas já feitas por uma função assíncrona
   injetada (`S.pos(i)` = posição depois de i meios-lances; `S.deep(i)` = a mesma com profundidade +1), então roda no Node
   sem Electron e sem `window`. Cada busca devolve {depth, lines:[{uci, pv:[uci..], cp, depth}]} com `cp` das BRANCAS e mate
   como ±(99999 − N×10) (N = lances até o mate). Internamente usamos a nota "de quem joga o lance analisado", como o minimax. ---- */

// mate N (lances) de quem fez o lance, visto de ANTES do lance, no formato do pool
function sfMateN(score){ return Math.max(1, Math.round((99999 - Math.abs(score))/10)); }
// nota (de quem fez o lance) da posição SEGUINTE → nota do lance visto da posição anterior. Mate a favor de quem jogou
// precisa de +1 (o lance jogado já conta como o 1º lance dele); mate contra mantém N.
function sfScoreFromNext(s){
  if(Math.abs(s) <= MATE_SCORE) return s;
  const n = sfMateN(s);
  return s > 0 ? 99999 - 10*(n+1) : -(99999 - 10*n);
}
// "todo outro lance fica a limitWin% de vitória ou menos?" com as linhas do MultiPV (a 2ª linha é o melhor outro lance)
function sfOthersBelow(L, uci, limitWin){
  if(limitWin < 1) return false;
  const limit = Math.floor(cpFromWinPct(limitWin));
  const other = L.find(x => x.uci !== uci);
  return !other || other.score <= limit;
}
// como principalLineDetail, mas a continuação vem do Stockfish (lances UCI); `settle` segue a troca com o engine local
function pvDetailUci(game, pvUci, settle){
  const pg = game.clone(), mover = game.turn, san = [], mat = [];
  let last = null;
  for(const u of pvUci){
    const m = findMoveByUci(pg, u);
    if(!m) break;
    pg.makeMove(m); last = m;
    san.push(pg.history[pg.history.length-1]); mat.push(materialBalance(pg, mover));
    if(pg.gameOver) break;
  }
  let end = mat.length ? mat[mat.length-1] : 0;
  for(let k=0; k<(settle||0) && last && last.capture && !pg.gameOver; k++){
    const nx = minimax(pg, 1, -Infinity, Infinity, pg.turn==='w', 0).move;
    if(!nx) break;
    pg.makeMove(nx); last = nx; end = materialBalance(pg, mover);
  }
  return {san, mat, end, mate: pg.result==='checkmate'};
}

// Analisa UM lance com buscas do Stockfish. `game` está na posição antes do lance e é avançado até depois dele.
// Nota do lance jogado: 1ª linha ou outra linha da posição anterior → a nota dela; fora das linhas → nota da posição
// seguinte (já em perspectiva das brancas); posição seguinte terminal → regras do jogo (nunca vai para o engine).
async function analyzePlyFromSearch(game, uci, ply, S){
  const color = game.turn, sign = color==='w' ? 1 : -1;
  const played = findMoveByUci(game, uci);
  if(!played) throw new Error('lance ilegal na partida salva: '+uci+' (lance '+ply+')');
  const cur = await S.pos(ply-1);
  const L = cur.lines.map(l => ({uci:l.uci, pv:l.pv||[l.uci], score: sign*l.cp, depth:l.depth}));
  const best = L[0];
  if(!findMoveByUci(game, best.uci)) throw new Error('lance do Stockfish ilegal: '+best.uci);
  const after = game.clone();
  after.makeMove(findMoveByUci(after, uci));

  let sc, nxt = null;
  if(after.gameOver) sc = after.result==='checkmate' ? 99999 - 10 : 0;      // mate em 1 de quem jogou / empate por regra
  else {
    const e = L.find(x => x.uci===uci);
    if(e) sc = e.score;
    else { nxt = await S.pos(ply); sc = sfScoreFromNext(sign*nxt.lines[0].cp); }
  }
  const bestScore = Math.max(best.score, sc);
  const wBest = winPct(bestScore), wPlayed = winPct(sc);
  const loss = Math.max(0, wBest - wPlayed);
  const cls = (sc >= bestScore) ? 'melhor' : classifyLoss(Math.max(loss, 1e-9));

  let missed = null;
  if(sc < bestScore){
    if(bestScore > MATE_SCORE && sc <= MATE_SCORE) missed = 'mate';
    else if(loss >= MISS_MIN_LOSS && wBest >= MISS_MIN_WIN) missed = 'vantagem';
  }

  // lance único: a 2ª linha (melhor "outro lance") fica ≥ CRITICAL_GAP pp abaixo da 1ª
  const only = L.length > 1 && (winPct(best.score) - winPct(L[1].score)) >= CRITICAL_GAP;
  const critical = [];
  if(only) critical.push('unico');
  if(cls==='erro' || cls==='capivarada') critical.push('erro');

  const isBest = sc >= best.score;
  let bestUci = best.uci, pvUci = best.pv;
  if(isBest){
    bestUci = uci;
    const e = L.find(x => x.uci===uci);
    pvUci = e ? e.pv : [uci].concat(nxt ? (nxt.lines[0].pv || []) : []);
    if(pvUci[0] !== uci) pvUci = [uci].concat(pvUci);
  }

  const legal = game.allLegalMoves(color).length, inCheck = game.isInCheck(color);
  const bookHit = bookInfo(game, uci);
  const lastMv = game.moveLog.length ? game.moveLog[game.moveLog.length-1] : null;
  const recapture = !!(lastMv && lastMv.capture && lastMv.to.row===played.to.row && lastMv.to.col===played.to.col);
  const mover = game.board[played.from.row][played.from.col];
  const victim = played.capture ? (game.board[played.to.row][played.to.col] || {type:'p'}) : null;
  const obvious = !!played.promotion || !!(victim && PIECE_VALUE[victim.type] >= PIECE_VALUE[mover.type]);
  const facts = {legal, inCheck, only, bookHit:!!bookHit, isBest, mate:false, recapture, obvious,
                 wPlayed, sac:0, altBrilliant:false, altGreat:false, confirmed:true};
  const settled = isBest && legal>1 && !bookHit;
  const tryBrilliant = settled && !inCheck && wPlayed >= BRILLIANT_MIN_WIN;
  const base = tryBrilliant ? materialBalance(game, color) : 0;
  const already = tryBrilliant ? threatLoss(game, color) : 0;

  const det = pvDetailUci(game, pvUci.slice(0, SF_PV_PLIES), tryBrilliant ? SAC_SETTLE_PLIES : 0);
  if(!det.san.length) throw new Error('variação do Stockfish inválida (lance '+ply+')');
  const pv = det.san.slice(0, ANALYSIS_PV_PLIES);
  const bestSan = det.san[0];
  if(tryBrilliant) facts.sac = Math.max(0, base - det.end - already);
  if(isBest) facts.mate = after.result==='checkmate';
  if(!facts.mate){
    if(facts.sac >= SAC_MIN) facts.altBrilliant = sfOthersBelow(L, uci, Math.min(wPlayed - BRILLIANT_GAP, BRILLIANT_ALT_MAX));
    if(settled && only && !recapture && !obvious && wPlayed >= GREAT_MIN_WIN) facts.altGreat = sfOthersBelow(L, uci, wPlayed - GREAT_GAP);
  }

  let special = decideSpecial(facts), specialInfo = null;
  if(special==='brilhante'){
    // confirmação: uma busca com profundidade +1 só para este candidato; o lance tem que continuar entre as melhores linhas
    const dp = await S.deep(ply-1);
    const e = dp.lines.find(l => l.uci===uci);
    facts.confirmed = !!e && winPct(sign*e.cp) >= BRILLIANT_MIN_WIN;
    special = decideSpecial(facts);
    if(special==='brilhante') specialInfo = {sacrificio: Math.round(facts.sac)};
  } else if(special==='livro' && bookHit.name) specialInfo = {eco: bookHit.eco, abertura: bookHit.name};

  const mateOf = s => Math.abs(s) > MATE_SCORE ? sign*Math.sign(s)*sfMateN(s) : null;
  const out = {
    ply, color, san:null, uci,
    evalBefore: Math.max(-10000, Math.min(10000, sign*bestScore)),
    evalAfter:  Math.max(-10000, Math.min(10000, sign*sc)),
    mateBefore: mateOf(bestScore),
    mateAfter:  mateOf(sc),
    bestUci, bestSan, pv,
    loss: Math.round(loss*10)/10,
    accuracy: Math.round(moveAccuracy(loss)*10)/10,
    cls, missed, critical: critical.length ? critical : null,
    special, specialInfo,
    depth: cur.depth
  };
  game.makeMove(played);
  out.san = game.history[game.history.length-1];
  return out;
}

/* Partida inteira com Stockfish. searchFn({startFen, moves:[uci..], depth, multipv}) → Promise<{depth, lines}> (injetada: no app
   é window.stockfish.analyze com purpose:'review'). As posições são buscadas sempre em ordem crescente (reproduzível) e cada
   uma só uma vez. opts: {onProgress(feito,total), shouldStop()} — shouldStop()===true aborta com 'análise cancelada'. */
async function analyzeGameWithSearch(rec, depth, searchFn, opts){
  opts = opts || {};
  const movesUci = rec.moves.map(m => m.uci), n = movesUci.length;
  const stop = () => { if(opts.shouldStop && opts.shouldStop()) throw new Error('análise cancelada'); };
  const cache = new Map();
  const run = (key, i, d) => {
    if(!cache.has(key)) cache.set(key, (async () => {
      stop();
      const r = await searchFn({startFen: rec.startFen, moves: movesUci.slice(0, i), depth: d, multipv: SF_MULTIPV});
      stop();
      if(!r || !Array.isArray(r.lines) || !r.lines.length || !r.lines.every(l => l && typeof l.uci==='string' && Number.isFinite(l.cp)))
        throw new Error('resposta inválida do Stockfish');
      return r;
    })());
    return cache.get(key);
  };
  const S = {pos: i => run('p'+i, i, depth), deep: i => run('d'+i, i, depth+1)};
  const g = gameFromFEN(rec.startFen), plies = [];
  for(let i=0; i<n; i++){
    stop();
    plies.push(await analyzePlyFromSearch(g, movesUci[i], i+1, S));
    cache.delete('p'+i); cache.delete('d'+i);
    if(opts.onProgress) opts.onProgress(i+1, n);
  }
  return buildAnalysisReport(rec, plies, depth, ENGINE_SF);
}

// gerador: um resultado por lance (permite fatiar o trabalho e informar progresso)
function* analyzePlies(rec, depth){
  const g = gameFromFEN(rec.startFen);
  for(let i=0;i<rec.moves.length;i++) yield analyzePly(g, rec.moves[i].uci, depth, i+1);
}

function buildAnalysisReport(rec, plies, depth, engine){
  const side = {w:{name:rec.white, moves:0, accuracy:null, counts:{}, specials:{}, missed:0}, b:{name:rec.black, moves:0, accuracy:null, counts:{}, specials:{}, missed:0}};
  const sum = {w:0, b:0};
  for(const p of plies){
    const s = side[p.color];
    s.moves++; sum[p.color] += p.accuracy;
    s.counts[p.cls] = (s.counts[p.cls]||0) + 1;
    if(p.special) s.specials[p.special] = (s.specials[p.special]||0) + 1;
    if(p.missed) s.missed++;
  }
  for(const c of ['w','b']) side[c].accuracy = side[c].moves ? Math.round(sum[c]/side[c].moves*10)/10 : null;
  return {
    v: ANALYSIS_VERSION, gameId: rec.id, depth, engine: engine || ENGINE_MINIMAX,
    movesKey: rec.moves.map(m=>m.uci).join(' '),          // identifica a partida analisada (invalida o cache se mudar)
    plies,
    summary: {white: side.w, black: side.b},
    critical: plies.filter(p=>p.critical).map(p=>({ply:p.ply, san:p.san, color:p.color, tipos:p.critical, loss:p.loss})),
    specials: plies.filter(p=>p.special).map(p=>({ply:p.ply, san:p.san, color:p.color, tipo:p.special, info:p.specialInfo})),
    missed: plies.filter(p=>p.missed).map(p=>({ply:p.ply, san:p.san, color:p.color, tipo:p.missed, bestSan:p.bestSan, loss:p.loss}))
  };
}

// versão síncrona (testes / uso direto); a interface usa o Worker em GameAnalysis
function analyzeGame(rec, opts){
  const depth = (opts && opts.depth) || ANALYSIS_DEPTH, plies = [];
  for(const p of analyzePlies(rec, depth)){ plies.push(p); if(opts && opts.onPly) opts.onPly(plies.length, rec.moves.length, p); }
  return buildAnalysisReport(rec, plies, depth);
}

/*@@ENGINE-END@@*/

