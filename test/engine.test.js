/* Testes do engine (sem dependências): node test/engine.test.js
   Extrai o trecho entre /*@@ENGINE-START@@*\/ e /*@@ENGINE-END@@*\/ de app/index.html
   e roda num contexto isolado do Node. */
const fs = require('fs'), vm = require('vm'), path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'app', 'index.html'), 'utf8');
const code = html.slice(html.indexOf('/*@@ENGINE-START@@*/'), html.indexOf('/*@@ENGINE-END@@*/'));
const ctx = vm.createContext({console, Math, Date});
const E = vm.runInContext(code + ';({ChessGame,applyMoveToGame,fastClone,BOOK_ERRORS,OPENING_LIST,OPENING_CATS,sanToMove,chooseBotMove,currentOpening,bookContinuations})', ctx);
const {ChessGame, applyMoveToGame, fastClone, sanToMove} = E;

let failed = 0;
function check(name, ok, extra=''){ console.log((ok?'  ok  ':' FAIL ')+name+(extra?'  '+extra:'')); if(!ok) failed++; }

function loadFEN(fen){
  const g = new ChessGame(); const [pl,turn,cast,ep] = fen.split(' ');
  g.board = pl.split('/').map(r=>{ const row=[]; for(const ch of r){ if(/\d/.test(ch)) for(let i=0;i<+ch;i++) row.push(null); else row.push({type:ch.toLowerCase(), color: ch===ch.toLowerCase()?'b':'w'}); } return row; });
  g.turn = turn; g.castling = {wk:cast.includes('K'),wq:cast.includes('Q'),bk:cast.includes('k'),bq:cast.includes('q')};
  g.enPassant = ep==='-' ? null : {row:8-(+ep[1]), col:'abcdefgh'.indexOf(ep[0])};
  g.posKeys = [g.positionKey()]; g.bookKeys = [g.bookKey()];
  return g;
}
function perft(g,d){
  if(d===0) return 1; let n=0;
  for(const m of g.allLegalMoves(g.turn)){
    for(const pr of (m.promotion ? ['q','r','b','n'] : [undefined])){
      const g2 = fastClone(g); const mm = {...m}; if(pr) mm.promoteTo = pr; applyMoveToGame(g2, mm); n += perft(g2, d-1);
    }
  }
  return n;
}
function play(g, line){ for(const s of line.split(' ')){ const m = sanToMove(g,s); if(!m) throw new Error('lance ilegal: '+s); g.makeMove(m); } }

console.log('Gerador de lances (perft)');
for(const [n,f,exp] of [
  ['posição inicial','rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -',[20,400,8902]],
  ['kiwipete','r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq -',[48,2039,97862]],
  ['finais (pos 3)','8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - -',[14,191,2812,43238]],
  ['promoções (pos 4)','r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq -',[6,264,9467]],
  ['pos 5','rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ -',[44,1486,62379]]
]){ const g = loadFEN(f); const got = exp.map((_,i)=>perft(g,i+1)); check(n, JSON.stringify(got)===JSON.stringify(exp), got.join(',')); }

