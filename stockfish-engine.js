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

class StockfishEngine {
  /* opts.env: variáveis extras do processo filho (no Electron: {ELECTRON_RUN_AS_NODE:'1'}) */
  constructor(opts = {}) {
    this.env = Object.assign({}, process.env, opts.env || {});
    this.child = null;
    this.ready = null;      // Promise enquanto o engine inicializa
    this.waiters = [];      // {test(line)->bool, resolve}
    this.active = null;     // busca em andamento
    this.chain = Promise.resolve();
    this.buf = '';
  }

  _send(cmd) { if (this.child && this.child.stdin.writable) this.child.stdin.write(cmd + '\n'); }

  _onLine(line) {
    line = line.trim();
    if (!line) return;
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
    const child = spawn(process.execPath, [enginePath()], { stdio: 'pipe', env: this.env });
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
      this._send('setoption name Hash value 32');
      this._send('isready');
      await this._waitFor(/^readyok/, 15000);
    })().catch(err => { this._reset(); throw err; });
    return this.ready;
  }

  _reset() {
    const child = this.child;
    this.child = null; this.ready = null; this.buf = '';
    this.waiters.splice(0).forEach(w => w.resolve('__dead__'));
    if (child) { try { child.kill(); } catch (e) {} }
  }

  /* req: {startFen, moves:['e2e4',...], elo:number|null, movetime:ms}  →  Promise<{uci}> */
  bestMove(req) {
    if (!req || typeof req.startFen !== 'string' || !FEN_RE.test(req.startFen)) return Promise.reject(new Error('FEN inválida'));
    if (!Array.isArray(req.moves) || req.moves.length > 600 || !req.moves.every(m => typeof m === 'string' && UCI_RE.test(m))) {
      return Promise.reject(new Error('lances inválidos'));
    }
    const movetime = Math.min(10000, Math.max(20, Math.round(+req.movetime) || 1000));
    const elo = req.elo == null ? null : Math.min(3190, Math.max(1320, Math.round(+req.elo) || 1320));
    // Nova busca com outra ainda rodando (ex.: nova partida): o build single-thread só lê stdin quando a busca
    // termina, então "stop" não adianta — descartamos o processo (reinicia em ~0,4 s) em vez de esperar a busca antiga.
    if (this.active) this._reset();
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
    this._send('position fen ' + startFen + (moves.length ? ' moves ' + moves.join(' ') : ''));
    this.active = true;
    try {
      this._send('go movetime ' + movetime);
      const line = await this._waitFor(/^bestmove|^__dead__$/, movetime + 8000);
      if (line === '__dead__') throw new Error('stockfish encerrou');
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

  dispose() { this._reset(); }
}

module.exports = { StockfishEngine, enginePath };
