/* Testes do histórico de partidas (sem dependências): node test/history.test.js
   Extrai o trecho entre /*@@HISTORY-START@@*\/ e /*@@HISTORY-END@@*\/ de app/index.html
   e roda com um localStorage falso. */
const fs = require('fs'), vm = require('vm'), path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'app', 'index.html'), 'utf8');
const code = html.slice(html.indexOf('/*@@HISTORY-START@@*/'), html.indexOf('/*@@HISTORY-END@@*/'));

function makeStore(){
  const data = {};
  return {
    data,
    getItem: k => (k in data ? data[k] : null),
    setItem: (k, v) => { data[k] = String(v); },
    removeItem: k => { delete data[k]; }
  };
}
function load(localStorage){
  return vm.runInContext(code + ';({GameHistory,HISTORY_KEY})', vm.createContext({localStorage, JSON, Array}));
}

let failed = 0;
function check(name, ok, extra=''){ console.log((ok?'  ok  ':' FAIL ')+name+(extra?'  '+extra:'')); if(!ok) failed++; }

const rec = (id, date, extra={}) => ({
  v:1, id, date, white:'Jogador', black:'Bot (Médio, humano)', result:'1-0', termination:'checkmate',
  mode:'bot', timeControl:'none', durationMs:1234, pgn:'1. e4 e5 1-0', startFen:'start',
  moves:[{san:'e4',uci:'e2e4'},{san:'e5',uci:'e7e5'}], positions:['p0','p1','p2'], ...extra
});

console.log('Histórico de partidas');
let ls = makeStore();
let {GameHistory:H, HISTORY_KEY} = load(ls);
check('começa vazio', H.list().length===0);

check('salva partida', H.save(rec('a','2026-01-01T10:00:00.000Z')) === true);
check('lista 1 partida', H.list().length===1);
check('salvar o mesmo id não duplica (atualiza)', H.save(rec('a','2026-01-01T10:00:00.000Z',{result:'0-1'})) && H.list().length===1 && H.get('a').result==='0-1');

H.save(rec('b','2026-02-01T10:00:00.000Z'));
H.save(rec('c','2025-12-01T10:00:00.000Z'));
check('lista ordenada da mais recente p/ a mais antiga', H.list().map(g=>g.id).join()==='b,a,c', H.list().map(g=>g.id).join());

const s = H.list()[0];
check('resumo traz jogadores, resultado, data, duração, modo, tempo',
  ['white','black','result','date','durationMs','mode','timeControl','termination','plies'].every(k=>k in s) && s.plies===2);
check('resumo não carrega pgn/lances/posições', !('pgn' in s) && !('moves' in s) && !('positions' in s));

const full = H.get('b');
check('abrir devolve pgn, lances e posições', full.pgn && full.moves.length===2 && full.positions.length===3 && full.startFen==='start');
check('abrir id inexistente → null', H.get('zzz')===null);

check('exclui partida', H.remove('a')===true && H.list().length===2 && H.get('a')===null);
check('excluir id inexistente → false', H.remove('a')===false && H.list().length===2);

check('persiste no storage (nova instância lê os mesmos dados)', load(ls).GameHistory.list().length===2);

ls.data[HISTORY_KEY] = '{lixo';
check('JSON corrompido não quebra', load(ls).GameHistory.list().length===0);

const broken = {getItem(){ throw new Error('x'); }, setItem(){ throw new Error('quota'); }};
const HB = load(broken).GameHistory;
check('sem armazenamento/quota: não lança, save → false', HB.list().length===0 && HB.save(rec('x','2026-01-01T00:00:00.000Z'))===false);

console.log(failed ? `\n${failed} teste(s) falharam` : '\nTodos os testes passaram');
process.exit(failed ? 1 : 0);
