/*@@ELO-START@@*/
/* Elo do bot: decisão pura (sem window/DOM; os testes em Node carregam só este trecho).
   `botElo` é um número de 1320 a 3190 (passo 10) ou 3200 = "máximo" (sem limite de força: o engine recebe elo=null).
   Níveis 1–4 (fácil/médio/difícil/mestre) são atalhos para 1320/1800/2400/máximo. O livro de aberturas, o estilo
   humano e o engine antigo (plano B) só conhecem níveis; para eles vale o nível mais próximo do Elo. */
const ELO_MIN = 1320, ELO_STEP = 10, ELO_LIMIT = 3190, ELO_MAX = 3200;
const ELO_DEFAULT = 1800;
/* Stockfish (via Electron: window.stockfish, definido em preload.js). Fora do Electron, ou se o engine
   falhar, o bot cai de volta no engine antigo (minimax) e o jogo continua funcionando.
   elo: limita a força (UCI_Elo, mínimo 1320); null = força total.  ms: tempo de busca por lance. */
const SF_LEVELS = {
  1: {elo:1320, ms:250,  label:'≈ 1300'},
  2: {elo:1800, ms:500,  label:'≈ 1800'},
  3: {elo:2400, ms:900,  label:'≈ 2400'},
  4: {elo:null, ms:2000, label:'força máxima'}
};
const LEVEL_ELOS = {1:1320, 2:1800, 3:2400, 4:ELO_MAX};
/* pontos (Elo → ms por lance) da interpolação: os valores de SF_LEVELS; o 4º ponto é o "máximo" colocado em 3190 */
const ELO_MS_POINTS = [[1320,SF_LEVELS[1].ms],[1800,SF_LEVELS[2].ms],[2400,SF_LEVELS[3].ms],[ELO_LIMIT,SF_LEVELS[4].ms]];

/* arredonda ao passo, limita ao intervalo; qualquer coisa acima de 3190 vira "máximo" (3200); lixo → null */
function normalizeElo(v){
  if(v===null || v===undefined || v==='' || typeof v==='boolean') return null;
  const n = Math.round(Number(v)/ELO_STEP)*ELO_STEP;
  if(!isFinite(n)) return null;
  if(n>ELO_LIMIT) return ELO_MAX;
  return Math.max(ELO_MIN, n);
}
function isMaxElo(botElo){ return botElo>=ELO_MAX; }
/* Elo que vai para o Stockfish (UCI_Elo); null = força total */
function engineElo(botElo){ return isMaxElo(botElo) ? null : botElo; }
/* nível 1–4 mais próximo do Elo (máximo = 4) */
function levelForElo(botElo){
  if(isMaxElo(botElo)) return 4;
  let best = 1, bd = Infinity;
  [[1,1320],[2,1800],[3,2400],[4,ELO_LIMIT]].forEach(([lv,e])=>{ const d = Math.abs(botElo-e); if(d<bd){ bd = d; best = lv; } });
  return best;
}
/* tempo de busca por lance acompanha o Elo (interpolação linear entre os níveis; máximo = o do nível 4) */
function msForElo(botElo){
  if(isMaxElo(botElo)) return SF_LEVELS[4].ms;
  const pts = ELO_MS_POINTS;
  if(botElo<=pts[0][0]) return pts[0][1];
  for(let i=1;i<pts.length;i++){
    if(botElo<=pts[i][0]){
      const [e0,m0] = pts[i-1], [e1,m1] = pts[i];
      return Math.round((m0 + (m1-m0)*(botElo-e0)/(e1-e0))/10)*10;
    }
  }
  return pts[pts.length-1][1];
}
function eloText(botElo){ return isMaxElo(botElo) ? 'máximo' : String(botElo); }
/* rótulo do Elo escolhido (atalhos mantêm o texto de sempre) */
function sfEloLabel(botElo){
  if(isMaxElo(botElo)) return SF_LEVELS[4].label;
  for(const lv of [1,2,3]) if(botElo===LEVEL_ELOS[lv]) return SF_LEVELS[lv].label;
  return 'Elo ' + botElo;
}
/* Elo inicial a partir do que estava salvo: botElo novo; senão o `difficulty` antigo (1–4) vira o Elo do mesmo nível */
function migrateBotElo(saved){
  if(saved && typeof saved==='object'){
    const e = normalizeElo(saved.settings && saved.settings.botElo);
    if(e!==null) return e;
    if([1,2,3,4].includes(saved.difficulty)) return LEVEL_ELOS[saved.difficulty];
  }
  return ELO_DEFAULT;
}
/*@@ELO-END@@*/

