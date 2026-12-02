/* Testes da análise de partidas (sem dependências): node test/analysis.test.js
   Carrega o trecho do engine (onde fica o núcleo da análise) num contexto isolado do Node. */
const fs = require('fs'), vm = require('vm'), path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'app', 'index.html'), 'utf8');
const code = html.slice(html.indexOf('/*@@ENGINE-START@@*/'), html.indexOf('/*@@ENGINE-END@@*/'));
const ctx = vm.createContext({console, Math, Date});
const E = vm.runInContext(code + `;({ChessGame,sanToMove,moveToUci,gameFromFEN,rootScores,analyzePosition,analyzePly,analyzePlies,
  analyzeGame,buildAnalysisReport,findMoveByUci,winPct,cpFromWinPct,moveAccuracy,classifyLoss,ANALYSIS_DEPTH,
  decideSpecial,bookInfo,materialBalance,threatLoss,ANALYSIS_VERSION,SPECIAL_LABELS})`, ctx);

let failed = 0;
function check(name, ok, extra=''){ console.log((ok?'  ok  ':' FAIL ')+name+(extra?'  '+extra:'')); if(!ok) failed++; }
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const D = 3;   // profundidade dos testes (o app usa ANALYSIS_DEPTH)

// partida salva (mesmo formato de GameHistory) a partir de lances em SAN
function savedGame(sans, startFen){
  const g = E.gameFromFEN(startFen || START), moves = [];
  for(const s of (sans ? sans.split(' ') : [])){
    const m = E.sanToMove(g, s); if(!m) throw new Error('lance ilegal: '+s);
    const uci = E.moveToUci(m); g.makeMove(m); moves.push({san:g.history[g.history.length-1], uci});
  }
  return {id:'t', white:'Brancas', black:'Pretas', startFen: startFen || START, moves};
}
// analisa um único lance (uci) na posição depois de `before`
function ply(before, uci, startFen){
  const rec = savedGame(before, startFen), g = E.gameFromFEN(startFen || START);
  for(const m of rec.moves) g.makeMove(E.findMoveByUci(g, m.uci));
  return E.analyzePly(g, uci, D, rec.moves.length+1);
}

console.log('Posição e fórmulas');
let g0 = E.gameFromFEN(START);
check('FEN inicial vai e volta', g0.toFEN()===START.replace(/ 0 1$/,' 0 1'), g0.toFEN());
const fen = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3';
const head = f => f.split(' ').slice(0,5).join(' ');   // toFEN() do app calcula o nº do lance pelo histórico, que um FEN carregado não tem
check('FEN no meio do jogo vai e volta (peças, vez, roque, en passant, relógio)', head(E.gameFromFEN(fen).toFEN())===head(fen), E.gameFromFEN(fen).toFEN());
const fenEp = 'rnbqkbnr/ppp1pppp/8/8/3pP3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 3';
check('en passant e vez das pretas lidos do FEN', head(E.gameFromFEN(fenEp).toFEN())===head(fenEp), E.gameFromFEN(fenEp).toFEN());
check('winPct(0)=50 e é simétrica', Math.abs(E.winPct(0)-50)<1e-9 && Math.abs(E.winPct(300)+E.winPct(-300)-100)<1e-9);
check('cpFromWinPct inverte winPct', Math.abs(E.cpFromWinPct(E.winPct(250))-250)<1e-6);
check('precisão: 100 sem perda, cai com a perda', E.moveAccuracy(0)>99.9 && E.moveAccuracy(5)>E.moveAccuracy(20) && E.moveAccuracy(80)<5);
check('classes pelos limites (2/5/10/20 pp)', ['melhor','excelente','bom','imprecisao','erro','capivarada'].join()===[0,1.5,4,9,15,25].map(E.classifyLoss).join());

