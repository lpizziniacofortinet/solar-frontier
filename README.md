# Solar Frontier

A 3D space flight game set in our Solar System, for desktop browsers. It takes its
spirit from *Frontier: Elite II*: one small ship, a very large place, and no levels. You sit in a modelled
cockpit, and everything the ship tells you is on its screens.

All three planned phases are in: flying, navigation and a moving Solar System; five orbital stations and seven
ports on the ground,
docking and trading; and missions, ship upgrades, scanning and real orbits.

## Run it

You need [Node.js](https://nodejs.org) 20.19 or later, and a browser with WebGL 2.

```sh
npm install
npm run dev
```

Open the address that Vite prints, usually <http://localhost:5173>.

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server with live reload |
| `npm run build` | Type check, then build to `dist/` for any static host |
| `npm run preview` | Serve the production build locally |
| `npm run build:single` | Build one self-contained file, `dist-single/solar-frontier.html` |
| `npm test` | Simulation tests |
| `npm run typecheck` | Type check only |

## First flight: Earth to Mars

1. Press **Tab**, choose **Mars**, then press **Enter** to set it as the destination.
2. Press **Enter** again, or **P** later, to engage the autopilot.
3. Press **.** (full stop) a few times to speed up time. The ship slows time again by itself
   whenever it turns or nears its destination. About halfway it starts to brake with its front
   thrusters, still facing the way it is going.
4. Press **M** on the way to watch your course and the planets on the map.

The trip takes about 75 minutes of game time and roughly a minute of yours.

To watch the planets move, park anywhere (**X** stops the ship), open the map with **M** and
raise time to ×1,000,000. A year then passes in about half a minute.

## First trade

You start with 1,000 credits and a 20 tonne hold.

1. Set course for **Meridian Station**, above Earth, and arrive on autopilot.
2. Press **F** to request docking. The docking computer flies you in, and the Trade page opens.
3. Pick a good. The right side shows what it sells for at every other station, and how far each is.
   Green buying prices are cheap for that good, and green selling prices are high.
4. Buy, choose your next station with **Tab**, and press **P**. The ship launches and goes.
5. Dock there and sell. The screen shows your gain before you commit.

| Station | Orbits | Cheap there | Pays well for |
| --- | --- | --- | --- |
| Meridian Station | Earth | Food, electronics, medical supplies, scientific equipment | Rare metals, metals |
| Tranquility Dock | Moon | Metals, industrial materials | Food, water |
| Tharsis High | Mars | Rare metals, metals | Food, electronics |
| Galileo Station | Jupiter | Fuel, water | Food, electronics, machinery |
| Huygens Station | Saturn | Water, fuel, rare metals | Almost everything made elsewhere |

Every place looks like the work it does. In orbit: Meridian's two counter-turning wheels, the container yard at Tranquility, a
hollowed asteroid at Tharsis, Galileo's round fuel tanks and the science ring at Huygens. On the ground: a spaceport with a runway,
a Moon mine with a launch rail, the old domes of Chryse, a mine under an awning, an ice drill, terraces for resting crews
and a methane harbour.

Windows and lamps glow and light the walls round them, hulls show dirt and reflect the world below, warning lights blink, and
engines blow up dust as you land. On a slow computer, turn off "Glow and soft highlights" in the settings.

Prices drift from day to day, and large orders move them against you. To wait for a better price,
stay docked and speed up time. Stations also sell fuel and repair the hull. If you run out of fuel,
the engines still give 15% power, so you can always limp home. Losing the ship costs you its cargo.

## Work: jobs, scans and upgrades

The **Missions** page (**I**) shows a station's job board while you are docked, and your own jobs anywhere.

| Job | What to do |
| --- | --- |
| Delivery, Emergency | Carry the station's freight to another port. Emergencies pay more and allow less time |
| Passengers | The same with people. Each needs 2 t of the hold |
| Goods wanted | Buy what the station lacks anywhere, bring it back and press *Hand over* |
| Survey | Scan a planet or moon and return with the results |
| Time trial | Pass several worlds in order. A fly-by is enough |

You can hold five jobs, each with a *Set course* button. Finished jobs raise your
reputation, which raises the pay and opens better jobs. Missed deadlines and jobs given up lower it.

To **scan**, arrive at a planet, moon or the Sun and press **R**, keeping the nose on it for 12 seconds. Each
world's data sells once, at any station, from the **Inventory** page (**Y**), where its findings stay.

While docked, the **Ship systems** page (**U**) sells fuel, repairs and two levels each of cargo hold, engines, fuel tank, scanner, impact shield and navigation
computer. The first computer docks the ship by itself on arrival.

Press **G** near a planet or larger moon to go into **orbit**. The ship then coasts under gravity alone, and
the centre display shows its lowest and highest altitude. Thrust changes the orbit. **G** again leaves it.

## Landing and low flight

Ports stand on Earth, the Moon, Mars, Mercury, Europa, Callisto and Titan, with the same market, jobs and shipyard as
the stations in orbit. Pick one with **Tab**, press **P**, and press **F** on arrival to land.

**F** also lands on open ground: near any world with a solid surface, the landing computer picks a level spot below.
There is no landing on Venus, the gas and ice giants, Phobos or Deimos, or at sea.

Below about a quarter of a world's radius the ship flies relative to the turning ground, and a compass takes the place
of the chart on the centre display. It shows heading, height, climb and position, with green arrows towards ports and an amber one towards your
destination. **J** cruises over the hills at a speed that suits the height. With flight assist on, the ship
levels its wings and will not fly into the ground. With assist off, it can crash.

## The cockpit

Move the mouse to look round the cabin: click the window first, and Esc lets the mouse go. Without a click,
holding the left button and dragging does the same. The wheel looks closer. Every lit key and screen can be pressed,
with the pointer or with the ring in the middle of the view.

- **Left display**: the ship, with hull, fuel, cargo and engines.
- **Centre display**: radar (inner half ahead, outer half behind), a chart of the Solar System or of the planet's moons, and
  speed. In low flight the chart gives way to compass, height, climb and position.
- **Right display**: destination, distance, closing speed, arrival time, autopilot and job.
  *At this speed* is how long you would take without changing speed. *By autopilot* includes speeding up and braking.
- **Strip** over the displays: date, time setting, messages, place and credits.
- **Lower console**: six pages. The pilot leans in to use them, and Esc sits back.

| Page | Key | |
| --- | --- | --- |
| Navigation | Tab | Every destination, with distance, flight time and fuel |
| Map | M | The Solar System in 3D: drag to turn, scroll to zoom, click a body to select it |
| Trade | K | Market while docked, best prices anywhere |
| Missions | I | Job board while docked, jobs under way |
| Inventory | Y | Cargo and survey findings |
| Ship systems | U | Condition, fuel, repairs, upgrades |

With a page open, **1** to **6** change page, the up and down arrows choose, and Enter presses the main button. In Trade, the left and
right arrows set the tonnes, **B** buys and **N** sells.

## Controls

| Flying | |
| --- | --- |
| W / S | Thrust forward / reverse |
| Right button held | Steer with the mouse. The settings can swap this, so that the bare mouse steers and the right button looks |
| Arrow keys | Pitch and turn without a mouse |
| A / D | Turn left / right (can be switched to roll in the settings) |
| Q / E | Roll |
| Shift | Boost while thrusting: three times the power, 1.5 times the fuel per km/s |
| X | Stop the ship |
| Z | Flight assist on / off |

| Travelling | |
| --- | --- |
| T | Target the body nearest the nose |
| P | Autopilot on / off |
| F | Dock at a station within 10 km, or land. While docked: launch. On the ground: take off |
| R | Scan the planet or moon you are at |
| G | Enter or leave orbit |
| J | Cruise: fly towards the nose as fast as is safe |
| . / , | Time faster / slower (`]` and `[` also work) |

| Views | |
| --- | --- |
| C / V | Cockpit / outside view. Pressed again, look straight ahead |
| Mouse, right drag, wheel | Outside: steer, look round the ship, zoom |
| L / O | Body labels / orbit lines |
| N | Sound on / off (on the Trade page it sells) |
| H or Esc | Help, settings and pause |

**Controllers and joysticks** work as soon as you press a button on them. On a usual controller the left stick steers, the triggers
thrust and reverse, the shoulder buttons roll and the right stick looks round. A docks and chooses, B stops and closes, X is the autopilot,
Y targets what is ahead, and the cross changes the time and moves through lists. Every axis and button can be changed on the help page.
The online page may not be allowed to read controllers; the file on your computer is.

**Sound** is made by the game as it plays, with no recordings. Volume, music and mute are on the help page.

**Flight assist** makes the ship fly where it points, holds it still when it stops, and
cancels gravity. Switch it off for plain Newtonian flight: you keep drifting, and planets
pull on you, so real orbits are possible.

The game saves to the browser's local storage every ten seconds and when the tab closes.
The help page also has three places to put a flight aside, and can write one to a file or to text and read it back.

## Development

```
src/
  core/    Engine (main loop), Simulation (rules and commands), GameState, SaveSystem
  sim/     OrbitalMechanics, SolarSystem, CelestialBody, Spacecraft, FlightPhysics,
           Navigation, TimeControl, Stations, Economy, Inventory, Missions. No Three.js and no DOM in here.
  data/    Planets and moons, stations, goods, upgrades, survey findings, bright stars, coastlines
  cockpit/ Cabin geometry and materials, head camera, displays, and what they show
  render/  Renderer, planet textures and shaders, sky, ship, cameras, asteroids, sighting marks, 3D map
  audio/   Every sound, made with Web Audio, and what calls for each
  ui/      Title and help page, keyboard, mouse and controller, number formats
tests/     Simulation tests: autopilot trips to every body and station, docking, trading, missions, upgrades, orbits, saves, cockpit sight lines, clear berths and pads
docs/      Architecture and simulation reference
```

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): modules, frame pipeline, performance targets.
- [docs/SIMULATION.md](docs/SIMULATION.md): coordinates, scales, orbits and flight physics.

Two address options help when working on the game: `?debug` exposes `engine` in the browser
console, and `?textures=1024` halves planet detail for slower graphics hardware.

To change the look of the cockpit, start with `src/cockpit/config.ts`: colours, light, field of view, and the size and
place of panels and windows are all there.

To add a station or a tradable good, add it to `src/data/stations.ts` or `src/data/commodities.ts`
(every station needs a figure for every good). To add a planet or moon, add an entry to `src/data/bodies.ts` and a surface style to
`src/render/PlanetBaker.ts`. Orbits, map, navigation and autopilot pick it up from there.

## Credits

Orbital elements: NASA JPL approximate positions of the planets. Coastlines:
[Natural Earth](https://www.naturalearthdata.com) (public domain). Typeface: B612 Mono
(SIL Open Font License). Everything else is generated in code when the game starts.
