/* Testes do treino dos erros (sem dependências): node test/training.test.js
   Carrega o trecho ENGINE (FEN, winPct, MATE_SCORE) e /*@@TRAINING-START@@*\/../*@@TRAINING-END@@*\/ de app/index.html num
   contexto isolado, com um localStorage falso. O tempo é injetado (now), então nada aqui espera de verdade. */
const fs = require('fs'), vm = require('vm'), path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'app', 'index.html'), 'utf8');
const cut = (a, b) => html.slice(html.indexOf(a), html.indexOf(b));
const engine = cut('/*@@ENGINE-START@@*/', '/*@@ENGINE-END@@*/'), code = cut('/*@@TRAINING-START@@*/', '/*@@TRAINING-END@@*/');

function makeStorage(opts){
  opts = opts || {};
  const data = {};
  return {
    data,
    getItem: k => (k in data ? data[k] : null),
    setItem: (k, v) => { if(opts.failWrites) throw new Error('quota'); data[k] = String(v); },
    removeItem: k => { delete data[k]; }
  };
}
const EXPORTS = `({ChessGame, gameFromFEN, findMoveByUci, MISTAKE_KEY, MISTAKE_VERSION, MISTAKE_MAX, MISTAKE_LOST_CP, MISTAKE_OK_PP, LEITNER_DAYS,
  trDay, trKey, trPlyInfo, trFens, trUserColors, trAlreadyLost, collectMistakes, exerciseFromPly, leitnerApply, mistakeQueue, mistakeCounts,
  mistakeNextDue, judgeAlternative, MistakeStore})`;
const load = ls => vm.runInContext(engine + code + ';' + EXPORTS, vm.createContext({console, Math, Date, JSON, Number, String, Array, Object, Set, Infinity, localStorage: ls}));

let failed = 0;
function check(name, ok, extra=''){ console.log((ok?'  ok  ':' FAIL ')+name+(extra?'  '+extra:'')); if(!ok) failed++; }

let E = load(makeStorage());

/* ---- partida de exemplo: 1.e4 e5 2.Qh5 Nc6 3.Bc4 Nf6?? 4.Qxf7# (o lance 6 = 3...Nf6 é a capivarada das pretas) ---- */
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const UCIS = ['e2e4', 'e7e5', 'd1h5', 'b8c6', 'f1c4', 'g8f6', 'h5f7'];
const SANS = ['e4', 'e5', 'Qh5', 'Nc6', 'Bc4', 'Nf6', 'Qxf7#'];
function mkRec(id, mode, playerColor, uciList, sanList, startFen){
  const g = E.gameFromFEN(startFen || START), positions = [g.toFEN()];
  for(const u of uciList){ g.makeMove(E.findMoveByUci(g, u)); positions.push(g.toFEN()); }
  return {v:1, id, date:'2026-01-02T10:00:00.000Z', white: mode==='self' ? 'Jogador' : (playerColor==='w' ? 'Jogador' : 'Bot (1800)'), black: mode==='self' ? 'Jogador 2' : (playerColor==='b' ? 'Jogador' : 'Bot (1800)'),
    result:'1-0', termination:'checkmate', mode, playerColor: mode==='bot' ? playerColor : null, startFen: startFen || START,
    moves: uciList.map((u, i) => ({san: sanList[i], uci: u})), positions, pgn:'', timeControl:'none', durationMs:1000};
}
function mkPly(rec, i, over){      // lance "bom" por padrão; `over` muda o que o teste precisa
  const m = rec.moves[i], st = rec.startFen.split(' ')[1] === 'b' ? 1 : 0;
  return Object.assign({ply:i+1, color:(i+st)%2===0 ? 'w' : 'b', san:m.san, uci:m.uci, evalBefore:30, evalAfter:30, mateBefore:null, mateAfter:null,
    bestUci:'zzzz', bestSan:'Zz', pv:['Zz','Yy'], loss:0, accuracy:100, cls:'melhor', missed:null, critical:null, special:null, specialInfo:null, depth:18}, over || {});
}
function mkRep(rec, over){         // over: {índice: {campos}}; sem `over`, todos "melhor" (bestUci = o lance jogado)
  const plies = rec.moves.map((m, i) => mkPly(rec, i, Object.assign({bestUci:m.uci, bestSan:m.san}, over && over[i])));
  return {v:3, gameId:rec.id, depth:18, engine:'stockfish-19', movesKey:rec.moves.map(m=>m.uci).join(' '), plies, summary:{}, critical:[], specials:[], missed:[]};
}
const NOW = new Date(2026, 5, 10, 15, 30).getTime();      // 10/06/2026 15:30 local
const DAY = d => E.trDay(NOW, d);
const BLUNDER = {5: {cls:'capivarada', loss:92, bestUci:'g7g6', bestSan:'g6', pv:['g6','Qf3','Nf6'], evalBefore:-20, evalAfter:-99969, mateAfter:1}};

