import './hud.css';
import { formatDistance } from '../app/distance-format';
import { formatSpeed, PLAYBACK_SPEEDS, type PlaybackSpeed } from '../config/demo';
import { PLAYABLE_PRESETS, PRESET_NAMES, type PresetName } from '../config/presets';
import type { RenderQualityName } from '../config/render';
import { parseSeed } from '../config/url';
import { defaultSettings, type DemoSettings } from '../app/settings';

/**
 * Player-facing HUD (plain DOM + CSS, no framework).
 *
 * - Every element is created once. update() runs at ~4 Hz and only writes
 *   text or attributes that actually changed, so normal frames cause no DOM
 *   allocation or layout work.
 * - The HUD reads a view model; it never touches the world. User intent goes
 *   out through the `on*` callbacks (the app decides what they do).
 * - Top and bottom bars reserve screen space: insets() reports their heights
 *   so the renderer fits the arena between them instead of underneath.
 */
export type UiAction =
  | 'togglePause'
  | 'restart'
  | 'newSeed'
  | 'toggleSettings'
  | 'toggleHelp'
  | 'toggleDebug'
  | 'toggleFullscreen';

export type DemoStatus = 'running' | 'paused' | 'observing' | 'complete';

export interface TeamView {
  population: number;
  swimming: number;
  arrived: number;
}

/** Player-match information (null in simulation mode). */
export interface MatchView {
  /** Paused at tick 0 before the first start. */
  briefing: boolean;
  /** Selected friendly swimmers. */
  selected: number;
  /** Friendly swimmers currently following a Move order. */
  ordered: number;
  /** Commands waiting for the match to resume. */
  queued: number;
  /**
   * Per team: straight-line distance (wu) from its nearest swimmer to touching
   * the membrane (-1: none swimming), or null when the indicator is off.
   */
  nearest: [number, number] | null;
}

export type { ResultView } from '../app/result-summary';
import type { ResultView } from '../app/result-summary';

export interface HudModel {
  teams: [TeamView, TeamView];
  match: MatchView | null;
  /** Elapsed simulated seconds. */
  elapsed: number;
  speed: PlaybackSpeed;
  status: DemoStatus;
  /** Seconds until the automatic restart, or null. */
  countdown: number | null;
  seed: number;
}

export interface DebugModel {
  buildId: string;
  seed: number;
  preset: PresetName;
  quality: RenderQualityName;
  totalUnits: number;
  swimming: number;
  orbiting: number;
  absorbed: number;
  fps: number;
  tickRate: number;
  tickAvg: number;
  tickP95: number;
  renderP95: number;
  dropped: number;
  fallbacks: number;
  /** Player-match order outcomes and command counters ('n/a' in simulation). */
  orders: string;
}

export interface HudCallbacks {
  onAction(action: UiAction): void;
  onSpeed(speed: PlaybackSpeed): void;
  /** The settings panel was opened (true) or closed (false). */
  onSettingsOpen(open: boolean): void;
  onApplySettings(next: DemoSettings): void;
  /** Generates a fresh seed for the settings draft. */
  randomSeed(): number;
}

export interface Hud {
  update(model: HudModel): void;
  updateDebug(model: DebugModel): void;
  setDebugVisible(visible: boolean): void;
  readonly debugVisible: boolean;
  openSettings(current: DemoSettings): void;
  closeSettings(): void;
  readonly settingsOpen: boolean;
  /**
   * Guide panel (help): docked at the left edge, non-modal. `focus` moves
   * keyboard focus into it (opened by ? or the Help button); automatic
   * opening (match briefing) leaves focus where it is.
   */
  setHelpVisible(visible: boolean, focus?: boolean): void;
  readonly helpVisible: boolean;
  /** Right edge (CSS px) of the open guide panel, or 0 when it is closed. */
  guideRight(): number;
  /** Switches labels, help and controls between simulation and player match. */
  confirmPlayerName(): boolean;
  setMode(mode: 'simulation' | 'match'): void;
  /** Match result banner, or null to hide it. */
  showResult(result: ResultView | null): void;
  readonly resultVisible: boolean;
  /** Closes the topmost open panel. Returns false if nothing was open. */
  closeTop(): boolean;
  /** Heights (CSS px) of the top and bottom bars. */
  insets(): { top: number; bottom: number };
  showError(message: string): void;
}

const TEAM_NAMES = ['Cyan', 'Amber'] as const;
/** Settings labels for the playable presets: ["100", "Tactical · Default"]. */
const presetLabel = (p: PresetName): [string, string] => [
  PLAYABLE_PRESETS[p].perTeam.toLocaleString('en-US'),
  p === 'tactical' ? `${PRESET_NAMES[p]} · Default` : PRESET_NAMES[p],
];
const STATUS_TEXT: Record<DemoStatus, string> = {
  running: 'Running',
  paused: 'Paused',
  observing: 'Observing',
  complete: 'Cycle complete',
};

