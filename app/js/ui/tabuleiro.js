/* ============== TABULEIRO ============== */
function renderBoard(){
  boardEl.innerHTML = '';
  const flip = (playerColor==='b') !== flipped;
  const vs = viewState();
  const live = viewIdx===null;
  $('board-card').classList.toggle('reviewing', !live);
  for(let displayRow=0; displayRow<8; displayRow++){
    for(let displayCol=0; displayCol<8; displayCol++){
      const r = flip ? 7-displayRow : displayRow;
      const c = flip ? 7-displayCol : displayCol;
      const sq = document.createElement('div');
      sq.className = 'sq ' + (((r+c)%2===0) ? 'light':'dark');
      sq.dataset.row = r;
      sq.dataset.col = c;

      if(vs.last && ((vs.last.from.row===r&&vs.last.from.col===c)||(vs.last.to.row===r&&vs.last.to.col===c))){
        sq.classList.add('lastmove');
      }
      if(live){
        if(selected && selected.row===r && selected.col===c) sq.classList.add('selected');
        const t = legalTargets.find(t=>t.to.row===r && t.to.col===c);
        if(t){
          sq.classList.add('legal');
          if(t.capture) sq.classList.add('capture');
        }
        if(bestMoveHint){
          if(bestMoveHint.from.row===r && bestMoveHint.from.col===c) sq.classList.add('best-from');
          if(bestMoveHint.to.row===r && bestMoveHint.to.col===c) sq.classList.add('best-to');
          const ha = bestMoveHint.humanAlt;
          if(ha && ha.to.row===r && ha.to.col===c) sq.classList.add('human-to');
          if(ha && ha.from.row===r && ha.from.col===c) sq.classList.add('human-from');
        }
      } else {
        sq.classList.add('nohover');
      }
      if(vs.check && vs.check.row===r && vs.check.col===c) sq.classList.add('check');

      const piece = vs.board[r][c];
      if(piece){
        const span = document.createElement('span');
        span.className = 'piece' + (drag && drag.r===r && drag.c===c && drag.moved ? ' drag-src' : '');
        span.innerHTML = glyph(piece.color, piece.type);
        sq.appendChild(span);
      }
      if(displayCol===0){
        const l = document.createElement('span'); l.className='lbl rank'; l.textContent = 8-r; sq.appendChild(l);
      }
      if(displayRow===7){
        const l = document.createElement('span'); l.className='lbl file'; l.textContent = 'abcdefgh'[c]; sq.appendChild(l);
      }
      boardEl.appendChild(sq);
    }
  }
  animateLastMove(live);
  updateEndOverlay();
  renderClocks();
}

/* ---- animação do lance (FLIP) ---- */
let animLen = 0, skipAnim = false;
function animateLastMove(live){
  const n = game.history.length;
  const doIt = live && !skipAnim && n === animLen+1 && lastMove && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if(live){ animLen = n; }
  skipAnim = false;
  if(!doIt) return;
  const q = (r,c)=>boardEl.querySelector(`.sq[data-row="${r}"][data-col="${c}"]`);
  const a = q(lastMove.from.row,lastMove.from.col), b = q(lastMove.to.row,lastMove.to.col);
  const pc = b && b.querySelector('.piece');
  if(!a || !pc) return;
  const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
  pc.style.zIndex = 3;
  pc.animate([{transform:`translate(${ra.left-rb.left}px,${ra.top-rb.top}px)`},{transform:'none'}],{duration:130,easing:'ease-out'})
    .onfinish = ()=>{ pc.style.zIndex=''; };
}

