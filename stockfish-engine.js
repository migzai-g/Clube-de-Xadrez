'use strict';
/* Gerenciador do Stockfish (WASM lite, single-thread) — roda como processo filho falando UCI.
   Não depende do Electron, então dá pra testar direto no Node (veja test/stockfish.test.js). */
const { spawn } = require('child_process');
const path = require('path');

const FEN_RE = /^[A-Za-z0-9\/\- ]{10,120}$/;
const UCI_RE = /^[a-h][1-8][a-h][1-8][qrbn]?$/;

// Caminho do engine. Empacotado, o arquivo precisa estar fora do .asar (veja "asarUnpack" no package.json).
function enginePath() {
  const p = path.join(path.dirname(require.resolve('stockfish/package.json')), 'bin', 'stockfish-19-lite-single.js');
  return p.replace('app.asar' + path.sep, 'app.asar.unpacked' + path.sep);
}

const MATE_SCORE = 99999;   // convenção do app: |score| > 90000 é mate
const REVIEW_HASH_MB = 64; // hash fixo da instância de revisão (reproduzibilidade)
const MAX_DEPTH = 24;      // limite de profundidade aceito em analyze({depth}) (revisão de partidas)

// Tempo máximo (ms) esperando uma busca de profundidade fixa: ~dobra a cada 2 plies; piso de 15 s, teto de 2 min.
function depthTimeout(depth) { return Math.min(120000, Math.max(15000, Math.round(5000 + 400 * Math.pow(1.5, depth - 8)))); }

// Valida o pedido (FEN e lances só com caracteres seguros: nada de quebra de linha indo para o stdin do engine).
function validateRequest(req) {
  if (!req || typeof req.startFen !== 'string' || !FEN_RE.test(req.startFen)) return 'FEN inválida';
  if (!Array.isArray(req.moves) || req.moves.length > 600 || !req.moves.every(m => typeof m === 'string' && UCI_RE.test(m))) return 'lances inválidos';
  return null;
}

// De quem é a vez depois de `plies` meios-lances a partir do FEN inicial.
function sideToMove(startFen, plies) {
  const t = startFen.split(' ')[1] === 'b' ? 'b' : 'w';
  return plies % 2 === 0 ? t : (t === 'w' ? 'b' : 'w');
}

/* Uma linha "info ..." do UCI → {multipv, depth, cp|mate, pv[]} (pontuação do ponto de vista de QUEM JOGA),
   ou null se não servir (sem score/pv, ou limite inferior/superior de janela de aspiração). */
function parseInfoLine(line) {
  if (!/^info\s/.test(line) || / (lowerbound|upperbound)( |$)/.test(line)) return null;
  const sc = /\bscore (cp|mate) (-?\d+)/.exec(line);
  const pvm = /\bpv ((?:[a-h][1-8][a-h][1-8][qrbn]? ?)+)/.exec(line);
  if (!sc || !pvm) return null;
  const d = /\bdepth (\d+)/.exec(line), mp = /\bmultipv (\d+)/.exec(line);
  const pv = pvm[1].trim().split(/\s+/);
  const info = { multipv: mp ? +mp[1] : 1, depth: d ? +d[1] : 0, pv };
  if (sc[1] === 'cp') info.cp = +sc[2]; else info.mate = +sc[2];
  return info;
}

/* Pontuação de quem joga → centipeões do ponto de vista das BRANCAS.
   Mate em N vira ±(99999 - N*10): continua > 90000 e preserva "mate em N". `mate 0` = quem joga já está mate. */
function toWhiteScore(info, whiteToMove) {
  const w = whiteToMove ? 1 : -1;
  if (info.mate !== undefined) {
    const n = Math.abs(info.mate);
    return w * (info.mate > 0 ? 1 : -1) * (MATE_SCORE - n * 10);
  }
  return w * info.cp;
}

class StockfishEngine {
  /* opts.env: variáveis extras do processo filho (no Electron: {ELECTRON_RUN_AS_NODE:'1'})
     opts.hash: MB de hash (padrão 32).  opts.enginePath: outro script UCI (só para testes).
     opts.deterministic: Threads 1 + ucinewgame logo depois de subir (revisão de partidas: nada de estado herdado). */
  constructor(opts = {}) {
    this.env = Object.assign({}, process.env, opts.env || {});
    this.enginePath = opts.enginePath || null;
    this.child = null;
    this.ready = null;      // Promise enquanto o engine inicializa
    this.waiters = [];      // {test(line)->bool, resolve}
    this.active = null;     // busca em andamento
    this.chain = Promise.resolve();
    this.buf = '';
    this.sink = null;       // recebe cada linha do engine durante uma análise (linhas "info")
    this.deadReason = null; // por que o processo foi descartado (vira a mensagem do erro da busca interrompida)
    this.deterministic = !!opts.deterministic;
    this.hash = Math.min(256, Math.max(1, Math.round(+opts.hash) || 32));   // MB de tabela de hash
  }

