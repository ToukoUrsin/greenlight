# Agent EPSILON: the 3D information layer and the maximum use of existing material

*Started 2026-12-04 15:25 EET (UTC+2) by research agent EPSILON for Tomorrows Studio. Brief from the team lead: research and design the 3D information layer (plan to 3D and plan-to-room, location from open data, sun and light studies, client captures, archives and venue material, event layouts in 3D) and a ranked build plan for our Blender lane. Read first: `studio/PLAYBOOK_BUILDINGS_AND_EXPERIENCES.md` (sections 7, 8), `studio/HIGH_PRODUCTION.md` (3, 6, 7.5, 10), `blender/README.md`, the geometric navigator. Proposals only: no GPU jobs, no ssh, no downloads of large datasets, no contact with anyone.*

*Conventions: **[S]** = sourced (URL given), **[J]** = my judgement. `T` = uncertainty (0 crystallized, 50+ fog), `A` = value if right (higher is better). Findings are appended as they are made; the synthesis and "To the next agent" come last.*

LOCATE (15:25): emerging and aligned. The playbook already names the four information scenes (plan, location, light, layouts) and the rule of taste; what is missing is the concrete toolchain, the licences, the time per use, and which one to build first. Backward beam: three reusable Blender tools that turn a listing's address and floor plan into truthful 3D in under an hour each. Forward beam: Blender 5.2 + GPU Cycles on the farm, the blockout kit (scene.json, rigs, `--script scene.py`), Depth Anything V2 and BiRefNet already warm on arctic-3d, LTX-2.5 with a first-frame anchor.

---

## F1. SURPRISE (15:35): Liisankatu 27 has a complete heritage archive one API call away

I asked the public Finna API (`https://api.finna.fi/v1/search?lookfor=Liisankatu 27&filter[]=format:"0/Image/"`) and got **148 image records**, of which these are about the building itself **[S, live query 2026-12-04 15:30]**:

| Record id | What | Year | Rights | Archive |
|---|---|---|---|---|
| `hkm.93B38C6C-C6A2-428F-A2FA-A95F7F64EBA5` | "Elisabetinkatu (=Liisankatu) 19, 21, 23, 25, 27, 29"; the summary says: number 21's neo-renaissance house by Kiseleff & Heikel 1886, **in the background number 27's construction site** (scaffolding, far left of frame) | 1893 | PDM (public domain mark) | Helsinki City Museum, photographer A.E. Rosenbröijer |
| `hkm.49DC29D2-AC38-4211-858D-6FCEF9A3BBC5` | "View from Liisankatu 27's gateway toward the street": the arched passage, iron gates open, cobbles and tram rails beyond, bare trees; portrait 1280x1920 master | 1973 | PDM | Helsinki City Museum, photographer Eeva Rista |
| `hkm.BFC84BC4-97EC-4C5A-93BB-C32620F9832B` | "Liisankatu 27's door" | 1973 | PDM | HKM |
| `hkm.A54DCCBF-F13B-459D-BD19-2BA04C39D351` | "Liisankatu 27's back courtyard" | 1973 | PDM | HKM |
| `hkm.92BDE41E-ED49-40E9-86D2-798A0DEC95AC` | "Liisankatu 29, 27, 25, 23": the street in rain and fog from the Kaisaniemenkatu end | 1970 | PDM | HKM |
| `sa-kuva.sa-kuva/137866`, `137895` to `137897` | The courtyard of Liisankatu 27 in 1944, traces of a bomb that fell into it | 1944 | CC BY 4.0 | Military Museum, SA-kuva archive |
| `hka.139879309684900_166980376036300` | "Liisankatu 27, facade drawing" | 1889 | not stated in the API | Helsinki City Archives, "Maistraatin rakennuspiirustukset" (the magistrate's building permit drawings) |
| `hka...373702500`, `...370464600`, `...372148900`, `...372809800` | Section, site and floor plan (1883); facade and floor plan (1872, 1833); facade and site plan (1848) | 1833 to 1889 | not stated | Helsinki City Archives |

Image access: every HKM record has `imagesExtended[].urls.master` (`https://finna.fi/Cover/Show?source=Solr&id=<id>&index=0&size=master`), which served 1427x1920 and 1280x1920 JPEGs for the two I sampled **[S, tested]**. That is enough for a vertical 1080x1920 shot and for a 16:9 shot inside a frame or as a dissolve layer, not for a full-bleed 4K landscape.

What this gives the film (judgement **[J]**): the heritage spine (playbook spine E) for Liisankatu is not hypothetical; it is fully stocked. Three moves are now concrete:
1. **The gateway then and now.** The 1973 photograph is taken from inside the passage looking out, portrait, with the arch framing the street. The film sketch in HIGH_PRODUCTION 8.3 opens on "the arched gateway passage, a slow push through it". Align the listing's gateway photograph to the 1973 one (fSpy or a homography on the arch, see F4) and dissolve 1973 into today, mid-push. One of the strongest possible first three seconds for a vertical cut, entirely true. *T20 A75.*
2. **The drawing becomes the building.** The 1889 facade drawing (the permit drawing, if the archive confirms it is the built design) dissolves into today's facade photograph at the same scale. Architects' drawings are the most elegant information image there is, and they are the building's own. *T35 A70* (T for: the rights on City Archives scans are not in the API, and whether 1889 is the built scheme needs a look at the drawing).
3. **The street then and now.** 1893 (the house under scaffolding at the far end, the street cobbled, sunlit) and 1970 (rain and fog) against today's street photograph. A one-line story where text is allowed: "Built 1893." *T25 A55.*

**Constraint found in the rights text [S]:** HKM's PDM notice asks for photographer and archive credit and says, in Finnish, that the user is responsible for privacy and that using photographs of persons in marketing or advertising is forbidden without the person's consent. The 1973 gateway frame has a passer-by in profile in the arch. Rule for us: in marketing films, use archive frames where nobody is recognisable, or hold the dissolve so the figure is never the subject; prefer the empty frames (door, courtyard, facade). Credit line in the end card or the video description: "Photo: Eeva Rista 1973, Helsinki City Museum".

**Generator (ascent):** Finland's memory institutions publish through one aggregator (Finna) with one open API, the address is in the title or the subject string of most building photographs, and the city archive's permit drawings are indexed by street address too. So **the address alone retrieves the building's history**; this works for every old building in Helsinki and many in other Finnish cities, not only this one. It belongs in the material audit as an automatic step: `address -> finna search -> contact sheet of then-images with rights`. *T15 A70.*

## F2. The two listings, as facts the 3D layer can use (15:45)

**Liisankatu 27, Kruununhaka** (`https://bo.fi/kohde/bo20255930/`, read 2026-12-04) **[S]**: built **1893**, a brick building "completed in the late 1800s", gable roof, painted ceilings "from the building's early years"; the flat is **238 m², floor 4 of 4** (the top floor), 7 rooms, kitchen, two bathrooms, WC, laundry, hall; no balcony for this flat; **"from the living room's marble windowsill the view reaches the Cathedral"** (Tuomiokirkko); 40 photographs on `oviproprodstaticimages.s3.amazonaws.com`, none labelled as a floor plan in the HTML (one of the 40 may be the plan; to check by eye); no video or tour; debt-free price EUR 1,950,000.

Two corrections that follow **[J]**:
- The playbook and HIGH_PRODUCTION call it a "Jugend flat". An 1893 building is from the historicist (neo-renaissance) period, a decade before Jugend reached Helsinki. No film text, voice line or brief should say "Jugend"; let the archive say "1893". *T15 A40.*
- The 1893 photograph in F1 shows the house in **its year of completion**, under scaffolding. "Built 1893" is a fact we can show, not write.

**The view to the Cathedral is the 3D layer's best fact for this flat [J]:** from a top-floor window on Liisankatu, a sightline runs over the roofs of Kruununhaka to the Cathedral's dome. In the Helsinki CityGML model (F5) this is a three-second information shot that no photograph can give: the white model of the blocks, the flat's window in the accent colour, a thin line of light to the dome, then a dissolve into the listing's photograph of the view from the windowsill. It is true by construction (the model is the city's survey; the view is the broker's own claim) and it explains a selling point the broker already chose. *T25 A70.*

**Hiiralankaari 24, Westend, Espoo** (`https://sothebysrealty.fi/fi/kohde/hiiralankaari-24`) **[S]**: built **2010, designed by architect Pekka Helin**, cast-in-place stone house; living area 378 m², total 434 m², **plot 1,928 m²**, two floors, 6 rooms plus a separate flat and a three-car garage; the plot is **"sheltered and opening to the south"** with "green and maritime views far to the horizon"; huge sliding glass doors to the terraces, an upper terrace, a covered outdoor dining area; 51 photographs on `images.linear.fi`; the page has "Pohjakuva" (floor plan) and "Katso video" tabs; price EUR 4,200,000.

What follows **[J]**: "opening to the south" plus a sea view plus terraces is exactly the sun-study case (F8): the plot's real orientation, the sun's real path in June and in December, the shadow of the house moving across the terrace. A Pekka Helin house is also a design story (an architect whose name buyers know); where the brand allows one line, the architect's name is the line.

## F3. DEAD for client films: Google Photorealistic 3D Tiles (15:47)

The Map Tiles API policies (`https://developers.google.com/maps/documentation/tile/policies`, read 2026-12-04) **[S]** permit a video only as a "promotional video" that is "no more than 30 seconds", "about the capabilities of your application(s)", "clearly marked 'for promotional purposes only'", with the Google Maps logo and the data credits on screen, and "may not be resold separately or as part of the software, application, or user experience". The same page forbids "content based on Google Maps Content" (its examples include 3D and terrain models) and "offline uses". A paid listing film for a broker fails on purpose, labelling, attribution (a Sotheby's film carries no text) and resale. *T10 A0 for client films.* Revival condition: a custom licence from Google sales, or the EEA terms (linked from the policy page, not read) saying otherwise. The same reasoning applies to Cesium ion's Google tiles stream, which is the same content. It is also the wrong look for us: photogrammetric city mesh reads as a game or a map app, which is the opposite of the white architectural model the playbook wants.

The open Finnish data (F5, F6) is better on every axis we care about: CC BY 4.0, a credit line in the description is enough, and it is built from the city's own survey, so the model is true.