console.log('Uso do motor (nada inventado)');
let g = E.gameFromFEN(START); for(const s of 'e4 e5 Nf3 Nc6'.split(' ')) g.makeMove(E.sanToMove(g, s));
const pos = g.toFEN();
const raw = E.rootScores(E.gameFromFEN(pos), D, 0, 30, null)[0];            // busca direta do bot, mesma profundidade
const p1 = E.analyzePly(E.gameFromFEN(pos), raw.uci, D, 5);
check('nota "antes" = melhor nota do rootScores', p1.evalBefore===raw.score, p1.evalBefore+' vs '+raw.score);
check('jogar o melhor lance: perda 0, antes = depois, classe "melhor"', p1.loss===0 && p1.evalBefore===p1.evalAfter && p1.cls==='melhor');
check('melhor continuação começa no melhor lance', p1.pv.length>=2 && p1.pv.length<=4 && p1.pv[0]===p1.san, p1.pv.join(' '));
const bad = E.analyzePly(E.gameFromFEN(pos), 'a2a3', D, 5);
const exact = (()=>{ const gg = E.gameFromFEN(pos), m = gg.allLegalMoves('w').find(x=>E.moveToUci(x)==='a2a3'); const l = E.rootScores(gg, D, 0, 1e9, null); return l.find(x=>x.uci==='a2a3').score; })();
check('nota do lance jogado = nota exata da busca de janela cheia', bad.evalAfter===exact, bad.evalAfter+' vs '+exact);
check('lance pior não passa o melhor (antes ≥ depois p/ as brancas)', bad.evalBefore>=bad.evalAfter);

console.log('Classificação, mate e oportunidades perdidas');
const scholar = 'e4 e5 Qh5 Nc6 Bc4 Nf6';
let p = ply('e4 e5 Qh5 Nc6 Bc4', 'g8f6');
check('Nf6?? (permite mate em 1) = capivarada, momento crítico', p.cls==='capivarada' && p.critical && p.critical.includes('erro') && p.mateAfter===1, `${p.cls} perda ${p.loss} mate ${p.mateAfter}`);
p = ply(scholar, 'h5f7');
check('Qxf7# = melhor, mate em 1 das brancas, nota máxima', p.cls==='melhor' && p.san==='Qxf7#' && p.mateAfter===1 && p.evalAfter===10000);
p = ply(scholar, 'h5d1');
check('deixar o mate escapar = oportunidade perdida "mate"', p.missed==='mate' && p.bestSan==='Qxf7#' && p.mateBefore===1 && p.cls==='capivarada', `${p.missed} ${p.bestSan}`);
p = ply('f3 e5 g4', 'd8h4');
check('Qh4# (único lance vencedor) = melhor + momento crítico "unico", mate das pretas', p.cls==='melhor' && p.critical && p.critical.includes('unico') && p.mateAfter===-1, JSON.stringify(p.critical));
p = ply('f3 e5 g4', 'a7a6');
check('perder o mate de Qh4# com a6: capivarada, "mate" perdido, crítico', p.cls==='capivarada' && p.missed==='mate' && p.critical.includes('erro'));
p = ply('', 'e2e4');
check('lance de abertura calmo não é crítico nem oportunidade', p.critical===null && p.missed===null);
check('depth registrado', p.depth===D);

console.log('Classificações especiais: decisão (fatos sintéticos, sem motor)');
const F0 = {legal:30, inCheck:false, only:false, bookHit:false, isBest:true, mate:false, recapture:false, obvious:false, wPlayed:60, sac:0, altBrilliant:false, altGreat:false, confirmed:true};
const dec = o => E.decideSpecial({...F0, ...o});
check('lance comum não ganha classificação especial', dec({})===null);
check('único lance legal = forçado', dec({legal:1})==='forcado');
check('xeque + única defesa (e foi a jogada) = forçado; se jogou outra coisa, não', dec({inCheck:true, only:true})==='forcado' && dec({inCheck:true, only:true, isBest:false})===null);
check('lance de livro = livro, mesmo que a busca não goste dele', dec({bookHit:true, isBest:false, wPlayed:30})==='livro');
check('prioridade: forçado > livro > brilhante > grande', dec({legal:1, bookHit:true})==='forcado' && dec({bookHit:true, sac:400, altBrilliant:true, only:true, altGreat:true})==='livro'
  && dec({sac:400, altBrilliant:true, only:true, altGreat:true})==='brilhante');
