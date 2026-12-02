const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const { StockfishEngine } = require('./stockfish-engine');

// Stockfish roda em processos filhos (o próprio Electron em modo Node) — não trava a janela.
// Duas instâncias independentes: o build single-thread não aceita "stop" durante a busca, então cada pedido novo
// descarta a busca em curso da MESMA instância. Separando, a análise (barra de avaliação / dica) nunca derruba o
// lance do bot, nem o contrário. A de análise usa Hash pequeno para não pesar na memória/CPU.
const env = { ELECTRON_RUN_AS_NODE: '1' };
const engine = new StockfishEngine({ env });                   // joga (bot)
const analysisEngine = new StockfishEngine({ env, hash: 8 });  // analisa (avaliação e melhor jogada)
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
  return engine.bestMove(req);
});

ipcMain.handle('stockfish:analyze', (event, req) => {
  if (!mainWin || event.sender !== mainWin.webContents) throw new Error('remetente não autorizado');
  return analysisEngine.analyze(req);
});

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    // macOS: reabre a janela ao clicar no ícone do Dock.
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('will-quit', () => { engine.dispose(); analysisEngine.dispose(); });

// Fecha o app ao fechar a última janela (exceto no macOS, que segue o padrão do sistema).
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});