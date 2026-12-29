/* ============== AVALIAÇÃO ============== */
let evalToken = 0;   // invalida buscas de avaliação antigas quando a posição muda

function setEvalBar(score, tag){
  const mate = Math.abs(score) > 90000;
  const clamped = mate ? (score>0 ? 1000 : -1000) : Math.max(-1000, Math.min(1000, score));
  $('evalbar-white').style.width = (50 + (clamped/1000)*50) + '%';
  const pw = (Math.round(score/10)/10); // 1 casa decimal, sem "-0.0"
  let txt = mate ? (score>0 ? '+M' : '−M') : (pw>0 ? '+' : '') + (pw===0 ? '0.0' : pw.toFixed(1));
  if(tag) txt += ' · ' + tag;
  $('evalbar-label').textContent = txt;
}

/* Avaliação automática: mostra na hora a avaliação estática e, em seguida, refina.
   No Electron o refinamento é do Stockfish (instância de análise): uma passada rápida e uma mais profunda.
   Sem Stockfish (navegador) ou se ele falhar, refina com o engine antigo (aprofundamento iterativo em fatias curtas).
   A barra e o gráfico vão sendo atualizados a cada resultado; respostas de posições antigas são descartadas. */
function updateEvalDisplay(){
  const token = ++evalToken;
  const gtoken = gameToken;
  let score = game.evaluate(); // centipawns, + = melhor p/ brancas
  if(game.gameOver){
    if(game.result==='checkmate') score = game.turn==='w' ? -99999 : 99999;
    else if(game.result==='resign' || (game.result==='timeout' && !game.timeoutDraw)) score = game.loser==='w' ? -99999 : 99999;
    else score = 0;
  }
  setEvalBar(score, '');
  drawEvalChart();
  if(game.gameOver) return;
  if(hasStockfishAnalysis()) stockfishEval(token, gtoken);
  else legacyEval(token, gtoken);
}

function applyEvalScore(cp, tag){
  setEvalBar(cp, tag);
  if(viewIdx===null && evalHistory.length) evalHistory[evalHistory.length-1] = Math.max(-1500, Math.min(1500, cp));
  drawEvalChart();
}

async function stockfishEval(token, gtoken){
  const g = game;
  const stale = ()=> token!==evalToken || gtoken!==gameToken || g!==game || game.gameOver;
  let got = false;
  for(const ms of [200, 1200]){          // resultado rápido primeiro, depois refina
    if(stale() || hintLive()) return;    // com a dica calculando, ela usa a instância (e atualiza a barra ao terminar)
    try {
      const r = await stockfishAnalyze(g, ms, 1);
      if(stale()) return;
      if(!r.lines.length) throw new Error('sem linhas');
      got = true;
      applyEvalScore(r.lines[0].cp, 'prof ' + r.depth);
      if(Math.abs(r.lines[0].cp) > 90000) return;   // mate achado: não precisa refinar
    } catch(err){
      if(stale() || hintLive() || got) return;      // busca substituída por outra mais nova, ou já temos um valor
      console.warn('Stockfish indisponível para a avaliação; usando o engine antigo.', err);
      legacyEval(token, gtoken);
      return;
    }
  }
}

function legacyEval(token, gtoken){
  const sign = game.turn==='w' ? 1 : -1;
  const t0 = Date.now();
  const BUDGET = 1500, MAXD = 8;
  let depth = 0, order = null;
  const step = ()=>{
    if(token!==evalToken || gtoken!==gameToken || botThinking || game.gameOver) return;
    depth++;
    const left = BUDGET - (Date.now()-t0);
    const r = rootScores(game, depth, depth===1 ? 0 : Date.now() + Math.max(120, Math.min(450, left)), 30, order);
    if(!r || !r.length) return; // estourou o tempo nessa profundidade: fica com a anterior
    order = new Map(r.map(x=>[x.uci, x.score]));
    const cp = r[0].score * sign;
    applyEvalScore(cp, 'prof ' + depth);
    if(Math.abs(cp) > 90000 || depth >= MAXD || Date.now()-t0 > BUDGET) return;
    setTimeout(step, 15);
  };
  setTimeout(step, 30);
}

