# How to play Sperm Warfare

Sperm Warfare is an early prototype of a real-time strategy game set in a microscopic world. Two armies of swimmers, **cyan** and **amber**, race through living tissue towards a single egg.

**In the current version you watch rather than play.** Every swimmer steers itself. Direct control of your army is the next thing being built (see [Current limitations](#current-limitations)).

## 1. Launch the game

You need [Node.js](https://nodejs.org/) 24 or newer, and a desktop browser (Chrome, Edge or Firefox) with hardware acceleration turned on.

1. Open a terminal in the project folder.
2. Run `npm install`. You only need to do this once.
3. Run `npm run dev`.
4. Open http://localhost:5173 in your browser.

The simulation starts immediately.

To try the optimised build instead of the development server, run `npm run build` and then `npm run preview`, then open the address it prints.

## 2. Watching the demonstration

The screen shows:

- **Cyan** (lower left) and **amber** (lower right) armies of 1,000 swimmers each. The battlefield is an exact mirror image, so neither side has an advantage.
- **Two tissue lobes** in the middle. They split each army's route in two:
  - Half of each army takes the **central channel**, the short, narrow gap between the lobes. Both armies squeeze through it at the same time.
  - The other half takes its own **outer flank**, a longer, wider path around the outside.
- **The egg** at the top centre.

What happens during a run:

1. The armies set off. Each swimmer navigates on its own, keeps a little distance from its neighbours and slides around the tissue.
2. After about 13 seconds the first swimmers, from the central channel, reach the egg.
3. Arriving swimmers join the **orbit bands**, a glowing halo around the egg. Cyan circles **clockwise**, amber **counter-clockwise**.
4. The bands have limited room. Once an army's share is full, its later arrivals are **absorbed**: they drift into the egg and fade away. They still count as arrived.
5. When 90% of all swimmers have arrived (or after 90 seconds), the run enters a short **observation period**. The status shows "Restarting in 6 s" and the orbits keep turning.
6. The demonstration then **restarts automatically** with the next seed, which gives a slightly different race.

## 3. Controls

| Key        | Mouse                        | Action                                        |
| ---------- | ---------------------------- | --------------------------------------------- |
| `Space`    | **Pause / Resume** button    | Pause or resume the simulation                |
| `R`        | **Restart** button           | Restart from the beginning with the same seed |
| `N`        | **New seed** button          | Start a new simulation with a random seed     |
| —          | **0.25× 0.5× 1× 2×** buttons | Simulation speed                              |
| `S`        | **Settings** button          | Open settings                                 |
| `H` or `?` | **Help** button              | Show the in-game help                         |
| `D`        | —                            | Show or hide the developer statistics         |
| `F`        | **Fullscreen** button        | Toggle fullscreen                             |
| `Esc`      | **×** on a panel             | Close the open panel                          |

Shortcuts are ignored while you are typing in a settings field, and holding a key down does not repeat its action.

**Keyboard only:**

- `Tab` moves between the controls, and `Space` or `Enter` presses the focused button. While a button has focus, Space presses it instead of pausing.
- In the speed buttons, the arrow keys change the speed.
- While a panel is open, `Tab` stays inside it, and `Esc` closes it.

While paused, everything freezes: swimmers, tail animation, the clock and the restart countdown. Help and settings still work. Switching to another browser tab also pauses the game, and it resumes when you come back unless you had paused it yourself.

## 4. Understanding the screen

- **Team panels** (top left for cyan, top right for amber):
  - the army's size;
  - **Swimming**: still on the way;
  - **Arrived**: reached the egg, whether orbiting or absorbed;
  - a thin bar filling as the army arrives.
- **Top centre:**
  - the mode, **Simulation**;
  - the elapsed **simulated** time;
  - the current speed;
  - the status: Running, Paused, "Restarting in … s" or "Cycle complete".
- **Bottom bar:** the controls.
- **Developer statistics** (`D`, off by default):
  - build ID, seed, population, quality;
  - unit counts by state;
  - frames per second, simulation ticks per second;
  - simulation tick time (average and 95th percentile);
  - rendering CPU time;
  - dropped ticks and collision fallbacks.

## 5. Settings and population presets

Open **Settings** (`S`). The game pauses while the panel is open. **Apply** confirms your changes and **Cancel** discards them. Either way, the game goes back to running or paused, whichever it was before.

| Setting                   | Choices                                  | Notes                                         |
| ------------------------- | ---------------------------------------- | --------------------------------------------- |
| Population per army       | **1,000** (default), 5,000, 10,000       | ↻ Restarts. 5,000 and 10,000 are experimental |
| Rendering quality         | High (default), Low                      | Rebuilds the visuals; the race continues      |
| Simulation speed          | 0.25×, 0.5×, 1× (default), 2×            | Applies immediately                           |
| Seed                      | Any whole number from 0 to 4,294,967,295 | ↻ Restarts. **Generate** picks a random one   |
| Automatic restart         | On (default) / off                       | When off, the run stops at "Cycle complete"   |
| Show navigation guides    | Off (default) / on                       | Draws the lanes the swimmers follow           |
| Show developer statistics | Off (default) / on                       | Same as `D`                                   |

**Restore defaults** puts every setting back to its default value.

**Seeds and speed.**

- The same seed and population always produce the same race. Restart (`R`) replays it exactly.
- Speed only changes how fast simulated time passes. A race at 2× ends exactly the same way as one at 1×.

**Sharing a setup.** The address bar always reflects the current settings, so you can copy the link to share an exact race. You can also type these parameters yourself:

| Parameter     | Values                     | Example              |
| ------------- | -------------------------- | -------------------- |
| `preset`      | `small`, `medium`, `large` | `?preset=medium`     |
| `seed`        | `0` to `4294967295`        | `?seed=42`           |
| `quality`     | `high`, `low`              | `?quality=low`       |
| `speed`       | `0.25`, `0.5`, `1`, `2`    | `?speed=0.5`         |
| `autorestart` | `true`, `false`            | `?autorestart=false` |
| `debug`       | `lanes`, `stats`           | `?debug=lanes,stats` |

Combine them with `&`, for example `?preset=small&seed=42&quality=high&speed=1`. Invalid values are ignored: the default is used instead, and the browser console shows a short warning.

## 6. Troubleshooting performance

- **Check the numbers.** Press `D` and look at **fps**. On a typical laptop with 1,000 per army it should be close to your monitor's refresh rate.
- **Choppy motion:**
  - set **Rendering quality** to **Low**;
  - go back to **1,000** per army;
  - close other heavy tabs.
- **"tick p95" above about 8 ms:** the simulation itself is the bottleneck. This is expected at 10,000 per army, which is experimental and currently runs at roughly 70–110 fps on the reference laptop.
- **Black screen or a WebGL error:**
  - update your browser;
  - make sure hardware acceleration is enabled (in Chrome: Settings → System);
  - try another browser.
- **High-resolution screens:** the game caps its internal resolution at 1.5× to stay smooth.

## 7. Current limitations

- **No player control yet.** You cannot select or command swimmers, move the camera or zoom. These come in the next phase (1C).
- **No winner.** Reaching the egg's orbit is a demonstration of arrival, not a victory. Combat, competitive win/lose rules and draws are planned.
- **Experimental presets.** 5,000 and 10,000 per army do not yet meet the performance targets (60 FPS with a simulation tick under 8 ms).
- **Display.** Built for desktop browsers with a keyboard and mouse. Narrow and portrait windows work, but touch controls are not designed yet.
- **No sound.**
