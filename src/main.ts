import { buildMatchConfig } from './config';
import { createArenaLayer } from './render/arena-layer';
import { createEggLayer } from './render/egg-layer';
import { createRenderer, type GameRenderer } from './render/renderer';
import { createSwarmLayer } from './render/swarm-layer';
import { createMatch } from './sim';
import { createHud } from './ui/hud';

/** Entry point: wiring only. The fixed-step loop arrives in Phase 1B.2. */
async function main(): Promise<void> {
  const gameEl = document.getElementById('game');
  const hudEl = document.getElementById('hud');
  if (!gameEl || !hudEl) throw new Error('Missing #game or #hud element in index.html');

  const hud = createHud(hudEl, __BUILD_ID__);

  const config = buildMatchConfig();
  const world = createMatch(config, config.sim.defaultSeed);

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

  const swarm = createSwarmLayer(world);
  renderer.world.addChild(
    createArenaLayer(world.arena),
    swarm.container,
    createEggLayer(world.arena),
  );
  swarm.sync(world, 1);

  // Dev only: tear down on hot reload so canvases and GPU resources don't stack up.
  import.meta.hot?.dispose(() => {
    swarm.destroy();
    renderer.destroy();
  });
}

void main();
