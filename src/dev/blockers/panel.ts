/**
 * Blockers prototype panel (DOM, development only). A fixed element set built
 * once; update() writes text only when it changed. Docked at the bottom
 * right, above the control bar, away from the Cyan spawn (bottom left) and
 * the guide (left). Collapsible; compact below PROTOTYPE_HUD.compactBelowPx.
 */
import { PROTOTYPE_HUD } from '../../config/blockers-prototype';
import type { PanelView } from './core';

export interface PanelCallbacks {
  morph(): void;
  hold(): void;
  resume(): void;
}

export interface GuideFacts {
  morphSeconds: number;
  holdSeconds: number;
  cooldownSeconds: number;
  capPercent: number;
  minRacers: number;
  speedPercent: number;
}

export interface Panel {
  readonly root: HTMLElement;
  update(v: PanelView): void;
  /** Distance (CSS px) from the viewport bottom to sit above the control bar. */
  setBottom(px: number): void;
  setCardVisible(visible: boolean): void;
  destroy(): void;
}

const STYLE_ID = 'blockers-prototype-style';

const CSS = `
.bp-panel{position:fixed;right:10px;z-index:30;width:${PROTOTYPE_HUD.widthPx}px;max-width:calc(100vw - 20px);
  box-sizing:border-box;padding:8px 10px;border-radius:8px;background:rgba(6,16,28,.9);
  border:1px solid rgba(77,255,136,.45);color:#e6f4ff;font:12px/1.35 system-ui,sans-serif;
  box-shadow:0 4px 18px rgba(0,0,0,.45);pointer-events:auto}
.bp-head{display:flex;align-items:center;gap:6px;margin-bottom:4px}
.bp-title{font-weight:700;letter-spacing:.06em}
.bp-badge{font-size:10px;padding:1px 6px;border-radius:9px;background:#ffcf4d;color:#1a1400;font-weight:700}
.bp-head button{margin-left:auto;background:none;border:1px solid rgba(255,255,255,.3);color:#e6f4ff;
  border-radius:4px;min-width:22px;height:20px;cursor:pointer;font:inherit;padding:0 4px}
.bp-head button+button{margin-left:0}
.bp-row{margin:2px 0}.bp-dim{color:#9fb6c8}
.bp-btns{display:flex;gap:6px;margin:6px 0}
.bp-btns button{flex:1;padding:5px 4px;border-radius:5px;border:1px solid rgba(255,255,255,.35);
  background:#123049;color:#fff;font:600 12px system-ui,sans-serif;cursor:pointer}
.bp-btns button kbd{font:700 11px ui-monospace,monospace;background:rgba(255,255,255,.15);
  padding:0 4px;border-radius:3px;margin-right:4px}
.bp-btns button[aria-disabled="true"]{opacity:.45;cursor:not-allowed}
.bp-btns button:focus-visible,.bp-head button:focus-visible,.bp-card button:focus-visible{outline:2px solid #4dff88;outline-offset:1px}
.bp-msg{min-height:1.35em;color:#fff}
.bp-next{color:#4dff88;margin-top:4px}
.bp-card{margin-top:6px;padding:6px 8px;border-radius:6px;background:rgba(255,255,255,.06)}
.bp-card ul{margin:4px 0 6px;padding-left:16px}.bp-card li{margin:2px 0}
.bp-card button{padding:3px 10px;border-radius:4px;border:1px solid #4dff88;background:#123049;color:#fff;cursor:pointer}
.bp-panel.bp-compact .bp-army,.bp-panel.bp-compact .bp-other{display:none}
.bp-panel.bp-collapsed .bp-body{display:none}
.bp-guide{border:1px solid rgba(255,207,77,.6);border-radius:6px;padding:6px 8px;margin-bottom:8px}
.bp-guide h3{margin:0 0 4px;font-size:13px}
`;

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

export function ensureStyle(): void {
  if (document.getElementById(STYLE_ID)) return;
  const s = document.createElement('style');
  s.id = STYLE_ID;
  s.textContent = CSS;
  document.head.append(s);
}

/** First-use facts, from the live configuration (never hard-coded). */
export function cardItems(f: GuideFacts): string[] {
  return [
    'Goal: be the first army to touch the egg. Only Racers can win — Blockers never score.',
    `B turns selected Racers into Blockers: each one costs you a Racer. It takes about ${f.morphSeconds} s; a unit with no room to grow turns back into a Racer. At most ${f.capPercent}% of your army can be Blockers, and ${f.minRacers} Racer must remain.`,
    `Blockers are large, slow (${f.speedPercent}% speed) bodies that other swimmers must get around — yours included. Swimmers squeezed for too long are let through.`,
    `H holds finished Blockers (solid discs) in place for ${f.holdSeconds} s. Then they rest for ${f.cooldownSeconds} s before they can Hold again. Racers and transforming units never Hold.`,
    'Right-click repositions (ends a Hold). A releases: Blockers stay Blockers and guard where they stand.',
    'This is an experiment: Blockers are not proven to help. Tell us what you find.',
  ];
}

/** Guide insert (first-use introduction): clarifies that B and H work in this local prototype. */
export function guideNote(f: GuideFacts): HTMLElement {
  const box = el('section', 'bp-guide');
  box.append(el('h3', '', 'Blockers — local prototype'));
  const ul = el('ul');
  for (const t of [
    `B: Morph selected Racers into Blockers. H: Hold finished Blockers for ${f.holdSeconds} s. A: release. Right-click: move or reposition.`,
    ...cardItems(f),
  ]) {
    ul.append(el('li', '', t));
  }
  box.append(ul);
  box.append(
    el(
      'p',
      'fine',
      'In this local prototype B and H are active; the "Hold (H) comes in later checkpoints" note below refers to the public game.',
    ),
  );
  return box;
}