function drawEvalChart(){
  const canvas = $('evalchart');
  const ctx = canvas.getContext('2d');
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0,0,w,h);
  ctx.strokeStyle = 'rgba(128,128,128,0.28)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0,h/2); ctx.lineTo(w,h/2);
  ctx.stroke();

  const data = evalHistory;
  if(data.length<2){
    ctx.fillStyle='rgba(128,128,128,0.7)';
    ctx.font='10px monospace';
    ctx.fillText('sem dados ainda', 8, h/2-6);
    return;
  }
  const maxAbs = Math.max(400, ...data.map(v=>Math.abs(v)));
  const stepX = w/(data.length-1);
  ctx.beginPath();
  data.forEach((v,i)=>{
    const x = i*stepX;
    const y = h/2 - (v/maxAbs)*(h/2-6);
    if(i===0) ctx.moveTo(x,y); else ctx.lineTo(x,y);
  });
  ctx.strokeStyle = '#808080';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.lineTo(w, h/2);
  ctx.lineTo(0, h/2);
  ctx.closePath();
  ctx.fillStyle='rgba(128,128,128,0.15)';
  ctx.fill();

  const lastV = data[data.length-1];
  const ly = h/2 - (lastV/maxAbs)*(h/2-6);
  ctx.beginPath();
  ctx.arc(w-3, ly, 3, 0, Math.PI*2);
  ctx.fillStyle = lastV>=0 ? '#808080' : '#808080';
  ctx.fill();
}

/* ============== MELHOR JOGADA / CANDIDATAS ============== */
function fmtScore(whiteCp){
  if(Math.abs(whiteCp)>90000) return whiteCp>0 ? '+M' : '−M';
  const v = (whiteCp/100).toFixed(2);
  return whiteCp>0 ? '+'+v : v;
}

/* Dica do Stockfish em andamento ({g, ply}): enquanto ela vale para a posição atual, a avaliação não usa a instância. */
let hintFor = null;
function hintLive(){ return !!hintFor && hintFor.g===game && hintFor.ply===game.history.length; }

