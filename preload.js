const { contextBridge, ipcRenderer } = require('electron');

// Ponte mínima e segura: a página só consegue pedir "melhor lance" — nada de Node/Electron exposto.
contextBridge.exposeInMainWorld('stockfish', {
  bestMove: (req) => ipcRenderer.invoke('stockfish:best-move', req)
});