  _send(cmd) { if (this.child && this.child.stdin.writable) this.child.stdin.write(cmd + '\n'); }

  _onLine(line) {
    line = line.trim();
    if (!line) return;
    if (this.sink) this.sink(line);
    for (let i = 0; i < this.waiters.length; i++) {
      if (this.waiters[i].test(line)) { const w = this.waiters.splice(i, 1)[0]; w.resolve(line); return; }
    }
  }

  _waitFor(re, ms) {
    return new Promise((resolve, reject) => {
      const w = { test: l => re.test(l), resolve: l => { clearTimeout(t); resolve(l); } };
      const t = setTimeout(() => {
        const i = this.waiters.indexOf(w); if (i >= 0) this.waiters.splice(i, 1);
        reject(new Error('stockfish: timeout esperando ' + re));
      }, ms);
      this.waiters.push(w);
    });
  }

  _start() {
    if (this.ready) return this.ready;
    const child = spawn(process.execPath, [this.enginePath || enginePath()], { stdio: 'pipe', env: this.env });
    this.child = child;
    this.buf = '';
    // Processo antigo (já descartado) não pode mexer no estado do novo: ignora tudo que não for do child atual.
    child.stdout.on('data', d => {
      if (this.child !== child) return;
      this.buf += d.toString();
      const lines = this.buf.split('\n'); this.buf = lines.pop();
      lines.forEach(l => this._onLine(l));
    });
    child.stderr.on('data', () => {});
    child.on('error', () => { if (this.child === child) this._reset(); });
    child.on('exit', () => { if (this.child === child) this._reset(); });
    this.ready = (async () => {
      this._send('uci');
      await this._waitFor(/^uciok/, 15000);
      this._send('setoption name Hash value ' + this.hash);
      if (this.deterministic) { this._send('setoption name Threads value 1'); this._send('ucinewgame'); }
      this._send('isready');
      await this._waitFor(/^readyok/, 15000);
    })().catch(err => { this._reset(); throw err; });
    return this.ready;
  }

  _reset(reason) {
    const child = this.child;
    this.deadReason = reason || null;
    this.child = null; this.ready = null; this.buf = '';
    this.waiters.splice(0).forEach(w => w.resolve('__dead__'));
    if (child) { try { child.kill(); } catch (e) {} }
  }

  /* req: {startFen, moves:['e2e4',...], elo:number|null, movetime:ms}  →  Promise<{uci}> */
  bestMove(req) {
    const v = validateRequest(req);
    if (v) return Promise.reject(new Error(v));
    const movetime = Math.min(10000, Math.max(20, Math.round(+req.movetime) || 1000));
    const elo = req.elo == null ? null : Math.min(3190, Math.max(1320, Math.round(+req.elo) || 1320));
    // Nova busca com outra ainda rodando (ex.: nova partida): o build single-thread só lê stdin quando a busca
    // termina, então "stop" não adianta — descartamos o processo (reinicia em ~0,4 s) em vez de esperar a busca antiga.
    if (this.active) this._reset('busca substituída');
    const run = () => this._run(req.startFen, req.moves, elo, movetime);
    const p = this.chain.then(run, run);
    this.chain = p.catch(() => {});
    return p;
  }

  async _run(startFen, moves, elo, movetime) {
    await this._start();
    if (elo == null) {
      this._send('setoption name UCI_LimitStrength value false');
    } else {
      this._send('setoption name UCI_LimitStrength value true');
      this._send('setoption name UCI_Elo value ' + elo);
    }
    this._send('setoption name MultiPV value 1');
    this._send('position fen ' + startFen + (moves.length ? ' moves ' + moves.join(' ') : ''));
    this.active = true;
    try {
      this._send('go movetime ' + movetime);
      const line = await this._waitFor(/^bestmove|^__dead__$/, movetime + 8000);
      if (line === '__dead__') throw new Error('stockfish ' + (this.deadReason || 'encerrou'));
      const m = /^bestmove\s+(\S+)/.exec(line);
      if (!m || m[1] === '(none)' || !UCI_RE.test(m[1])) throw new Error('sem lance: ' + line);
      return { uci: m[1] };
    } catch (err) {
      this._reset();   // engine travado/morto: recomeça limpo na próxima
      throw err;
    } finally {
      this.active = null;
    }
  }