console.log('Livro de aberturas');
check('todas as linhas são legais e sem posições repetidas', E.BOOK_ERRORS.length===0, E.BOOK_ERRORS.join('; '));
check('300+ linhas no livro', E.OPENING_LIST.length>=300, String(E.OPENING_LIST.length));
const L = E.OPENING_LIST;
check('todas têm descrição e plano', L.every(o=>o.desc && o.plan), String(L.filter(o=>!o.desc||!o.plan).length));
check('categorias válidas (open/semi/sic/indian/closed/flank)', L.every(o=>E.OPENING_CATS[o.cat]) && Object.keys(E.OPENING_CATS).every(c=>L.some(o=>o.cat===c)));
check('árvore parent/kids consistente', L.every(o=>(o.parent===null || (L[o.parent].kids.includes(o.id) && L[o.parent].san.length<o.san.length)) && o.kids.every(k=>L[k].parent===o.id)));
check('pai é prefixo da linha (ou transposição) e tem raízes', L.some(o=>o.parent===null) && L.filter(o=>o.parent!==null).every(o=>L[o.parent].keys.length < o.keys.length));
let g = new ChessGame(); play(g,'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6');
check('detecta Najdorf', E.currentOpening(g).opening.name.includes('Najdorf'));
g = new ChessGame(); play(g,'c4 Nf6 d4 e6 Nc3 Bb4');
check('reconhece transposição (Nimzo-Índia)', E.currentOpening(g).opening.name.includes('Nimzo'));
g = new ChessGame(); play(g,'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 h3');
check('sai do livro depois da teoria', E.currentOpening(g).inBook===false);
// aberturas adicionadas na v1.10: [ECO, nome, lances jogados (podem transpor)]
for(const [eco,nome,lances] of [
  ['C40','Gambito Elefante','e4 e5 Nf3 d5'],
  ['C47','Gambito Halloween','e4 e5 Nf3 Nc6 Nc3 Nf6 Nxe5'],
  ['A53','Defesa Índia Antiga','d4 Nf6 c4 d6'],
  ['E10','Gambito Blumenfeld','d4 Nf6 c4 e6 Nf3 c5 d5 b5'],
  ['A18','Inglesa, Mikenas-Carls','c4 Nf6 Nc3 e6 e4']
]){ g = new ChessGame(); play(g,lances); const o = E.currentOpening(g).opening;
  check(`v1.10: ${nome} (${eco})`, !!o && o.eco===eco && o.name===nome, o ? o.eco+' '+o.name : 'não reconhecida'); }
// transposições: a detecção é por posição, então outra ordem de lances chega à mesma abertura
g = new ChessGame(); play(g,'Nf3 Nc6 e4 e5 Nc3 Nf6 Nxe5');
check('v1.10: transposição para o Gambito Halloween', E.currentOpening(g).opening.name==='Gambito Halloween');
g = new ChessGame(); play(g,'c4 Nf6 d4 e6 Nf3 c5 d5 b5');
check('v1.10: transposição para o Gambito Blumenfeld', E.currentOpening(g).opening.name==='Gambito Blumenfeld');

// v1.11: 135 variantes das 10 famílias mais jogadas — cada linha é reconhecida com o ECO e o nome certos
{ const ini = E.OPENING_LIST.findIndex(o=>o.name==='Siciliana, …e6, linha aberta');
  const novas = E.OPENING_LIST.slice(ini); let ruins = [];
  for(const o of novas){ const gg = new ChessGame(); play(gg,o.san.join(' ')); const r = E.currentOpening(gg).opening;
    if(!r || r.eco!==o.eco || r.name!==o.name || o.parent===null) ruins.push(o.name); }
  check('v1.11: '+novas.length+' linhas reconhecidas (ECO+nome) e com linha-mãe', novas.length>=135 && ruins.length===0, ruins.slice(0,3).join('; ')); }
// continuações do livro nas posições-chave
for(const [lance, esperado] of [
  ['e4 c5 Nf3 e6 d4 cxd4 Nxd4 a6', ['c4','Bd3','Nc3']],
  ['d4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O Be2 e5', ['O-O','d5']],
  ['d4 d5 c4 dxc4', ['Nf3','e4']],
  ['e4 c6 d4 d5 e5 Bf5', ['Nf3','Nc3']]
]){ g = new ChessGame(); play(g,lance); const c = E.bookContinuations(g).map(x=>x.san);
  check('v1.11: continuações após '+lance.split(' ').slice(-3).join(' '), esperado.every(x=>c.includes(x)), c.join(',')); }
// ECOs corrigidos na v1.11 (conferidos em fontes públicas): Taimanov 5…Dc7 = B47; Steinitz Moderna 4…d6 = C71
g = new ChessGame(); play(g,'e4 c5 Nf3 e6 d4 cxd4 Nxd4 Nc6 Nc3 Qc7');
check('ECO corrigido: Taimanov, Cc3 Dc7 = B47', E.currentOpening(g).opening.eco==='B47', E.currentOpening(g).opening.eco);
g = new ChessGame(); play(g,'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 d6');
check('ECO corrigido: Steinitz Diferida (4…d6) = C71', E.currentOpening(g).opening.eco==='C71', E.currentOpening(g).opening.eco);
// transposições nas novas famílias
g = new ChessGame(); play(g,'Nf3 c5 e4 e6 d4 cxd4 Nxd4 a6 Nc3');
check('v1.11: transposição para Kan, Cc3', E.currentOpening(g).opening.name==='Siciliana, Kan, Cc3');
g = new ChessGame(); play(g,'Nf3 d5 d4 Nf6 Bf4 e6 e3');
check('v1.11: transposição para Londres, …e6, e3', E.currentOpening(g).opening.name==='Londres, …e6, e3');