function showBestMove(){
  if(game.gameOver || viewIdx!==null) return;
  const btn = $('best-move');
  const box = $('best-move-status');
  btn.disabled = true;
  btn.textContent = 'calculando...';
  box.style.display='none';
  const token = gameToken;
  const sign = game.turn==='w' ? 1 : -1;
  const evalBefore = game.evaluate();
  const san = m => game.toAlgebraic(m, game.board[m.from.row][m.from.col]);
  const idle = ()=>{ btn.disabled=false; btn.textContent='mostrar melhor jogada'; };

  // Monta o balão: melhor lance + nota, motivo, lance humano, alternativas e quanto foi calculado.
  // `top`/`alts`: {move, score} com score do ponto de vista de quem joga.
  const render = (top, alts, humanHtml, depthHtml)=>{
    bestMoveHint = top.move;
    const piece = game.board[top.move.from.row][top.move.from.col];
    const capturedPiece = game.board[top.move.to.row][top.move.to.col] || (top.move.enPassantCapture ? {type:'p'} : null);
    const sim = fastClone(game);
    applyMoveToGame(sim, top.move);
    const replies = sim.allLegalMoves(sim.turn).length;
    const inChk = sim.isInCheck(sim.turn);
    const isMate = inChk && replies===0;
    const isCheck = inChk && replies>0;
    const reason = generateMoveComment(piece, capturedPiece, top.move, evalBefore, top.score*sign, isCheck, isMate, game.history.length+1);
    const altHtml = alts.length
      ? `<div class="hint-cands alt">Também boas: ` + alts.map(x=>`<b>${esc(localSan(san(x.move)))}</b> (${fmtScore(x.score*sign)})`).join(', ') + `</div>`
      : '';
    box.style.display='block';
    box.innerHTML = `Melhor jogada p/ <b>${game.turn==='w'?'brancas':'pretas'}</b>: <b>${esc(localSan(san(top.move)))}</b> (${fmtScore(top.score*sign)})<br><span style="opacity:.85">${reason}</span>${humanHtml}${altHtml}<br><span style="opacity:.55;font-size:10.5px;">${depthHtml}</span>`;
  };
  const humanLine = hm => hm.isBest
    ? `<div class="hint-cands human">Lance humano: <b>o mesmo</b> — também é o mais provável.</div>`
    : `<div class="hint-cands human">Lance humano: <b>${esc(localSan(san(hm.move)))}</b> (${fmtScore(hm.score*sign)}) — o mais provável (~${Math.round(hm.prob*100)}% a ${HUMAN_PROFILE[difficulty]?.elo||''} de Elo).</div>`;

  // Caminho antigo (navegador, ou Stockfish indisponível): busca do engine antigo.
  const legacy = ()=> setTimeout(()=>{
    if(token!==gameToken){ idle(); return; }
    const res = searchRoot(game, 7, 3000, 120);
    if(res.list && res.list.length){
      const top = res.list[0];
      const prof = HUMAN_PROFILE[difficulty] || HUMAN_PROFILE[2];
      const hres = searchRoot(game, prof.depth, prof.timeMs, prof.margin);   // mesma busca do bot humano
      const hm = likelyHumanMove(game, difficulty, hres.list && hres.list.length ? hres.list : res.list);
      hm.isBest = hm.move===(hres.list&&hres.list[0]?hres.list[0].move:res.list[0].move) && (hm.move.from.row===top.move.from.row && hm.move.from.col===top.move.from.col && hm.move.to.row===top.move.to.row && hm.move.to.col===top.move.to.col);
      if(!hm.isBest) top.move.humanAlt = hm.move;
      const alts = res.list.slice(1,3).filter(x=>x.score >= top.score-100);
      render(top, alts, humanLine(hm), `Calculado ${res.depth} lances à frente (com capturas seguintes também analisadas).`);
    }
    idle();
    renderBoard();
  }, 30);

  if(!hasStockfishAnalysis()) return legacy();

  // Stockfish: força total, 4 linhas (MultiPV) — a 1ª é o melhor lance, a 2ª e 3ª as "também boas",
  // e as 4 alimentam o "lance humano" (mesmos pesos do bot humano, mas sobre as notas do Stockfish).
  // Resultado rápido primeiro (~0,3 s) e depois refinado (~1,2 s): a dica aparece logo e melhora em seguida.
  const g = game, ply = g.history.length;
  const mine = {g, ply};
  hintFor = mine;
  const stale = ()=> token!==gameToken || g!==game || ply!==g.history.length;   // a posição mudou enquanto calculava
  (async ()=>{
    let shown = false;
    try {
      for(const [ms, isLast] of [[300,false],[1200,true]]){
        const r = await stockfishAnalyze(g, ms, 4, 'hint');
        if(stale()){ idle(); return; }
        if(!r.lines.length) throw new Error('sem linhas');
        const list = r.lines.map(l=>({move:l.move, score:l.cp*sign}));
        const top = list[0];
        const hm = likelyHumanMove(game, difficulty, list);
        if(!hm.isBest) top.move.humanAlt = hm.move;
        const alts = list.slice(1,3).filter(x=>x.score >= top.score-100);
        render(top, alts, humanLine(hm), `Calculado ${r.depth} lances à frente pelo Stockfish${isLast ? '.' : ' (refinando…)'}`);
        applyEvalScore(r.lines[0].cp, 'prof ' + r.depth);   // a dica também refina a barra de avaliação
        renderBoard();
        shown = true;
        if(isLast || Math.abs(r.lines[0].cp) > 90000) break;   // mate achado: não precisa refinar
        btn.textContent = 'refinando...';
      }
      idle();
    } catch(err){
      if(stale() || shown){ idle(); return; }   // posição mudou, ou já há um resultado na tela: mantém
      console.warn('Stockfish indisponível para a dica; usando o engine antigo.', err);
      legacy();
    } finally {
      if(hintFor===mine) hintFor = null;
    }
  })();
}

