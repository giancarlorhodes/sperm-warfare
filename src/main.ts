import { createRenderer, type GameRenderer } from './render/renderer';
import { createHud } from './ui/hud';

/** Entry point: wiring only. Simulation, input and loop are connected in Phase 1B/1C. */
async function main(): Promise<void> {
  const gameEl = document.getElementById('game');
  const hudEl = document.getElementById('hud');
  if (!gameEl || !hudEl) throw new Error('Missing #game or #hud element in index.html');

  const hud = createHud(hudEl, __BUILD_ID__);

  let renderer: GameRenderer;
  try {
    renderer = await createRenderer(gameEl);
  } catch (err) {
    console.error(err);
    hud.showError(
      'Could not start WebGL. Try an up-to-date desktop browser with hardware acceleration enabled.',
    );
    return;
  }

  // Dev only: tear down on hot reload so canvases and GPU resources don't stack up.
  import.meta.hot?.dispose(() => renderer.destroy());
}

void main();
