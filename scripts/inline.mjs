/** Folds the built script and stylesheet into one HTML file that opens without a server. */
import { readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';

const dir = new URL('../dist-single/', import.meta.url);
const assets = new URL('assets/', dir);
const read = (ext) => readdirSync(assets).filter((f) => f.endsWith(ext)).map((f) => readFileSync(new URL(f, assets), 'utf8')).join('\n');
const js = read('.js').replaceAll('</script', '<\\/script');
const css = read('.css');
const html = readFileSync(new URL('index.html', dir), 'utf8')
  .replace(/\s*<script type="module"[^>]*><\/script>/, '')
  .replace(/\s*<link rel="stylesheet"[^>]*>/, '')
  .replace('</head>', () => `<style>${css}</style>\n</head>`)
  .replace('</body>', () => `<script type="module">${js}</script>\n</body>`);
writeFileSync(new URL('solar-frontier.html', dir), html);
rmSync(assets, { recursive: true });
rmSync(new URL('index.html', dir));
console.log(`dist-single/solar-frontier.html  ${(html.length / 1024).toFixed(0)} kB`);