/* ============== PAINEL DE ABERTURA ============== */
function renderOpening(){
  const info = currentOpening(game);
  const ecoEl = $('op-eco'), nameEl = $('op-name'), statEl = $('op-status'), descEl = $('op-desc'), chipsEl = $('op-chips');
  if(!info){
    ecoEl.textContent = '—'; ecoEl.classList.add('dim');
    nameEl.textContent = 'Posição personalizada';
    statEl.textContent = ''; descEl.textContent = ''; chipsEl.innerHTML = '';
    return;
  }
  const op = info.opening;
  if(op){
    ecoEl.textContent = op.eco; ecoEl.classList.remove('dim');
    nameEl.textContent = op.name;
    descEl.textContent = op.desc || '';
  } else {
    ecoEl.textContent = '—'; ecoEl.classList.add('dim');
    nameEl.textContent = game.history.length===0 ? 'Posição inicial' : 'Sem abertura reconhecida (ainda)';
    descEl.textContent = game.history.length===0 ? 'Escolha o primeiro lance — as sugestões do livro aparecem abaixo.' : '';
  }
  if(game.history.length===0){
    statEl.innerHTML = '';
  } else if(info.inBook){
    statEl.innerHTML = `<span class="in">● Dentro do livro de aberturas</span>`;
  } else {
    const n = Math.ceil(info.leftAtPly/2);
    statEl.innerHTML = `<span class="out">● Saiu do livro no lance ${n}</span>`;
  }

  const conts = (!game.gameOver && viewIdx===null) ? bookContinuations(game) : [];
  if(!conts.length){
    chipsEl.innerHTML = `<span class="none-note">${game.history.length===0 ? '' : 'Nenhuma continuação conhecida nesta posição.'}</span>`;
    return;
  }
  const canPlay = humanCanMove();
  chipsEl.innerHTML = '';
  // mini gráfico: peso de cada lance entre as continuações do livro (nº de linhas que passam por ele)
  const total = conts.reduce((a,c)=>a+c.count,0) || 1;
  const topCount = conts[0].count;
  conts.slice(0,8).forEach((c,i)=>{
    const pct = Math.round(100*c.count/total);
    const wrap = document.createElement('div');
    wrap.className = 'chip-wrap' + (conts.length>1 && c.count===topCount ? ' top' : '');
    const b = document.createElement('button');
    b.className = 'chip' + (canPlay ? '' : ' disabled');
    b.innerHTML = `<b>${esc(localSan(c.san))}</b>` + (c.name ? `<span>${esc(c.name)}</span>` : '');
    b.title = (canPlay ? 'Jogar este lance' : 'Disponível na sua vez')
      + ` — ${c.count} de ${total} linhas do livro (${pct}%)`;
    b.addEventListener('click', ()=>{
      if(!humanCanMove()) return;
      selected = null; legalTargets = [];
      doHumanMove({...c.move});
    });
    const bar = document.createElement('div');
    bar.className = 'mini-bar';
    bar.innerHTML = `<i style="width:${Math.max(pct,3)}%"></i>`;
    const lab = document.createElement('div');
    lab.className = 'mini-pct';
    lab.textContent = pct + '%';
    wrap.append(b, bar, lab);
    chipsEl.appendChild(wrap);
  });
}

/* ============== HISTÓRICO / REVISÃO ============== */
function currentPlyIndex(){ return viewIdx===null ? game.history.length : viewIdx; }

function renderHistory(){
  if(game.history.length===0){ historyEl.innerHTML='—'; return; }
  const cur = currentPlyIndex()-1;   // índice do lance destacado
  let html='';
  // abertura reconhecida após o lance idx (posição = bookKeys[idx+1]; mesma consulta do painel "abertura")
  const openAfter = (idx)=> (!game.customStart && idx<game.history.length) ? OPEN_BY_POS.get(game.bookKeys[idx+1]) : null;
  for(let i=0;i<game.history.length;i+=2){
    const mk = (idx)=> idx<game.history.length
      ? `<span class="mv${idx===cur?' cur':''}" data-ply="${idx}">${esc(localSan(game.history[idx]))}</span>`
      : `<span class="mv empty"></span>`;
    html += `<div class="mv-row"><span class="mv-num">${i/2+1}.</span>${mk(i)}${mk(i+1)}</div>`;
    const op = openAfter(i+1) || openAfter(i);
    if(op) html += `<div class="mv-op" title="${esc(op.eco+' · '+op.name)}"><b>${esc(op.eco)}</b> ${esc(op.name)}</div>`;
  }
  historyEl.innerHTML = html;
  const curEl = historyEl.querySelector('.mv.cur');
  if(curEl){ const t=curEl.offsetTop-historyEl.offsetTop, h=historyEl; if(t<h.scrollTop) h.scrollTop=t; else if(t+curEl.offsetHeight>h.scrollTop+h.clientHeight) h.scrollTop=t+curEl.offsetHeight-h.clientHeight; }
  else if(viewIdx===null) historyEl.scrollTop = historyEl.scrollHeight;
}
historyEl.addEventListener('click', e=>{
  const el = e.target.closest('.mv[data-ply]');
  if(!el) return;
  gotoPly(parseInt(el.dataset.ply,10)+1);
});

function gotoPly(idx){
  const max = timeline.length-1;
  idx = Math.max(0, Math.min(max, idx));
  const changed = idx!==currentPlyIndex();
  viewIdx = (idx===max) ? null : idx;
  if(changed) playSanSound(game.history[idx-1]);
  selected = null; legalTargets = [];
  updateUI();
}

function updateNav(){
  const total = timeline.length-1;
  const cur = currentPlyIndex();
  const info = $('nav-info');
  if(viewIdx===null){
    info.innerHTML = total===0 ? 'início da partida' : `lance <b>${total}</b>`;
  } else {
    info.innerHTML = `revendo lance <b>${cur}</b> de ${total}`;
  }
  $('nav-first').disabled = cur===0;
  $('nav-prev').disabled = cur===0;
  $('nav-next').disabled = viewIdx===null;
  $('nav-last').disabled = viewIdx===null;
}

