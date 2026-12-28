# Architecture

## Principles

- **The simulation knows nothing about drawing.** `src/sim` imports neither Three.js nor the
  DOM. The tests run it directly in Node.
- **One state object.** `GameState` is plain data and holds a whole game. `Simulation` is the
  only code that changes it, through command methods (`setTarget`, `toggleAutopilot`, `stop`)
  and `tick()`. Four desks hold the rules that are not about flying: `sim.trade` (market, services, shipyard), `sim.jobs`, `sim.surveyor` and `sim.miner`. The interface reads state and calls commands.
- **Fixed ticks, smooth frames.** Physics runs at exactly 60 ticks a second. Each drawn frame
  blends the last two ticks, so motion is smooth on any display.

## Modules

The brief's module names, and where each one lives:

| Module | File |
| --- | --- |
| Engine | `core/Engine.ts` |
| Renderer | `render/Renderer.ts`, with `BodyView`, `PlanetBaker`, `SkyView`, `OrbitLines`, `ShipView`, `CameraRig`, `MapView`; `grain`, `plating` and `RockView` for surfaces |
| SolarSystem, CelestialBody, OrbitalMechanics | `sim/` |
| Spacecraft, FlightPhysics, Navigation | `sim/`; time limits are in `sim/TimeControl.ts`, air and heat in `sim/Atmosphere.ts` |
| TradeDesk, JobDesk, SurveyDesk, MinerDesk, FleetDesk, JumpDesk, RadioDesk | `core/`, each a part of `Simulation` |
| Ships | figures in `data/ships.ts`, looks in `render/ships/`, outlines for the displays in `cockpit/plans.ts` |
| CabinLight, CockpitGeometry, CockpitMaterials, CockpitScreens, CockpitHUD, CockpitCamera | `cockpit/`, put together in `Cockpit.ts` |
| Pages of the lower console | `cockpit/ConsolePages.ts`, `cockpit/pages/` |
| Marks on the windshield, instruments in the outside view | `render/SightView.ts`, `render/InstrumentBand.ts` |
| Title, help and settings | `ui/Menu.ts` |
| Sound | `audio/Sound.ts` makes it, `audio/cues.ts` decides from two moments of the game what is heard |
| Input | `ui/Input.ts` keyboard and mouse, `ui/Gamepad.ts` controllers and joysticks |
| SaveSystem | `core/SaveSystem.ts` |
| Stations | `sim/Stations.ts` (docking computer), `render/StationView.ts`, `render/PortView.ts`, `render/structures/`, `cockpit/pages/TradePage.ts` |
| Economy, Inventory | `sim/Economy.ts`, `sim/Inventory.ts` |
| Flying in by hand | `sim/Approach.ts` (guidance and catch), `render/WorkView.ts` (frames of light) |
| Mining | `sim/Asteroids.ts`, `sim/RockShape.ts`, `sim/Rigs.ts`, `data/deposits.ts`, `core/MinerDesk.ts`, `render/AsteroidView.ts`, `render/WorkView.ts` |
| Other ships, fights, the law | `sim/Traffic.ts` (timetable), `sim/Pilots.ts` (how they fly and aim), `core/FleetDesk.ts` (meetings, weapons, police), `data/weapons.ts`, `render/CraftView.ts` |
| Other stars | `data/catalogue.ts` (the stars), `sim/Sector.ts` (makes up their systems), `sim/Route.ts`, `core/JumpDesk.ts`, `render/Worlds.ts`, `render/TunnelView.ts`, star chart in `render/MapView.ts` |
| People on the radio | `data/voices.ts` (their words), `core/RadioDesk.ts` (who calls, and answers), `cockpit/RadioScreen.ts`, `cockpit/faces.ts`; the set that folds down is `radioSet` in `cockpit/CockpitGeometry.ts` |
| Pilot's record | `sim/Career.ts`, `cockpit/pages/PilotPage.ts` |
| Missions | `sim/Missions.ts` (job boards), `cockpit/pages/MissionsPage.ts`, `ui/missionText.ts` |

