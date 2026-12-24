import { groundRadius } from './sim/Surface';
import '@fontsource/b612-mono/latin-400.css';
import '@fontsource/b612-mono/latin-700.css';
import './style.css';
import { loadScreenFont } from './cockpit/CockpitScreens';
import { loadFaces } from './cockpit/faces';
import { Engine } from './core/Engine';
import { el } from './ui/format';

const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
const ui = document.querySelector<HTMLElement>('#ui')!;
const params = new URLSearchParams(location.search);

const loading = el('div', 'loading', '', ui);
const label = el('div', '', 'Preparing the Solar System', loading);
const bar = el('i', '', '', el('div', 'bar', '', loading));

try {
  // ?textures=1024 halves planet detail for slow graphics hardware.
  const width = Number(params.get('textures')) || 2048;
  loadFaces();
  await loadScreenFont();
  const engine = await Engine.create(canvas, ui, width, (p, name) => {
    label.textContent = `Drawing ${name}`;
    bar.style.transform = `scaleX(${p})`;
  });
  loading.remove();
  // ?debug exposes the engine to the console and to browser tests.
  if (params.has('debug')) Object.assign(window, { engine, groundRadius });
  if (!params.has('hold')) engine.run();
} catch (error) {
  console.error(error);
  bar.parentElement!.remove();
  loading.classList.add('failed');
  const hasWebGL2 = !!document.createElement('canvas').getContext('webgl2');
  label.textContent = hasWebGL2
    ? `Solar Frontier could not start: ${error instanceof Error ? error.message : String(error)}`
    : 'Solar Frontier needs WebGL 2. Turn on hardware acceleration in your browser settings, or try a current version of Chrome, Edge, Firefox or Safari.';
}
