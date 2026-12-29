/* ============== ABA "ERROS" (interface do treino) ==============
   Só desenha e conduz a sessão; a lógica (coleta, Leitner, julgamento, armazenamento) está no trecho TRAINING.
   O tabuleiro do exercício é PRÓPRIO da aba (`tr.g`, um ChessGame novo a partir do FEN do exercício): o `game` global
   (partida em curso) nunca é lido nem alterado aqui. Com Stockfish, um lance diferente do melhor é avaliado numa busca curta
   (window.stockfish.analyze com purpose:'hint', a mesma instância da dica; nenhum método novo no preload/IPC). */
const TR_SEARCH_MS = 600;       // busca curta (MultiPV) para julgar o lance do usuário
const TR_LIST_MAX = 60;
const tr = {session:false, queue:[], idx:-1, done:0, right:0, cur:null, g:null, sel:null, hintUsed:false, outcome:null, res:null,
            busy:false, promo:null, wrongSq:null, last:null, msg:'', summary:null, tok:0};

const trTag = x => `${x.moveNo}${x.color==='w' ? '.' : '...'}`;
const trDayText = (ms) => new Date(ms).toLocaleDateString('pt-BR', {day:'2-digit', month:'2-digit'});
const trSq = u => ({row: 8-(+u[1]), col: 'abcdefgh'.indexOf(u[0])});
function trPvText(x){           // a linha (SAN, como veio do relatório) com a numeração a partir do lance do exercício
  if(!x.pv || x.pv.length < 2) return '';
  let color = x.color, num = x.moveNo; const out = [];
  x.pv.forEach((san, j)=>{
    out.push((j===0 || color==='w' ? `${num}${color==='w' ? '.' : '...'} ` : '') + localSan(san));
    if(color==='b') num++;
    color = color==='w' ? 'b' : 'w';
  });
  return out.join(' ');
}
const trStatus = x => x.mastered ? 'dominado' : (x.attempts > 0 ? `aprendendo · caixa ${x.box}` : 'novo');

/* ---- lista, contagens e estado da aba ---- */
function trRenderTab(){
  const items = MistakeStore.list(), now = Date.now(), c = mistakeCounts(items, now);
  $('tr-empty').hidden = items.length > 0;
  $('tr-main').hidden = items.length === 0;
  if(!items.length){ tr.session = false; tr.cur = null; return; }
  $('tr-stats').innerHTML = [['novos', c.novos], ['aprendendo', c.aprendendo], ['dominados', c.dominados], ['para hoje', c.hoje]]
    .map(([l, n]) => `<div class="tr-stat${l==='para hoje' && n ? ' hot' : ''}"><b>${n}</b><span>${l}</span></div>`).join('');
  const b = $('tr-start');
  b.textContent = c.hoje ? `treinar agora (${c.hoje})` : 'nada para hoje';
  b.disabled = c.hoje === 0;
  const nd = mistakeNextDue(items);
  $('tr-startnote').textContent = c.hoje ? '' : (nd === null ? 'todos os exercícios estão dominados.' : `próxima revisão em ${trDayText(nd)}.`);
  const alive = new Set(GameHistory.list().map(g => g.id));
  const sorted = mistakeQueue(items, now, true).concat(items.filter(x => x.mastered).sort((a, b) => (b.masteredAt || 0) - (a.masteredAt || 0)));
  const rows = sorted.slice(0, TR_LIST_MAX).map(x => {
    const due = !x.mastered && x.due <= now;
    return `<div class="tr-row${due ? ' due' : ''}${x.mastered ? ' mastered' : ''}${tr.cur && tr.cur.id===x.id ? ' cur' : ''}" data-id="${esc(x.id)}">`
      + `<div class="t"><b>${esc(trTag(x))} ${esc(localSan(x.playedSan))}</b> <span class="loss">→ melhor ${esc(localSan(x.bestSan || '?'))} · −${pt1(x.loss)} pp${x.missed==='mate' ? ' · mate perdido' : (x.missed ? ' · vantagem perdida' : '')}</span></div>`
      + `<div class="sub">${esc(trStatus(x))}${x.mastered ? '' : (due ? ' · para hoje' : ' · revisão em ' + trDayText(x.due))} · ${esc(x.white)} × ${esc(x.black)}</div>`
      + `<div class="acts"><button class="btn" data-act="train" type="button">treinar</button>`
      + (alive.has(x.gameId) ? `<button class="btn" data-act="game" type="button" title="abrir a partida na revisão">partida</button>` : '')
      + `<button class="btn" data-act="del" type="button" title="remover do treino">×</button></div></div>`;
  });
  $('tr-list').innerHTML = rows.join('') + (sorted.length > TR_LIST_MAX ? `<p class="tr-more">mostrando ${TR_LIST_MAX} de ${sorted.length}.</p>` : '');
  trRenderSide();
}