console.log('Coleta de erros');
let rec = mkRec('g1', 'bot', 'b', UCIS, SANS), rep = mkRep(rec, BLUNDER);
let ex = E.collectMistakes(rec, rep, {now: NOW});
check('vs bot: só o lance do usuário (pretas) vira exercício', ex.length === 1 && ex[0].ply === 6 && ex[0].color === 'b', JSON.stringify(ex.map(e=>e.id)));
const e0 = ex[0];
check('guarda FEN antes do erro, cor, melhor lance, linha, lance jogado e perda', e0.fen === rec.positions[5] && e0.bestUci === 'g7g6' && e0.bestSan === 'g6' && e0.pv.join() === 'g6,Qf3,Nf6' && e0.playedUci === 'g8f6' && e0.playedSan === 'Nf6' && e0.loss === 92 && e0.cls === 'capivarada');
check('guarda id da partida, nº do lance (3...) e estado inicial da repetição', e0.gameId === 'g1' && e0.id === 'g1:6' && e0.moveNo === 3 && e0.box === 0 && e0.attempts === 0 && e0.mastered === false && e0.due === DAY(0));
check('o lance do adversário (brancas) não entra', !ex.some(e => e.color === 'w'));
rec = mkRec('g1', 'bot', 'w', UCIS, SANS);
check('vs bot jogando de brancas: o erro das pretas é do bot, não entra', E.collectMistakes(rec, mkRep(rec, BLUNDER), {now: NOW}).length === 0);
rec = mkRec('g2', 'self', null, UCIS, SANS);
ex = E.collectMistakes(rec, mkRep(rec, Object.assign({}, BLUNDER, {2: {cls:'erro', loss:20, bestUci:'g1f3', bestSan:'Nf3'}})), {now: NOW});
check('partida "sozinho": os dois lados, com a cor marcada', ex.length === 2 && ex.map(e=>e.color).sort().join() === 'b,w', ex.map(e=>e.id+e.color).join());
ex = E.collectMistakes(rec, mkRep(rec, {2: {cls:'bom', missed:'vantagem', loss:12, bestUci:'g1f3', bestSan:'Nf3'}}), {now: NOW});
check('missed definido entra mesmo com cls "bom"', ex.length === 1 && ex[0].missed === 'vantagem');
ex = E.collectMistakes(rec, mkRep(rec, {2: {cls:'imprecisao', loss:8, bestUci:'g1f3', bestSan:'Nf3'}, 3: {cls:'excelente', bestUci:'g8f6', bestSan:'Nf6'}}), {now: NOW});
check('imprecisão/bom/excelente sem missed não entram', ex.length === 0);
ex = E.collectMistakes(rec, mkRep(rec, {2: {cls:'erro', loss:30, bestUci:'g1f3', bestSan:'Nf3', special:'livro'}}), {now: NOW});
check('lance de livro marcado como erro é ignorado (é teoria)', ex.length === 0);
ex = E.collectMistakes(rec, mkRep(rec, {2: {cls:'erro', loss:30, bestUci:'d1h5'}}), {now: NOW});
check('sem melhor lance diferente do jogado não vira exercício', ex.length === 0);