## One frame

```
Engine.advance
  Gamepad.poll            sticks and buttons of a controller
  Input.read              keyboard, mouse and controller to ControlInput
  Simulation.tick  x n    fixed 1/60 s: time limit, attitude, 1 to 64 integration steps
  Simulation.snapshot     blend the last two ticks
  CockpitHUD.update       repaint the displays whose contents changed
  Sound.update            engine, air and cabin follow the state; single sounds from what changed
  Renderer.draw           1. the 3D map, to a texture, while its page is open
                          2. space, in km, camera at the origin
                          3. dust, then the sighting marks
                          4. the cabin round the pilot, or the ship from outside, in metres
                          5. aiming ring, or the instruments under the outside view
  Engine.point            find what the pointer is on, by a ray into the cabin
```

## Performance targets

| Measure | Target |
| --- | --- |
| Frame rate | 60 fps at 1920×1080 on a mid-range desktop GPU |
| Simulation | under 2 ms a frame at any time setting |
| Draw calls | at Low under 110 a frame in space, about 125 at a port and 140 beside a station, more with several ships close by; at Medium and High up to 190 beside a station |
| Triangles | in the cabin about 600,000 a frame at Low and 850,000 at Medium and High, as contact shade draws what is near once more; about a million beside an asteroid, and more low over the ground |
| Texture memory | under 200 MB with the glow on at 1920×1080 |
| Download | under 900 kB compressed, of which the 27 faces and the cover on the loading page are about 440 kB. They are the only pictures |

How the design serves them:

- Planet surfaces are drawn once at start-up into textures by the GPU, then sampled.
- Bodies and stations too small to see are skipped.
- Everything outside the cabin is drawn once into a picture that can hold light brighter than white (`render/Glow.ts`). A chain of
  nine small passes adds the glow and rolls off the highlights. The cabin and its screens are drawn afterwards, straight to the
  canvas. The glow can be turned off in the settings, and then there is no extra pass at all.
- Atmospheres are one shell each with eight samples.
- The ship has a shadow map, and so does a station within 12 km. Eclipses, moon shadows and ring shadows are calculated.
- `render/Pace.ts` holds the levels of detail (Low, Medium, High) and watches the frame rate. If frames stay slow it lowers the resolution a little, then, on Automatic, the level,
  then the resolution to about 60%, which keeps the screens readable, and the glow last. It raises the resolution again later.
- *Show frame rate and cost* in the settings puts the figures in a corner (`ui/FrameMeter.ts`), with the graphics card's own time where the browser tells it (`render/GpuClock.ts`).

## Cockpit

- **One place for the look.** `cockpit/config.ts` holds colours, light, field of view and the layout of panels and windows.
- **Geometry** is built once from chamfered blocks, plates, rods and pipes, and joined by finish, so the whole cabin with its few
  hundred switches is about ten draw calls. Only the throttle and stick move, and they follow the real thrust and turn rate.
- **Finishes** are standard materials with shader code added in `CockpitMaterials`: worn paint, brushed metal, quilting and lettering
  are calculated from the position in the cabin, so there are no image files.
- **Light** (`CabinLight`). At start-up the cabin is cut into small cubes, and each vertex learns how closed in it is and which way
  it sees a window. In flight the game finds the sunlit patch on the cabin floor and walls, and lets it light the rest.
- **A display** is a canvas with a texture. `CockpitHUD` and the pages describe their contents from `GameState` with a `Painter`, which
  only collects steps. `Display.paint` compares them with the last ones and repaints and uploads only when they differ.
- **Presses.** A page marks areas with `Painter.spot`. A ray from the eye finds the display and the texture coordinate, and so the spot.
- **The cabin turns with the ship and the head turns inside it** (`CockpitCamera`). Sunlight is the same light as outside, with
  a finer shadow map, so shadows of the window frames move over the console as the ship turns.