check('brilhante exige sacrifício real (≥ 200 cp)', dec({sac:150, altBrilliant:true})===null && dec({sac:220, altBrilliant:true})==='brilhante');
check('brilhante exige que os outros lances não vençam também', dec({sac:400, altBrilliant:false})===null);
check('brilhante não vale em posição pior que igual nem se a confirmação mais funda desmente', dec({sac:400, altBrilliant:true, wPlayed:40})===null && dec({sac:400, altBrilliant:true, confirmed:false})===null);
check('brilhante exige ser o melhor lance e não vale em xeque', dec({sac:400, altBrilliant:true, isBest:false})===null && dec({sac:400, altBrilliant:true, inCheck:true})===null);
check('dar mate nunca é brilhante nem grande', dec({mate:true, sac:400, altBrilliant:true, only:true, altGreat:true})===null);
check('grande: lance único e não óbvio; óbvio, recaptura ou posição perdida não contam', dec({only:true, altGreat:true})==='grande'
  && dec({only:true, altGreat:true, obvious:true})===null && dec({only:true, altGreat:true, recapture:true})===null
  && dec({only:true, altGreat:true, wPlayed:10})===null && dec({only:true, altGreat:false})===null && dec({only:true, altGreat:true, isBest:false})===null);

console.log('Livro de aberturas (consulta à base do app)');
p = ply('', 'e2e4');
check('1.e4 = livro, com a abertura reconhecida', p.special==='livro' && p.specialInfo && p.specialInfo.eco==='B00', JSON.stringify(p.specialInfo));
p = ply('e4 e5 Nf3 Nc6 Bb5 a6', 'b5a4');
check('3.Bb5 a6 4.Ba4 (Ruy Lopez) = livro com nome da abertura', p.special==='livro' && /Ruy Lopez/.test(p.specialInfo.abertura), JSON.stringify(p.specialInfo));
p = ply('e4 e5', 'd1h5');
check('2.Qh5 não é teoria: não vira livro (nem especial) só por ser jogável', p.special===null && E.bookInfo(E.gameFromFEN(START), 'e2e4')!==null);
// Bb5+ virou teoria na v1.11 (Polerio, C58); o exemplo "fora do livro" agora é d4 depois do fim da linha do livro.
// Ao ampliar o livro, se este teste quebrar, basta escolher outra posição que ainda esteja fora das linhas.
p = ply('e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Na5 Bb5+ c6 dxc6 bxc6 Be2 h6 Nf3 e4 Ne5 Bd6', 'd2d4');
check('melhor lance fora do livro (d4) = "melhor", mas sem rótulo de livro', p.cls==='melhor' && p.special!==('livro'), p.cls+' '+p.special);
p = ply('e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Na5', 'c4b5');
check('Bb5+ (Polerio) agora é teoria: rótulo de livro', p.special==='livro', p.cls+' '+p.special);
// transposição: a posição, não a ordem dos lances, é que conta
const inBook = (sans, uci) => { const g = E.gameFromFEN(START); for(const sn of sans.split(' ')) g.makeMove(E.sanToMove(g, sn)); return E.bookInfo(g, uci)!==null; };
check('transposição: 1.d4 Cf6 2.c4 e 1.c4 Cf6 2.d4 chegam à mesma posição do livro', inBook('d4 Nf6', 'c2c4') && inBook('c4 Nf6', 'd2d4'));
check('uma posição fora da base não vira livro (2.c4 e6 3.d4 é transposição só na ordem, mas passa por posição desconhecida)', !inBook('c4 e6', 'd2d4'));
p = ply('e4 e5 Nf3 Nc6 Ng1 Nb8', 'g1f3');
check('saiu do livro (Ng1) e voltou por transposição: o lance seguinte não é livro', p.special===null, String(p.special));
check('posição inicial customizada nunca é livro', E.bookInfo(E.gameFromFEN('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR b KQkq - 0 1'), 'e7e5')===null);

