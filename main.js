const { app, BrowserWindow } = require('electron');
const path = require('path');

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
      contextIsolation: true,    // a página não enxerga APIs internas do Electron
      nodeIntegration: false     // o jogo roda 100% como página web, sem Node
    }
  });

  // O app inteiro (regras, bot, livro e UI) vive em app/index.html.
  win.loadFile(path.join(__dirname, 'app', 'index.html'));
}

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    // macOS: reabre a janela ao clicar no ícone do Dock.
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

// Fecha o app ao fechar a última janela (exceto no macOS, que segue o padrão do sistema).
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});