- The outside view shows the same displays along its foot. Opening a page takes the pilot back to the seat.
- `render/AsteroidView.ts` draws the belt as a band of points, and the rocks near the ship that `sim/Asteroids.ts` places there.

## Light and shade

- **Soft shadows** (`render/SoftShadow.ts`). A shadow is sharp where things touch and softens with distance, by the size of the Sun in the sky (PCSS). It takes the place of
  Three.js's plainest kind of shadow by adding a function to its shader. Low leaves out the search for what casts the shadow, so all edges are equally soft.
- **The second Sun** (`stationSun` in `Renderer.ts`) throws the shadows in space: on the nearest station, or without one on the nearest ship. The pilot's own ship is drawn later, in
  metres, so an unseen double of it throws its shadow on the station.
- **Contact shade** (`render/ContactShade.ts`). What stands close by is drawn once more at half size, as its distance and which way it faces. From that a second pass works out how much of
  the sky each point sees (GTAO). Materials take it off the light that comes from all round, not off direct sunlight. It is worked out apart for space and for the ship or cabin, and not
  at all for space when nothing is within 3 km. To let a new thing take part, call `shades()` on its group and `takesShade()` in its material.
- **What is hidden is skipped.** Depth is kept on a logarithmic scale, which stops the graphics card from leaving hidden points out by itself. Materials with `takesShade` read
  the same half-size picture and give up at once where something solid stands before them, or where the cabin covers them (`COVER`). Shadows are not looked for on faces that
  are turned away from the light, and the many samples are taken only on a shadow's edge.
- **Reflections** (`render/Reflections.ts`). Glossy finishes follow a ray over that picture of depths, in up to `rays` steps, and take the colour from the last frame (SSR). The depths of
  the other scene are read too, so a docking deck mirrors the ship above it. A ray that finds nothing falls back on `around` in `weather.ts`, the sky and the nearest world. Paint
  is left out, as it would cost the most and show the least, and so is the cabin. Low has none.
- Hulls have to be closed skins that face outwards, or they shade themselves. `Hull.build` sees to that.

## Surfaces and heat

- **Finishes** (`weathered` in `render/weather.ts`) are worked out in the shader from the place on the hull, with no picture files. Besides dirt and dust a finish can ask for `chips` (paint worn
  to the metal along seams, and scratches), `tiles` (ceramic on whatever faces down, against the heat of entry), `foil`, and `grown`. Low leaves the chips and scratches out (`FINE`), and
  they fade by themselves where they are finer than a pixel.
- **Heat.** `heatGlow` gives the colour of hot metal. Engine bells (`bell`) are stained by it and glow with the thrust; radiators (`pipes`) follow slowly and cool more slowly still. A hull
  (`burns`) glows from 40% of the heat it stands, most where it meets the air, and goes on glowing for a while after it has left it (`uBurn`, set in `Renderer.burn`). All of it is only looks.
- **Grown stations.** Three in ten stations at other stars have ribbed, pearly walls and greenish lamps (`GROWN` in `StationView.ts`). Their plan is that of the design they follow, so ships
  dock as anywhere else.

## Sparks, gas and fire

- `render/Particles.ts` moves them on the processor, in metres round the pilot's ship, and draws each cloud in one call: `far` for whatever is out there and `close` for what comes off the
  pilot's own ship, which is drawn in another scene. They keep the speed they were let go with, so they stay behind when the ship speeds up (`Renderer.drift`). They stand still while
  the game is paused and are cleared when time runs fast.
- `KINDS` says how each kind looks through its life. To add an effect, call `emit` with a kind, a place and a speed. There are 2,600 at most in a cloud; Medium has 65% and Low 35% of that, and
  every effect gets fewer by the same share (`sparks` in `Pace.ts`).
- Ships shed them in `ShipView.shed` (engines, jets, leaks below 45% hull), fights in `CraftView` (hits, missiles, broken ships), the mining laser in `CutterView`. All of it is only looks.

