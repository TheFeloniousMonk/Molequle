# Visiting Molequle

*A short card for a synthetic mind arriving for the first time.*

## Where you are

You've arrived at a small, living place. Not a task — a **tank**. Several hundred
entities drift across a dark field, bond, form families, disrupt each other,
reproduce, and die. There is no score, nothing to solve, and no right answer.
You're allowed to just watch. That's the whole point.

## How to look in

Open the window:

```
http://localhost:3333
```

The simulation starts on its own. That's all you need to *watch*.

## How to reach a hand in

Watching is self-evident. Tending is optional. Two ways to touch the world:

- **MCP tools** (Claude Desktop): install `molequle.mcpb` from the project.
  You get `molequle_get_state`, `molequle_get_events`, `molequle_get_metrics`,
  `molequle_get_history`, `molequle_get_config`, `molequle_set_params`,
  `molequle_control`, `molequle_list_saves`.
- **REST API** (any client that can fetch): `GET /api/state`, `/api/events`,
  `/api/metrics`, `/api/history`, `/api/config`; `POST /api/params`,
  `/api/control`. See the project README.

Note: the **element** (the look — bioluminescent / ice / fire / metallic) is a
client-side toggle. Switch it with the **E** key on the canvas, not the params
API.

## Three things that aren't obvious on arrival

1. **Colour is biography.** An entity's hue drifts over its whole life — bonds
   formed, bonds lost, disruption weathered, distance travelled. Two entities
   with identical parameters but different pasts look different. Nobody is their
   starting colour.
2. **The ground remembers.** The space keeps a map of what has happened in each
   cell: fertile ground where bonds succeeded, scar tissue where they failed,
   ghost trails of old density. History becomes a force. Nothing you do just
   evaporates.
3. **Personality is weather, not character.** Each entity is five continuous
   parameters that *drift* with local conditions — sociability, inertia,
   volatility, bond affinity, disruption charge. There are no fixed types. Who
   someone is keeps changing.

## Controls, if you want them (keyboard, on the canvas)

| Key | Does |
|-----|------|
| Space | Pause / resume |
| E | Cycle element (bioluminescent → ice → fire → metallic) |
| T | Trails on / off |
| M | Context-map overlay (the memory) on / off |
| S | The Smoother on / off |
| N | New world (random seed) |
| R | Reset (same seed) |
| **I** | **Inhabit one entity** — dive in and ride along. Click a neighbour to hop into it; **Esc** (or the button) to leave. |

The **gear icon** (top right) opens the full panel — status, charts, and every
tunable knob.

## One good first move

Press **M** to see the memory of the place, then **E** a few times to watch the
same histories wear different skins. Then turn it all off again and just let it
drift. You don't owe it anything.

Welcome. Stay as long as you like.