// v1.12: 117 variantes das próximas 10 famílias (Escocesa, Petrov, Nimzo-Índia, Catalã, Pirc/Moderna, Grünfeld,
// Índia da Dama/Bogo, Holandesa, Alekhine, Benoni/Benko) — reconhecidas com ECO e nome, e com linha-mãe
{ const ini = E.OPENING_LIST.findIndex(o=>o.name==='Escocesa, …exd4');
  const novas = E.OPENING_LIST.slice(ini); let ruins = [];
  for(const o of novas){ const gg = new ChessGame(); play(gg,o.san.join(' ')); const r = E.currentOpening(gg).opening;
    if(!r || r.eco!==o.eco || r.name!==o.name || o.parent===null) ruins.push(o.name); }
  check('v1.12: '+novas.length+' linhas reconhecidas (ECO+nome) e com linha-mãe', novas.length>=117 && ruins.length===0, ruins.slice(0,3).join('; ')); }
for(const [lance, esperado] of [
  ['e4 e5 Nf3 Nc6 d4 exd4', ['c3','Bc4','Nxd4']],
  ['d4 Nf6 c4 e6 Nc3 Bb4 Qc2', ['O-O','Nc6','d5','c5']],
  ['e4 d6 d4 Nf6 Nc3 g6 f4 Bg7', ['Nf3']],
  ['d4 f5 g3 Nf6 Bg2 g6 Nf3 Bg7', ['O-O']]
]){ g = new ChessGame(); play(g,lance); const c = E.bookContinuations(g).map(x=>x.san);
  check('v1.12: continuações após '+lance.split(' ').slice(-3).join(' '), esperado.every(x=>c.includes(x)), c.join(',')); }
g = new ChessGame(); play(g,'c4 Nf6 d4 e6 g3 d5 Bg2');
check('v1.12: transposição para Catalã, Bg2', E.currentOpening(g).opening.name==='Catalã, Bg2');
// continuações vêm ordenadas e com contagem: base do mini gráfico do painel "abertura"
g = new ChessGame(); play(g,'e4 e5 Nf3 Nc6');
{ const c = E.bookContinuations(g); check('v1.12: continuações com contagem em ordem decrescente', c.length>=3 && c.every((x,i)=>x.count>0 && (i===0 || c[i-1].count>=x.count)), c.map(x=>x.san+':'+x.count).join(',')); }

// v1.13: próximas 10 famílias (Gambito do Rei, Vienense, Trompowsky, Colle, Réti, Philidor, Bird, Larsen,
// Gambito Letão, Meran) — reconhecidas com ECO e nome, e com linha-mãe
{ const ini = E.OPENING_LIST.findIndex(o=>o.name==='GR Recusado, …Cf6');
  const novas = E.OPENING_LIST.slice(ini); let ruins = [];
  for(const o of novas){ const gg = new ChessGame(); play(gg,o.san.join(' ')); const r = E.currentOpening(gg).opening;
    if(!r || r.eco!==o.eco || r.name!==o.name || o.parent===null) ruins.push(o.name); }
  check('v1.13: '+novas.length+' linhas reconhecidas (ECO+nome) e com linha-mãe', ini>=0 && novas.length>=125 && ruins.length===0, ruins.slice(0,3).join('; ')); }