console.log('Lance forçado');
const fg = E.gameFromFEN('k7/8/1KQ5/8/8/8/8/8 b - - 0 1');
check('posição com um único lance legal (Kb8)', fg.allLegalMoves('b').length===1);
p = E.analyzePly(fg, 'a8b8', D, 1);
check('Kb8 = forçado', p.special==='forcado', String(p.special));
p = ply('e4 e5 Qh5 Nc6 Bc4 Nf6', 'h5f7');
check('mate em 1 (Qxf7#) não é brilhante/grande/forçado', p.special===null, String(p.special));
p = ply('f3 e5 g4', 'd8h4');
check('Qh4# (único lance vencedor, mas dá mate) fica sem rótulo especial', p.critical && p.critical.includes('unico') && p.special===null, String(p.special));

console.log('Lance brilhante (sacrifício correto)');
const Q8 = '3r2k1/ppp2ppp/5ppp/8/4Q3/8/1b3PPP/4R1K1 w - - 0 1';        // Qe8+!! Rxe8 Rxe8#
p = E.analyzePly(E.gameFromFEN(Q8), 'e4e8', 4, 1);
check('Qe8+!! (dama por torre, mate em 2, único caminho) = brilhante', p.special==='brilhante' && p.cls==='melhor' && p.mateAfter===2 && p.specialInfo.sacrificio>=200, JSON.stringify([p.special, p.specialInfo, p.mateAfter]));
p = E.analyzePly(E.gameFromFEN('3r2k1/ppp2ppp/5ppp/8/Q7/8/1b3PPP/4R1K1 w - - 0 1'), 'a4e8', 4, 1);
check('mesma ideia, mas Re8+ também vence: sacrifício desnecessário, não é brilhante', p.cls==='melhor' && p.special===null, String(p.special));
p = E.analyzePly(E.gameFromFEN(Q8), 'e4e6', 4, 1);
check('lance fraco na mesma posição não ganha classificação especial', p.special===null);
p = E.analyzePly(E.gameFromFEN('6Q1/2r5/P1p3qb/1p6/1Rk1P3/p7/b5P1/3nK3 b - - 0 1'), 'c4b4', D, 1);
check('ignorar peça pendurada para ganhar mais (lance intermediário, em xeque) não é sacrifício', p.special!=='brilhante', String(p.special));
check('threatLoss: dama pendurada = 900 cp que se perderiam de qualquer jeito; em xeque não há lance nulo (0)', E.threatLoss(E.gameFromFEN('4k3/8/8/3q4/8/8/8/3QK3 b - - 0 1'), 'b')===900 && E.threatLoss(E.gameFromFEN('6Q1/2r5/P1p3qb/1p6/1Rk1P3/p7/b5P1/3nK3 b - - 0 1'), 'b')===0);

console.log('Lance excelente/grande (lance único, não óbvio)');
p = E.analyzePly(E.gameFromFEN('r1b1kb1r/pppp1p1p/q5p1/1N2n2n/4P3/5P2/PPP1N1PP/R1B1KBQR w Kkq - 4 12'), 'b5c7', D, 12);
check('Nxc7+ (garfo de rei, dama e torre; todo outro lance é bem pior) = grande', p.special==='grande' && p.cls==='melhor', String(p.special));
p = E.analyzePly(E.gameFromFEN(START), 'e2e4', D, 1);
check('lance calmo de abertura não é grande', p.special!=='grande');