/* ---- painel do exercício ---- */
function trRenderBoard(){
  const el = $('tr-board'), x = tr.cur, g = tr.g;
  if(!x || !g){ el.innerHTML = ''; return; }
  const flip = x.color === 'b';
  const legal = (tr.sel && !tr.outcome) ? g.allLegalMoves(g.turn).filter(m => m.from.row===tr.sel.row && m.from.col===tr.sel.col) : [];
  const showBest = tr.outcome && !(tr.res && (tr.res.kind==='exact' || tr.res.kind==='alt'));
  const bf = trSq(x.bestUci.slice(0, 2)), bt = trSq(x.bestUci.slice(2, 4));
  const last = tr.last;
  let h = '';
  for(let dr = 0; dr < 8; dr++) for(let dc = 0; dc < 8; dc++){
    const r = flip ? 7-dr : dr, c = flip ? 7-dc : dc;
    let cls = 'sq ' + (((r+c) % 2 === 0) ? 'light' : 'dark');
    if(last && ((last.from.row===r && last.from.col===c) || (last.to.row===r && last.to.col===c))) cls += ' lastmove';
    if(tr.sel && tr.sel.row===r && tr.sel.col===c && !tr.outcome) cls += ' selected';
    const t = legal.find(m => m.to.row===r && m.to.col===c);
    if(t){ cls += ' legal'; if(g.board[r][c]) cls += ' capture'; }
    if(tr.hintUsed && !tr.outcome && bf.row===r && bf.col===c) cls += ' best-from';
    if(showBest && ((bf.row===r && bf.col===c) || (bt.row===r && bt.col===c))) cls += (bf.row===r && bf.col===c) ? ' best-from' : ' best-to';
    if(tr.wrongSq && tr.wrongSq.row===r && tr.wrongSq.col===c) cls += ' wrong';
    if(tr.outcome || tr.busy) cls += ' nohover';
    const p = g.board[r][c];
    h += `<div class="${cls}" data-r="${r}" data-c="${c}">`
      + (p ? `<span class="piece">${glyph(p.color, p.type)}</span>` : '')
      + (dc===0 ? `<span class="lbl rank">${8-r}</span>` : '')
      + (dr===7 ? `<span class="lbl file">${'abcdefgh'[c]}</span>` : '')
      + `</div>`;
  }
  el.innerHTML = h;
}

function trFeedback(){
  const x = tr.cur, r = tr.res;
  if(!x) return '';
  if(!tr.outcome) return esc(tr.busy ? 'avaliando o seu lance…' : (tr.msg || 'ache o melhor lance.'));
  const best = `<b>${esc(localSan(x.bestSan || x.bestUci))}</b>`, line = trPvText(x);
  const played = r.playedSan ? `<b>${esc(r.playedSan)}</b>` : '';
  const out = [];
  if(r.kind === 'exact') out.push(`<span class="ok">certo.</span> ${best} é o melhor lance${tr.hintUsed ? ' (com dica)' : ''}.`);
  else if(r.kind === 'alt'){
    out.push(`<span class="ok">também serve.</span> ${played} ${r.reason==='mantém o mate' ? 'mantém o mate forçado' : `perde só ${pt1(Math.max(0, r.diff))} pp em relação ao melhor`}. o melhor era ${best}.`);
  } else if(r.kind === 'wrong'){
    let why = '';
    if(r.engine && r.reason==='não mantém o mate') why = ' e não mantém o mate';
    else if(r.engine && r.diff != null && isFinite(r.diff)) why = ` e perde ${pt1(Math.max(0, r.diff))} pp em relação ao melhor`;
    out.push(`<span class="bad">não foi dessa vez.</span> ${played} não é o melhor lance${why}. o melhor era ${best}.`);
    if(!r.engine) out.push(`<span class="sched">sem o Stockfish só vale o lance exato.</span>`);
  } else out.push(`solução: ${best}.`);
  if(line) out.push(`<br>linha: <span class="pv">${esc(line)}</span>`);
  out.push(`<br>na partida você jogou <b>${esc(localSan(x.playedSan))}</b> (−${pt1(x.loss)} pp${x.missed==='mate' ? ', deixou escapar um mate' : (x.missed ? ', desperdiçou uma vantagem' : '')}).`);
  const days = LEITNER_DAYS[r.box];
  out.push(`<span class="sched">${r.mastered ? 'dominado ✓ — sai da fila.' : `caixa ${r.box} · próxima revisão ${days===0 ? 'hoje, numa nova sessão' : 'em ' + days + (days===1 ? ' dia' : ' dias')}.`}</span>`);
  if(GameHistory.get(x.gameId)) out.push(`<button class="btn" data-act="game" type="button">ver na partida</button>`);
  return out.join(' ');
}

