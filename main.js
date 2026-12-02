const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const { createPool } = require('./stockfish-engine');

// Stockfish roda em processos filhos (o próprio Electron em modo Node) — não trava a janela.
// Instâncias independentes (play, evaluate, hint e, sob demanda, review — veja createPool em stockfish-engine.js): o build single-thread não aceita "stop"
// durante a busca, então cada pedido novo descarta a busca em curso da MESMA instância. Separadas, o bot, a avaliação
// e a dica nunca derrubam uma à outra. A da dica é aquecida na abertura para o primeiro clique não pagar o processo frio.
const pool = createPool({ ELECTRON_RUN_AS_NODE: '1' });
let mainWin = null;

// Cria a janela principal do app.
function createWindow() {
  const win = new BrowserWindow({
    width: 1180,
    height: 820,
    minWidth: 860,
    minHeight: 640,
    backgroundColor: '#090c0a', // evita o flash branco antes do HTML carregar
    autoHideMenuBar: true,       // menu escondido (Alt abre no Windows/Linux)
    title: 'clube-de-xadrez',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'), // expõe só window.stockfish.bestMove()/analyze()
      contextIsolation: true,    // a página não enxerga APIs internas do Electron
      nodeIntegration: false     // o jogo roda 100% como página web, sem Node
    }
  });

  mainWin = win;
  win.on('closed', () => { if (mainWin === win) mainWin = null; });

  // O app inteiro (regras, bot, livro e UI) vive em app/index.html.
  win.loadFile(path.join(__dirname, 'app', 'index.html'));
}

// A página pede o lance; só aceitamos pedidos vindos da nossa janela.
ipcMain.handle('stockfish:best-move', (event, req) => {
  if (!mainWin || event.sender !== mainWin.webContents) throw new Error('remetente não autorizado');
  return pool.bestMove(req);
});

ipcMain.handle('stockfish:analyze', (event, req) => {
  if (!mainWin || event.sender !== mainWin.webContents) throw new Error('remetente não autorizado');
  return pool.analyze(req);
});

// Fim/cancelamento da análise de partidas: descarta o processo `review` (libera a memória).
ipcMain.handle('stockfish:end-review', (event) => {
  if (!mainWin || event.sender !== mainWin.webContents) throw new Error('remetente não autorizado');
  pool.endReview();
});

app.whenReady().then(() => {
  createWindow();
  pool.warmHint().catch(() => {});   // falhou? sobe sob demanda no primeiro clique (e a dica ainda tem o fallback)

  app.on('activate', () => {
    // macOS: reabre a janela ao clicar no ícone do Dock.
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('will-quit', () => pool.dispose());

// Fecha o app ao fechar a última janela (exceto no macOS, que segue o padrão do sistema).
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});