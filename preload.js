const { contextBridge, ipcRenderer } = require('electron');

// Ponte mínima e segura: a página só consegue pedir "melhor lance", "análise" e encerrar a revisão — nada de Node/Electron exposto.
contextBridge.exposeInMainWorld('stockfish', {
  bestMove: (req) => ipcRenderer.invoke('stockfish:best-move', req),
  analyze: (req) => ipcRenderer.invoke('stockfish:analyze', req),
  endReview: () => ipcRenderer.invoke('stockfish:end-review')
});
