/*@@CLOCK-START@@*/
/* Relógio de xadrez: decisão pura (sem window/DOM; `now()` é injetado, então os testes controlam o tempo).
   Tudo em milissegundos, calculado por timestamps (nunca contando ticks). Precisa do ChessGame (trecho ENGINE) só para a
   regra de material insuficiente. Controle de tempo = texto 'minutos+incremento(s)' ('5+3'), ou 'none' = sem relógio. */
const TIME_PRESETS = [
  {key:'1+0', group:'bullet'}, {key:'2+1', group:'bullet'},
  {key:'3+0', group:'blitz'},  {key:'3+2', group:'blitz'}, {key:'5+0', group:'blitz'}, {key:'5+3', group:'blitz'},
  {key:'10+0', group:'rápida'}, {key:'10+5', group:'rápida'}, {key:'15+10', group:'rápida'}, {key:'30+0', group:'rápida'}
];
const CLOCK_MIN_MIN = 0.5, CLOCK_MAX_MIN = 180, CLOCK_MAX_INC = 60;   // limites do "personalizado"
const CLOCK_LOW_MS = 15000;                // "pouco tempo": abaixo disso o relógio muda de estilo
const CLOCK_TENTHS_MS = 10000;             // abaixo disso mostra décimos de segundo

/* '5+3' → {key, baseMs, incMs, minutes, incSec}; 'none' ou qualquer lixo → null. Minutos arredondados a 0,5. */
function parseTimeControl(s){
  if(typeof s!=='string') return null;
  const m = /^\s*(\d+(?:\.\d+)?)\s*\+\s*(\d+)\s*$/.exec(s);
  if(!m) return null;
  const minutes = Math.round(Number(m[1])*2)/2, incSec = Number(m[2]);
  if(!(minutes>=CLOCK_MIN_MIN) || minutes>CLOCK_MAX_MIN || incSec>CLOCK_MAX_INC) return null;
  return {key: minutes+'+'+incSec, baseMs: Math.round(minutes*60000), incMs: incSec*1000, minutes, incSec};
}
/* texto canônico do controle de tempo, ou 'none' */
function normalizeTimeControl(s){ const tc = parseTimeControl(s); return tc ? tc.key : 'none'; }
/* valor da tag PGN TimeControl: segundos base + incremento ('5+3' → '300+3') */
function pgnTimeControl(key){ const tc = parseTimeControl(key); return tc ? `${Math.round(tc.baseMs/1000)}+${tc.incSec}` : null; }
function timeControlLabel(key){
  const tc = parseTimeControl(key);
  if(!tc) return 'sem relógio';
  const p = TIME_PRESETS.find(x=>x.key===tc.key);
  return (p ? p.group+' · ' : '') + tc.key;
}

const pad2 = n=>String(n).padStart(2,'0');
/* texto do relógio na tela: 4:58 · 1:02:03 · abaixo de 10 s com décimos: 0:09.3 */
function formatClock(ms){
  ms = Math.max(0, Math.floor(ms));
  if(ms<CLOCK_TENTHS_MS){ const t = Math.floor(ms/100); return `0:${pad2(Math.floor(t/10))}.${t%10}`; }
  const s = Math.floor(ms/1000), h = Math.floor(s/3600);
  return h ? `${h}:${pad2(Math.floor(s%3600/60))}:${pad2(s%60)}` : `${Math.floor(s/60)}:${pad2(s%60)}`;
}
/* comentário PGN: H:MM:SS.t (décimos truncados) */
function formatPgnClk(ms){
  const t = Math.floor(Math.max(0, ms)/100), s = Math.floor(t/10);
  return `${Math.floor(s/3600)}:${pad2(Math.floor(s%3600/60))}:${pad2(s%60)}.${t%10}`;
}

