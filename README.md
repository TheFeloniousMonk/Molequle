# Molequle

Molequle — an emergent art system. Bioluminescent entities that bond, form families, and leave trails.

Entities with continuous behavioral parameters move through a shared 1920x1080 canvas, form bonds, disrupt each other, reproduce, and die. The space accumulates a history of what's happened in it, and that history becomes a force that shapes future behavior. Color becomes biography — each entity's hue drifts over its lifetime based on what it's experienced.

| Bioluminescent | Ice |
|---|---|
| ![Bioluminescent](docs/screenshots/bioluminescent.webp) | ![Ice](docs/screenshots/ice.webp) |
| **Fire** | **Metallic** |
| ![Fire](docs/screenshots/fire.webp) | ![Metallic](docs/screenshots/metallic.webp) |

Close-ups: [bioluminescent](docs/screenshots/bioluminescent-detail.png) · [ice](docs/screenshots/ice-detail.png) · [fire](docs/screenshots/fire-detail.png) · [metallic](docs/screenshots/metallic-detail.png)

## Quick Start

Molequle runs entirely on your own machine: a small Node server plus the simulation in your browser. You need the whole project — clone it, or download **Source code (zip)** from the [latest release](https://github.com/TheFeloniousMonk/Molequle/releases/latest) and unzip it.

```bash
git clone https://github.com/TheFeloniousMonk/Molequle.git
cd Molequle/server
npm install
npm start
```

Open **http://localhost:3333** in your browser. The simulation starts automatically.

> **The server has no login.** Other devices on your local network can reach it, and so can web pages open on the same computer. Anyone who can reach it can watch and control your world, so run it on a network you trust.

## Updating

1. Pull the latest code and restart the server (`Ctrl+C`, then `npm install` and `npm start` in `server/`). If the server isn't running in a terminal you can `Ctrl+C`, call `POST /api/flush` first so no trend history is lost.
2. In Claude Desktop, uninstall the Molequle extension and reinstall it from the new `molequle.mcpb` (on a Mac, `molequle-mac.mcpb`).
3. Hard-refresh the browser tab (`Ctrl+Shift+R` / `Cmd+Shift+R`) so it loads the new client code.

See [CHANGELOG.md](CHANGELOG.md) for what changed.

### Updating on a Mac

Your worlds are in `server/data/`. If you update by downloading a new zip, that folder has to come along:

1. Close the Molequle tab, then stop the server: `Ctrl+C` in its Terminal window.
2. Back up `server/data`: copy it somewhere outside the Molequle folder.
3. Get the new version. With `git pull`, your data stays where it is. With a zip, unzip it and copy `server/data` from the old folder into the new one's `server/` folder **before you start the new version for the first time**.
4. In the new `server/` folder, run `npm install`, then `npm start`.
5. In Claude Desktop, uninstall the Molequle extension and install the new `molequle-mac.mcpb`.
6. Open http://localhost:3333 and reload without the cache: `Cmd+Shift+R`, or `Cmd+Option+R` in Safari.

Keep the Molequle folder out of Desktop and Documents if iCloud Drive syncs them, because iCloud can move or offload files while the server is using them. A folder directly in your home folder, such as `~/Molequle`, is fine. Always stop the server before you move or rename the folder.

## Controls

### Keyboard
| Key | Action |
|-----|--------|
| Space | Pause / Resume |
| M | Toggle context map overlay |
| T | Toggle trails |
| S | Toggle The Smoother |
| R | Reset (same seed) |
| N | New run (random seed) |
| E | Cycle element (bioluminescent → ice → fire → metallic) |
| 3 | Switch between 2D and 3D view |
| F | Follow the next bead born (3D view) |
| Esc | Let go of the followed bead (3D view) |

### 3D view

![3D view, bioluminescent, with a storm](docs/screenshots/3d.jpg)

The **3D** button in the header (or the `3` key, or opening `http://localhost:3333/?view=3d`) draws the same live world in space. Drag to orbit, scroll to zoom, right-drag to pan. All four elements work in it, the floor is the 2D view's trail layer, and storms, lightning, blooms and currents happen in the air above it. Three.js is included in `client/lib/three` and loads only when the view is opened.

**3D needs graphics acceleration.** 2D is the default and doesn't, so on a machine without a graphics card, stay in 2D: you miss nothing of the simulation. 3D needs a browser with WebGL 2 and hardware acceleration switched on. If either is missing, Molequle says so and stays in 2D while the world keeps running. For weaker GPUs, set **3D Effects** under Toggles to Light or Minimal. So far 3D has been measured on one desktop PC with an NVIDIA RTX 3080, at roughly 50 fps with 1,500 beads; other hardware hasn't been measured.

The view only reads the world, so a seed grows the same history whether 3D is on or off. Bead height isn't part of the simulation: newborns rise as they grow, volatile beads float higher, and dying ones sink. Tails follow each bead's real past positions.

Click a bead to ride along with it, or press `F` to follow the next one born. You can still orbit and zoom. A readout shows its age, the most time it can have left, its bonds and its scars (broken bonds, as notches on its life bar). Bonds broken before the page was opened aren't known, so an older bead's count says "or more". When the bead dies the view stays a moment, says what it died of, and lets go; Esc or **Let go** does so at any time. Opening `?view=3d&follow=<bead id>` (or the start of an id, or a name) goes straight to one bead.

**Names.** Press **Name** in the readout to name the bead you are riding, or use the API or the MCP tools, which also take `oldest`, `newest`, `bonded` or `random` for a dot. Names float above their beads, are saved with the world, and stay with a bead after it dies. They are labels only: up to 40 characters in any script, never part of the simulation. **New Run** starts without names; **Reset** keeps them, since the same dots are born again.

### UI Panel
A mini-status bar in the header shows population, bonds, and current season at a glance. Click the gear icon to open the slide-out control panel, which contains collapsible accordion sections:
- **Status** — live population, bonds, parameter averages (S/I/V/B/D bars), tick, run time, seed, smoother state, weather conditions
- **Charts** — population over time and parameter distribution bars
- **Simulation** — speed slider, seed input, new run / reset buttons
- **Bonds** — bond radius, duration, rest distance, hardening, bonded floors
- **Disruption** — disruption threshold, radius, regen cap
- **Population** — spawn threshold, community/loneliness/crush thresholds, max population, max age
- **Weather** — season length/amplitude, current/bloom/storm parameters
- **Physics & Chaos** — physics version, math mode, cosmic rays (rate and flip mode), scheduled perturbations (see [Determinism and chaos](#determinism-and-chaos))
- **Visual** — trail decay rate, light angle, context map half-life
- **Toggles** — element selector, 3D lighting, weather visuals, The Smoother, context map, trails, pause

## REST API

The server exposes a REST API for observing and controlling the simulation remotely.

### Read Endpoints
| Endpoint | Description |
|----------|-------------|
| `GET /api/state` | Current simulation snapshot (entities, config, context map) |
| `GET /api/events?since=TICK` | Event log (bonds, deaths, spawns, disruptions) |
| `GET /api/metrics` | Time series of population, bonds, and parameter averages |
| `GET /api/history` | Accumulated context map data |
| `GET /api/config` | Current configuration values |
| `GET /api/names` | Named dots: alive (age, bonds) or how they died |
| `GET /api/saves` | List of saved state files |
| `GET /api/load` | Load most recent saved state |
| `GET /api/param-ranges` | Tunable parameters with type, range or allowed values, and default |

### Write Endpoints
| Endpoint | Description |
|----------|-------------|
| `POST /api/params` | Queue parameter changes (e.g., `{"maxPopulation": 300}`) |
| `POST /api/names` | Name a dot: `{"dot": "newest", "name": "Ember"}`; an empty name clears it |
| `POST /api/control` | Send control commands (see below) |
| `POST /api/flush` | Save trend history and the weather log to disk now (call before stopping the server) |

### Control Commands
POST to `/api/control` with a JSON body:
```json
{"command": "pause"}
{"command": "resume"}
{"command": "reset"}
{"command": "new_run", "seed": 12345}
{"command": "smoother_on"}
{"command": "smoother_off"}
```

## How It Works

### Entities
Each entity has five behavioral parameters (all continuous 0-1):
- **Sociability** — attraction to others
- **Inertia** — resistance to movement (high = stationary + influential)
- **Volatility** — rate of parameter change (the meta-parameter)
- **Bond Affinity** — readiness to form connections
- **Disruption Charge** — how much the entity perturbs its surroundings

Parameters drift based on local conditions. There are no fixed types — behavioral profiles emerge and shift.

### Context Map
The space is divided into a grid. Each cell tracks bond formations, bond breaks, entity presence, and disruption events. This accumulated history creates terrain effects:
- **Fertile ground** — where bonds succeeded, bonding is easier
- **Scar tissue** — where bonds failed, volatility increases
- **Ghost trails** — echoes of old density attract social entities
- **Disruption zones** — volatile areas amplify chaos

### Visual Layer
Rendering is visual only: the look can be changed at any time without affecting the simulation.
- **Hue drift** — entities accumulate a color offset over their lifetime. Bond formation, bond loss, disruption exposure, and travel speed all shift an entity's hue. Two entities with identical parameters but different histories look different.
- **Elements** — the material entities are made of: *bioluminescent* (the original full-spectrum glow), *ice* (glassy, translucent navy → cyan → white), *fire* (glowing crimson → amber → yellow-white), *metallic* (gunmetal → silver → pale gold, sharp highlights). An entity's hue picks its place on the element's color ramp; volatility drives glow size, disruption charge drives glow intensity and highlight brightness. Bonds and trails are tinted to match. Press **E** or use the panel to switch.
- **Lighting** — faux-3D shading from one global light (`lightAngle`, default upper left): a highlight toward the light and a shadow crescent opposite. `lighting: "flat"` draws plain disks.
- **Size variance** — bonded entities render slightly larger. Newborns grow in over their first ~10 seconds.
- **Trails** — each entity leaves a fading ribbon on a lower-resolution trail layer. Family patrol patterns and migration routes become visible as underlayers; quiet regions fade fully back to the background.
- **Weather visuals** — storms dim and desaturate the entities inside them, with a cold rim and occasional lightning (plus frost sparkles, embers, or static sparks depending on the element); blooms are a warm upwelling glow; currents are drifting streaks; seasons shift a faint tint and vignette. Toggle with `showWeather`.
- **Performance** — entities are drawn from pre-rendered sprites (no per-frame blur or gradients), and the main canvas resolution follows `renderScale` (default: the display's pixel ratio, capped at 1.5).

### Weather
Seasonal cycles, migration currents, fertility blooms, and disruption storms add environmental pressure. Seasons modulate bond formation rates, movement speed, and disruption thresholds. Weather effects are tunable via the API.

### The Smoother
A toggleable rule that suppresses high-variance behavior. Disruption trends toward zero, volatility trends toward a baseline. The question: does suppressing variance produce stability or monoculture?

## Determinism and Chaos

**Seed plus recipe is a world.** Under physics version 2 (the default for new worlds since 2.1), the same seed and settings grow a bit-identical history in every browser, on every Node version, on every platform. Reloading a saved world continues that exact history.

JavaScript fixes `+ − × ÷` and `Math.sqrt` to the bit, but `sin`, `cos`, `log`, `pow` and the other transcendental functions may differ in the last bit between engines, and Molequle amplifies one ulp into a different world. (Seed 23 split Node 22 from Node 24 at tick 3183 over one `Math.pow` call.) So the simulation core uses `dmath`, a port of fdlibm built only from operations the spec fixes. Rendering still uses native `Math`; it never affects the simulation.

Chaos is still there, but as explicit, seeded, logged settings, all off by default:

| Setting | Values | What it does |
|---|---|---|
| `mathMode` | `deterministic` (default) · `platform` | `platform` runs the simulation on native `Math` again: engine-dependent on purpose |
| `cosmicRate` | ≥ 0, flips per entity per 1,000 ticks (default 0) | Rare random bit flips in entity parameters S/I/V/B/D |
| `cosmicMode` | `fixed16` (default) · `ieee754` | `fixed16` maps the value to 16 bits and flips one (most flips tiny, a few dramatic); `ieee754` flips a mantissa or exponent bit of the float64 and clamps to [0, 1] |
| `perturb` | list of `{tick, target, ulps}` | At a tick, nudge one value by N ulps. `target`: `random`, `<entity id or id prefix>.<S\|I\|V\|B\|D>`, `season.phase`, `storm.intensity`, `bloom.intensity`, `current.strength` |

Each knob draws from its own random stream derived from the seed, so a chaos run is reproducible too, and a knob at zero never touches its stream: the world is byte-identical to the knob not existing. Every perturbation and flip lands in the event log (`perturb`, `cosmic_flip`) with before/after values; cosmic flips also go to the weather log. Changing a physics or chaos setting mid-run logs a `config_change` event, with a warning for physics and math changes, which alter history from that tick on.

**Physics versions.** `physicsVersion` 2 is deterministic math plus exact resume. Version 1 is Molequle before 2.1: native `Math` and an approximate resume after reload. Saved worlds from before 2.1 load as version 1 and keep running as version 1, so long-running worlds never change physics mid-history; set `physicsVersion: 2` to upgrade one (from that tick on). New runs start at version 2.

**Run header.** Every state push and save carries a run header: physics version, math mode, chaos settings, seed, and the runtime and platform. `molequle_get_state` prints it as one line. Include it when you share a seed.

### Headless harness

`tools/molequle-play.mjs` runs the simulation in Node, no server or browser needed, from a recipe:

```bash
node tools/molequle-play.mjs -e "set maxPopulation=800; seed 23; run 3000; hash"
```

Commands include `seed`, `load` (a browser save such as `server/data/latest.json`), `set`, `perturb tick=3000 target=random ulps=1`, `run`, `trace N` (a state hash per tick), `events`, `mathlog` (every approximated math call in one tick, platform mode), `save` and `header`. See the top of the file for the full list. Check your setup with:

```bash
node tools/molequle-play.mjs selftest
```

It runs seed 23 for 500 ticks against hashes shipped in the repo and prints PASS, or the run header and the first differing tick. CI (`.github/workflows/determinism.yml`) runs golden traces for seeds 7, 11, 23 and 42 (5,000 ticks, Smoother off and on, plus two chaos runs) on Node 22 and 24, on Linux, Windows and macOS, on every push.

## Claude Desktop Extension (.mcpb)

A desktop extension lets Claude Desktop observe and control the simulation directly.

> **Local only.** The extension is a companion to the Molequle app, not a standalone or remote MCP server. It talks to the Molequle server from this project running on your machine (default `http://localhost:3333`), and does nothing on its own. Set up the project first ([Quick Start](#quick-start)), start the server, and open the simulation in your browser.

### Install

> **`molequle.mcpb` is for Windows only.** It bundles Python dependencies built for Windows (x64, Python 3.13). On an Apple Silicon Mac, use [`molequle-mac.mcpb`](#mac). On an Intel Mac, Linux, or any other MCP client, use [Manual Setup](#manual-setup-linux-macos-other-mcp-clients). All of them run the same bridge with the same tools.

1. Follow the [Quick Start](#quick-start) and keep the server running.
2. Double-click `molequle.mcpb` (in the project root, or attached to the [latest release](https://github.com/TheFeloniousMonk/Molequle/releases/latest)) to install in Claude Desktop. It will prompt for the server URL (default: `http://localhost:3333`).

### Mac

`molequle.mcpb` bundles Windows Python libraries and won't start on a Mac. Use `molequle-mac.mcpb` instead:

1. Install [Python 3.13 from python.org](https://www.python.org/downloads/macos/). The extension runs `/Library/Frameworks/Python.framework/Versions/3.13/bin/python3.13`.
2. Double-click `molequle-mac.mcpb` to install it in Claude Desktop. If the Windows build is already installed, uninstall it first.

It's built for Apple Silicon. To rebuild it, run `sh tools/build-mac-mcpb.sh` from the project root.

The simulation runs in the browser, so keep the Molequle tab open and not minimized. A minimized Safari window pauses the page, and the tools then report stale state.

### Manual Setup (Linux, macOS, other MCP clients)

The extension is a small Python stdio server, `mcp/server/main.py`. Any MCP client can launch it directly from your copy of the project. You need Python 3.10 or newer.

1. Follow the [Quick Start](#quick-start) and keep the server running.
2. Install the bridge's dependencies (a virtual environment is fine; then use that environment's `python` below):

   ```bash
   python3 -m pip install -r mcp/requirements.txt
   ```

3. Register the server with your client, using the absolute path to your Molequle folder.

   **Claude Code:**

   ```bash
   claude mcp add molequle -e MOLEQULE_API_URL=http://localhost:3333 -- python3 /path/to/Molequle/mcp/server/main.py
   ```

   **Claude Desktop or any client with a JSON config** (`mcpServers` in its config file):

   ```json
   {
     "mcpServers": {
       "molequle": {
         "command": "python3",
         "args": ["/path/to/Molequle/mcp/server/main.py"],
         "env": { "MOLEQULE_API_URL": "http://localhost:3333" }
       }
     }
   }
   ```

4. Restart the client. The `molequle_*` tools appear once it connects. Like the extension, they only work while the Molequle server is running and the simulation is open in your browser.

### Rebuild from Source

```bash
cd mcp
pip install --target lib -r requirements.txt
npx @anthropic-ai/mcpb pack . ../molequle.mcpb
```

### Available Tools

| Tool | Description |
|------|-------------|
| `molequle_get_state` | Get simulation snapshot (summary, full, or entities only) |
| `molequle_get_events` | Get event log with filtering by type and tick range |
| `molequle_get_metrics` | Get time-series data (population, params, terrain stats) |
| `molequle_get_history` | Get context map — the spatial memory of the simulation |
| `molequle_get_config` | Get current configuration values |
| `molequle_set_params` | Adjust simulation parameters remotely |
| `molequle_control` | Pause, resume, reset, toggle smoother, start new run |
| `molequle_name_dot` | Give a dot a name, change it, or clear it |
| `molequle_list_names` | List named dots: alive, or how they died |
| `molequle_list_saves` | List saved state files |

The Molequle server must be running for the MCP tools to work.

## ChatGPT Desktop (Community Plugin)

ChatGPT users can connect through [molequle-chatgpt](https://github.com/Anonymous-Therapist/molequle-chatgpt), a community-contributed plugin by [@Anonymous-Therapist](https://github.com/Anonymous-Therapist). It packages Molequle's Python MCP bridge as a local ChatGPT Desktop/Codex plugin with the same observe-and-control tools. Like the Claude extension, it's local only: run this project and keep the simulation open in your browser. See that repo for install steps.

It's maintained separately from Molequle, so please report issues with it on its own repo.

## State Persistence
The simulation auto-saves every ~50 seconds, and immediately when a new run starts. On reload, it resumes from the last saved state, including visual settings. State files are stored in `server/data/`; their names include the run's seed.

Stop the server before you move or rename the Molequle folder. If the folder moves while the server runs, nothing can be saved: the server says so in its terminal, the page shows a notice, and saving continues once the folder is back at its old path.

Trend history (`trends.json`) and the weather log (`weather-log.json`) are saved every 5 minutes when they have new data, on `POST /api/flush`, and on a graceful shutdown (`Ctrl+C`).

Under physics version 2, reloading continues the exact world: saves carry the random generators' state and the full-precision context map. Version 1 worlds (saved before 2.1) resume approximately, as they always have. See [Determinism and Chaos](#determinism-and-chaos).

## Project Structure
```
emergent-system/
  server/
    index.js          Express server + REST API
    data-folder.js    Reports failed saves, and a data folder that has gone missing
    package.json
    data/             Saved state files
  client/
    index.html
    css/style.css
    js/
      main.js         Browser entry point: animation loop, UI, server communication
      sim.js          Simulation core: world state and the per-tick rules (no DOM)
      params.js       Config defaults + tunable param ranges (shared with server)
      entity.js       Entity class with parameters and behavior
      context-map.js  Accumulated history grid
      dmath.js        Deterministic sin/cos/log/pow (fdlibm port)
      simmath.js      Routes sim-core math to dmath or native Math (math mode)
      chaos.js        Chaos knobs: perturbations and cosmic rays
      renderer.js     Canvas rendering: frame composition, trails, bonds, entities
      sprites.js      Pre-rendered entity sprite atlases (glow, lit body, highlight)
      elements.js     Element materials: color ramps and lighting properties
      weather-fx.js   Weather visuals (storm, bloom, current, season effects)
      view3d.js       3D view: scene, beads, bonds, floor, camera (Three.js)
      effects3d.js    3D effects: storms, lightning, tails, snapping bonds, weather
      follow3d.js     Following one bead, and its readout
      labels3d.js     Names floating above beads
      names.js        Names for dots: cleaning, lookup, save format (shared with server)
      lifelog.js      What the page has seen of each bead's life (scars, deaths)
      graphics.js     Checks whether the browser can draw 3D, and says so if not
      fps.js          Frame-rate readout
      events.js       Event logging and server communication
      ui.js           Control panel, sliders, charts
      weather.js      Seasonal cycles, currents, blooms, storms
      prng.js         Seeded random number generator
      runheader.js    Run header: physics version and runtime, recorded with every push/save
    lib/three/        Three.js r188 (MIT), loaded only by the 3D view
  mcp/
    manifest.json     MCPB extension manifest
    server/main.py    Python MCP server (FastMCP)
    requirements.txt
    lib/              Bundled Python dependencies
  molequle.mcpb       Packaged desktop extension (Windows)
  molequle-mac.mcpb   Packaged desktop extension (Mac, Apple Silicon)
  tools/
    build-mac-mcpb.sh Builds molequle-mac.mcpb
    molequle-play.mjs Headless harness CLI (recipes, trace, mathlog, selftest)
    harness.mjs       Headless worlds, state hashes, golden-trace definitions
  tests/              Golden traces, dmath accuracy, chaos/resume, legacy, names, data folder, lint guard
  .github/workflows/  Determinism CI (Node 22/24 x Linux/Windows/macOS)
  docs/screenshots/   Element screenshots
  CHANGELOG.md
```

## License

MIT