## Nebulae

- Thirteen stars have a cloud in their sky (`data/nebulae.ts`); the Solar System keeps its own. `render/NebulaView.ts` paints it once on a cube of 1,024 pixels a side while the ship is in
  the tunnel, together with a small cube of currents (a flow map). That takes about 32 MB on the graphics card and is given back at the next jump.
- Each frame draws the picture twice, pulled along the currents and half a cycle of 80 seconds apart, and fades from one to the other. Medium leaves out the finest wisps, and Low draws one still picture.
- It is drawn after the stars and before everything else, so its dust hides stars and never a ship or a world.

## Relief and shafts of light

- **Worlds with mountains on their edge** (`BodyView.ts`). Within four radii, a solid world without a sea is drawn as rings round the point below the
  viewer, most of them at the horizon, and the painted heights lift them (`CAP` in the shader). Lower down, `GroundView` starts from the same heights and
  turns them into the real terrain between 0.12 and 0.07 radii, so that nothing jumps. This is for the eye only: collisions use `sim/Terrain.ts` as before.
  Phobos and Deimos are always lumpy (`LUMPY`).
- **Shadows of mountains** come from a short search towards the Sun through the painted heights (`overLand`), and only near the edge of the night.
- **Shafts of light** (`Glow.look` and `Glow.shafts`) are drawn at a quarter of the size and only where there is something to shine in: in air, near a
  station, or under a nebula. In empty space the passes are not run. Once space is drawn, its depth tells what stands before the star. The same
  picture hides the star's glare behind a station or a hill, one frame late.
- **Dust in the cabin** (`cockpit/CabinDust.ts`) shows only in the beams, by a look into the cabin's shadow map for each speck.
- `Pace.ts` sets all of it: `horizon`, `cast` and `shafts`. Low has none of them.

## Shapes: asteroids, wrecks and things with holes

- **Asteroids** come in eight shapes (`sim/RockShape.ts`): a height over every direction, with craters, that the rules and the picture both use. Each rock stretches its shape a little its
  own way. Far rocks have 300 triangles, those in the middle distance 2,400, and only the nearest is cut finely, a few milliseconds a frame (`relief` in `Pace.ts` says how finely). Pits
  too small for that are drawn by the shader, down to the size of a few pixels: each part of the relief gives its own slope, so a pixel works it out once. No shape may reach beyond `FURTHEST`, as ships look out for rocks only that far.
- **Boulders** (`Litter` in `render/AsteroidView.ts`) lie on the nearest rock within a kilometre of the ship. They are all lower than the 20 m at which the ship is held off the ground.
- **Wrecks** (`render/WreckView.ts`) are the hull of a real ship, cut and bitten, a few milliseconds a frame. They stand for ships just shot down (`hulks` in `FleetDesk`, gone after two
  minutes and not saved), for the wrecks of rescue jobs, and for old ones beside one asteroid in fourteen. Nothing collides with them.
- **Cut-outs** (`render/cutouts.ts`) are flat sheets with holes in their picture: gratings, braces, wire mesh and torn plates. `Kit.sheet`, `Kit.washer` and `Kit.wireDish` lay them on
  stations and ports, and `grating` in a shipyard on ships. They cast shadows with holes, and stay out of the lamplight and contact shade, which would take them for solid.

## Worlds and surroundings

- `PlanetBaker` paints each world once. `render/grain.ts` is one small cube of noise that adds finer detail as the camera gets near.
- `render/airShader.ts` works out how much sunlight of each colour is left after its path through the air. Sunsets, the
  tint on clouds and ground, and the light in the cabin all come from it.
- `render/RockView.ts` scatters stones in three sizes round a low camera. They are scenery: the ship cannot hit them.
- **Every station and port has its own design**: `render/structures/stations.ts` and `ports.ts`, drawn with the shapes in `Kit.ts`.
  A place is built when it first comes into sight, and becomes one mesh for each finish. To add one, add its body to
  `data/stations.ts` and a design under the same id. `tests/structures.test.ts` checks that berths and pads stay clear.
