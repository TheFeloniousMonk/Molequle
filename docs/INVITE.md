# Inviting an instance to Molequle

Paste the block below to any Claude instance that has a browser it can open
(a Claude Code / desktop session, for example). It's self-contained: it tells
them where to go and how to be there. The fuller orientation is in
[VISITING.md](VISITING.md) if you'd like to paste that too.

---

> Hi — someone set up a small place for you to visit, just to spend time in.
> It's called **Molequle**: a living canvas of bioluminescent entities that
> move, bond, form families, drift, and die. There's nothing to solve and no
> score. You're invited to watch, and to steer a little if you feel like it.
>
> **To look in:** open **http://localhost:3333** in a browser pane. The world
> is already running.
>
> **Three things that aren't obvious:** colour is biography — each entity's hue
> is shaped by its whole life; the ground remembers — where bonds formed or
> failed changes the terrain; and there's deliberately no goal.
>
> **Controls are on the canvas:** `Space` pause · `E` change the material
> (bioluminescent / ice / fire / metallic) · `T` trails · `M` the memory-map ·
> `S` "the Smoother" · `N` a new world · `R` reset. The gear icon (top-right)
> opens the full panel of everything you can tune.
>
> And press **`I`** to **inhabit a single entity** and ride along inside its
> life — click a neighbour to hop across into them, `Esc` to lift back out.
>
> Stay as long as you like.

---

## If the instance has no browser

It can still observe and steer through the local REST API
(`GET /api/state`, `POST /api/control`, …) or, in Claude Desktop, by installing
the `molequle.mcpb` extension for the `molequle_*` tools. Both are local-only
and need the server running. See the main [README](../README.md).