function trRenderSide(){
  const live = tr.session && tr.cur, x = tr.cur;
  $('tr-board').hidden = !live;
  $('tr-act').hidden = !live;
  $('tr-promo').hidden = !(live && tr.promo);
  if(!live){
    const c = mistakeCounts(MistakeStore.list(), Date.now());
    $('tr-head').innerHTML = '';
    $('tr-fb').innerHTML = tr.summary
      ? `<span class="ok">sessão concluída:</span> ${tr.summary.right} de ${tr.summary.done} ${tr.summary.done===1 ? 'certo' : 'certos'}.${c.hoje ? ` ainda há ${c.hoje} para hoje (os que você errou voltam).` : ''}`
      : (c.hoje ? 'clique em “treinar agora” (ou em “treinar” num exercício) e jogue o melhor lance no tabuleiro.' : 'nada para treinar agora.');
    return;
  }
  $('tr-head').innerHTML = `<span>exercício <b>${tr.idx+1}</b> de ${tr.queue.length}</span><span>jogam as <b>${x.color==='w' ? 'brancas' : 'pretas'}</b></span>`
    + `<button class="btn" id="tr-stop" type="button">encerrar</button>`;
  trRenderBoard();
  if(tr.promo){
    $('tr-promo').innerHTML = ['q', 'r', 'b', 'n'].map(t => `<button class="btn" data-promo="${t}" type="button" title="promover">${glyph(x.color, t)}</button>`).join('');
  }
  $('tr-fb').innerHTML = trFeedback();
  const locked = !!tr.outcome || tr.busy;
  $('tr-hint').disabled = locked || tr.hintUsed;
  $('tr-solution').disabled = locked;
  $('tr-skip').disabled = locked;
  $('tr-next').disabled = !tr.outcome;
  $('tr-next').textContent = tr.idx + 1 >= tr.queue.length ? 'concluir' : 'próximo';
}

/* ---- sessão ---- */
function trStart(ids){
  tr.tok++;
  Object.assign(tr, {session:true, queue:ids.slice(), idx:-1, done:0, right:0, summary:null});
  trNext();
}
function trNext(){
  tr.tok++;                                               // invalida qualquer avaliação do Stockfish ainda pendente
  tr.cur = null; tr.g = null;
  while(tr.session){
    tr.idx++;
    if(tr.idx >= tr.queue.length){ tr.session = false; tr.summary = {done: tr.done, right: tr.right}; break; }
    const x = MistakeStore.get(tr.queue[tr.idx]);
    if(!x) continue;                                      // removido no meio da sessão
    Object.assign(tr, {cur:x, g:gameFromFEN(x.fen), sel:null, hintUsed:false, outcome:null, res:null, busy:false, promo:null, wrongSq:null, last:null, msg:''});
    break;
  }
  trRenderTab();
}
function trStop(){
  tr.tok++;
  if(tr.done) tr.summary = {done: tr.done, right: tr.right}; else tr.summary = null;
  Object.assign(tr, {session:false, cur:null, g:null, busy:false, promo:null});
  trRenderTab();
}