console.log('"Já estava perdido"');
rec = mkRec('g3', 'bot', 'b', UCIS, SANS);
const lost = ov => E.collectMistakes(rec, mkRep(rec, {5: Object.assign({}, BLUNDER[5], ov)}), {now: NOW}).length;
check('limiar padrão = -500 cp do ponto de vista de quem jogou', E.MISTAKE_LOST_CP === -500);
check('pretas com avaliação das brancas +600 (−600 para elas): ignora', lost({evalBefore: 600}) === 0);
check('exatamente −500 para elas: ignora (≤)', lost({evalBefore: 500}) === 0);
check('−499: ainda é exercício', lost({evalBefore: 499}) === 1);
check('+600 para as pretas (brancas −600) NÃO é "perdido"', lost({evalBefore: -600}) === 1);
check('levando mate com o melhor lance (mateBefore das brancas > 0): ignora', lost({evalBefore: 10000, mateBefore: 3}) === 0);
check('dando mate (mateBefore < 0 para as pretas): é exercício', lost({evalBefore: -10000, mateBefore: -2, missed: 'mate'}) === 1);
check('limiar ajustável por opção', E.collectMistakes(rec, mkRep(rec, {5: Object.assign({}, BLUNDER[5], {evalBefore: 300})}), {now: NOW, lostCp: -250}).length === 0);
rec = mkRec('g3b', 'self', null, UCIS, SANS);
check('brancas: simétrico (evalBefore −600 = perdido para as brancas)', E.collectMistakes(rec, mkRep(rec, {2: {cls:'erro', loss:30, bestUci:'g1f3', bestSan:'Nf3', evalBefore:-600}}), {now: NOW}).length === 0
  && E.collectMistakes(rec, mkRep(rec, {2: {cls:'erro', loss:30, bestUci:'g1f3', bestSan:'Nf3', evalBefore:600}}), {now: NOW}).length === 1);

console.log('Duplicatas e partidas sem análise');
rec = mkRec('g4', 'self', null, ['g1f3', 'g8f6', 'f3g1', 'f6g8', 'g1f3', 'g8f6'], ['Nf3', 'Nf6', 'Ng1', 'Ng8', 'Nf3', 'Nf6']);
rep = mkRep(rec, {0: {cls:'erro', loss:20, bestUci:'e2e4', bestSan:'e4'}, 4: {cls:'erro', loss:20, bestUci:'e2e4', bestSan:'e4'}});
ex = E.collectMistakes(rec, rep, {now: NOW});
check('mesma posição + cor no mesmo relatório: um exercício só', ex.length === 1 && rec.positions[0].split(' ').slice(0, 4).join() === rec.positions[4].split(' ').slice(0, 4).join(), ex.map(e=>e.id).join());
check('chave ignora contadores de lances do FEN', E.trKey('8/8/8/8/8/8/8/K6k w - - 5 30', 'w') === E.trKey('8/8/8/8/8/8/8/K6k w - - 0 1', 'w') && E.trKey('8/8/8/8/8/8/8/K6k w - - 0 1', 'w') !== E.trKey('8/8/8/8/8/8/8/K6k b - - 0 1', 'b'));
check('sem relatório → []', E.collectMistakes(rec, null).length === 0 && E.collectMistakes(rec, undefined).length === 0 && E.collectMistakes(null, rep).length === 0);
check('relatório de outra versão da partida (movesKey) → []', E.collectMistakes(rec, Object.assign({}, rep, {movesKey:'e2e4'})).length === 0);
check('relatório com nº de lances diferente → []', E.collectMistakes(rec, Object.assign({}, rep, {plies: rep.plies.slice(1)})).length === 0);
const recNoPos = mkRec('g5', 'bot', 'b', UCIS, SANS); delete recNoPos.positions;
check('sem positions no registro: refaz a partir dos lances', E.collectMistakes(recNoPos, mkRep(recNoPos, BLUNDER), {now: NOW})[0].fen === mkRec('g5', 'bot', 'b', UCIS, SANS).positions[5]);
const recOdd = mkRec('g6', 'bot', 'b', UCIS, SANS); recOdd.positions = ['x'];
check('positions com tamanho errado: também refaz', E.collectMistakes(recOdd, mkRep(recOdd, BLUNDER), {now: NOW}).length === 1);
const recOld = mkRec('g7', 'bot', 'b', UCIS, SANS); delete recOld.playerColor; recOld.black = 'Jogador'; recOld.white = 'Bot (Médio)';
check('registro antigo sem playerColor: deduz pelo nome (como a lista de partidas)', E.collectMistakes(recOld, mkRep(recOld, BLUNDER), {now: NOW}).length === 1);

