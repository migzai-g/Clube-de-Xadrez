/* ============== ESTADO / CONFIGURAÇÕES ============== */
const SETTINGS_KEY = 'clubeXadrez.v2';
const settings = {style:'human', book:true, notation:'pt', sound:true, botElo:ELO_DEFAULT, timeControl:'none'};
let game = new ChessGame();
let mode = 'bot';          // 'bot' | 'self'
let playerColor = 'w';
let difficulty = 2;        // nível 1–4 mais próximo de settings.botElo (livro, estilo humano, engine antigo)
let flipped = false;       // inverte a visão do tabuleiro (além de "jogar como")
let selected = null;
let legalTargets = [];
let lastMove = null;
let pendingPromotion = null;
let evalHistory = [0];
let bestMoveHint = null;
let stateHistory = [];     // snapshots para "voltar jogada"
let timeline = [];         // posições após cada lance, para revisar a partida
let viewIdx = null;        // null = posição atual; número = revendo timeline[viewIdx]
let gameToken = 0;         // invalida respostas pendentes do bot ao reiniciar/desfazer
let botThinking = false;
/* sessão de jogo atual (id estável p/ salvar no histórico; t0 = primeiro lance jogado; savedKey = último estado salvo) */
function newSession(){ return {id: Date.now().toString(36)+Math.random().toString(36).slice(2,8), t0:null, savedKey:null}; }
let gameSession = newSession();
/* relógio da partida atual (null = sem relógio). Depois do fim da partida o objeto fica (parado) até a próxima partida,
   para mostrar os tempos finais e gravar o controle de tempo e os tempos por lance. */
let clock = null, clockTimer = null;

try{
  const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null');
  if(saved){
    Object.assign(settings, saved.settings || {});
    if(saved.mode==='bot' || saved.mode==='self') mode = saved.mode;
    if(saved.playerColor==='w' || saved.playerColor==='b') playerColor = saved.playerColor;
  }
  settings.botElo = migrateBotElo(saved);   // usuário antigo (só `difficulty`) continua no mesmo nível
  settings.timeControl = normalizeTimeControl(settings.timeControl);   // sem a chave (ou lixo) = sem relógio
  difficulty = levelForElo(settings.botElo);
}catch(e){ /* sem armazenamento: segue com os padrões */ }
/* muda o Elo do bot e o nível derivado dele */
function setBotElo(v){
  const e = normalizeElo(v);
  if(e===null) return;
  settings.botElo = e;
  difficulty = levelForElo(e);
}
function saveSettings(){
  try{ localStorage.setItem(SETTINGS_KEY, JSON.stringify({settings, mode, playerColor, difficulty})); }catch(e){}
}

/* ============== HISTÓRICO DE PARTIDAS (persistência) ============== */
/*@@HISTORY-START@@*/
/* Mesmo "banco" das configurações e favoritos: localStorage. Uma lista de partidas
   concluídas; o id identifica a sessão de jogo, então salvar de novo atualiza (sem duplicar). */
const HISTORY_KEY = 'clubeXadrez.history';
const GameHistory = {
  _read(){
    try{ const a = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]'); return Array.isArray(a) ? a : []; }
    catch(e){ return []; }
  },
  _write(games){
    try{ localStorage.setItem(HISTORY_KEY, JSON.stringify(games)); return true; }catch(e){ return false; }
  },
  save(rec){                       // insere ou atualiza pelo id
    const games = this._read();
    const i = games.findIndex(g=>g.id===rec.id);
    if(i>=0) games[i] = rec; else games.push(rec);
    return this._write(games);
  },
  list(){                          // resumos (sem pgn/lances/posições), mais recentes primeiro
    return this._read().map(g=>({
      id:g.id, date:g.date, white:g.white, black:g.black, result:g.result, termination:g.termination,
      mode:g.mode, timeControl:g.timeControl, durationMs:g.durationMs, plies:g.moves.length
    })).sort((a,b)=>b.date.localeCompare(a.date));
  },
  get(id){ return this._read().find(g=>g.id===id) || null; },   // registro completo
  remove(id){
    const games = this._read();
    const rest = games.filter(g=>g.id!==id);
    return rest.length!==games.length && this._write(rest);
  }
};
/*@@HISTORY-END@@*/
