/* Remonta o app num texto só (CSS e JS de volta no HTML, na ordem das tags), para os testes extraírem trechos. */
const fs = require('fs');
const path = require('path');
const APP = path.join(__dirname, '..', 'app');
const read = p => fs.readFileSync(path.join(APP, p), 'utf8');

module.exports = () => read('index.html')
  .replace(/<link rel="stylesheet" href="([^"]+)">/g, (_, p) => '<style>\n' + read(p) + '</style>')
  .replace(/(?:<script src="[^"]+"><\/script>\n?)+/g, block =>
    '<script>\n' + [...block.matchAll(/src="([^"]+)"/g)].map(m => read(m[1])).join('') + '</script>\n');