console.log('Cópia independente e "adicionar ao treino"');
rec = mkRec('g8', 'bot', 'b', UCIS, SANS); rep = mkRep(rec, BLUNDER);
ex = E.collectMistakes(rec, rep, {now: NOW})[0];
rep.plies[5].pv.push('XX'); rep.plies[5].bestSan = 'mudou'; rec.moves[5].san = 'mudou';
check('mexer no relatório/registro depois não altera o exercício', ex.pv.join() === 'g6,Qf3,Nf6' && ex.bestSan === 'g6' && ex.playedSan === 'Nf6');
rec = mkRec('g9', 'bot', 'b', UCIS, SANS);
const ply3 = E.exerciseFromPly(rec, mkRep(rec, {2: {cls:'bom', loss:2, bestUci:'g1f3', bestSan:'Nf3'}}), 3, {now: NOW});
check('adicionar um lance qualquer (mesmo "bom" e do adversário): vira exercício', ply3 && ply3.id === 'g9:3' && ply3.color === 'w' && ply3.bestUci === 'g1f3' && ply3.moveNo === 2);
check('lance que já foi o melhor não vira exercício', E.exerciseFromPly(rec, mkRep(rec), 3, {now: NOW}) === null);
check('lance fora do intervalo / sem análise → null', E.exerciseFromPly(rec, mkRep(rec), 0) === null && E.exerciseFromPly(rec, mkRep(rec), 8) === null && E.exerciseFromPly(rec, null, 3) === null);
const lostRep = mkRep(rec, {5: Object.assign({}, BLUNDER[5], {evalBefore: 900})});
check('adicionar à mão ignora o limiar de "já perdido" (escolha do usuário)', E.exerciseFromPly(rec, lostRep, 6, {now: NOW}) !== null && E.collectMistakes(rec, lostRep, {now: NOW}).length === 0);

console.log('Leitner');
const base = E.collectMistakes(mkRec('L', 'bot', 'b', UCIS, SANS), mkRep(mkRec('L', 'bot', 'b', UCIS, SANS), BLUNDER), {now: NOW})[0];
check('intervalos [0, 1, 3, 7, 21] dias', E.LEITNER_DAYS.join() === '0,1,3,7,21');
let s = base, boxes = [], dues = [];
for(let k = 0; k < 4; k++){ s = E.leitnerApply(s, 'acertou', NOW); boxes.push(s.box); dues.push(s.due); }
check('acertar sobe uma caixa: 1, 2, 3, 4', boxes.join() === '1,2,3,4', boxes.join());
check('vence em 1, 3, 7 e 21 dias (início do dia local)', dues.join() === [DAY(1), DAY(3), DAY(7), DAY(21)].join());
check('ainda não é dominado na caixa 4 recém-chegada', s.mastered === false && s.hits === 4 && s.attempts === 4 && s.last === 'acertou');
s = E.leitnerApply(s, 'acertou', NOW);
check('acertar na última caixa = dominado', s.mastered === true && s.box === 4 && s.masteredAt === NOW);
check('errar volta à caixa 0 e tira de dominado; vence hoje', (t => t.box === 0 && !t.mastered && t.masteredAt === null && t.due === DAY(0) && t.last === 'errou')(E.leitnerApply(s, 'errou', NOW)));
check('ver a solução = caixa 0', E.leitnerApply({...base, box: 3}, 'solucao', NOW).box === 0);
check('usar dica (mas acertar) desce uma caixa; na 0 fica na 0', E.leitnerApply({...base, box: 3}, 'dica', NOW).box === 2 && E.leitnerApply(base, 'dica', NOW).box === 0);
check('não muta o original', base.box === 0 && base.attempts === 0 && base.last === null);
check('resultado desconhecido (ex.: pular) não altera nada', (t => t.box === 0 && t.attempts === 0 && t.due === base.due)(E.leitnerApply(base, 'pular', NOW)));
check('caixa fora do intervalo é limitada', E.leitnerApply({...base, box: 99}, 'acertou', NOW).mastered === true && E.leitnerApply({...base, box: -3}, 'acertou', NOW).box === 1);