export function createPanel(cb: PanelCallbacks, facts: GuideFacts): Panel {
  ensureStyle();
  const root = el('aside', 'bp-panel');
  root.setAttribute('aria-label', 'Blockers prototype controls');
  const head = el('div', 'bp-head');
  const helpBtn = el('button', '', '?');
  helpBtn.type = 'button';
  helpBtn.title = 'Show or hide the Blockers introduction';
  helpBtn.setAttribute('aria-label', 'Blockers introduction');
  const foldBtn = el('button', '', '–');
  foldBtn.type = 'button';
  foldBtn.title = 'Collapse or expand this panel';
  foldBtn.setAttribute('aria-label', 'Collapse Blockers panel');
  foldBtn.setAttribute('aria-expanded', 'true');
  head.append(
    el('span', 'bp-title', 'BLOCKERS'),
    el('span', 'bp-badge', 'Local prototype'),
    helpBtn,
    foldBtn,
  );

  const bodyEl = el('div', 'bp-body');
  const sel = el('div', 'bp-row');
  const elig = el('div', 'bp-row bp-dim');
  const btns = el('div', 'bp-btns');
  const mk = (key: string, label: string, fn: () => void): HTMLButtonElement => {
    const b = el('button');
    b.type = 'button';
    const k = el('kbd', '', key);
    b.append(k, document.createTextNode(label));
    b.addEventListener('click', fn);
    return b;
  };
  const morphBtn = mk('B', 'Morph', () => cb.morph());
  const holdBtn = mk('H', 'Hold', () => cb.hold());
  const resumeBtn = mk('A', 'Release', () => cb.resume());
  btns.append(morphBtn, holdBtn, resumeBtn);
  const msg = el('div', 'bp-row bp-msg');
  msg.setAttribute('role', 'status');
  msg.setAttribute('aria-live', 'polite');
  const last = el('div', 'bp-row bp-dim');
  const other = el('div', 'bp-row bp-dim bp-other');
  const next = el('div', 'bp-row bp-next');
  const army = el('div', 'bp-row bp-dim bp-army');
  const card = el('div', 'bp-card');
  const ul = el('ul');
  for (const t of cardItems(facts)) ul.append(el('li', '', t));
  const gotIt = el('button', '', 'Got it');
  gotIt.type = 'button';
  card.append(el('strong', '', 'How Blockers work'), ul, gotIt);
  bodyEl.append(sel, elig, btns, msg, last, other, next, army, card);
  root.append(head, bodyEl);
  // Pointer input on the panel never reaches the battlefield.
  for (const type of ['pointerdown', 'pointerup', 'contextmenu'] as const) {
    root.addEventListener(type, (e) => e.stopPropagation());
  }
  document.body.append(root);

  const setCard = (v: boolean): void => {
    card.hidden = !v;
    helpBtn.setAttribute('aria-pressed', String(v));
  };
  // The first-use introduction is in the docked guide (open at the briefing);
  // the panel's ? shows the same facts on demand.
  setCard(false);
  helpBtn.addEventListener('click', () => setCard(card.hidden !== false));
  gotIt.addEventListener('click', () => setCard(false));
  foldBtn.addEventListener('click', () => {
    const collapsed = root.classList.toggle('bp-collapsed');
    foldBtn.textContent = collapsed ? '+' : '–';
    foldBtn.setAttribute('aria-expanded', String(!collapsed));
  });
  const onResize = (): void => {
    root.classList.toggle('bp-compact', window.innerWidth < PROTOTYPE_HUD.compactBelowPx);
  };
  window.addEventListener('resize', onResize);
  onResize();

  const texts = new Map<HTMLElement, string>();
  const put = (e: HTMLElement, t: string): void => {
    if (texts.get(e) === t) return;
    texts.set(e, t);
    e.textContent = t;
    e.hidden = t === '';
  };
  const state = (b: HTMLButtonElement, enabled: boolean, reason: string): void => {
    const v = String(!enabled);
    if (b.getAttribute('aria-disabled') !== v) b.setAttribute('aria-disabled', v);
    if (b.title !== reason) b.title = reason;
  };

  return {
    root,
    update(v) {
      put(
        sel,
        v.selected === 0
          ? 'Nothing selected.'
          : `Selected ${v.selected}: Racers ${v.racers} · Transforming ${v.transforming} · Blockers ${v.blockers}${v.holding ? ` (holding ${v.holding})` : ''}`,
      );
      put(
        elig,
        `Can Hold now: ${v.canHold}${v.recharging ? ` · Recharging ${v.recharging}${v.rechargeText ? ` (ready in ${v.rechargeText})` : ''}` : ''} · Blocker room: ${v.room} of ${v.cap}`,
      );
      state(morphBtn, v.morphEnabled, v.morphReason);
      state(holdBtn, v.holdEnabled, v.holdReason);
      state(
        resumeBtn,
        v.resumeEnabled,
        v.resumeEnabled
          ? 'Release the selection’s orders (A)'
          : v.frozen
            ? 'Match over'
            : 'Select swimmers first',
      );
      put(msg, v.message);
      put(last, v.lastOrder ? `Last order — ${v.lastOrder}` : '');
      put(other, v.otherOrder);
      put(next, `Next: ${v.next}`);
      put(
        army,
        `Army: Blockers ${v.armyBlockers} · Transforming ${v.armyTransforming} · Holding ${v.armyHolding}`,
      );
    },
    setBottom(px) {
      const b = `${Math.round(px)}px`;
      if (root.style.bottom !== b) root.style.bottom = b;
    },
    setCardVisible: setCard,
    destroy() {
      window.removeEventListener('resize', onResize);
      root.remove();
    },
  };
}