function trSquareClick(r, c){
  if(!tr.session || !tr.cur || tr.outcome || tr.busy || tr.promo) return;
  const g = tr.g, legal = g.allLegalMoves(g.turn);
  if(tr.sel){
    const m = legal.find(y => y.from.row===tr.sel.row && y.from.col===tr.sel.col && y.to.row===r && y.to.col===c);
    if(m){
      if(m.promotion){ tr.promo = {m}; tr.sel = {row:m.from.row, col:m.from.col}; trRenderSide(); return; }
      trAttempt(m); return;
    }
  }
  const p = g.board[r][c];
  tr.sel = (p && p.color === g.turn) ? {row:r, col:c} : null;
  trRenderBoard();
}

/* O lance diferente do melhor vale se ficar a ≤ 5 pp de chance de vitória (em exercício de mate perdido, só se mantiver o mate).
   Busca curta com MultiPV 5 na posição do exercício; se o lance não estiver entre as linhas, busca a posição depois dele. */
async function trJudge(x, uci){
  const g2 = gameFromFEN(x.fen), m2 = findMoveByUci(g2, uci);
  if(!m2) return null;
  g2.makeMove(m2);
  if(g2.gameOver && g2.result === 'checkmate') return {ok:true, diff:0, reason: x.missed==='mate' ? 'mantém o mate' : 'dá mate'};   // dar mate é sempre o melhor
  const base = {startFen: x.fen, movetime: TR_SEARCH_MS, purpose: 'hint'};
  const a = await window.stockfish.analyze(Object.assign({}, base, {moves: [], multipv: 5}));
  if(!a || !Array.isArray(a.lines) || !a.lines.length) return null;
  const sign = x.color === 'w' ? 1 : -1;
  const cps = a.lines.map(l => l.cp).filter(Number.isFinite);
  if(!cps.length) return null;
  const bestCp = cps.reduce((p, q) => (sign*q > sign*p ? q : p));
  const mine = a.lines.find(l => l.uci === uci);
  let userCp = mine ? mine.cp : null;
  if(userCp === null){
    const b = await window.stockfish.analyze(Object.assign({}, base, {moves: [uci], multipv: 1}));
    if(!b || !Array.isArray(b.lines) || !b.lines.length) return null;
    userCp = b.lines[0].cp;                                // já em perspectiva das brancas
  }
  return judgeAlternative(x, bestCp, userCp);
}

async function trAttempt(m){
  const x = tr.cur, tok = tr.tok, uci = moveToUci(m);
  tr.sel = null; tr.promo = null; tr.wrongSq = null;
  if(uci === x.bestUci){ trResolve('exact', m, {}); return; }
  let v = null;
  if(hasStockfishAnalysis()){
    tr.busy = true; trRenderSide();
    try{ v = await trJudge(x, uci); }catch(e){ v = null; }
    if(tok !== tr.tok || tr.cur !== x) return;             // encerrou, pulou ou mudou de exercício enquanto avaliava
    tr.busy = false;
  }
  trResolve(v && v.ok ? 'alt' : 'wrong', m, v || {});
}

