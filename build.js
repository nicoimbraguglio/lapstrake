/* Puts lapstrake.js inside the demo so it opens from a single file. Run: node demo/build.js */
const fs = require('fs'),
  p = require('path'),
  d = f => p.join(__dirname, f);
fs.writeFileSync(
  d('index.html'),
  fs
    .readFileSync(d('demo.src.html'), 'utf8')
    .replace('/*PLANK*/', () =>
      fs.readFileSync(d('../lapstrake.js'), 'utf8').replace(/<(\/?script)/gi, '<\\$1'),
    ),
);
