const { contextBridge, ipcRenderer } = require('electron');

// Ponte mínima e segura: a página só consegue pedir "melhor lance" e "análise" — nada de Node/Electron exposto.
contextBridge.exposeInMainWorld('stockfish', {
  bestMove: (req) => ipcRenderer.invoke('stockfish:best-move', req),
  analyze: (req) => ipcRenderer.invoke('stockfish:analyze', req)
});