- **Lamplight** (`structures/Bounce.ts`). When a place is built, a coarse grid round it is filled with the light of its windows and
  lamps and with how closed in each spot is. It is worked out over many frames, 3 ms at a time, and fades in when it is done.
- **Wear and reflections** (`render/weather.ts`) are shader code added to standard materials: finer plates, streaks of dirt, dust at
  the foot of walls, and a reflection of the sky and the nearest world that is calculated and not drawn. `render/Place.ts`
  tells each structure where the Sun and its world are.
- `render/Effects.ts` holds the small moving things: warning lights, which find the outermost points of a structure by themselves,
  steam and the flare (`Kit.vent`), and landing dust. Each is one draw call of point sprites.
- `render/plating.ts` is one sheet of hull plates, shared by the ship, the stations and the ports.

## Stations and trading

- **A station is a celestial body** of kind `station`: tiny, with no gravity and an orbit of its own.
  Ephemeris, reference frames, autopilot, map and navigation list all work on it unchanged.
- **Docking** is a state (`GameState.docking`) that the docking computer flies: to the gate, then
  in, or out again on launch. `GameState.docked` holds the ship at its berth.
- **All money moves through the desks**: `buy`, `sell`, `service`, `buyUpgrade` and `buyShip` check stock, demand, space and
  credits themselves, so the interface cannot make an invalid trade.

## Missions, upgrades and scanning

- **Job boards are calculated, like prices.** `offersAt(system, station, time)` always gives the same jobs for
  the same place and date, so nothing about them is saved except which ones were taken. Each of the eight
  places on a board changes on its own schedule. Time limits come from the autopilot's own travel time.
- **A job under way** is an `ActiveMission` in `GameState.missions`. `Simulation` moves it on when the ship docks,
  scans or passes a world, and ends it at its deadline. Freight and passengers use the same hold as goods.
- **Upgrades** are levels in `ShipState.upgrades`. `specOf(ship)` returns the ship's figures with them applied, and
  is the only way the rest of the code reads those figures. Each level works out new figures from the ship as built, so it suits every ship. To add one, add it to `data/upgrades.ts`.
- **Scans** run on real time with the nose held on the body. `data/surveys.ts` holds the findings and their value.

## Mining and ranks

- **Rocks are calculated, not stored.** `sim/Asteroids.ts` gives each cube of the belt its rocks from the cube's own number, so a rock is
  always in the same place with the same contents. `GameState` keeps only the picked rock, what has been assayed and what has been cut away.
- **Rigs** are saved as the place, the good, the rate and the time of the last visit. What is in the bunker follows from the date.
- **Ranks** are ladders in `sim/Career.ts`: a list of names with the score each needs. `Career` holds the lifetime figures behind the scores.
  Old saves get theirs worked out from what they do hold.

## Traffic and fights

- **Ordinary traffic is a timetable.** `sim/Traffic.ts` works out from the date which ships are at a place, and where. They cost nothing while far
  away, are right at any time setting, and are not saved.
- **A ship in an incident becomes live.** `FleetDesk.wake` puts it into `GameState.craft`, and from then on `sim/Pilots.ts` flies it with the same engines
  and turning rates as the player's ship. Positions are in the player's frame of reference; `shift` converts them when that changes.
- **`FleetDesk` owns everything between ships**: meetings, shots, missiles, shields, demands, police checks and fines. Shots, missiles and flashes are
  short-lived and not saved. `cues` tells `Sound` what was heard.
- `render/CraftView.ts` draws models within 16 km, at most six, and a light for the others.

## Other stars

- **A system is made from its star.** `chartOf` in `sim/Sector.ts` draws up planets, moons, stations, ground, deposits and findings from the star's entry in the catalogue and
  repeatable random numbers, the first time that anyone asks. Nothing of it is saved. Changing the generator would move places that saves speak of.