type Attrs = Record<string, string>;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  text = '',
  attrs: Attrs = {},
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text) e.textContent = text;
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
}

/** Text node writer that skips unchanged values. */
function setText(e: HTMLElement, text: string): void {
  if (e.textContent !== text) e.textContent = text;
}

function fmtInt(n: number): string {
  return n.toLocaleString('en-US');
}

function fmtTime(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`;
}

function fmtSpeed(s: number): string {
  return formatSpeed(s);
}

export function createHud(root: HTMLElement, cb: HudCallbacks): Hud {
  root.replaceChildren();
  root.classList.add('hud');

  // ---------------------------------------------------------------- top bar
  const top = el('header', 'hud-top');
  const teamEls = TEAM_NAMES.map((name, t) => {
    const panel = el('section', `team team-${t}`, '', { 'aria-label': `${name} army` });
    const head = el('div', 'team-head');
    head.append(
      el('span', 'team-dot', '', { 'aria-hidden': 'true' }),
      el('span', 'team-name', name),
    );
    const pop = el('span', 'team-pop num');
    head.append(pop);
    const stats = el('div', 'team-stats');
    const swim = el('span', 'num');
    const arr = el('span', 'num');
    const s1 = el('span', 'stat', '', { title: 'Racers still swimming towards the egg' });
    s1.append(el('span', 'label', 'Swimming '), swim);
    const s2 = el('span', 'stat', '', {
      title: 'Racers that reached the egg (orbiting or absorbed)',
    });
    s2.append(el('span', 'label', 'Arrived '), arr);
    const sel = el('span', 'num');
    const s3 = el('span', 'stat sel-stat', '', { title: 'Your selected swimmers' });
    s3.append(el('span', 'label', 'Selected '), sel);
    s3.hidden = true;
    const near = el('span', 'num');
    const s4 = el('span', 'stat near-stat', '', {
      title:
        "Straight-line distance from this army's swimmer nearest to the egg to the membrane. Tissue can make the swim longer: nearest is not winning.",
    });
    s4.append(el('span', 'label', 'Nearest to egg '), near);
    s4.hidden = true;
    stats.append(s1, s2, s3, s4);
    const bar = el('div', 'team-bar', '', { 'aria-hidden': 'true' });
    const fill = el('div', 'team-bar-fill');
    bar.append(fill);
    panel.append(head, stats, bar);
    const you = el('span', 'you-badge', 'You', { title: 'You command this army' });
    you.hidden = true;
    head.insertBefore(you, pop);
    return { panel, pop, swim, arr, fill, lastFill: -1, s2, s3, sel, you, s4, near };
  });
  const player = el('input', 'player-name', '', {
    'aria-label': 'Cyan player name (required)',
    placeholder: 'Your name',
    maxlength: '20',
    required: '',
    autocomplete: 'off',
    dir: 'auto',
  });
  player.hidden = true;
  teamEls[0].you.before(player);
  teamEls[1].you.textContent = 'Autobot';
  teamEls[1].you.title = 'Autonomous opponent';
  player.addEventListener('input', () => player.setCustomValidity(''));
  player.addEventListener('keydown', (event) => {
    event.stopPropagation();
    if (event.key === 'Enter' && !event.isComposing && !event.repeat) {
      event.preventDefault();
      cb.onAction('togglePause');
    } else if (event.key === 'Escape') player.blur();
  });
  const center = el('div', 'hud-center');
  const title = el('h1', 'title', 'Sperm Warfare');
  const meta = el('div', 'meta');
  const mode = el('span', 'mode', 'Simulation', { title: 'Autonomous simulation mode' });
  const time = el('span', 'time num', '0:00.0', { title: 'Elapsed simulated time' });
  const speedChip = el('span', 'speed num', '1×', { title: 'Simulation speed' });
  meta.append(mode, time, speedChip);
  const status = el('div', 'status', 'Running', { role: 'status', 'aria-live': 'polite' });
  center.append(title, meta, status);
  top.append(teamEls[0].panel, center, teamEls[1].panel);

  // ------------------------------------------------------------- bottom bar
  const bottom = el('nav', 'hud-bottom', '', { 'aria-label': 'Simulation controls' });
  const button = (
    label: string,
    icon: string,
    key: string,
    action: UiAction,
  ): HTMLButtonElement => {
    const b = el('button', 'ctl', '', {
      type: 'button',
      'aria-label': label,
      title: `${label} (${key})`,
    });
    b.append(el('span', 'icon', icon, { 'aria-hidden': 'true' }), el('span', 'ctl-label', label));
    b.addEventListener('click', () => cb.onAction(action));
    return b;
  };
  const pauseBtn = button('Pause', '❚❚', 'Space', 'togglePause');
  const restartBtn = button('Restart', '↺', 'R', 'restart');
  const newSeedBtn = button('New seed', '⟳', 'N', 'newSeed');
  const speedGroup = el('div', 'speeds', '', {
    role: 'radiogroup',
    'aria-label': 'Simulation speed',
  });
  const speedBtns = PLAYBACK_SPEEDS.map((s) => {
    const b = el('button', 'speed-btn num', fmtSpeed(s), {
      type: 'button',
      role: 'radio',
      'aria-checked': 'false',
      tabindex: '-1',
      'aria-label': `Speed ${s} times`,
      title: `Simulation speed ${fmtSpeed(s)}`,
    });
    b.addEventListener('click', () => cb.onSpeed(s));
    speedGroup.append(b);
    return b;
  });
  // Radio group keyboard pattern: one tab stop (the checked speed), arrow keys
  // / Home / End move the selection and focus.
  speedGroup.addEventListener('keydown', (e) => {
    const k = speedBtns.indexOf(document.activeElement as HTMLButtonElement);
    if (k < 0) return;
    const last = speedBtns.length - 1;
    const next =
      e.key === 'ArrowRight' || e.key === 'ArrowDown'
        ? (k + 1) % speedBtns.length
        : e.key === 'ArrowLeft' || e.key === 'ArrowUp'
          ? (k + last) % speedBtns.length
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? last
              : -1;
    if (next < 0) return;
    e.preventDefault();
    cb.onSpeed(PLAYBACK_SPEEDS[next]);
    speedBtns[next].focus();
  });
  const settingsBtn = button('Settings', '⚙', 'S', 'toggleSettings');
  const helpBtn = button('Help', '?', '?', 'toggleHelp');
  const fullBtn = button('Fullscreen', '⛶', 'F', 'toggleFullscreen');
  const sep = (): HTMLElement => el('span', 'sep', '', { 'aria-hidden': 'true' });
  bottom.append(
    pauseBtn,
    restartBtn,
    newSeedBtn,
    sep(),
    speedGroup,
    sep(),
    settingsBtn,
    helpBtn,
    fullBtn,
  );
  if (!document.fullscreenEnabled) fullBtn.hidden = true;

  // --------------------------------------------------------- debug overlay
  const debug = el('aside', 'debug', '', { 'aria-label': 'Developer statistics' });
  debug.hidden = true;
  const debugRows: Record<keyof DebugModel, HTMLElement> = {} as Record<
    keyof DebugModel,
    HTMLElement
  >;
  const debugLabels: [keyof DebugModel, string][] = [
    ['buildId', 'build'],
    ['seed', 'seed'],
    ['preset', 'preset'],
    ['quality', 'quality'],
    ['totalUnits', 'units'],
    ['swimming', 'swimming'],
    ['orbiting', 'orbiting'],
    ['absorbed', 'absorbed'],
    ['fps', 'fps'],
    ['tickRate', 'ticks/s'],
    ['tickAvg', 'tick avg'],
    ['tickP95', 'tick p95'],
    ['renderP95', 'render cpu p95'],
    ['dropped', 'dropped ticks'],
    ['fallbacks', 'collision fallbacks'],
    ['orders', 'orders'],
  ];
  const dl = el('dl');
  for (const [key, label] of debugLabels) {
    const v = el('dd', 'num');
    dl.append(el('dt', '', label), v);
    debugRows[key] = v;
  }
  debug.append(el('div', 'panel-title', 'Developer · D to hide'), dl);

  // ------------------------------------------------------------- dialogs
  const makeDialog = (id: string, label: string): { box: HTMLElement; body: HTMLElement } => {
    const box = el('div', `dialog ${id}`, '', {
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': `${id}-title`,
    });
    box.hidden = true;
    const head = el('div', 'dialog-head');
    head.append(el('h2', '', label, { id: `${id}-title` }));
    const close = el('button', 'close', '×', { type: 'button', 'aria-label': `Close ${label}` });
    head.append(close);
    const body = el('div', 'dialog-body');
    box.append(head, body);
    // Keep keyboard focus inside the open dialog (Tab / Shift+Tab wrap).
    box.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab') return;
      const focusable = Array.from(
        box.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((x) => x.offsetParent !== null);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const lastEl = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        lastEl.focus();
      } else if (!e.shiftKey && document.activeElement === lastEl) {
        e.preventDefault();
        first.focus();
      }
    });
    return { box, body };
  };

  // Guide (help): docked, non-modal panel at the left edge. It replaces the
  // former modal help dialog and the match controls card, so the battlefield
  // stays visible and playable while it is open.
  const guide = el('aside', 'guide', '', { 'aria-labelledby': 'guide-title' });
  guide.hidden = true;
  const guideHead = el('div', 'guide-head');
  const guideTitle = el('h2', '', 'Guide', { id: 'guide-title' });
  const guideClose = el('button', 'close', '×', { type: 'button', 'aria-label': 'Close guide' });
  guideHead.append(guideTitle, guideClose);
  const guideBody = el('div', 'guide-body');
  guide.append(guideHead, guideBody);
  guideClose.addEventListener('click', () => setHelp(false));
  // Clicks and drags inside the guide never reach the battlefield canvas.
  for (const type of ['pointerdown', 'pointerup', 'contextmenu'] as const) {
    guide.addEventListener(type, (e) => e.stopPropagation());
  }

  // Settings
  const settings = makeDialog('settings', 'Settings');
  settings.box.querySelector('.close')!.addEventListener('click', () => closeSettings());
  const form = el('form', 'settings-form', '', { novalidate: '' });
  settings.body.append(form);

  const radioGroup = <T extends string>(
    name: string,
    legend: string,
    note: string,
    items: [T, string, string][],
  ): HTMLFieldSetElement => {
    const fs = el('fieldset');
    const lg = el('legend', '', legend);
    if (note) lg.append(el('span', 'restart-note', note));
    fs.append(lg);
    for (const [value, label, hint] of items) {
      const lab = el('label', 'choice');
      const input = el('input', '', '', { type: 'radio', name, value });
      lab.append(input, el('span', 'choice-label', label));
      if (hint) lab.append(el('span', `hint ${hint === 'Experimental' ? 'warn' : ''}`, hint));
      fs.append(lab);
    }
    return fs;
  };
  const checkbox = (name: string, label: string, hint = ''): HTMLLabelElement => {
    const lab = el('label', 'check');
    lab.append(el('input', '', '', { type: 'checkbox', name }), el('span', '', label));
    if (hint) lab.append(el('span', 'hint', hint));
    return lab;
  };

  const popFs = radioGroup<PresetName>(
    'preset',
    'Population per army',
    '↻ restarts',
    (Object.keys(PLAYABLE_PRESETS) as PresetName[]).map((p) => [p, ...presetLabel(p)]),
  );
  const qualFs = radioGroup<RenderQualityName>('quality', 'Rendering quality', '', [
    ['high', 'High', ''],
    ['low', 'Low', 'Faster'],
  ]);
  const speedFs = radioGroup<string>(
    'speed',
    'Simulation speed',
    '',
    PLAYBACK_SPEEDS.map((s) => [String(s), fmtSpeed(s), '']),
  );
  speedFs.classList.add('inline');

  const seedFs = el('fieldset');
  const seedLegend = el('legend', '', 'Seed');
  seedLegend.append(el('span', 'restart-note', '↻ restarts'));
  const seedRow = el('div', 'seed-row');
  const seedInput = el('input', 'num', '', {
    type: 'text',
    name: 'seed',
    inputmode: 'numeric',
    autocomplete: 'off',
    spellcheck: 'false',
    'aria-label': 'Simulation seed',
    'aria-describedby': 'seed-error',
  });
  const seedGen = el('button', 'small', 'Generate', { type: 'button' });
  seedRow.append(seedInput, seedGen);
  const seedError = el('p', 'error-text', '', { id: 'seed-error', 'aria-live': 'polite' });
  seedFs.append(
    seedLegend,
    seedRow,
    seedError,
    el('p', 'fine', 'The same seed and settings always replay the same simulation.'),
  );

  const nearestCheck = checkbox('showNearest', 'Show swimmers nearest to the egg', 'match');
  nearestCheck.title =
    'Straight-line distance to the membrane. Tissue can make the actual swim longer: nearest is not winning.';
  const optFs = el('fieldset');
  optFs.append(
    el('legend', '', 'Options'),
    checkbox('autoRestart', 'Automatic demonstration restart', 'next seed'),
    checkbox('showLanes', 'Show navigation guides'),
    checkbox('showStats', 'Show developer statistics'),
    nearestCheck,
  );

  const actions = el('div', 'dialog-actions');
  const restoreBtn = el('button', 'small ghost', 'Restore defaults', { type: 'button' });
  const cancelBtn = el('button', 'small ghost', 'Cancel', { type: 'button' });
  const applyBtn = el('button', 'small primary', 'Apply', { type: 'submit' });
  const applyNote = el('span', 'apply-note', '', { 'aria-live': 'polite' });
  actions.append(restoreBtn, applyNote, cancelBtn, applyBtn);
  form.append(popFs, qualFs, speedFs, seedFs, optFs, actions);

  const field = (name: string): RadioNodeList | HTMLInputElement =>
    form.elements.namedItem(name) as RadioNodeList | HTMLInputElement;
  let appMode: 'simulation' | 'match' = 'simulation';
  let baseline: DemoSettings = defaultSettings();
  const writeForm = (s: DemoSettings): void => {
    (field('preset') as RadioNodeList).value = s.preset;
    (field('quality') as RadioNodeList).value = s.quality;
    (field('speed') as RadioNodeList).value = String(s.speed);
    seedInput.value = String(s.seed);
    (field('autoRestart') as HTMLInputElement).checked = s.autoRestart;
    (field('showLanes') as HTMLInputElement).checked = s.showLanes;
    (field('showStats') as HTMLInputElement).checked = s.showStats;
    (field('showNearest') as HTMLInputElement).checked = s.showNearest;
    refreshForm();
  };
  /** Reads the draft; null if the seed is invalid. */
  const readForm = (): DemoSettings | null => {
    const seed = parseSeed(seedInput.value);
    if (seed === null) return null;
    const speed = Number((field('speed') as RadioNodeList).value) as PlaybackSpeed;
    return {
      preset: (field('preset') as RadioNodeList).value as PresetName,
      quality: (field('quality') as RadioNodeList).value as RenderQualityName,
      speed,
      autoRestart: (field('autoRestart') as HTMLInputElement).checked,
      seed,
      showLanes: (field('showLanes') as HTMLInputElement).checked,
      showStats: (field('showStats') as HTMLInputElement).checked,
      showNearest: (field('showNearest') as HTMLInputElement).checked,
    };
  };
  const refreshForm = (): void => {
    const draft = readForm();
    setText(seedError, draft ? '' : 'Enter a whole number from 0 to 4,294,967,295.');
    seedInput.setAttribute('aria-invalid', draft ? 'false' : 'true');
    applyBtn.disabled = draft === null;
    let note = '';
    if (draft) {
      if (draft.preset !== baseline.preset || draft.seed !== baseline.seed) {
        note = 'Apply restarts the simulation';
      } else if (draft.quality !== baseline.quality) note = 'Apply rebuilds the visuals';
    }
    setText(applyNote, note);
  };
  form.addEventListener('input', refreshForm);
  form.addEventListener('change', refreshForm);
  seedGen.addEventListener('click', () => {
    seedInput.value = String(cb.randomSeed());
    refreshForm();
  });
  // Restore Defaults uses the current mode's defaults (match: Tactical at 0.5x).
  restoreBtn.addEventListener('click', () => writeForm(defaultSettings(appMode)));
  cancelBtn.addEventListener('click', () => closeSettings());
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const draft = readForm();
    if (!draft) return;
    closeSettings();
    cb.onApplySettings(draft);
  });

  // ---------------------------------------------------- result banner (match)
  const result = el('div', 'result', '', {
    role: 'dialog',
    'aria-modal': 'false',
    'aria-labelledby': 'result-title',
  });
  result.hidden = true;
  const resultTitle = el('h2', 'result-title', '', { id: 'result-title' });
  const resultLines = el('div', 'result-lines');
  const resultActions = el('div', 'dialog-actions');
  const againBtn = el('button', 'small primary', 'Restart match (R)', { type: 'button' });
  againBtn.addEventListener('click', () => cb.onAction('restart'));
  resultActions.append(againBtn);
  result.append(resultTitle, resultLines, resultActions);

  // ---------------------------------------------------------------- error
  const errorBox = el('div', 'fatal', '', { role: 'alert' });
  errorBox.hidden = true;

  root.append(top, bottom, debug, guide, result, settings.box, errorBox);

  // ------------------------------------------------------------ behaviour
  let opener: HTMLElement | null = null;
  let settingsOpen = false;
  let helpOpen = false;
  const remember = (): void => {
    opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  };
  const restoreFocus = (): void => {
    if (opener && document.contains(opener)) opener.focus();
    opener = null;
  };

  let guideOpener: HTMLElement | null = null;
  // Non-modal: opening never traps focus, and it never touches the pause state.
  function setHelp(visible: boolean, focus = false): void {
    if (visible === helpOpen) return;
    if (visible && settingsOpen) closeSettings();
    helpOpen = visible;
    guide.hidden = !visible;
    helpBtn.setAttribute('aria-pressed', String(visible));
    if (visible) {
      if (focus) {
        guideOpener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        guideClose.focus();
      }
    } else {
      // Return focus only if it was inside the panel (otherwise leave it alone).
      const inside = guide.contains(document.activeElement);
      if (inside && guideOpener && document.contains(guideOpener)) guideOpener.focus();
      else if (inside) (document.activeElement as HTMLElement).blur();
      guideOpener = null;
    }
  }

  function openSettings(current: DemoSettings): void {
    if (settingsOpen) return;
    if (helpOpen) setHelp(false);
    baseline = current;
    writeForm(current);
    settingsOpen = true;
    settings.box.hidden = false;
    settingsBtn.setAttribute('aria-pressed', 'true');
    remember();
    form.querySelector<HTMLInputElement>('input:checked')?.focus();
    cb.onSettingsOpen(true);
  }

  function closeSettings(): void {
    if (!settingsOpen) return;
    settingsOpen = false;
    settings.box.hidden = true;
    settingsBtn.setAttribute('aria-pressed', 'false');
    restoreFocus();
    cb.onSettingsOpen(false);
  }

  let lastPaused: string | null = null;
  let lastSpeed = -1;
  return {
    update(m) {
      for (let t = 0; t < 2; t++) {
        const v = m.teams[t];
        const e = teamEls[t];
        setText(e.pop, fmtInt(v.population));
        setText(e.swim, fmtInt(v.swimming));
        setText(e.arr, fmtInt(v.arrived));
        if (m.match && t === 0) {
          setText(e.sel, fmtInt(m.match.selected));
          const on = m.match.selected > 0;
          if (e.s3.classList.contains('chip-on') !== on) e.s3.classList.toggle('chip-on', on);
        }
        const nd = m.match?.nearest ? m.match.nearest[t] : -1;
        const showNear = nd >= 0;
        if (e.s4.hidden === showNear) e.s4.hidden = !showNear;
        if (showNear) setText(e.near, formatDistance(nd));
        const f = v.population > 0 ? Math.round((v.arrived / v.population) * 1000) / 10 : 0;
        if (f !== e.lastFill) {
          e.lastFill = f;
          e.fill.style.transform = `scaleX(${f / 100})`;
        }
      }
      setText(time, fmtTime(m.elapsed));
      setText(speedChip, fmtSpeed(m.speed));
      let s = STATUS_TEXT[m.status];
      if (m.match) {
        const q =
          m.match.queued > 0
            ? ` · ${m.match.queued} order${m.match.queued > 1 ? 's' : ''} queued`
            : '';
        if (player.hidden === m.match.briefing) {
          player.hidden = !m.match.briefing;
          teamEls[0].you.hidden = m.match.briefing;
        }
        if (m.match.briefing)
          s = player.value.trim()
            ? `Paused · press ${document.activeElement === player ? 'Enter' : 'Space'} to start${q}`
            : `Enter your name by Cyan · Enter to start${q}`;
        else if (m.status === 'paused') s = `Tactical pause${q}`;
        else if (m.status === 'complete') s = 'Match over';
        else
          s = m.match.ordered > 0 ? `Running · ${fmtInt(m.match.ordered)} under orders` : 'Running';
        if (m.match.selected > 0 && m.status !== 'complete') {
          s += ` · ${fmtInt(m.match.selected)} selected`;
        }
      }
      if (m.status === 'observing' && m.countdown !== null) {
        s = `Restarting in ${Math.ceil(m.countdown)} s`;
      } else if (m.status === 'paused' && m.countdown !== null) {
        s = `Paused · restart in ${Math.ceil(m.countdown)} s`;
      }
      setText(status, s);
      if (status.dataset.state !== m.status) status.dataset.state = m.status;
      const paused = m.status === 'paused';
      const briefing = m.match?.briefing === true;
      // A finished match is frozen: Space is ignored, so the button is disabled.
      const over = m.match !== null && m.status === 'complete';
      const pauseKey = `${paused}:${briefing}:${over}`;
      if (pauseKey !== lastPaused) {
        lastPaused = pauseKey;
        const label = briefing ? 'Start' : paused ? 'Resume' : 'Pause';
        pauseBtn.disabled = over;
        setText(pauseBtn.querySelector('.icon') as HTMLElement, paused ? '▶' : '❚❚');
        setText(pauseBtn.querySelector('.ctl-label') as HTMLElement, label);
        pauseBtn.setAttribute('aria-label', label);
        pauseBtn.title = `${label} (Space)`;
        pauseBtn.classList.toggle('active', paused);
      }
      if (m.speed !== lastSpeed) {
        lastSpeed = m.speed;
        PLAYBACK_SPEEDS.forEach((sp, k) => {
          speedBtns[k].setAttribute('aria-checked', String(sp === m.speed));
          speedBtns[k].tabIndex = sp === m.speed ? 0 : -1;
        });
      }
    },
    updateDebug(m) {
      if (debug.hidden) return;
      const f = (n: number): string => n.toFixed(2);
      const text: Record<keyof DebugModel, string> = {
        buildId: m.buildId,
        seed: String(m.seed),
        preset: `${m.preset} (${fmtInt(PLAYABLE_PRESETS[m.preset].perTeam)}/army)`,
        quality: m.quality,
        totalUnits: fmtInt(m.totalUnits),
        swimming: fmtInt(m.swimming),
        orbiting: fmtInt(m.orbiting),
        absorbed: fmtInt(m.absorbed),
        fps: m.fps.toFixed(0),
        tickRate: m.tickRate.toFixed(1),
        tickAvg: `${f(m.tickAvg)} ms`,
        tickP95: `${f(m.tickP95)} ms`,
        renderP95: `${f(m.renderP95)} ms`,
        dropped: fmtInt(m.dropped),
        fallbacks: fmtInt(m.fallbacks),
        orders: m.orders,
      };
      for (const [key] of debugLabels) setText(debugRows[key], text[key]);
    },
    setDebugVisible(visible) {
      debug.hidden = !visible;
    },
    get debugVisible() {
      return !debug.hidden;
    },
    openSettings,
    closeSettings,
    get settingsOpen() {
      return settingsOpen;
    },
    setHelpVisible: setHelp,
    get helpVisible() {
      return helpOpen;
    },
    guideRight() {
      return helpOpen ? guide.getBoundingClientRect().right : 0;
    },
    confirmPlayerName() {
      player.value = player.value.trim();
      player.setCustomValidity(player.value ? '' : 'Enter your name next to Cyan.');
      if (!player.reportValidity()) return false;
      player.blur();
      setText(teamEls[0].you, player.value);
      teamEls[0].you.title = player.value;
      return true;
    },
    setMode(next) {
      appMode = next;
      const match = next === 'match';
      setText(mode, match ? 'Player match' : 'Simulation');
      mode.title = match ? 'You command Cyan; Amber is autonomous' : 'Autonomous simulation mode';
      newSeedBtn.hidden = match;
      teamEls[0].you.hidden = true;
      player.hidden = !match;
      teamEls[1].you.hidden = !match;
      for (const e of teamEls) e.s2.hidden = match;
      teamEls[0].s3.hidden = !match;
      setText(guideTitle, match ? 'Guide · Player match' : 'Guide · Simulation');
      nearestCheck.hidden = !match;
      guideBody.innerHTML = match ? MATCH_GUIDE_HTML : HELP_HTML;
      bottom.setAttribute('aria-label', match ? 'Match controls' : 'Simulation controls');
      root.classList.toggle('mode-match', match);
      if (!match) result.hidden = true;
      lastPaused = null;
    },
    showResult(r) {
      if (!r) {
        result.hidden = true;
        return;
      }
      result.dataset.outcome = r.outcome;
      setText(resultTitle, r.title);
      resultLines.replaceChildren(...r.lines.map((l) => el('p', '', l)));
      result.hidden = false;
      againBtn.focus();
    },
    get resultVisible() {
      return !result.hidden;
    },
    closeTop() {
      if (settingsOpen) {
        closeSettings();
        return true;
      }
      if (helpOpen) {
        setHelp(false);
        return true;
      }
      return false;
    },
    insets() {
      const t = top.getBoundingClientRect().bottom;
      const b = bottom.offsetHeight + 16;
      // The guide sits between the bars (it never covers them).
      guide.style.top = `${Math.round(t + 8)}px`;
      guide.style.maxHeight = `${Math.max(120, Math.round(window.innerHeight - t - b - 16))}px`;
      // The result banner sits just above the bottom bar.
      result.style.bottom = `${Math.round(b + 4)}px`;
      return { top: t, bottom: b };
    },
    showError(message) {
      errorBox.textContent = message;
      errorBox.hidden = false;
    },
  };
}

const HELP_HTML = `
<p class="lead"><strong>Sperm Warfare</strong> · Current mode: <strong>Autonomous Simulation</strong></p>
<p>Watch two competing populations navigate a microscopic environment towards a single egg.
Nothing is controlled by you yet: every swimmer steers itself.</p>
<h3>What you are seeing</h3>
<ul>
  <li><span class="sw sw-0"></span><strong>Cyan</strong> starts lower left, <span class="sw sw-1"></span><strong>Amber</strong> lower right. The battlefield is an exact mirror, so neither side has a head start.</li>
  <li>Half of each army takes the short, narrow <strong>central channel</strong> between the two tissue lobes, where both armies meet and crowd together. The other half takes its own longer, wider <strong>outer flank</strong>.</li>
  <li>Swimmers navigate on their own, keep their distance from each other and slide around the tissue.</li>
  <li>On reaching the egg, swimmers join the <strong>orbit bands</strong>: Cyan circles clockwise, Amber counter-clockwise.</li>
  <li>When an army's share of the bands is full, its later arrivals are <strong>absorbed</strong>: they fade into the egg and still count as arrived.</li>
  <li>When 90% have arrived (or after 90 s), the demonstration pauses to observe for a few seconds and then restarts with the next seed.</li>
</ul>
<h3>Controls</h3>
<table class="keys">
  <tr><td><kbd>Space</kbd></td><td>Pause / resume</td></tr>
  <tr><td><kbd>R</kbd></td><td>Restart with the same seed</td></tr>
  <tr><td><kbd>N</kbd></td><td>New simulation with a new seed</td></tr>
  <tr><td><kbd>S</kbd></td><td>Settings: population, quality, speed, seed</td></tr>
  <tr><td><kbd>?</kbd></td><td>This help</td></tr>
  <tr><td><kbd>D</kbd></td><td>Developer statistics</td></tr>
  <tr><td><kbd>F</kbd></td><td>Fullscreen</td></tr>
  <tr><td><kbd>Esc</kbd></td><td>Close panels</td></tr>
</table>
<p>The buttons along the bottom do the same with the mouse. Speed (0.25× to 2×) changes how fast simulated time passes, not how the swimmers behave: the same seed always plays out the same way.</p>
<p>Larger populations (5,000 and 10,000 per army) are <strong>experimental</strong> and may not run smoothly.</p>
<h3>Play it yourself</h3>
<p class="fine">A first playable match is available at <code>?mode=match</code>: you command Cyan against an autonomous Amber. Camera zoom and pan, a main menu and combat are upcoming features.</p>
`;

const CONTROLS_HTML = `
<p>Enter your name beside <strong class="c0">Cyan</strong> and press Enter to start. You command Cyan against Autobot. <strong class="c1">Amber</strong> swims on its own.
The first army to <strong>touch the egg membrane</strong> wins.</p>
<table class="keys">
  <tr><td>Click</td><td>Select a swimmer</td></tr>
  <tr><td>Drag</td><td>Select a group</td></tr>
  <tr><td><kbd>Shift</kbd></td><td>Add to / remove from the selection</td></tr>
  <tr><td><kbd>Ctrl</kbd>+<kbd>A</kbd></td><td>Select all your swimmers</td></tr>
  <tr><td>Right-click</td><td>Move the selection there</td></tr>
  <tr><td><kbd>A</kbd></td><td>Selection resumes swimming on its own</td></tr>
  <tr><td><kbd>Space</kbd></td><td>Start / pause (you can give orders while paused)</td></tr>
  <tr><td><kbd>Esc</kbd></td><td>Clear the selection</td></tr>
  <tr><td><kbd>R</kbd></td><td>Restart the match</td></tr>
</table>
<p class="fine">After a Move order, swimmers continue to the egg on their own. <kbd>?</kbd> or <kbd>Esc</kbd> hides this guide; the battlefield stays playable while it is open.</p>
`;

const MATCH_GUIDE_HTML = `
${CONTROLS_HTML}
<details class="more">
<summary>More about the match</summary>
<p><span class="sw sw-1"></span><strong>Amber</strong> is autonomous and uses exactly the same movement rules. If both armies touch the membrane on the same simulation tick, the match is a draw.</p>
<h3>Reading the battlefield</h3>
<ul>
  <li><strong>White rings</strong>: your selection. <strong>Faint cyan dots</strong>: swimmers following one of your Move orders, with a dashed line to their destination.</li>
  <li><strong>Chevrons</strong> mark each army's swimmer <strong>nearest to the egg</strong> in a straight line. Nearest is not the same as winning: tissue can make the swim longer.</li>
</ul>
<h3>How a match works</h3>
<ul>
  <li>The match starts <strong>paused</strong> at 0.5× speed. Look around, select swimmers and give orders, then press <kbd>Space</kbd>.</li>
  <li>Orders given while paused are <strong>queued</strong> (pulsing marker) and start the moment the match resumes.</li>
  <li>A Move order sends the selected swimmers to the destination in a loose formation. When they get there, they continue to the egg on their own, from where they are.</li>
  <li>Left alone, half of each army takes the short central channel and half takes its long outer flank.</li>
</ul>
<h3>Not yet available</h3>
<p class="fine">Camera zoom and pan, path planning around the tissue (orders currently move in a straight line and slide around obstacles), a main menu and Hold (<kbd>H</kbd>) come in later checkpoints.</p>
</details>
`;
