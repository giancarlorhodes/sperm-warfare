# How to play Sperm Warfare

Sperm Warfare is an early prototype of a real-time strategy game set in a microscopic world. Two armies of swimmers, **cyan** and **amber**, race through living tissue towards a single egg.

There are two ways to run it:

- **Simulation** (the default address): watch both armies steer themselves.
- **Player match** (add `?mode=match` to the address): you command the cyan army against an autonomous amber army. The first army to touch the egg membrane wins. See [Playing a match](#3-playing-a-match).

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

## 3. Playing a match

Open http://localhost:5173/?mode=match. The match starts **paused** at 0.5× speed, with the **Guide** docked on the left: your objective, the controls, and a **More about the match** section. The guide never pauses or blocks the game, and the arena moves right so the guide does not cover it. Hide it with **×**, `?` or `Esc`, and show it again with `?` or the **Help** button.

For a race you can follow swimmer by swimmer, open http://localhost:5173/?mode=match&preset=tactical: **100 swimmers per army**, drawn 1.5× larger (only the picture is larger, not the swimmers' bodies).

You command **Cyan**. **Amber** swims on its own, exactly as in the simulation. The first army whose swimmer **touches the egg membrane** wins. If both touch on the same simulation tick, the match is a **draw**. It is also a draw if no swimmers are left, or after 5 minutes of simulated time.

| Input           | Action                                                              |
| --------------- | ------------------------------------------------------------------- |
| Left click      | Select one of your swimmers (click empty water to deselect)         |
| Left drag       | Select every one of your swimmers inside the box                    |
| `Shift` + click | Add or remove one swimmer                                           |
| `Shift` + drag  | Add a box to the selection                                          |
| `Ctrl` + `A`    | Select all your swimmers                                            |
| Right click     | Move the selection there                                            |
| `A`             | The selection stops following orders and swims on its own           |
| `Space`         | Start, pause or resume. You can select and give orders while paused |
| `Esc`           | Close the open panel, otherwise clear the selection                 |
| `R`             | Restart the match (same seed), back to the paused start             |

How orders work:

- A Move order sends the selected swimmers to the point you right-clicked, spread out in a loose formation. If you click on tissue, the point moves to the nearest open water.
- **Once they get there, they carry on to the egg on their own.** A Move order is really "go via this point".
- Orders given while paused are shown as pulsing markers and start when you press `Space`.
- Swimmers move in a straight line towards their target and slide round tissue on the way. They do not plan routes yet. If a straight line runs into a fold between two lobes they stop making progress, give up the order and find their own way out.

### Reading the battlefield

- **Drag box:** a bright border with a dark edge. The number at its corner is how many of your swimmers the box will select when you let go.
- **White rings** show your selection. They get smaller and fainter as the selection grows; with most of your army selected they become small cyan rings, so you can still see the swimmers.
- **Faint cyan dots** mark your swimmers that are following a Move order but are not selected.
- **Dashed line:** from the middle of each ordered group to its destination ring. Swimmers move in straight lines, so this is the path they are trying to take.
- **Chevrons** (▼ in each army's colour) float above the swimmer of each army that is **nearest to the egg membrane in a straight line**. The team panels show the same distance as "Nearest to egg". Nearest is not the same as winning: a swimmer behind a lobe can be nearer in a straight line but farther to swim. Turn this off in Settings ("Show swimmers nearest to the egg").
- The Cyan panel shows **Selected** as a highlighted chip, and the status line adds "· N selected".

### After the race

The result appears at the bottom of the screen, so the egg and the finish stay visible. The deciding swimmer gets a **gold ring**. The result tells you:

- which army touched the egg membrane first (or why it was a draw);
- the deciding swimmer's number and what it was doing: following your Move order, swimming on its own after your order (and through which lane), or swimming on its own with no order;
- how far the nearest swimmer of the other army was from the membrane at that moment, in a straight line;
- the finish time in simulated time, with the tick number;
- how many swimmers each army had left, and how many orders you gave.

It states what happened, not why. For example, it never says an order "won" the race.

### Try this first

These three results are checked by automated tests and a browser playtest. They use the default seed, 20261221, in a 1600×900 window.

1. **Draw:** press `Space` and give no orders. Both leaders reach the egg on the same tick.
2. **Victory:** while paused, drag a box over the **right-hand part of the cyan spawn**, roughly the third nearest the centre. Then right-click **in the middle of the central channel**, halfway between the lobes, and press `Space`. Your leaders cut the corner into the channel instead of swinging round its mouth, and win by about half a second.
3. **Defeat:** press `R`, then `Ctrl` + `A`, right-click the **far left flank** next to the left lobe, and press `Space`. Your whole army takes the long way round, and amber wins easily.

Sending flank swimmers into the channel does **not** help: the fastest channel swimmers already lead the race.

With `preset=tactical` (100 per army) the same three plays give the same results on 8 of 8 test seeds: no orders is a draw, a group cutting into the channel wins, and the whole army on the far flank loses. The finish ticks differ from the 1,000-swimmer race.

## 4. Controls

| Key     | Mouse                        | Action                                                      |
| ------- | ---------------------------- | ----------------------------------------------------------- |
| `Space` | **Pause / Resume** button    | Pause or resume the simulation                              |
| `R`     | **Restart** button           | Restart from the beginning with the same seed               |
| `N`     | **New seed** button          | Start a new simulation with a random seed (simulation only) |
| —       | **0.25× 0.5× 1× 2×** buttons | Simulation speed                                            |
| `S`     | **Settings** button          | Open settings                                               |
| `?`     | **Help** button              | Show or hide the guide                                      |
| `D`     | —                            | Show or hide the developer statistics                       |
| `F`     | **Fullscreen** button        | Toggle fullscreen                                           |
| `Esc`   | **×** on a panel             | Close Settings, otherwise the guide                         |

`H` does nothing yet: it is reserved for a future Hold order. The match controls are listed in [Playing a match](#3-playing-a-match).

Shortcuts are ignored while you are typing in a settings field, and holding a key down does not repeat its action.

**Keyboard only:**

- `Tab` moves between the controls, and `Space` or `Enter` presses the focused button. While a button has focus, Space presses it instead of pausing.
- In the speed buttons, the arrow keys change the speed.
- While Settings is open, `Tab` stays inside it, and `Esc` closes it. The guide does not trap focus: opening it with the keyboard moves focus to its **×** button, and closing it returns focus to where you were.

While paused, everything freezes: swimmers, tail animation, the clock and the restart countdown. Help and settings still work. Switching to another browser tab also pauses the game, and it resumes when you come back unless you had paused it yourself.

## 5. Understanding the screen

- **Team panels** (top left for cyan, top right for amber):
  - the army's size;
  - **Swimming**: still on the way;
  - **Arrived**: reached the egg, whether orbiting or absorbed;
  - a thin bar filling as the army arrives;
  - in a match: **Selected** (Cyan only) and **Nearest to egg**, the straight-line distance of the army's nearest swimmer to the egg membrane, in world units (wu).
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

## 6. Settings and population presets

Open **Settings** (`S`). The game pauses while the panel is open. **Apply** confirms your changes and **Cancel** discards them. Either way, the game goes back to running or paused, whichever it was before.

| Setting                          | Choices                                            | Notes                                         |
| -------------------------------- | -------------------------------------------------- | --------------------------------------------- |
| Population per army              | 100 (Tactical), **1,000** (default), 5,000, 10,000 | ↻ Restarts. 5,000 and 10,000 are experimental |
| Rendering quality                | High (default), Low                                | Rebuilds the visuals; the race continues      |
| Simulation speed                 | 0.25×, 0.5×, 1× (default), 2×                      | Applies immediately                           |
| Seed                             | Any whole number from 0 to 4,294,967,295           | ↻ Restarts. **Generate** picks a random one   |
| Automatic restart                | On (default) / off                                 | When off, the run stops at "Cycle complete"   |
| Show navigation guides           | Off (default) / on                                 | Draws the lanes the swimmers follow           |
| Show developer statistics        | Off (default) / on                                 | Same as `D`                                   |
| Show swimmers nearest to the egg | On (default) / off                                 | Match only: chevrons and "Nearest to egg"     |

**Restore defaults** puts every setting back to its default value.

**Seeds and speed.**

- The same seed and population always produce the same race. Restart (`R`) replays it exactly.
- Speed only changes how fast simulated time passes. A race at 2× ends exactly the same way as one at 1×.

**Sharing a setup.** The address bar always reflects the current settings, so you can copy the link to share an exact race. You can also type these parameters yourself:

| Parameter     | Values                                 | Example              |
| ------------- | -------------------------------------- | -------------------- |
| `preset`      | `tactical`, `small`, `medium`, `large` | `?preset=tactical`   |
| `seed`        | `0` to `4294967295`                    | `?seed=42`           |
| `quality`     | `high`, `low`                          | `?quality=low`       |
| `speed`       | `0.25`, `0.5`, `1`, `2`                | `?speed=0.5`         |
| `autorestart` | `true`, `false`                        | `?autorestart=false` |
| `debug`       | `lanes`, `stats`                       | `?debug=lanes,stats` |

Combine them with `&`, for example `?preset=small&seed=42&quality=high&speed=1`. Invalid values are ignored: the default is used instead, and the browser console shows a short warning.

## 7. Troubleshooting performance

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

## 8. Current limitations

- **Early player match.** There is no main menu yet: open a match with `?mode=match`. The camera cannot zoom or pan yet. Move orders go in a straight line without route planning, so an order into a fold between lobes ends early (the swimmers recover on their own). Route planning, the camera, the menu and a full result screen are the next steps.
- **No combat.** The match is a race to the egg membrane. In the simulation, reaching the egg's orbit is a demonstration, not a victory.
- **Experimental presets.** 5,000 and 10,000 per army do not yet meet the performance targets (60 FPS with a simulation tick under 8 ms).
- **Display.** Built for desktop browsers with a keyboard and mouse. Narrow and portrait windows work, but touch controls are not designed yet.
- **No sound.**
