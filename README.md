# Yard Master – HGV reversing game for HGV1 Radio

Browser mini-game: reverse a UK artic onto a loading bay. HTML5 Canvas +
TypeScript, built with Vite into one static folder. No CDNs; the optional
leaderboard is a small PHP + MySQL API.

**Play it: <https://hgv1yardmaster.online>**

> **Status: version 1.4.** 20 levels (5 with a trailer pick-up), first- and third-person 3D views, a Daily Yard, night/rain, Pro-view
> mirrors, touch and gamepad controls, synthesised sound, share card, and an
> online leaderboard with verified replays. See [Deploying](#deploying),
> [Leaderboard](#leaderboard-serverapi) and [Version 2 ideas](#version-2-ideas). The full
> deploy/WordPress guide will be added at the end.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173 (also on your LAN IP for phones)
npm run build      # static output in dist/
npm run preview    # serve dist/ locally
```

## Controls (desktop)

| Key | Action |
| --- | --- |
| ← → / A D | Steer (wheel turns at a limited rate; self-centres slowly) |
| ↑ / W | Forward (brakes first if rolling backwards) |
| ↓ / S | Reverse (brakes first if rolling forwards) |
| Space | Handbrake on/off |
| R | Restart |
| Esc | Pause |
| `` ` `` or F3 | Debug overlay |
| V | Pro view mirrors on/off (overhead view) |
| C | Next view: overhead → first person → third person |
| Q / E, or drag the view | Look left / right (first person) |
| Drag the view | Swing the camera round and up or down (third person) |
| 0 | Put the third-person camera back to its default spot |
| M | Sound on/off |
| + / − or mouse wheel | Zoom (overhead and third person) |

### Touch (phones and tablets, landscape)

Touch mode switches on automatically on touch devices.

- **Steering wheel (bottom-left):** drag round to steer; 270° of drag is
  full lock (`STEERING.touchWheelDegreesToLock`). Let go and the truck
  self-centres, with the wheel following it back.
- **REV / FWD pedals (bottom-right):** hold to drive. They're multi-touch,
  so you can steer and pedal at once.
- **P button:** handbrake on/off.
- **Top-right buttons:** pause, sound on/off and full screen. On Android the full-screen
  button also locks landscape; the iframe needs `allow="fullscreen"`.
- **Portrait:** plays too. The time panel moves below the gauges, and a
  one-off tip suggests turning sideways for a bigger view.
- **HUD:** the gauges move to a compact panel top-left, and tutorial tips
  name the on-screen controls.
- **iPhone:** Safari won't let a web page go full screen, so the ⛶ button
  shows how to **Add to Home Screen** instead; opened from there the game runs
  with no browser bars (`public/manifest.webmanifest`, `apple-mobile-web-app-*`
  tags). Pinch and double-tap zoom are blocked while the page is at normal
  size (the second tap of a quick double tap is cancelled, and still presses
  the button it landed on) (a zoomed page can still be pinched back out and is reset after a
  rotation), Safari's landscape text enlarging is switched off, and the game
  picture stays clear of the notch (`src/core/ios.ts`).

### Gamepad (standard mapping – Xbox / PlayStation)

| Control | Action |
| --- | --- |
| Left stick / d-pad | Steer (the stick sets the angle directly) |
| RT / LT | Forward / reverse |
| A | Handbrake (in menus: press the highlighted button) |
| D-pad (menus) | Move between buttons |
| Start | Pause |
| Y | Restart |
| X | Pro view mirrors |
| Back / Select | Sound on/off |

The brief asked for `D` to toggle debug, but `D` is already "steer right"
under WASD, so debug uses `` ` `` / F3 instead.

## Tuning the handling

Every vehicle constant is in **`src/config/vehicle.ts`**: dimensions,
steering lock/rate/self-centring, speeds, acceleration, jackknife angle,
and the metres→pixels constant. Change a number, save, and the dev server
reloads.

## Levels (`src/levels/*.json`)

| # | Name | What's new |
| --- | --- | --- |
| 1 | First Drop | Straight back, empty dock, tutorial prompts |
| 2 | Tight Squeeze | Straight back between parked trailers, slightly off line |
| 3 | Sight Side | First 90° reverse, trailer swinging to the driver's side |
| 4 | Cone Alley | Sight side with a coned-off yard |
| 5 | Blind Side | 90° onto the nearside |
| 6 | Sawtooth | 45° angled bays in a busy yard |
| 7 | Short Run-Up | Cramped yard – shunts expected |
| 8 | Night Shift | Dark yard: headlights, reversing lights and dim dock lamps only |
| 9 | Wet Wednesday | Rain: fog, and 70% grip on forward pull-ups |
| 10 | The Monday Morning | Tight, blind side, trailers both sides, tough targets |
| 11 | Pick-Up | **Pick-up:** couple to the trailer first (straight back under it), then a straight delivery |
| 12 | Trailer Park | Pick-up from a row of parked trailers, then 90° sight side |
| 13 | Night Collection | Pick-up by the fence in the dark, then sight side |
| 14 | Wet Collection | Pick-up in the rain and fog, then blind side |
| 15 | Monday Collection | Cramped pick-up, then blind side with a shunt |
| 16 | Corner Shop | **Rigid:** an 18-tonne box rigid into a tiny shop yard |
| 17 | Market Street | Rigid, in the rain, blind side off a narrow service road |
| 18 | Cold Store | **Fridge trailer**, at night, between full bays |
| 19 | Plant Hire | **Low loader** with a digger: slow to answer, swings wide, no buffers |
| 20 | Site Compound | Low loader into a coned-off building site in the rain |

Levels unlock one at a time; stars and best times are saved per level.
For testing, add `#unlock-all` (or `#unlockall`) to the end of the URL to
play any level; nothing extra is saved. It works when added to an
already-open page (the level select refreshes), and when the game is
embedded, on the host page's address too, as long as it's the same domain.

### Adding or editing a level

Levels are JSON files played in filename order. Copy one, change it, and
rebuild; no code changes are needed. The main fields:

- `width`, `height` – tarmac size in metres (x → east, y → south).
- `buildings` – `{ x, y, w, h, angle? }` rectangles.
- `docks` – rows of bays: `{ x, y, along, heading, count, width?, length?,
  spacing?, firstLabel?, buffers?, pods? }`. `heading` is the direction out
  of the bay (90 = south); `along` is the direction the row runs. For angled
  (sawtooth) docks, set `pods: true` so each bay gets its own dock block.
- `targetBay` – the label of the bay to reverse onto.
- `vehicle` – what the player drives: `curtainsider` (the default),
  `fridge`, `lowloader` or `rigid` (see [Vehicles](#vehicles-srcconfigvehiclets)).
  Pick-up levels need an artic.
- `obstacles` – `cone`, `bollard`, `trailer` (x, y = rear centre + heading),
  `trailer-in-bay` (bay label), `wall`/`kerb` (centre, length, width, angle).
- `markings` – painted `text`, `hatch` boxes and `line`s (decoration).
- `conditions` – `night`, `rain`, `forwardGrip` (0–1), `visibility` (metres).
- `stars` – `three` and `two`, each `{ shunts, time }`.
- `tutorial` – `{ trigger, text }` prompts. The triggers are `start`,
  `reversing`, `drift`, `nearBay`, `aligned`, `shunt` and `contact`.
- `driveOut` – a list of `{ throttle: 1 | -1, steer: -1…1, dist: metres }`
  moves that drive the rig OUT of the bay. This is the level's proof that it
  can be solved.
- `pickup` (pick-up levels) – `{ driveOut, tractor }`. The trailer stands
  on its legs at `spawn`, and the tractor starts on its own at `tractor`
  (rear axle centre and heading). `pickup.driveOut` proves the coupling:
  starting coupled-position under the trailer, the tractor drives away along
  those moves, and `--write` sets `tractor` to where it ends.

Then run:

```bash
npm run check-levels            # validate every level
npm run check-levels -- --write # also set each spawn from the drive-out
```

The checker parks the rig on the target bay and replays the drive-out. It
fails the level if anything is touched. The vehicle model is
time-reversible, so a clean drive-out proves the reverse-in exists, and
`--write` puts the truck where the drive-out ends. It also prints the
route length and shunts as a guide for star targets. (Needs Node 22.6+.)

## Vehicles (`src/config/vehicle.ts`)

Each level sets its vehicle; the level card shows a tag (Rigid, Fridge,
Low loader) and the leaderboards stay per level, as before. Every size is in
`VEHICLES`, and the physics, collisions, bay check, overhead drawings,
mirrors and first-person view all read them from there.

| Vehicle | Size | How it drives |
|---|---|---|
| Curtainsider artic | 4x2 tractor (3.8 m wheelbase) + 13.6 m tri-axle trailer, bogie 7.7 m behind the kingpin | The original |
| Fridge artic | Same trailer as a box, with the fridge unit on the front wall | As the curtainsider |
| Low loader | Same tractor + 14.6 m step-frame trailer on small wheels, bogie 10 m behind the kingpin, a digger on the deck | Slower to answer the wheel, and swings wider: easier to hold straight, harder to get round a corner |
| 18-tonne rigid | Same cab on a 5.0 m wheelbase, 6.7 m box body over the back axle (9.15 m overall) | No articulation: turn the wheel the way you want the back to go. The HUD shows RIGID instead of the trailer gauge |

A rigid uses the same physics with the body bolted to the chassis: the
"trailer" is the body, its "kingpin" is the rear axle, and its heading
always equals the cab's. So the bay check, the buffers and the drive-out
proof work unchanged, measured from the back of the body.

To add a vehicle: add it to `VEHICLES`, a top-down drawing in
`src/render/draw-vehicle.ts` (`drawBody`), and a Blender model (below).

## Picking up a trailer (levels 11–15)

The tractor starts on its own ("SOLO" on the gauge) and the trailer stands
on its landing legs, with an orange cross over the kingpin.

- **Coupling:** reverse the tractor under the trailer's front until the fifth
  wheel meets the kingpin. It locks on if the fifth wheel is within 0.25 m of
  the kingpin sideways, the tractor is within 8° of the trailer's line, and
  you're doing 1.5 mph or less (`RULES.coupling`). A **coupling guide**
  (angle, off centre, distance to the kingpin) appears as you get close.
- **Then** there's a 1.5 s pause while the jaws lock, the air lines go on and
  the legs wind up, and from there it's a normal delivery.
- **Getting it wrong:** missing the pin or going too fast stops you against
  it with a contact (and tells you why); hitting it at 2.5 mph or more is a
  heavy contact. The trailer's body stands above the tractor's chassis, so
  only the cab can hit it; the chassis can hit the landing legs and bogie.
- **Scoring:** the clock and shunts run across the whole job. Pulling away
  after coupling isn't counted as a shunt.
- **Proof:** `npm run check-levels` proves both halves: the delivery (as for
  every level) and the coupling (`pickup.driveOut`). It also checks the
  trailer is left within the coupling angle.

## First and third person views (`src/render3d/`)

After **Play** (or **Daily Yard**) the player picks **Overhead View**,
**First Person** or **Third Person**. The choice is remembered.

- **One view per run:** switching mid-level (pause menu) restarts the run,
  so nobody can line up overhead and switch to first person just before the
  handbrake. **C** switches freely on the briefing card and before the truck
  has moved; after that it tells you to use the pause menu.
- **Leaderboard:** first-person runs show **(FP)** and third-person runs
  **(3P)** next to the name (and in the replay bar and the admin page). Each
  driver's best run in each view is kept separately. The game tags the run's
  replay with `view: "fpv"` or `view: "tpv"`; the server stores the view in
  `ym_scores.fp` (0 overhead, 1 first person, 2 third person).

### Third person

A chase camera high above and ahead of the cab, off to the driver's side,
looking back along the trailer: when reversing, the bay is in the middle of
the view. It follows the trailer's heading, smoothed, so a change of steering
doesn't swing the picture round (with no trailer coupled, it follows the
tractor). The overhead view's HUD, stats, bay guide and tips are drawn on
top; there are no mirrors.

- **Moving it:** drag to swing round the rig and tilt up or down; mouse
  wheel, + / − or a two-finger pinch to zoom; **0** or a double-tap puts it
  back. Switching view or restarting also resets it.
- **Upright phones** stand the camera further back, so the whole rig fits.

### The showcase

Wherever WebGL 2 is there, whatever view the player chose, the briefing card
and the delivery note have the level's vehicle behind them in 3D: the camera
sweeps slowly from one side of the cab to the other (not a full circle, which
would go through the dock building once the trailer's on the bay). The
backdrop is lighter there, and on wide screens the briefing card moves to the
left to leave room for the truck.

### First person

- **Driver's seat:** right-hand drive, eye about 2.5 m up, 0.55 m right of
  the cab's centre line. You see the dashboard, pillars and door tops, and a
  steering wheel that turns with the road wheels (desktop; on touch the
  on-screen wheel does that job).
- **Mirrors:** nearside (N/S) and offside (O/S) insets at the screen edges.
  Each is a real 3D render from the mirror head on the cab, looking back down
  the side and flipped left-to-right, so the trailer swings out of one mirror
  and into the other as it articulates, just like the real thing.
- **Looking round:** hold Q / E, or drag the view, to turn your head (up to
  about 130°); it drifts back to straight ahead when you let go.
- **The rig:** the tractor unit and trailer are proper 3D models made in
  Blender (see [3D models](#3d-models-art)). The front wheels steer, every
  wheel rolls, the trailer's landing legs stand on the ground until you
  couple and then wind up, and the brake, reversing and marker lamps light
  up. Parked trailers in the yard use the same model in their own colours.
  The cab is hollow with real window openings, so from the seat you look out
  past the actual pillars and dashboard. The models only download the first
  time a 3D view needs them (the rig's about 620 KB, the yard props 360 KB);
  until they arrive, or if they can't, simple shapes are drawn instead.
- **The dashboard:** the instrument cluster in front of the driver works.
  The speedometer and gear readout follow the truck, the rev counter rises
  as you pull away, and the two air-pressure needles drop a little each time
  you brake or let the handbrake off and then build back up. Warning lamps
  light for the handbrake, low air, headlights (night levels) and an
  uncoupled trailer. The revs and air are for show and don't affect how the
  truck drives. The dials are drawn by `src/render3d/cluster.ts` onto the
  model's `dash_screen` face (UV-mapped, left to right as the driver sees it).
- **The yard in 3D:** the floor is the 2D game's own top-down drawing used
  as a texture, so bay lines, numbers, hatching, the concrete dock aprons and
  the tyre marks match the overhead view exactly. Each dock has a shelter
  with its sectional door, leveller, red/green signal (green on the bay
  you're after), dock lamp and number board, and laminated rubber buffers;
  the warehouses are clad in ribbed steel with downpipes and personnel doors.
  Round the outside: a palisade fence with a gate, gatehouse, barrier and
  signs, the access road, a staff car park, lamp posts, a corner of skips,
  bins, pallets and roll cages, neighbouring units, trees, and a sky with
  clouds and hills. The props are Blender models (`art/build_yard.py`);
  cones, bollards and kerbs are still simple shapes.
- **Nothing new to hit:** all the scenery is outside the yard's boundary
  kerbs (lamp posts also stand on kerbed islands, which you'd hit anyway),
  so the physics, scores and replays are exactly as before.
- **Shadows:** the sun casts real shadows (a shadow map round the rig, also
  in the mirrors); faint ones in rain, none at night.
- **Night:** headlights, reversing lights, the trailer's amber side markers,
  the dock floodlights and the lamp posts light the scene in pools.
  **Rain:** fog closes in at the level's `visibility`.
- **Keeping it quick on phones:** everything in the yard that doesn't move
  is merged, once per level, into one mesh per colour, and each vehicle's
  fixed parts into one mesh per material (only the wheels and landing legs
  are separate), so a whole view is drawn in about 140 calls.
- **How:** a small WebGL 2 renderer written for the game (`gl.ts`, about
  300 lines, no libraries). The physics, scoring and replays are exactly the
  same in both views. Replays always play back overhead.
- **Support:** needs WebGL 2 (all current browsers). Where it isn't
  available, the First Person button is greyed out with a note.

## 3D models (`art/`)

The vehicles are built by Python scripts that run in Blender, so
every size comes straight from `src/config/vehicle.ts` and the model sits
exactly where the physics thinks the truck is.

| File | What it is |
|---|---|
| `art/build_tractor.py`, `art/build_trailer.py` | Build each model from scratch, save the `.blend` and export the `.glb` |
| `art/build_rigid.py` | The rigid: the tractor's cab and interior, moved forward onto a 5.0 m chassis, with a box body |
| `art/build_fridge.py` | The fridge trailer: the curtainsider with box sides and a fridge unit |
| `art/build_lowloader.py` | The low loader and the digger on it (it reuses the trailer's bogie, wheels and lamps) |
| `art/build_yard.py` | The yard's props, all in `yard.glb`: dock shelter (built for a 3.8 m bay and stretched to each bay), buffer, lamp post, palisade panel and post, gatehouse, barrier, pallets, roll cage, skip, bin, car, two kinds of tree, signs, personnel door. Objects are named `<prop>__<part>`; where each goes is worked out in `src/render3d/yard-dressing.ts` |
| `art/ym_blender.py` | Helpers all the scripts share |
| `art/*.blend` | The models, to open and look round in Blender |
| `src/assets/models/*.glb` | What the game loads (bundled with a hashed name, so browsers pick up changes) |
| `art/previews/*.jpg` | Renders, including the coupled rig and the offside mirror's view |

**Changing a model:** edit the script (sizes, shapes, colours), then in
Blender open it in the **Scripting** tab and press **Run Script**, or
headless:

```
blender --background --python art/build_tractor.py
blender --background --python art/build_trailer.py -- --render out/   # also render previews
```

It replaces whatever is in the open scene, so save other work first.
Editing the `.blend` by hand works too: export it to
`src/assets/models/` as glTF Binary (+Y up, apply modifiers, include custom
properties), but a later script run overwrites hand edits.

**Conventions** the game relies on: metres; the truck faces +X with Z up in
Blender; the tractor's origin is the centre of its rear axle and the
trailer's is the kingpin, both at ground level. Parts are found by name and
lamps by material name:

- `wheel_front_L/R` steer and roll about their own origin; every other
  `wheel_*` rolls.
- Only the models a level needs are downloaded, the first time they're needed.
  Parked trailers in the yard are always the curtainsider model.
- `landing_foot_L/R` carry a `travel` custom property: how far they wind up
  once coupled.
- Materials: `cab_paint` takes the theme's cab colour, `curtain` the
  curtain colour (or a parked trailer's own), `trailer_roof` the roof
  colour; `glass` is see-through and isn't drawn from the driver's seat;
  `light_head`, `light_tail`, `light_brake`, `light_reverse`,
  `light_indicator`, `light_fog`, `light_marker`, `light_marker_front`,
  `marker_red/yellow` and `mirror_glass` glow.
- The curtains are UV-mapped 0–1 along their length and height, with U
  running left to right as you look at that side, ready for a livery image.

## Night, rain and Pro view

- **Night:** a half-resolution light map darkens the yard, with the lights
  cut out of it. These are the headlights, reversing lights, tail lights,
  the trailer's amber side markers and a dim lamp over each dock door (the
  target bay's is brighter).
- **Rain:** screen-space rain, wet tarmac and fog beyond `visibility` metres.
  `forwardGrip` scales acceleration and braking when pulling forward.
- **Pro view (V):** nearside (N/S) and offside (O/S) mirror insets. Each is a
  rotated, cropped, mirror-image view of the world from the mirror heads on
  the cab, so the trailer swings out of one mirror and into the other as
  you articulate. The setting is saved.
- **Camera:** it frames the rig and the target bay together when they fit,
  otherwise follows the rig and leans towards the bay.

## Daily Yard (`src/levels/daily.ts`)

A new yard every day, changing at UK midnight, and the same for everyone. It
has its own leaderboard for the day.

- The date seeds a generator that picks:
  - the day's yard type: straight back, 90° sight side, 90° blind side, 45°
    sawtooth, or a tight yard needing shunts;
  - the target bay and parked trailers;
  - sometimes a cone line;
  - about one day in seven at night, and one in seven in the rain.
- Every candidate layout must pass the same drive-out proof as the 10
  levels, with at least 0.25 m to spare. The spawn and star targets come from
  that proof, so every day is solvable.
- `npm run check-levels` also generates the next 366 days to make sure the
  generator never gets stuck.

## Leaderboard (`server/api`)

A small PHP API on a MySQL database: no WordPress needed, no outside
services. It runs on PHP 7.4 or newer (checked with the PHPCompatibility
scanner), on MySQL 5.7+/8 or MariaDB.

- **Boards:** each level and the Daily Yard, **This week** (resets Monday
  00:00 UK time) and **All time**, plus an **Overall** board for drivers who
  have finished every yard (all 20). Ranking: stars, then total time with penalties,
  then fewest shunts. Each driver keeps up to three entries per board: their best
  **overhead** run, their best **first-person** run (marked **(FP)**) and
  their best **third-person** run (marked **(3P)**). On
  the Overall board the views are added up separately, and a driver
  appears in a view once they've finished every yard in it.
- **Players:** a display name only, chosen the first time they post; after
  that runs post automatically. The game stores a random player id in the
  browser. No email, no accounts, no tracking cookies.
- **More than one device:** each browser starts as a new driver. Under the
  leaderboard, **Playing on more than one device?** joins them up: the
  device that has already posted shows a code (like `87R4-KX73`, valid for
  15 minutes, single use), and the other device enters it. That device then
  posts as the same driver, and any runs it had already posted are merged
  in, keeping the better run on each board.
- **Checks on every score:**
  - it can't be faster than physically possible for the level;
  - the time has to fit the recorded run length;
  - stars are worked out by the server;
  - the replay has to be present and well-formed;
  - posting is rate-limited per (anonymised) IP address;
  - names are filtered for bad language, without blocking surnames like
    Hancock.
- **Replays:** the physics runs at a fixed 120 steps a second, so a run is
  exactly repeatable from its inputs. Every posted best keeps its recording (a
  few KB). **▶ Watch** on the leaderboard plays it back and says whether it
  matches the posted score.
- **Admin page** (`api/admin.php`, password in `config.php`):
  - browse scores by week and level;
  - hide or delete a score, ban or rename a player;
  - watch any run;
  - download the week's top 3 on every board as a CSV.

If the API isn't installed or can't reach its database, the game hides the
leaderboard and everything else works as normal.

Database upgrades happen by themselves: the API adds the `fp` column, widens
the one-best-run-per-week rule to cover each view, and creates the
`ym_links` table for device codes the first time it runs after an update.

### Setting it up on IONOS

1. In IONOS go to **Hosting → Databases** and create a **MySQL** database
   (MySQL 8). Note the host name (like `db5000000000.hosting-data.io`), the
   database name, the user and the password.
2. PHP 7.4 or newer works. PHP 7.4 is out of security support, though, so
   switching to PHP 8.2 or newer (IONOS: Hosting → PHP version) is a good
   idea for the whole site.
3. Upload the game folder as usual. It now contains `api/`.
4. On the server, copy `api/config.sample.php` to **`api/config.php`** and
   fill in the database details, an admin password and some random text for
   `secret`.
5. Visit <https://hgv1yardmaster.online/api/index.php?action=ping>. You
   should see `{"ok":true,…}`. The tables are created automatically on
   first use.
6. Log in to <https://hgv1yardmaster.online/api/admin.php> with your admin
   password.

`config.php` is never included in the build and never overwritten by an
update. The `.htaccess` in `api/` stops it being read from the web.

### Local testing

```bash
npm run build
cp server/api/config.sample.php dist/api/config.php   # then edit for a local MySQL
php -S 127.0.0.1:8098 -t dist                          # game + API
# or, for development with hot reload:
VITE_API_BASE=/api/index.php npm run dev               # proxies /api to :8098
```

## Audio (`src/audio/sound.ts`)

All sound is synthesised with the Web Audio API, so there are no audio files
and nothing extra to download:

- **Engine:** a diesel idle/rev loop that follows the pedals and road speed.
- **Air brakes:** a hiss when the handbrake goes on, a short "psst" when it
  comes off.
- **Reversing beeper:** about one beep a second while in reverse.
- **Bumps:** a thud on contact, a lighter plastic knock for cones, and a
  heavier crunch for a heavy hit or a jackknife.
- **Delivered:** a quiet two-note chime.

Sound only starts after the first tap, click or key press. It is kept quiet
(`MASTER_VOLUME` = 0.32, peaks well below clipping) because the station's
radio player may be on the same page. There's a clear mute toggle (title
screen, pause menu, the 🔊 button on touch, **M** or the gamepad's Back
button), and the choice is saved. Audio stops when the game is paused and
when the tab is hidden.

## Scoring rules (`src/config/rules.ts`)

- **Finish:** trailer on the target bay within ±3°, rear centre within
  ±0.3 m of the bay centre line, rear within 0.5 m of the dock buffers,
  truck stopped, handbrake on (Space). Applying the handbrake anywhere else
  tells you what's wrong ("1.4 m off the buffers – back up a touch").
- A live bay guide (angle / off centre / to buffers) appears once the
  trailer is at the bay.
- **Time** starts on the first pedal press. **Shunts** = each change from
  reverse back to forward after the first reversing move.
- **Contacts:** SAT collision of the tractor and trailer boxes against
  walls, kerbs, bollards, parked trailers, buffers and cones.
  - Under 2.5 mph: +5 s penalty and a small camera shake; the truck stops.
  - 2.5 mph or more: **HEAVY CONTACT**, fail.
  - Backing the trailer onto the buffers at 1.8 mph or less is correct
    docking, so there's no penalty.
  - Cones are knocked over (+5 s) but don't stop you.
- **Jackknife:** reversing with the articulation past 80° = fail. Pulling
  forward past 80° is allowed (with a warning); the cab stops the trailer at 90°.
- **Stars** use per-level targets in the yard data (`stars.three` /
  `stars.two`, each `{ shunts, time }`, judged on time including penalties).
  Finishing at all is 1★; 3★ also needs zero contacts.
- Best time and stars per level are saved in localStorage (`yardmaster.v1`),
  wrapped in try/catch.

## Results and share card

The results screen is a delivery note ("Bay 7 – 38s – 2 shunts – ★★★").
Alongside it a 1080×1080 PNG is generated (`src/share/card.ts`). It shows
the logo slot, level and bay, a render of the player's actual parking job,
stars, time, shunts, contacts, and "Can you beat me?" with the URL.

- **Share** (Web Share API with the image + text) appears where the device
  supports sharing files – most phones.
- **Download image** and **Copy text** are always there as the fallback.
- The share text lives in `src/share/share.ts`.

## Brand

HGV1 Radio branding is applied:

- **Colours** (`styles/theme.css`):
  - orange `#f85f00` for buttons, stars, hazard stripes and highlights;
  - black `#0e0f11` for backgrounds;
  - white for text and the focus ring.
  - Primary buttons use black text on orange, for readability in a bright
    cab. The delivery note uses a darker orange (`#c24a00`) so text stays
    readable on the cream paper.
- **Logos** (`public/brand/`):
  - `logo-on-dark.webp` is the white version, used on the title screen and
    the share card;
  - `logo-on-light.webp` is the black version, used on the delivery note and
    painted on the player's trailer roof;
  - `favicon.png` and `apple-touch-icon.png` are the browser-tab icons, made
    from the logo's G.
- **Text** (`src/config/brand.ts`): station name "HGV1 Radio", and the share
  address: `hgv1yardmaster.online` on the share card (no `https://`, it
  reads cleaner), and the full `https://hgv1yardmaster.online` in the
  shared and copied text, so it becomes a link.
- **Link previews** (`index.html`, `public/og-image.png`): Open Graph and
  Twitter card tags, a canonical link and a 1200×630 preview image, so links
  to the game show a proper card on Facebook, WhatsApp and X. The tags use
  absolute `https://hgv1yardmaster.online` URLs – change them there if the
  address ever moves. `scripts/make-og-image.mjs` redraws the image with the
  game's renderer. After changing the tags or image, re-scrape the page in
  Facebook's Sharing Debugger so it drops its cached preview.
- **Player's truck:** orange cab, black curtainsider with a white roof and the
  logo. Set `trailerRoofLogo: false` in `brand.ts` to remove the roof logo.

To swap a logo, replace the file in `public/brand/` (keep the name) and
rebuild.

## How the physics works (`src/physics/artic.ts`)

- **Vehicle:** every length below comes from the level's vehicle (see
  [Vehicles](#vehicles-srcconfigvehiclets)); the numbers are the curtainsider's.
- **Tractor:** kinematic bicycle model about the drive axle,
  `θ̇ = v·tan δ / L` (L = 3.8 m, δ ≤ 35°, steering rate-limited).
- **Trailer:** off-axle hitch model. The fifth wheel is `a` = 0.35 m ahead of
  the drive axle, and the trailer pivots about its tri-axle centre
  L₂ = 7.7 m behind the kingpin:
  `ψ̇ = [v·sin(θ−ψ) + a·θ̇·cos(θ−ψ)] / L₂`.
  Reversing makes straight an unstable balance, so the trailer swings
  opposite to the steering and has to be caught, as on a real artic.
- **Jackknife:** |θ − ψ| > 80° while reversing ends the attempt. Going
  forwards, a mechanical stop holds the articulation at 90°.
- Frames are split into equal ≤ 1/120 s sub-steps, so the handling is the
  same at 60, 90, 120 or 144 Hz.

## Project layout

```
index.html            page shell + DOM overlays
styles/theme.css      ALL brand colours (placeholders) – single theme file
styles/main.css       UI styles
src/main.ts           bootstrap, loop, DPR, auto-pause
src/config/vehicle.ts vehicle tuning constants
src/config/theme.ts   reads theme.css variables for the canvas
src/core/             maths helpers, keyboard, touch and gamepad input
src/physics/          artic kinematics, oriented boxes, SAT collision
src/render3d/         first- and third-person 3D views and the showcase:
                      WebGL core (gl.ts), matrices, the yard/rig/mirrors
                      scene and cameras (first-person.ts), .glb
                      reader (gltf.ts), the rig models (vehicle-models.ts),
                      the yard props (yard-models.ts) and where they go
                      (yard-dressing.ts), static mesh merging (mesh-builder.ts)
src/assets/models/    tractor, rigid, trailer, fridge, lowloader and yard .glb files (exported from art/)
art/                  Blender build scripts, .blend files and previews
src/render/cab-overlay.ts  first-person mirror frames and steering wheel
src/render/           camera, yard/vehicle art, HUD, debug overlay,
                      night/rain (atmosphere.ts), mirrors (mirrors.ts)
src/levels/           level JSON files, parser, bundler glob
scripts/check-levels.ts  level validator / solvability proof
src/game/yard.ts      runtime level types
src/game/tutorial.ts  tutorial prompts
src/game/session.ts   one attempt: collisions, time, shunts, contacts, stars
src/game/obstacles.ts yard data → collision boxes
src/game/bay.ts       "parked correctly?" check
src/game/storage.ts   localStorage progress
src/config/rules.ts   scoring and contact rules
src/config/brand.ts   station name, share URL, logo
src/share/            share card image, share/download/copy
src/ui/screens.ts     results (delivery note) and fail screens
src/ui/menus.ts       title, level select, briefing
src/ui/board.ts       leaderboard screen
src/net/leaderboard.ts  leaderboard API client
src/game/replay.ts    fixed-step recording and playback
src/levels/daily.ts   Daily Yard generator
src/levels/proof.ts   drive-out solvability proof (levels + Daily Yard)
server/api/           PHP leaderboard API + admin page (copied to dist/api)
scripts/build-server.ts  copies the API into the build, writes levels.json
scripts/make-og-image.mjs  redraws public/og-image.png (link preview)
```

## Deploying

The game's permanent home is **<https://hgv1yardmaster.online>**, served
from the root of that domain.

1. **Brand it.** Colours: `styles/theme.css`. Station name, share address
   and logos: `src/config/brand.ts` (logo files in `public/brand/`). Link
   preview tags: `index.html`.
2. **Build:** `npm install && npm run build`. Everything is now in `dist/`:
   `index.html`, `assets/`, `brand/`, `og-image.png` and `api/`.
3. **Upload** the *contents* of `dist/` to the web root of
   hgv1yardmaster.online (SFTP or your host's file manager). Add the new
   `assets/` files alongside the old ones rather than replacing the folder,
   so anyone with the old page open keeps working; tidy up old ones later.
   Your `api/config.php` is never in the build, so it isn't overwritten.
4. **Check** <https://hgv1yardmaster.online> (hard refresh), and the API at
   <https://hgv1yardmaster.online/api/index.php?action=ping>.

All game paths are relative, so the same build also works from a
sub-folder – but the link-preview tags and share address point at the
root of hgv1yardmaster.online.

Tips:

- If the game is embedded on a site on a **different domain** (see below),
  some browsers (notably Safari) restrict storage in cross-site iframes, so
  saved progress and stars may not carry over between the embed and
  hgv1yardmaster.online itself. Linking straight to
  hgv1yardmaster.online avoids that.
- Caching: the files in `assets/` have hashed names, so they can be cached
  for a year. Keep `index.html` on a short cache so updates show up.

## Embedding in WordPress / Elementor

Add an **HTML** widget (Elementor) or a **Custom HTML** block (WordPress
editor) and paste:

```html
<div class="yardmaster-wrap">
  <iframe
    src="https://hgv1yardmaster.online/"
    title="Yard Master – HGV reversing game"
    allow="fullscreen; web-share; clipboard-write; autoplay"
    allowfullscreen
    loading="lazy"></iframe>
</div>
<style>
  .yardmaster-wrap { position: relative; width: 100%; max-width: 1100px; margin: 0 auto; padding-top: 56.25%; }
  .yardmaster-wrap iframe { position: absolute; inset: 0; width: 100%; height: 100%; border: 0; border-radius: 12px; }
</style>
```

- The wrapper keeps a 16:9 shape at any width (`padding-top: 56.25%`).
- The `allow` attribute matters:
  - `fullscreen` enables the full-screen button.
  - `web-share` lets the Share button open the phone's share sheet.
  - `clipboard-write` makes Copy text work.
  - `autoplay` lets sound start after the first tap.
- On a phone held upright the game asks the player to turn sideways, and
  the full-screen button makes it fill the screen.

## Version 2 ideas

Done in 1.1: weekly/all-time leaderboards with verified replays, the Daily
Yard, and deterministic physics.

Station and community:

- Challenge links: `#level-7-beat-38s` sets up a rival time to beat.
- Haulier leagues, where drivers enter a company name.
- An in-cab radio button that plays the station's live stream inside the
  game.
- Sponsor slots: curtain-side liveries on parked trailers and yard signage.

Gameplay:

- A coupling challenge: reverse under a trailer and line up the kingpin
  with the fifth wheel.
- More rigs (a box rigid, a fridge and a low loader are in): a rigid with a
  drawbar trailer (two pivots – properly hard), a double-decker, a tanker,
  steering rear axles on the low loader, a 6x2 tractor.
- Mirrors-only mode, with no top-down view.
- A replay of each run with the wheel tracks drawn, and a ghost of your
  best run.
- A banksman giving hand signals, and moving yard traffic. (Tried in 1.2 and
  taken out again – the game plays better without them. The code is in git
  history, commit f426abb, if it's ever wanted back.)
- A trailer path prediction line as a beginner assist, and a bay-guide-off
  "pro" setting.
- An accuracy score (e.g. "0.04 m off centre") on the delivery note as a
  tie-breaker.
- An in-browser level editor that exports the level JSON and runs the
  proof checker.

Technical:

- A ghost of your best run to race against (replays make this easy now).
- Cache the static yard in an off-screen layer (helps low-end phones,
  especially with mirrors on).
- Automated tests (physics, bay check, scoring) and a browser smoke test in
  CI alongside `check-levels`.
- Privacy-friendly analytics (with consent) to see which levels players
  fail and quit on, then tune the star times.
- Accessibility: colour-blind-safe gauge colours, an option to turn off
  camera shake, and on-screen cues for the beeper and contacts.
