import './hud.css';

/**
 * Minimal DOM HUD. Later phases add counts, FPS and tick timings, updated at a
 * throttled rate (~5 Hz) to avoid per-frame layout work.
 */
export interface Hud {
  showError(message: string): void;
  /** One-line status text (interim; the full stats panel arrives in Phase 1B.4). */
  setStatus(text: string): void;
}

export function createHud(root: HTMLElement, buildId: string): Hud {
  root.replaceChildren();
  const title = document.createElement('div');
  title.className = 'title';
  title.textContent = 'Sperm Warfare';
  const build = document.createElement('div');
  build.className = 'muted';
  build.textContent = `build ${buildId}`;
  const status = document.createElement('div');
  status.className = 'muted';
  root.append(title, build, status);

  return {
    setStatus(text) {
      if (status.textContent !== text) status.textContent = text;
    },
    showError(message) {
      const el = document.createElement('div');
      el.className = 'error';
      el.textContent = message;
      root.append(el);
    },
  };
}
