/**
 * B.1 panel (DOM). Built once; update() writes text only
 * when it changed. Reuses the legacy panel CSS (ensureStyle). Bottom right,
 * above the control bar, away from the Cyan spawn. Collapsible; compact
 * below B1_VISUALS.compactBelowPx.
 */
import { B1_VISUALS } from '../../../config/blockers-b1';
import { ensureStyle } from '../panel';
import type { B1View } from './b1-core';

export interface B1PanelCallbacks {
  morph(): void;
  selectReady(): void;
  cancel(): void;
  resume(): void;
}

export interface B1Panel {
  readonly root: HTMLElement;
  update(v: B1View): void;
  setBottom(px: number): void;
  destroy(): void;
}

const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls = '',
  text = '',
): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};

export interface B1GuideFacts {
  radius: number;
  lifetimeSeconds: number;
  freezeSeconds: number;
  escapeSeconds: number;
  exclusion: number;
  capPercent: number;
}

export function b1GuideItems(f: B1GuideFacts): string[] {
  return [
    'Drag-select a few Racers and press B. About 1 s later (if not crowded) they become hexagons: Ready Blockers. They stay where they are.',
    `Press Q (Select Ready) and move the mouse ahead of Amber. The cyan circle is the field (radius ${f.radius}); it reaches through tissue.`,
    `Right-click once: one Blocker teleports there and freezes every Amber swimmer that enters for ${f.freezeSeconds} s. The field lasts ${f.lifetimeSeconds} s, then the Blocker is gone.`,
    `A thawed swimmer is immune for ${f.escapeSeconds} s, and a field never catches the same swimmer twice. Your own swimmers are never frozen.`,
    `Red ✕ = not allowed (for example within ${Math.round(f.exclusion)} of the egg); nothing is spent.`,
    `Esc returns to Racer control. Blockers are limited to ${f.capPercent}% of your army per match (Squad: 3) and never come back. H (Hold) is not used here. At 0.5× speed real times double.`,
  ];
}

export function b1GuideNote(f: B1GuideFacts): HTMLElement {
  ensureStyle();
  const box = el('div', 'bp-guide');
  box.appendChild(el('h3', '', 'Blockers B.1: teleport + freeze'));
  const ol = el('ol');
  for (const item of b1GuideItems(f)) ol.appendChild(el('li', '', item));
  box.appendChild(ol);
  return box;
}

export function createB1Panel(cb: B1PanelCallbacks): B1Panel {
  ensureStyle();
  const root = el('section', 'bp-panel');
  root.style.width = `${B1_VISUALS.widthPx}px`;
  root.setAttribute('aria-label', 'Blockers B.1 prototype');
  const head = el('div', 'bp-head');
  head.appendChild(el('span', 'bp-title', 'BLOCKERS B.1'));
  head.appendChild(el('span', 'bp-badge', 'Blockers beta'));
  const collapse = el('button', '', '–');
  collapse.addEventListener('mousedown', (e) => e.preventDefault());
  collapse.title = 'Collapse';
  collapse.addEventListener('click', () => {
    const c = root.classList.toggle('bp-collapsed');
    collapse.textContent = c ? '+' : '–';
  });
  head.appendChild(collapse);
  root.appendChild(head);

  const body = el('div', 'bp-body');
  const mode = el('div', 'bp-row');
  mode.setAttribute('data-b1', 'mode');
  const next = el('div', 'bp-next');
  const btns = el('div', 'bp-btns');
  const mk = (key: string, label: string, fn: () => void): HTMLButtonElement => {
    const b = el('button');
    const k = el('kbd', '', key);
    b.appendChild(k);
    b.appendChild(document.createTextNode(label));
    // A mouse press must not move focus here: Space would then press this
    // button instead of pausing. Keyboard (Tab) focus still works.
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', () => {
      if (b.getAttribute('aria-disabled') === 'true') return;
      fn();
    });
    return b;
  };
  const bMorph = mk('B', 'Morph', cb.morph);
  const bReady = mk('Q', 'Ready', cb.selectReady);
  const bCancel = mk('Esc', 'Cancel', cb.cancel);
  const bResume = mk('A', 'Resume', cb.resume);
  btns.append(bMorph, bReady, bCancel, bResume);
  const army = el('div', 'bp-row bp-army');
  const blockers = el('div', 'bp-row bp-army');
  const conv = el('div', 'bp-row bp-dim bp-army');
  const enemy = el('div', 'bp-row bp-other');
  const msg = el('div', 'bp-msg');
  msg.setAttribute('aria-live', 'polite');
  const lastMorph = el('div', 'bp-row bp-dim bp-other');
  const lastDeploy = el('div', 'bp-row bp-dim bp-other');
  body.append(mode, next, btns, army, blockers, conv, enemy, msg, lastMorph, lastDeploy);
  root.appendChild(body);
  document.body.appendChild(root);

  const set = (e: HTMLElement, text: string): void => {
    if (e.textContent !== text) e.textContent = text;
  };
  const enable = (b: HTMLButtonElement, on: boolean): void => {
    const v = on ? 'false' : 'true';
    if (b.getAttribute('aria-disabled') !== v) b.setAttribute('aria-disabled', v);
  };
  const onResize = (): void => {
    root.classList.toggle('bp-compact', window.innerWidth < B1_VISUALS.compactBelowPx);
  };
  window.addEventListener('resize', onResize);
  onResize();

  return {
    root,
    update(v) {
      let m: string;
      if (v.closed) m = 'Mode: match over';
      else if (v.mode === 'aiming')
        m = `Mode: AIMING — ${v.group} Ready in group, next #${v.nextId}`;
      else if (v.mode === 'exhausted')
        m = 'Mode: EXHAUSTED — 0 Ready in group (right-click does nothing)';
      else m = `Mode: Racers (${v.selected} selected)`;
      set(mode, m);
      set(next, `Next: ${v.next}`);
      const o = v.own;
      set(
        army,
        `Army ${o.original} (original) · Racers ${o.racers} (can win) — ${o.frozen} frozen`,
      );
      set(
        blockers,
        `Ready ${o.ready}${v.queuedDeploys ? ` (${v.queuedDeploys} queued)` : ''} · Active fields ${o.active}${v.soonestField ? ` (${v.soonestField})` : ''} · Spent ${o.spent} · Transforming ${o.transforming}`,
      );
      set(conv, `Conversions left ${v.conversionsLeft} of ${o.cap} (this match)`);
      set(
        enemy,
        `Amber frozen now ${v.enemy.frozen}${v.soonestThaw ? ` (soonest thaw ${v.soonestThaw})` : ''} · Unique Amber caught ${v.enemyUniqueCaught}`,
      );
      set(msg, v.message);
      set(lastMorph, v.lastMorph ? `Last: ${v.lastMorph}` : '');
      set(lastDeploy, v.lastDeploy ? `Last: ${v.lastDeploy}` : '');
      enable(bMorph, v.morphEnabled);
      enable(bReady, v.readyEnabled);
      enable(bCancel, v.cancelEnabled);
      enable(bResume, v.resumeEnabled);
    },
    setBottom(px) {
      const s = `${px}px`;
      if (root.style.bottom !== s) root.style.bottom = s;
    },
    destroy() {
      window.removeEventListener('resize', onResize);
      root.remove();
    },
  };
}