console.log('Fila e contagens');
const mk = (id, over) => Object.assign({}, base, {id, key:'k'+id}, over);
const items = [
  mk('a', {due: DAY(0), loss: 40}), mk('b', {due: DAY(0), loss: 90}), mk('c', {due: DAY(-2), loss: 10, attempts: 2, box: 1}),
  mk('d', {due: DAY(3), attempts: 1, box: 2}), mk('e', {due: DAY(0), mastered: true, box: 4, attempts: 5}), mk('f', {due: DAY(1), loss: 70})
];
check('fila do dia: vencidos e não dominados, mais antigo primeiro e depois maior perda', E.mistakeQueue(items, NOW).map(x=>x.id).join() === 'c,b,a');
check('fila "tudo": inclui os futuros (sem os dominados)', E.mistakeQueue(items, NOW, true).map(x=>x.id).join() === 'c,b,a,f,d');
const cn = E.mistakeCounts(items, NOW);
check('contagens: novos / aprendendo / dominados / para hoje', cn.novos === 3 && cn.aprendendo === 2 && cn.dominados === 1 && cn.hoje === 3 && cn.total === 6, JSON.stringify(cn));
check('próximo vencimento', E.mistakeNextDue(items) === DAY(-2) && E.mistakeNextDue([items[4]]) === null && E.mistakeNextDue([]) === null);
check('lista vazia: tudo zero', JSON.stringify(E.mistakeCounts([], NOW)) === JSON.stringify({novos:0, aprendendo:0, dominados:0, hoje:0, total:0}));

console.log('Lance alternativo (≤ 5 pp)');
const exW = {color:'w', missed:null}, exB = {color:'b', missed:null}, exM = {color:'w', missed:'mate'};
check('brancas: 200 vs 190 cp → aceita', E.judgeAlternative(exW, 200, 190).ok);
check('brancas: 200 vs −50 cp → recusa', !E.judgeAlternative(exW, 200, -50).ok);
check('pretas: notas invertidas (−200 melhor, −190 aceita; −200 vs +50 recusa)', E.judgeAlternative(exB, -200, -190).ok && !E.judgeAlternative(exB, -200, 50).ok);
check('limite em pp de chance de vitória (curva do Lichess)', (() => { const a = E.judgeAlternative(exW, 100, 50); return a.diff > 4 && a.diff < 5 && a.ok; })() && !E.judgeAlternative(exW, 100, 40).ok);
check('melhor que o "melhor" (diff negativa) também vale', E.judgeAlternative(exW, 100, 150).ok);
check('mate perdido: só aceita lance que mantém o mate', E.judgeAlternative(exM, 99969, 99949).ok && !E.judgeAlternative(exM, 99969, 800).ok && !E.judgeAlternative(exM, 99969, 99969 * -1).ok);
check('mate perdido pelas pretas', E.judgeAlternative({color:'b', missed:'mate'}, -99969, -99939).ok && !E.judgeAlternative({color:'b', missed:'mate'}, -99969, 0).ok);
check('nota inválida → não aceita', !E.judgeAlternative(exW, NaN, 10).ok && !E.judgeAlternative(exW, 10, undefined).ok);
check('tolerância configurável', !E.judgeAlternative(exW, 100, 50, 2).ok && E.judgeAlternative(exW, 100, 50, 6).ok);

console.log('Armazenamento');
const ls = makeStorage(); E = load(ls);
const mkEx = (id, over) => Object.assign({}, base, {id, key:'k'+id, gameId:id.split(':')[0]}, over);
check('vazio: lista [] e nada é gravado ao ler', E.MistakeStore.list().length === 0 && !(E.MISTAKE_KEY in ls.data));
let r = E.MistakeStore.add([mkEx('g:1'), mkEx('g:2')]);
check('add grava com versão própria', r.added === 2 && r.saved && JSON.parse(ls.data[E.MISTAKE_KEY]).v === 1 && E.MISTAKE_KEY === 'clubeXadrez.mistakes');
r = E.MistakeStore.add([mkEx('g:1'), mkEx('g:2')]);
check('idempotente: clicar de novo não duplica', r.added === 0 && r.duplicates === 2 && E.MistakeStore.list().length === 2);
r = E.MistakeStore.add([mkEx('h:9', {key:'k' + 'g:1'})]);
check('mesma posição+cor vinda de outra partida também não duplica', r.added === 0 && r.duplicates === 1);
check('reanalisar (mesmo id, relatório novo) mantém o progresso', (() => {
  const t = E.leitnerApply(E.MistakeStore.get('g:1'), 'acertou', NOW); E.MistakeStore.update(t);
  E.MistakeStore.add([mkEx('g:1')]);
  return E.MistakeStore.get('g:1').box === 1 && E.MistakeStore.get('g:1').hits === 1;
})());
check('has() por id ou por chave', E.MistakeStore.has(mkEx('g:1')) && E.MistakeStore.has(mkEx('zz', {key:'kg:2'})) && !E.MistakeStore.has(mkEx('novo')));
check('update de id inexistente → false; remove', E.MistakeStore.update(mkEx('nada')) === false && E.MistakeStore.remove('g:2') === true && E.MistakeStore.remove('g:2') === false && E.MistakeStore.list().length === 1);
check('apagar a partida (GameHistory) não mexe nos exercícios: eles não dependem dela', E.MistakeStore.get('g:1').fen === base.fen && !ls.data['clubeXadrez.history']);

