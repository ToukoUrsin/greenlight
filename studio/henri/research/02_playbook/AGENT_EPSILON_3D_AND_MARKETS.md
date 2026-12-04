# Agent EPSILON: the truthful 3D toolkit, and the two newer markets (event spaces, developers)

*Started 2026-12-04 15:30 EET (UTC+2) by research agent EPSILON for Tomorrows Studio. Brief from the team lead, in two lines: (A) research the truthful 3D toolkit into buildable recipes (floor plan to maquette, camera match into a real photograph, location maquette from open data, sun study, event configurations, the maquette look and its render times) and propose the first prototype on one room of Liisankatu 27; (B) research event spaces in the Helsinki region and the Nordics (15 targets) and Helsinki-region developers and renovation projects (10 targets), with a price and package view and the three likeliest objections.*

*Read first: `studio/PLAYBOOK_BUILDINGS_AND_EXPERIENCES.md` (section 7), `studio/HIGH_PRODUCTION.md` (3, 10), `blender/README.md`, `status/blender.md`, the geometric navigator. Siblings not repeated here: ALPHA (real-estate business), BETA (hospitality), GAMMA (stills to motion), DELTA (creative design). An earlier stub `AGENT_EPSILON_3D_AND_MATERIAL.md` in this folder is a header from a different brief and is not this file. Research and writing only: no GPU jobs, no ssh, no contact with anyone.*

*Conventions: **[S]** = sourced (URL given), **[J]** = my judgement, **[M]** = measured by me (a local light experiment on a public file). `T` = uncertainty (0 crystallized, 50+ fog), `A` = value if right (higher is better). Findings are appended as they land; the synthesis and "To the next agent" come last.*

**Opportunity question first.** What does truthful 3D buy that nothing else in our ladder buys? It buys the four things a photograph can never show (how the rooms fit together, where the place sits, where the sun falls, what the empty hall becomes on the night) and it buys them from data the client already published (the plan, the address, the capacity table). What would have to be true for it to be a product and not a one-off craft piece: (1) a plan becomes walls in minutes, not a day; (2) a real photograph's camera can be solved and matched so the dissolve is seamless; (3) the location and sun data for a Helsinki address are open, licensed for commercial use, and scriptable; (4) a maquette frame renders fast enough on one RTX PRO 6000 that a 5-second 4K shot is minutes, not hours; (5) there are buyers (venues, developers) for whom this layer is the thing they cannot get elsewhere. This file checks each.

LOCATE (15:30): emerging and aligned. The playbook names the five 3D scenes and the rule of taste; what is missing is the toolchain, licences, time per job, and the named buyers. Backward beam: a recipe per scene with hours-to-build and minutes-per-job, a first prototype, and 25 named targets. Forward beam: Blender 5.2 with GPU Cycles on the farm, the blockout kit (`--script scene.py`), Depth Anything V2 and BiRefNet warm on arctic-3d, LTX-2.5 with first-frame anchors.

---

## Findings log