/* ---- arrastar e soltar (Pointer Events) ---- */
let drag = null;
function sqFromPoint(x,y){
  const e = document.elementFromPoint(x,y), sq = e && e.closest && e.closest('#board .sq');
  return sq ? {r:+sq.dataset.row, c:+sq.dataset.col, el:sq} : null;
}
boardEl.addEventListener('pointerdown', ev=>{
  if(ev.button!==0 || drag) return;
  const t = sqFromPoint(ev.clientX, ev.clientY); if(!t) return;
  const piece = game.board[t.r][t.c];
  const own = piece && piece.color===game.turn && humanCanMove() && !pendingPromotion;
  if(!own){ onSquareClick(t.r,t.c); return; }
  const wasSel = selected && selected.row===t.r && selected.col===t.c;
  if(!wasSel) onSquareClick(t.r,t.c);   // seleciona e mostra destinos
  drag = {r:t.r, c:t.c, x:ev.clientX, y:ev.clientY, moved:false, ghost:null, wasSel, piece};
});
window.addEventListener('pointermove', ev=>{
  if(!drag) return;
  if(!drag.moved){
    if(Math.hypot(ev.clientX-drag.x, ev.clientY-drag.y) < 5) return;
    drag.moved = true;
    const size = boardEl.getBoundingClientRect().width/8;
    const g = document.createElement('div');
    g.className = 'drag-ghost'; g.style.width = g.style.height = size+'px';
    g.innerHTML = glyph(drag.piece.color, drag.piece.type);
    document.body.appendChild(g); drag.ghost = g;
    const src = boardEl.querySelector(`.sq[data-row="${drag.r}"][data-col="${drag.c}"] .piece`);
    if(src) src.classList.add('drag-src');
  }
  drag.ghost.style.left = ev.clientX+'px'; drag.ghost.style.top = ev.clientY+'px';
  const t = sqFromPoint(ev.clientX, ev.clientY);
  boardEl.querySelectorAll('.drop-hover').forEach(e=>e.classList.remove('drop-hover'));
  if(t && legalTargets.some(m=>m.to.row===t.r && m.to.col===t.c)) t.el.classList.add('drop-hover');
});
function endDrag(ev, cancel){
  if(!drag) return;
  const d = drag; drag = null;
  if(d.ghost) d.ghost.remove();
  boardEl.querySelectorAll('.drop-hover').forEach(e=>e.classList.remove('drop-hover'));
  if(!d.moved){
    if(d.wasSel && !cancel){ selected=null; legalTargets=[]; renderBoard(); }  // clique na peça já selecionada: desmarca
    return;
  }
  const t = cancel ? null : sqFromPoint(ev.clientX, ev.clientY);
  if(t && !(t.r===d.r && t.c===d.c) && legalTargets.some(m=>m.to.row===t.r && m.to.col===t.c)){
    skipAnim = true;           // a peça já foi levada à casa pelo usuário
    onSquareClick(t.r,t.c);
  } else renderBoard();        // solta fora: peça volta, continua selecionada
}
window.addEventListener('pointerup', ev=>endDrag(ev,false));
window.addEventListener('pointercancel', ev=>endDrag(ev,true));

function humanCanMove(){
  if(game.gameOver || botThinking || viewIdx!==null) return false;
  if(mode==='self') return true;
  return game.turn === playerColor;
}

function onSquareClick(r,c){
  if(pendingPromotion) return;
  if(viewIdx!==null){ return; }
  if(!humanCanMove()) return;

  const piece = game.board[r][c];

  if(selected){
    const move = legalTargets.find(m=>m.to.row===r && m.to.col===c);
    if(move){
      selected = null; legalTargets=[];
      doHumanMove(move);
      renderBoard();
      return;
    }
    if(piece && piece.color===game.turn){
      selected = {row:r,col:c};
      legalTargets = game.legalMoves(r,c);
      renderBoard();
      return;
    }
    if(game.isInCheck(game.turn) && !(selected.row===r && selected.col===c)) playSound('illegal');
    selected=null; legalTargets=[];
    renderBoard();
    return;
  }

  if(piece && piece.color===game.turn){
    selected = {row:r,col:c};
    legalTargets = game.legalMoves(r,c);
    renderBoard();
  }
}

function doHumanMove(move){
  if(move.promotion && !move.promoteTo){
    pendingPromotion = move;
    showPromotionModal(game.board[move.from.row][move.from.col].color);
    return;
  }
  finalizeMove(move);
}

/* ============== COMENTÁRIOS DE JOGADA ============== */
function generateMoveComment(piece, capturedPiece, move, evalBeforeCP, evalAfterCP, isCheck, isMate, plyNumber){
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  const sign = piece.color==='w' ? 1 : -1;
  const dest = squareName(move.to.row, move.to.col);
  const name = cap(pieceName(piece.type));
  if(isMate) return `Mate. ${name} em ${dest}.`;
  const parts = [];
  if(move.castle) parts.push('Roque.');
  else if(move.promotion) parts.push(`Promove em ${dest}.`);
  else if(capturedPiece){
    const gain = PIECE_VALUE[capturedPiece.type] - PIECE_VALUE[piece.type];
    parts.push(`${name} toma ${pieceName(capturedPiece.type)} em ${dest}.` + (gain>=100 ? ' Ganha material.' : ''));
  }
  if(isCheck) parts.push('Xeque.');
  const swing = (evalAfterCP - evalBeforeCP) * sign;
  if(swing < -150) parts.push('Erro.');
  else if(swing < -70) parts.push('Imprecisão.');
  else if(!capturedPiece && !move.castle && !move.promotion){
    if(swing > 70) parts.push('Melhora a posição.');
    else if(plyNumber <= 10 && (piece.type==='n' || piece.type==='b') && (move.from.row===0||move.from.row===7)) parts.push('Desenvolve.');
    else if(['d4','d5','e4','e5'].includes(dest) && piece.type!=='k') parts.push('Centro.');
  }
  if(!parts.length) parts.push('Lance neutro.');
  return parts.join(' ');
}
function showMoveComment(text){
  const el = $('move-comment');
  el.style.display = 'block';
  el.innerHTML = `<b>nota:</b> ${text}`;
}