  /* req: {startFen, moves, movetime:ms | depth:1..24, multipv:1..5}
     depth (profundidade fixa, `go depth N`) tem prioridade sobre movetime e é reproduzível; o timeout de segurança cresce com ela.
     → Promise<{depth, lines:[{uci, pv:[uci...], cp, depth}]}>  (melhor linha primeiro).
     `cp` é SEMPRE do ponto de vista das brancas (convenção do app); mate vira ±(99999 - N*10). Sem limite de força. */
  analyze(req) {
    const v = validateRequest(req);
    if (v) return Promise.reject(new Error(v));
    const movetime = Math.min(10000, Math.max(20, Math.round(+req.movetime) || 1000));
    const multipv = Math.min(5, Math.max(1, Math.round(+req.multipv) || 1));
    const depth = req.depth == null ? null : Math.min(MAX_DEPTH, Math.max(1, Math.round(+req.depth) || 1));
    if (this.active) this._reset('busca substituída');   // mesma razão do bestMove: "stop" não funciona no build single-thread
    const run = () => this._analyze(req.startFen, req.moves, movetime, multipv, depth);
    const p = this.chain.then(run, run);
    this.chain = p.catch(() => {});
    return p;
  }

  async _analyze(startFen, moves, movetime, multipv, depth) {
    await this._start();
    const whiteToMove = sideToMove(startFen, moves.length) === 'w';
    const byPv = new Map();
    this.sink = line => {
      const info = parseInfoLine(line);
      if (!info) return;
      const old = byPv.get(info.multipv);
      if (!old || info.depth >= old.depth) byPv.set(info.multipv, info);
    };
    this._send('setoption name UCI_LimitStrength value false');
    this._send('setoption name MultiPV value ' + multipv);
    this._send('position fen ' + startFen + (moves.length ? ' moves ' + moves.join(' ') : ''));
    this.active = true;
    try {
      this._send(depth ? 'go depth ' + depth : 'go movetime ' + movetime);
      const line = await this._waitFor(/^bestmove|^__dead__$/, depth ? depthTimeout(depth) : movetime + 8000);
      if (line === '__dead__') throw new Error('stockfish ' + (this.deadReason || 'encerrou'));
      const lines = [...byPv.keys()].sort((a, b) => a - b).map(k => {
        const i = byPv.get(k);
        return { uci: i.pv[0], pv: i.pv.slice(0, 8), cp: toWhiteScore(i, whiteToMove), depth: i.depth };
      });
      if (!lines.length) throw new Error('sem avaliação: ' + line);
      return { depth: lines[0].depth, lines };
    } catch (err) {
      this._reset();
      throw err;
    } finally {
      this.sink = null;
      this.active = null;
    }
  }

  /* Sobe o processo e deixa o engine pronto (uci/readyok) sem buscar nada: o primeiro pedido real não paga a inicialização. */
  warm() { return this._start(); }

  dispose() { this._reset(); }
}

/* As instâncias do app. O build single-thread não aceita "stop" durante a busca, então cada pedido novo descarta a
   busca em curso da MESMA instância; por isso cada uso tem a sua:
     play     → lances do bot
     evaluate → barra de avaliação / gráfico (roda após cada lance)
     hint     → botão "mostrar melhor jogada" (pedidos com purpose:'hint'); aquecida na abertura, nunca disputa com a avaliação.
     review   → análise de partidas (purpose:'review', profundidade fixa). Criada SOB DEMANDA, com processo novo (Threads 1,
                Hash fixo, ucinewgame) e descartada por endReview() ao terminar/cancelar; nunca é derrubada pelas outras.
   `make` existe só para os testes (engine falso). */
function createPool(env, make = o => new StockfishEngine(o)) {
  const play = make({ env });
  const evaluate = make({ env, hash: 8 });
  const hint = make({ env, hash: 8 });
  let review = null;
  const pool = {
    play, evaluate, hint,
    get review() { return review; },
    bestMove: req => play.bestMove(req),
    analyze: req => {
      if (req && req.purpose === 'review') {
        if (!review) review = make({ env, hash: REVIEW_HASH_MB, deterministic: true });
        return review.analyze(req);
      }
      return (req && req.purpose === 'hint' ? hint : evaluate).analyze(req);
    },
    endReview() { if (review) { const r = review; review = null; r.dispose(); } },
    warmHint: () => hint.warm(),
    dispose() { play.dispose(); evaluate.dispose(); hint.dispose(); pool.endReview(); }
  };
  return pool;
}

module.exports = { StockfishEngine, createPool, enginePath, parseInfoLine, toWhiteScore, sideToMove, depthTimeout, MAX_DEPTH };
