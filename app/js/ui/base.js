const $ = id => document.getElementById(id);
const boardEl = $('board');
const statusEl = $('status');
const historyEl = $('history');
const capWhiteEl = $('cap-white');
const capBlackEl = $('cap-black');

const LEVEL_NAMES = {1:'Fácil', 2:'Médio', 3:'Difícil', 4:'Mestre'};
const LEVEL_HINTS_HUMAN = {
  1:'Joga rápido, esquece teoria cedo e às vezes deixa peças em perigo. Perdoa seus erros.',
  2:'Vê táticas simples, mas escorrega em posições complicadas.',
  3:'Raramente erra; tem imprecisões ocasionais como um bom jogador de clube.',
  4:'Muito sólido: segue a teoria por mais tempo e quase não deixa nada de graça.'
};
const LEVEL_HINTS_MACHINE = {
  1:'Metade dos lances é aleatória — para treinar o básico.',
  2:'Busca de até 4 lances (700 ms). Sempre o melhor lance que encontra.',
  3:'Busca de até 6 lances (1,6 s). Sempre o melhor lance que encontra.',
  4:'Busca de até 8 lances (3,2 s). O mais forte do app.'
};

/* ============== NOTAÇÃO / PEÇAS ============== */
const PT_LETTERS = {N:'C', B:'B', R:'T', Q:'D', K:'R'};
function localSan(san){
  if(settings.notation!=='pt') return san;
  return san.replace(/^[NBRQK]/, m=>PT_LETTERS[m]).replace(/=([NBRQ])/, (_,p)=>'='+PT_LETTERS[p]);
}
function pieceName(type){
  return {p:'peão',n:'cavalo',b:'bispo',r:'torre',q:'dama',k:'rei'}[type] || type;
}
function squareName(row,col){
  return 'abcdefgh'[col] + (8-row);
}
function glyph(color, type){
  return `<svg class="pc ${color}" viewBox="0 0 45 45" aria-hidden="true"><use href="#pc-${type}"/></svg>`;
}
function esc(s){ return String(s).replace(/[&<>"]/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]); }

function cloneBoard(b){ return b.map(r=>r.map(p=>p?{...p}:null)); }
function currentCheckSquare(){
  if(game.gameOver && game.result!=='checkmate') return null;
  return game.isInCheck(game.turn) ? game.findKing(game.turn) : null;
}
function resetTimeline(){
  timeline = [{board:cloneBoard(game.board), last:null, check:currentCheckSquare(), fen:game.toFEN()}];
  viewIdx = null;
}
function pushTimeline(){
  timeline.push({board:cloneBoard(game.board), last:lastMove?{from:{...lastMove.from},to:{...lastMove.to}}:null, check:currentCheckSquare(), fen:game.toFEN()});
}
function viewState(){
  if(viewIdx!==null && timeline[viewIdx]) return timeline[viewIdx];
  return {board:game.board, last:lastMove, check:currentCheckSquare()};
}