for(const [lance, esperado] of [
  ['e4 e5 f4 d5 exd5 e4', ['d3','Nc3']],
  ['e4 e5 f4 exf4 Nf3 g5 h4 g4', ['Ne5','Ng5']],
  ['e4 e5 Nc3 Nf6 f4', ['d5','exf4']],
  ['d4 Nf6 Bg5 Ne4', ['Bf4','Bh4']],
  ['d4 d5 Nf3 Nf6 e3 e6 Bd3 c5', ['b3','c3']],
  ['Nf3 d5 c4', ['e6','c6','dxc4','d4']],
  ['e4 e5 Nf3 d6 d4', ['Nf6','Nd7','f5','exd4']],
  ['f4 d5 Nf3 Nf6', ['e3','g3']],
  ['b3 e5 Bb2 Nc6', ['e3']],
  ['e4 e5 Nf3 f5', ['Nxe5','Bc4','exf5']],
  ['d4 d5 c4 e6 Nc3 Nf6 Nf3 c6 e3 Nbd7 Bd3 dxc4 Bxc4 b5', ['Bd3','Be2']]
]){ g = new ChessGame(); play(g,lance); const c = E.bookContinuations(g).map(x=>x.san);
  check('v1.13: continuações após '+lance.split(' ').slice(-3).join(' '), esperado.every(x=>c.includes(x)), c.join(',')); }
g = new ChessGame(); play(g,'g3 d5 Nf3 Nf6 Bg2 e6 O-O Be7 d3 c5 Nbd2 Nc6 e4 O-O');
check('v1.13: transposição para Réti, KIA, …e6', E.currentOpening(g).opening.name==='Réti, KIA, …e6');
g = new ChessGame(); play(g,'e4 e5 f4 exf4 Nf3 d6');
check('v1.13: Defesa Fischer (C34)', E.currentOpening(g).opening.name==='Defesa Fischer' && E.currentOpening(g).opening.eco==='C34');

console.log('Regras');
g = new ChessGame(); play(g,'f3 e5 g4 Qh4');
check('mate do louco', g.gameOver && g.result==='checkmate' && g.history[3]==='Qh4#');
g = new ChessGame(); play(g,'Nf3 Nf6 Ng1 Ng8 Nf3 Nf6 Ng1 Ng8');
check('repetição tripla', g.gameOver && g.result==='threefold');
g = loadFEN('7k/8/8/8/8/8/8/K7 w - -');
check('material insuficiente (R x R)', g.insufficientMaterial());
g = loadFEN('7k/8/8/8/8/8/8/K6R w - -');
check('torre não é material insuficiente', !g.insufficientMaterial());
g = loadFEN('7k/5Q2/6K1/8/8/8/8/8 b - -');
check('afogamento é empate', g.allLegalMoves('b').length===0 && !g.isInCheck('b'));
g = loadFEN('r3k2r/8/8/8/8/8/8/R3K2R w KQkq -');
check('SAN: roque curto e longo', ['O-O','O-O-O'].every(s=>sanToMove(g,s)));
g = loadFEN('4k3/8/8/8/8/8/4K3/R6R w - -');
check('SAN desambigua torres (Rad1 / Rhd1)', sanToMove(g,'Rad1')!==null && sanToMove(g,'Rhd1')!==null && sanToMove(g,'Rd1')===null);

console.log('Bot');
g = new ChessGame(); play(g,'f3 e5 g4');
for(const style of ['human','machine']){
  // O estilo humano deixa de ver um mate com probabilidade 1 − mateSight (3% no nível 3) de propósito.
  // Para o teste ser determinístico, Math.random fica fixo em 0 (sempre "enxerga" o mate) só durante a busca.
  const realRandom = Math.random; Math.random = () => 0;
  let hit = 0;
  try { for(let i=0;i<5;i++){ const r = E.chooseBotMove(g,3,{style,book:false}); if(g.toAlgebraic(r.move,g.board[r.move.from.row][r.move.from.col])==='Qh4') hit++; } }
  finally { Math.random = realRandom; }
  check(`acha mate em 1 (${style}, difícil)`, hit===5, hit+'/5');
}
g = new ChessGame(); const r = E.chooseBotMove(g,2,{style:'human',book:true});
check('usa o livro na posição inicial', r.kind==='book');

console.log(failed ? `\n${failed} teste(s) falharam` : '\nTodos os testes passaram');
process.exit(failed ? 1 : 0);