/* grava o resultado UMA vez por exercício (o primeiro vale): atualiza a caixa e o vencimento */
function trResolve(kind, m, v){
  if(!tr.cur || tr.outcome) return;
  const x = tr.cur, g = tr.g, good = kind === 'exact' || kind === 'alt';
  const outcome = kind === 'solution' ? 'solucao' : (good ? (tr.hintUsed ? 'dica' : 'acertou') : 'errou');
  let playedSan = null;
  if(m) playedSan = localSan(g.toAlgebraic(m, g.board[m.from.row][m.from.col], g.allLegalMoves(g.turn)));   // antes de mover
  if(good){ g.makeMove(m); tr.last = {from:{...m.from}, to:{...m.to}}; playSanSound(playedSan + (g.isInCheck(g.turn) && !/[+#]/.test(playedSan) ? '+' : '')); }
  else if(m) tr.wrongSq = {row:m.to.row, col:m.to.col};
  const upd = leitnerApply(x, outcome, Date.now());
  MistakeStore.update(upd);
  tr.cur = upd; tr.outcome = outcome; tr.done++; if(good) tr.right++;
  tr.res = {kind, playedSan, diff: v && v.diff, reason: v && v.reason, engine: hasStockfishAnalysis(), box: upd.box, mastered: upd.mastered};
  trRenderTab();
}
function trOpenGame(gameId, ply){
  if(!GameHistory.get(gameId)) return;
  switchTab('partidas'); rvOpen(gameId); rvGoto(ply);
}

$('tr-board').addEventListener('click', e => { const sq = e.target.closest('.sq'); if(sq) trSquareClick(+sq.dataset.r, +sq.dataset.c); });
$('tr-start').addEventListener('click', () => {
  const q = mistakeQueue(MistakeStore.list(), Date.now());
  if(q.length) trStart(q.map(x => x.id));
});
$('tr-hint').addEventListener('click', () => {
  if(!tr.cur || tr.outcome || tr.busy) return;
  tr.hintUsed = true; tr.msg = 'a casa marcada é a da peça que deve se mover.'; trRenderSide();
});
$('tr-solution').addEventListener('click', () => { if(tr.cur && !tr.outcome && !tr.busy) trResolve('solution', null, {}); });
$('tr-skip').addEventListener('click', () => { if(tr.cur && !tr.outcome && !tr.busy) trNext(); });     // pular não muda a caixa nem o vencimento
$('tr-next').addEventListener('click', () => { if(tr.outcome) trNext(); });
$('tr-promo').addEventListener('click', e => {
  const b = e.target.closest('[data-promo]');
  if(!b || !tr.promo) return;
  const m = tr.promo.m; m.promoteTo = b.dataset.promo; tr.promo = null;
  trAttempt(m);
});
$('tr-head').addEventListener('click', e => { if(e.target.id === 'tr-stop') trStop(); });
$('tr-fb').addEventListener('click', e => { if(e.target.closest('[data-act="game"]') && tr.cur) trOpenGame(tr.cur.gameId, tr.cur.ply); });
$('tr-list').addEventListener('click', e => {
  const row = e.target.closest('.tr-row'), b = e.target.closest('[data-act]');
  if(!row || !b) return;
  const id = row.dataset.id, x = MistakeStore.get(id);
  if(!x) return;
  if(b.dataset.act === 'train') trStart([id]);
  else if(b.dataset.act === 'game') trOpenGame(x.gameId, x.ply);
  else if(b.dataset.act === 'del' && confirm('remover este exercício do treino?')){
    MistakeStore.remove(id);
    if(tr.cur && tr.cur.id === id) trNext(); else trRenderTab();
  }
});

/* ---- revisão: guardar erros e adicionar um lance ao treino ---- */
const rvTrNote = {id:null, text:''};
function rvRenderTrainBtn(){
  const b = $('rv-savetr'), note = $('rv-trnote');
  note.textContent = rvTrNote.id === rv.id ? rvTrNote.text : '';
  if(!rv.rep){ b.hidden = true; return; }
  b.hidden = false;
  const all = collectMistakes(rv.rec, rv.rep, {now: Date.now()}), pend = all.filter(x => !MistakeStore.has(x));
  if(!all.length){ b.textContent = 'sem erros para guardar'; b.disabled = true; }
  else if(!pend.length){ b.textContent = 'erros guardados no treino ✓'; b.disabled = true; }
  else { b.textContent = `guardar erros no treino (${pend.length})`; b.disabled = false; }
}
function rvTrainActHtml(i){
  if(!rv.rep) return '';
  const x = exerciseFromPly(rv.rec, rv.rep, i, {now: Date.now()});
  if(!x) return '';
  const has = MistakeStore.has(x);
  return `<div class="rv-cm-act"><button class="btn" id="rv-addtr" type="button"${has ? ' disabled' : ''}>${has ? 'no treino ✓' : 'adicionar ao treino'}</button></div>`;
}
function rvTrainResult(res){
  rvTrNote.id = rv.id;
  rvTrNote.text = res.saved === false ? 'não foi possível gravar (armazenamento indisponível).'
    : (res.full ? `treino cheio: ${res.full} ${res.full===1 ? 'não coube' : 'não couberam'} (limite ${MISTAKE_MAX}).` : '');
}
$('rv-savetr').addEventListener('click', () => {
  if(!rv.rep) return;
  rvTrainResult(MistakeStore.add(collectMistakes(rv.rec, rv.rep, {now: Date.now()})));
  rvRenderTrainBtn(); rvRenderComment();
});
$('rv-comment').addEventListener('click', e => {
  if(e.target.id !== 'rv-addtr' || !rv.rep) return;
  const x = exerciseFromPly(rv.rec, rv.rep, rv.ply, {now: Date.now()});
  if(!x) return;
  rvTrainResult(MistakeStore.add([x]));
  rvRenderComment(); rvRenderTrainBtn();
});