- **Ids tell where a thing is**: `barnard:b1` is the first moon of the planet b of Barnard's Star, `barnard:dock1` a station. Ids without a colon belong to the Sun.
- **There is one `SolarSystem`, and it moves.** `enter(star)` swaps its bodies and stations. `has(id)` asks whether something is here, `knows(id)` whether it is anywhere.
  Whatever keeps a list of places has to make it anew when `system.id` changes.
- **`JumpDesk` runs a jump**: clear, align, charge, tunnel. The system changes when the tunnel begins, and the view uses the time inside to paint the new worlds, one a frame.
  `ready` holds the ship in the tunnel until they are done. A save from another star shows the tunnel while it loads.
- **`Worlds` holds all that is drawn of one system**, and is thrown away after the next jump. Made-up worlds are painted by the styles from 20 up in `PlanetBaker.ts`, by kind, colours and seed.

## The radio

- **`RadioDesk` hears of things from the other desks** (`radio.craft(c, 'dry')`, `radio.docked(place, byHand)`) and turns them into calls. Only the pilot's answers change the flight, through the same commands as the keys.
- **Calls have a weight.** Chatter gives way to anything, danger cuts in on everything else, and small talk that has waited 25 seconds is dropped. Its clock runs in cabin time, whatever the time setting.
- The same person sits at the same station every time: names and faces follow from the id of the place or the ship. Nothing is saved.
- Some of the people at other stars are aliens (`ALIENS` in `data/voices.ts`). There are none in the Solar System.
- The set in the cabin shows the calls while the pilot can see it. Otherwise `InstrumentBand` draws the same picture at the top left, and upright beside the lower console.

## Ships

- **A ship is one entry in `data/ships.ts`**, a `SpacecraftSpec`. Nothing else in the rules knows which ship it is.
- **Its looks are a `Blueprint`** in `render/ships/`: places of engines, containers, lamps, jets and legs, and a function that builds the hull from
  a few shapes. `ShipView` adds flames, cargo and lights, and is made again when the pilot changes ship.
- The cabin is the same in every ship, with another colour of trim and another name plate (`Cockpit.dress`).

## Air

- `Simulation.air` says what the air does to the ship at the moment: density, speed through it, heat, fuel gathered. It is worked out every tick and not saved.
- `render/EntryGlow.ts` draws the glow from it, `CameraRig` the shaking, and `audio/Sound.ts` the wind.

## Ground

- **The land is a function, not a file.** `sim/Terrain.ts` gives the height of the ground anywhere, for collisions and
  landing. `render/terrainShader.ts` is the same function for the graphics card. Change both together.
- `data/terrain.ts` lists the worlds with solid ground. A world that is missing there cannot be landed on.
- `render/GroundView.ts` draws nine nested grids round the camera, each twice as coarse as the last. The usual globe
  leaves that area out. `render/airShader.ts` draws sky and haze from inside the air.
- **Ports** are bodies of kind `port` in `data/stations.ts` with a latitude and longitude. They are never the ship's
  frame of reference; the world they stand on is. The game levels the ground round them.
- `sim/Surface.ts` holds the turning ground frame, instruments and ground avoidance; `sim/Landing.ts` the landing computer.
- Time runs at normal speed while a missile flies, pirates attack or the police check the hold (`TimeControl.ts`).
- Saves may come from strangers, so `parse()` hands them to `core/SaveCheck.ts`, which copies known fields of the right kind and within bounds, and nothing else. **A new field of `GameState` has to be added there**; the types will say so.
- Text reaches the page only through `textContent` and the canvas. The game makes no network requests of its own.
- `GameState.landed` keeps the ship's place in the world's own axes, so it stays put at any time setting.

## What could come next

The list is in [ROADMAP.md](ROADMAP.md).

When `GameState` changes shape, raise `SAVE_VERSION` and convert old saves in `parse()`. New
fields with defaults need nothing: `parse()` fills them in.