console.log('Relatório com classificações especiais');
const rep3 = E.analyzeGame(savedGame('e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 h3'), {depth:D});
check('versão do relatório 3 (invalida o cache antigo: v2 sem Stockfish/engine)', E.ANALYSIS_VERSION===3 && rep3.v===3 && rep3.engine==='minimax');
check('cada lance traz special e specialInfo; cls continua intocado', rep3.plies.every(x=>'special' in x && 'specialInfo' in x && typeof x.cls==='string'));
check('contagem por lado (summary.*.specials) bate com os lances', ['white','black'].every(sd => { const c = rep3.summary[sd].specials; const col = sd==='white'?'w':'b'; const n = {}; rep3.plies.filter(x=>x.color===col && x.special).forEach(x=>n[x.special]=(n[x.special]||0)+1); return JSON.stringify(c)===JSON.stringify(n); }));
check('lista report.specials = lances com rótulo, e o livro some depois da teoria', rep3.specials.length===rep3.plies.filter(x=>x.special).length && rep3.specials.every(x=>x.tipo==='livro') && rep3.plies[rep3.plies.length-1].special===null, JSON.stringify(rep3.summary.white.specials));
check('rótulos em português para cada classe', ['brilhante','grande','livro','forcado'].every(k=>E.SPECIAL_LABELS[k]));

console.log('Casos especiais do replay');
const promo = E.analyzePly(E.gameFromFEN('8/P6k/8/8/8/8/8/K7 w - - 0 1'), 'a7a8n', D, 1);
check('subpromoção a8=N é reproduzida', promo.san==='a8=N' && promo.uci==='a7a8n');
const blk = E.gameFromFEN('4k3/8/8/8/8/8/4P3/4K3 b - - 0 1');
const pb = E.analyzePly(blk, 'e8d7', D, 1);
check('posição inicial customizada com vez das pretas', pb.color==='b' && pb.san==='Kd7' && blk.turn==='w');
let threw = false; try{ E.analyzePly(E.gameFromFEN(START), 'e2e5', D, 1); }catch(e){ threw = /ilegal/.test(e.message); }
check('lance ilegal na partida salva → erro claro', threw);

console.log('Partida completa');
const sg = savedGame('e4 e5 Qh5 Nc6 Bc4 Nf6 Qxf7#');
const prog = [];
const rep = E.analyzeGame(sg, {depth:D, onPly:(i,n)=>prog.push(i+'/'+n)});
check('um resultado por lance + progresso', rep.plies.length===7 && prog.join()==='1/7,2/7,3/7,4/7,5/7,6/7,7/7');
check('SAN do relatório = SAN salvo', rep.plies.every((x,i)=>x.san===sg.moves[i].san));
const cnt = s => Object.values(s.counts).reduce((a,b)=>a+b,0);
check('contagens por classe somam os lances de cada lado', cnt(rep.summary.white)===4 && cnt(rep.summary.black)===3);
check('precisão individual entre 0 e 100, brancas > pretas', rep.summary.white.accuracy>rep.summary.black.accuracy && rep.summary.black.accuracy>=0 && rep.summary.white.accuracy<=100,
  rep.summary.white.accuracy+' x '+rep.summary.black.accuracy);
check('momentos críticos listados (Nf6??)', rep.critical.some(c=>c.ply===6 && c.tipos.includes('erro')));
check('relatório traz identificação da partida e é serializável', rep.movesKey===sg.moves.map(m=>m.uci).join(' ') && JSON.parse(JSON.stringify(rep)).plies.length===7);
const rep2 = E.analyzeGame(sg, {depth:D});
check('determinístico (mesma partida, mesmo resultado)', JSON.stringify(rep)===JSON.stringify(rep2));
const lastP = rep.plies[6];
check('último lance (mate) = melhor, brancas vencem', lastP.cls==='melhor' && lastP.evalAfter===10000 && lastP.mateAfter===1);

console.log(failed ? `\n${failed} teste(s) falharam` : '\nTodos os testes passaram');
process.exit(failed ? 1 : 0);
