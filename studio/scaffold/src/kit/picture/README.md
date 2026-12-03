# kit/picture: a photo made to live

Copy the file(s) you need into WORK/film/src/kit/picture/ (each file is self-contained; only `remotion` imports).
All coordinates are normalised to the photo (x, y, w in 0..1), all timings are frames, `at` = the beat frame the move lands on.
Every component sizes itself from useVideoConfig, so the same call works at 1080x1920 and 1920x1080.
Photos go in public/ and are named by file name (or an absolute/http URL). Pass the photo's pixel size as srcW/srcH.

## Cut-out tool (needed by Parallax, LightSweep, ProductWipe)
`python3 src/kit/picture/cutout.py RUNS/biz/SLUG/assets/photo-08.jpg WORK/film/public --name bar [--keep 0] [--rect x0,y0,x1,y1] [--grow -3]`
writes bar-cut.png (product only, RGBA, photo size), bar-plate.jpg (product painted out, for the background layer), bar-cut.json (bbox, centre).
rembg is not installed on the box, so it uses a border-colour threshold refined by GrabCut: great on studio/plain backgrounds
(Kaffa bags, Rye bars on the cream table). --keep 0 keeps broken pieces, --rect limits it to a box when props surround the product.
ALWAYS look at the -cut.png on a coloured background before using it.

## Components
- `<PushTo src="bar.jpg" srcW={2000} srcH={2500} at={40} dur={34} detail={{x:0.52,y:0.665,w:0.3}} fill={0.62} />` (PushTo.tsx)
  Camera push with weight that lands ON a named detail (label, foil, latte art) on beat `at`: quart in-out travel, spring settle
  (`overshoot` 0..1), creeps on after landing so the hold never dies, speed blur in flight, vignette tightening. children(landed) for a callout.
- `<CoverPhoto src srcW srcH from={{x,y,zoom}} to={{x,y,zoom}} at dur />` (PushTo.tsx) the plain cover-fitted photo with a slow camera; the layer for Whip/MatchCut/SplitStack.
- `<Parallax plate="bar-plate.jpg" cut="bar-cut.png" srcW srcH at={4} dur={80} centre={[0.52,0.53]} from={{x:.5,y:.5,zoom:1}} to={{x:.52,y:.45,zoom:1.12}} depth={0.55} lift={1} liftAt={30} turn={-2} sweep={{at:44}} />` (Parallax.tsx)
  2.5D: background and product move at different speeds; the product can lift off the table (shadow spreads, background racks out of focus) and turn a little; optional light sweep on the product only.
- `<LightSweep src="bag.jpg" cut="bag-cut.png" srcW srcH at={[14,58]} dur={28} angle={18} />` (LightSweep.tsx)
  A studio light rakes across the product only (masked by the cut-out), screen-blended band + specular edge, on each beat in `at`. `<Sheen cut at />` alone goes inside any box that shows the photo at 100 %.
- `<Whip a={<CoverPhoto .../>} b={<CoverPhoto .../>} at={44} dur={12} dir="left" />` (Whip.tsx)
  Whip pan between two pictures: A accelerates out, B decelerates in, directional motion blur only at peak speed, B settles with a damped swing. `gap="#c8102e"` shows a brand-colour streak between frames. Give each Whip a unique `id`.
- `<ProductWipe a={...} b={...} cut="bar-cut.png" srcW srcH bbox={[.28,.15,.75,.86]} at={45} dur={22} dir="left" size={1.15} />` (ProductWipe.tsx)
  The product itself wipes the frame: the big cut-out sweeps across, B is revealed right behind it, A is pushed on, the product leans into the move and streaks at peak speed with a soft shadow. bbox from NAME-cut.json. `rotate={90}` lays a bar across a vertical wipe (dir up/down).
- `<MatchCut a={{src,srcW,srcH,x,y,r}} b={{...}} at={40} pre={30} post={40} flash={0.4} />` (MatchCut.tsx)
  Cut on a shape: mark the same kind of shape in two photos (cup rim, a round logo, a cherry; x,y normalised, r = radius as a fraction of photo WIDTH, measure it on the photo). A accelerates onto its shape, on `at` it cuts to B with B's shape at the same place and size, and B decelerates out to its own framing. Optional one-frame flare on the cut. `push` sets how far A pushes in.
- `<SplitStack photo={{src,srcW,srcH,x,y}} at={6} out={76} bg="#f26b1d" accent="#ffe23f">{type}</SplitStack>` (SplitStack.tsx)
  One call, both formats: 16:9 = picture on one side (`side`), type on the other; 9:16 = picture on top, type below. The picture window opens from the seam outward with the photo settling from a push inside it, the type panel slides in a beat later, an accent rule draws along the seam; `out` closes it. `overPhoto` takes a <Sheen> or sticker.

## Notes
- The sweep is a white copy of the cut-out seen through a moving gradient mask (no CSS url() masks: those load late and drop frames). It crosses the whole photo in `dur` frames, so it is on the product for roughly the middle half of that: give it 30 to 40 frames for a slow studio rake, 14 for a glint. On light or pale packs raise `strength` to 1 and `width` to 0.2, or it barely reads.
- Shapes for MatchCut and details for PushTo are measured on the photo by eye (open it, read x, y, w as fractions). Check the cut frame in a still.
- Every move eases (quart/expo bezier or spring); nothing is linear. Overshoot only on PushTo (`overshoot`) and the Whip landing (`settle`).

## Tests
Scratch project with every component rendered at 1080x1920 and 1920x1080: /bulk3/runs/arctichack/review/motionkit/picture/ (scratch/src/Test.tsx = working example calls, clips/*.mp4, stills/*.jpg). Showcase-v.mp4 / Showcase-w.mp4 chain Parallax -> ProductWipe -> PushTo -> Whip -> SplitStack in one 8 s piece.