ls.data[E.MISTAKE_KEY] = '{lixo';
check('JSON corrompido não quebra', E.MistakeStore.list().length === 0 && E.MistakeStore.add([mkEx('n:1')]).added === 1);
ls.data[E.MISTAKE_KEY] = JSON.stringify({v:1, items:[mkEx('ok:1'), {id:'x'}, null, 5, 'a', {...mkEx('ok:2'), box:'abc'}, {...mkEx('ok:3'), color:'x'}]});
check('itens inválidos são descartados, os bons ficam', E.MistakeStore.list().map(x=>x.id).join() === 'ok:1');
ls.data[E.MISTAKE_KEY] = JSON.stringify([mkEx('a:1')]);
check('formato antigo/estranho (array solto) é ignorado', E.MistakeStore.list().length === 0);
ls.data[E.MISTAKE_KEY] = JSON.stringify({v:99, items:[mkEx('fut:1')]});
check('versão mais nova: não lê e NÃO sobrescreve', E.MistakeStore.list().length === 0 && E.MistakeStore.add([mkEx('n:2')]).saved === false && JSON.parse(ls.data[E.MISTAKE_KEY]).v === 99);

const bad = makeStorage({failWrites: true}); E = load(bad);
check('quota/armazenamento falhando: não lança, saved=false, nada some', (() => { const x = E.MistakeStore.add([mkEx('q:1')]); return x.saved === false && x.added === 0 && E.MistakeStore.list().length === 0 && E.MistakeStore.update(mkEx('q:1')) === false && E.MistakeStore.remove('q:1') === false; })());
E = load(undefined);
check('sem localStorage (undefined): não lança', E.MistakeStore.list().length === 0 && E.MistakeStore.add([mkEx('u:1')]).saved === false);
E = load({getItem(){ throw new Error('bloqueado'); }, setItem(){ throw new Error('bloqueado'); }});
check('localStorage que lança em tudo: não lança', E.MistakeStore.list().length === 0 && E.MistakeStore.add([mkEx('u:2')]).saved === false);

console.log('Limite de tamanho e poda');
const ls2 = makeStorage(); E = load(ls2);
const many = n => Array.from({length: n}, (_, i) => mkEx('m:' + i, {createdAt: 1000 + i}));
r = E.MistakeStore.add(many(E.MISTAKE_MAX));
check('enche até o limite (300)', r.added === 300 && E.MistakeStore.list().length === 300);
r = E.MistakeStore.add([mkEx('extra:1')]);
check('cheio e nada dominado: recusa o novo e conta "full" (não apaga o que está em treino)', r.added === 0 && r.full === 1 && E.MistakeStore.list().length === 300 && !E.MistakeStore.get('extra:1'));
let all = E.MistakeStore.list(); all[10] = {...all[10], mastered: true, masteredAt: 5000}; all[20] = {...all[20], mastered: true, masteredAt: 3000}; all[30] = {...all[30], mastered: true, masteredAt: 4000};
ls2.data[E.MISTAKE_KEY] = JSON.stringify({v:1, items: all});
r = E.MistakeStore.add([mkEx('extra:2'), mkEx('extra:3')]);
const ids = new Set(E.MistakeStore.list().map(x => x.id));
check('cheio com dominados: poda os dominados MAIS ANTIGOS para dar lugar', r.added === 2 && ids.size === 300 && !ids.has('m:20') && !ids.has('m:30') && ids.has('m:10') && ids.has('extra:2') && ids.has('extra:3'));
r = E.MistakeStore.add([mkEx('extra:4'), mkEx('extra:5')]);
check('só há 1 dominado sobrando: entra 1, o outro é recusado', r.added === 1 && r.full === 1 && !E.MistakeStore.list().some(x => x.id === 'm:10') && E.MistakeStore.list().length === 300);

console.log(failed ? `\n${failed} FALHA(S)` : '\nTodos os testes passaram');
process.exit(failed ? 1 : 0);