/* O relógio. Regras:
   - nada corre antes do 1º lance das brancas; depois dele corre o das pretas (e o das brancas só depois do 1º lance das pretas);
   - sem incremento no 1º lance de cada lado; depois, Fischer: +incremento a cada lance;
   - bandeira: tempo restante ≤ 0 do lado que está correndo.
   press(cor) vale para quem ACABOU de jogar; se esse lado já estava sem tempo, o lance não conta e ele cai (flagged). */
function createClock(opts){
  const baseMs = opts.baseMs, incMs = opts.incMs || 0, now = opts.now || Date.now;
  const rem = {w:baseMs, b:baseMs}, made = {w:0, b:0};
  const log = [];                  // tempo restante de quem jogou, logo após cada meio-lance (já com o incremento)
  let running = null, since = 0, over = false, flaggedColor = null;
  const other = c => c==='w' ? 'b' : 'w';
  const left = c => rem[c] - (running===c ? now()-since : 0);
  function freeze(){ if(running){ rem[running] = Math.max(0, left(running)); running = null; } }
  return {
    key: opts.key || null, baseMs, incMs, log,
    remaining(c){ return Math.max(0, left(c)); },
    running(){ return running; },
    isOver(){ return over; },
    /* lado que estourou o tempo (ou null); congela o relógio ao detectar */
    flagged(){
      if(flaggedColor) return flaggedColor;
      if(!over && running && left(running)<=0){ flaggedColor = running; rem[running] = 0; running = null; over = true; }
      return flaggedColor;
    },
    press(c){
      if(over) return {ok:false, flagged:flaggedColor};
      if(this.flagged()) return {ok:false, flagged:flaggedColor};
      const t = now();
      if(running===c) rem[c] -= (t - since);
      if(made[c]>0) rem[c] += incMs;
      made[c]++;
      log.push(rem[c]);
      running = other(c); since = t;
      return {ok:true, remaining:rem[c]};
    },
    /* fim da partida (mate, desistência...): congela */
    stop(){ if(!over){ freeze(); over = true; } }
  };
}

/* ---- tempo do bot ----
   Orçamento de busca por lance: restante/30 + incremento×0,8, limitado ao tempo do nível/Elo (levelMs), sempre deixando ~150 ms
   de margem (a latência do IPC também corre no relógio dele) e com um mínimo de ~50 ms quando o tempo está acabando. */
const BOT_SAFETY_MS = 150, BOT_MIN_MS = 50;
function botTimeBudget(o){
  const raw = o.remainingMs/30 + (o.incMs||0)*0.8;
  let b = Math.min(o.levelMs, raw);
  b = Math.min(b, o.remainingMs - BOT_SAFETY_MS);
  return Math.max(BOT_MIN_MS, Math.round(b));
}
/* atraso artificial do estilo "humano": nunca passa do orçamento (o tempo da busca já conta dentro dele) */
function botDelayWithin(desiredMs, budgetMs){ return Math.max(0, Math.min(desiredMs, budgetMs)); }
/* engine antigo (plano B, síncrono): quanto tempo cada nível costuma gastar; com pouco orçamento usa um nível mais leve */
const FALLBACK_LEVEL_MS = {1:350, 2:800, 3:1500, 4:2600};
function fallbackLevelForBudget(level, budgetMs){
  let l = Math.max(1, Math.min(4, level));
  while(l>1 && FALLBACK_LEVEL_MS[l]>budgetMs) l--;
  return l;
}

/* ---- queda de bandeira ----
   Quem estoura perde, a não ser que o adversário não tenha material capaz de dar mate (regra de material insuficiente do
   engine aplicada só às peças do adversário + os dois reis): aí é empate. */
function sideCanMate(board, color){
  const only = board.map(r=>r.map(p=>(p && (p.color===color || p.type==='k')) ? p : null));
  return !ChessGame.prototype.insufficientMaterial.call({board: only});
}
function flagOutcome(board, flagged){
  return {result:'timeout', loser:flagged, draw: !sideCanMate(board, flagged==='w' ? 'b' : 'w')};
}
/*@@CLOCK-END@@*/

