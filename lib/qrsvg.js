'use strict';
// QR code → SVG (no dependencies). Uses Kazuhiko Arase's MIT-licensed QR encoder in ./qr.
const QRCode = require('./qr');
const Level = require('./qr/QRErrorCorrectLevel');

function qrSvg(text, { margin = 2, dark = '#0F172A', light = '#FFFFFF' } = {}) {
  const qr = new QRCode(-1, Level.M);
  qr.addData(String(text));
  qr.make();
  const n = qr.getModuleCount();
  const size = n + margin * 2;
  let d = '';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + margin} ${r + margin}h1v1h-1z`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" role="img" aria-label="QR code"><rect width="${size}" height="${size}" fill="${light}"/><path d="${d}" fill="${dark}"/></svg>`;
}
module.exports = { qrSvg };
