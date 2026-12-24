# Solar Frontier

A 3D space flight game set in our Solar System and round the nearest stars, for desktop browsers. It takes its
spirit from *Frontier: Elite II*: one small ship, a very large place, and no levels. You sit in a modelled
cockpit, and everything the ship tells you is on its screens.

All three planned phases are in: flying, navigation and a moving Solar System; five orbital stations and eight
ports on the ground, docking and trading; and missions, ship upgrades, scanning and real orbits. The versions after that follow
[docs/ROADMAP.md](docs/ROADMAP.md): sound and controllers, other ships and air, flying in by hand, mining and pilot ranks,
other traffic, weapons and the law, and then a hyperdrive and thirty other stars.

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
2. Press **F** to ask for clearance, and **F** again to let the docking computer fly you in. The Trade page opens.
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
a Moon mine with a launch rail, the old domes of Chryse, a mine under an awning, an ice drill, terraces for resting crews,
a methane harbour, and a works on Ceres that takes a whole asteroid apart.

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
| Rescue | Fly to the world where a ship is stranded, find it, come alongside and bring its people back |
| Escort | Leave together with a freighter and keep raiders off it until it docks |
| Bounty | Find a named pirate at the world given, and destroy the ship |

You can hold five jobs, each with a *Set course* button. Finished jobs raise your
reputation, which raises the pay and opens better jobs. Missed deadlines and jobs given up lower it.

To **scan**, arrive at a planet, moon or the Sun and press **R**, keeping the nose on it for 12 seconds. Each
world's data sells once, at any station, from the **Inventory** page (**Y**), where its findings stay.

While docked, the **Ship** page (**U**) sells fuel, repairs and two levels each of cargo hold, engines, fuel tank, scanner, impact shield, navigation
computer, fuel scoop, mining laser, energy shield and power plant. The first computer docks the ship by itself on arrival.

## Flying in by hand

**F** near a station or port asks for clearance. From then on you can fly in yourself, or press **F** again and leave it to the computer.

The centre display shows the way: a cross for how far you are off the line, your distance and closing speed, whether the nose is
square to the berth, and one line of advice. Square frames of light hang along the way in. Close to the berth the **arrow keys slide**
the ship sideways, up and down, and **Shift** with an arrow turns it. Come in below 35 m/s and the berth catches you.
On the ground, stand over the pad, level the ship and sink below 30 m/s. A hard touch scrapes the hull.

## Mining

**In the asteroid belt**, between Mars and Jupiter, with Occator Works on **Ceres** as the port of call:

1. Buy a **mining laser** on the Ship page and fly out to the belt.
2. Press **T** to pick a rock, and again for another. The right display says what kind it is, and after a scan with **R** what it holds.
3. Press **J** with the nose on it. The ship stops half a kilometre short.
4. Press **B** to cut, and keep the nose on the rock. Each tonne goes into the hold. **B** again stops.

**On solid moons and planets**: buy a **mining rig** on the Inventory page (2,600 cr, 5 t of the hold, five at most). Land on open ground,
where the right display shows what lies below, and press **B** to set it up. It digs by itself while you are away, until its bunker is full.
Come back, land beside it and press **B** to load the hold. The Inventory page lists your rigs and sets course for them.

## Other ships

The right arrow on the **Ship** page turns to the **shipyard**. It compares every ship with yours and takes yours in part payment:
80% of its price, less for a worn hull, and half the price of its parts. Your cargo moves across, if it fits. Not every station sells every ship.

| Ship | Made for | Price | Engines | Hold | |
| --- | --- | --- | --- | --- | --- |
| HX-4 Wayfarer | Light freight | 24,000 cr | 0.20 km/s² | 20 t | Where everyone starts |
| KS-1 Swallow | Courier | 34,000 cr | 0.36 km/s² | 8 t | Fast and nimble, thin hull |
| HX-7 Pathfinder | Exploring | 72,000 cr | 0.24 km/s² | 16 t | Longest range, best scanner, stands heat |
| BR-9 Packhorse | Medium freight | 88,000 cr | 0.16 km/s² | 80 t | Turns slowly |
| PV-3 Sentinel | Patrol | 145,000 cr | 0.32 km/s² | 12 t | Armoured and shielded, with four weapon mounts |
| BR-20 Atlas | Heavy freight | 210,000 cr | 0.12 km/s² | 160 t | Turns very slowly |

## Air, heat and free fuel

Air slows the ship and heats its hull, and the faster you go the hotter it gets. While there is heat to speak of, a gauge takes the place of the cargo list on the
left display. Above 100% (more for some ships, and with an impact shield) the hull burns. Slow down with **S** or **X**, or climb. Cruise and the
computers keep to safe speeds by themselves.

With a **fuel scoop** you can fill the tank for nothing at Jupiter, Saturn, Uranus, Neptune or the Sun:

1. Point the nose at the edge of the planet and press **J** to cruise. The ship goes down into the thin upper air.
2. Level out and stay there. The left display shows the fuel coming in, usually in two or three minutes.
3. Point the nose up and leave. Deeper and faster fills the tank sooner, and heats the hull more.

Press **G** near a planet or larger moon to go into **orbit**. The ship then coasts under gravity alone, and
the centre display shows its lowest and highest altitude. Thrust changes the orbit. **G** again leaves it.

## Other traffic, pirates and the law

Traders and police fly between the stations and ports on their own business. **T** targets the ship ahead, the right screen shows
what it is, **J** flies up to it and **R** reads its hold.

**You can play without fighting.** *Pirates and distress calls between stations*, on the help page, turns ambushes off. With it on, nobody bothers you before
your fifth landing or docking, and never when your hold is empty. Valuable cargo and the far stations draw them more. When they stop you:

- **Pay.** They ask for part of your cargo and wait 30 seconds. **B** drops it, and they leave.
- **Run.** Their snare takes your autopilot, cruise and boost away for nine seconds at a time. Get 90 km away and they give up, or
  hold out near a station, where the police help.
- **Fight.** The starting ship has no weapon. The **Ship** page has a *Weapons* view: lasers fire with **Space** along the nose, or follow
  a target by themselves if gimballed; missiles go with **Enter**. Lasers use charge and heat up. An energy shield refills by itself, the hull does not.

Now and then a **distress call** comes in instead. Some ships need fuel (**B** when alongside), some have pirates on them, and all of them pay.

**Personal arms and stimulants** are banned at most stations, and fetch about half as much again there. The police may check your hold on the way
in: they take what is banned and fine you. Fines unpaid for five days, or an attack on an honest ship, make you **wanted**, and police then
attack on sight. The **Pilot** page has your record, the combat rank and the button that pays.

## Other stars

A **hyperdrive** takes you out of the Solar System. Every yard fits one, on the **Ship** page, in three levels:

| | Range in one jump | Price |
| --- | --- | --- |
| Mark 2 | 8 light-years | 9,000 cr |
| Mark 3 | 10.5 light-years | 26,000 cr |
| Mark 4 | 14 light-years | 70,000 cr |

These are for the Wayfarer. The Pathfinder is lighter on its drive and jumps about a third further; the Atlas jumps less.

1. Open the **Map** (**M**) and press **Stars** (or the right arrow). The ball shows how far one jump goes, lines drop to the plane of the Sun, and the
   colours show who runs each system. The panel tells you what a system lives by, how dangerous it is, and what is cheap and dear there.
2. Pick a star and press **Set course**. If it is too far for one jump, the way there is worked out, by places that sell fuel where it can be.
3. Press **P**. The ship leaves its berth, moves clear of whatever is near, turns to the star and charges for ten seconds. **P** again, or your hand on the
   controls, calls it off.

A jump burns between 6% and 45% of the tank, and half a day goes by for each light-year. You come out about an hour or two from the main port. Now and then a jump goes wrong:
you come out far from the star, or at another one, with some damage. A worn hull, the last bit of the range and a fight close by make that likelier.

The stars, their places and their light are real. Their planets, stations and people are made up, always the same ones for everybody. You can scan, land, mine, trade and work there
as at home. **Some systems have nobody in them, and no fuel.** If you are stuck in one, **B** calls a tanker, for a price.

Goods differ more in price between stars than within a system, and the last line of each job board leads to another star.

## People on the radio

Now and then a screen folds down at the top left, and somebody calls: the tower of a station, the dockers when you berth, police, traders passing by, pirates
who want a share of your cargo, crews in trouble, and whoever gave you a job. Clients tell you what a mission is about when you accept it, and how much you have been
credited when it is complete. Near a station you also overhear others.

- **8** and **9** give the answers on the screen. A press on the screen itself skips to the next line.
- **0** calls the ship that you targeted with **T**, or the nearest station. Ask what sells well: the prices they name are true, and one more press sets the course.
- Pirates can be paid with **8** or **B**. With **9** you claim that the police are behind you. They believe it more often close to a station and from a pilot who has fought before; if they do not,
  they attack.

*People on the radio*, on the help page, switches it all off. Everything that matters is still written on the middle screen.

## Landing and low flight

Ports stand on Earth, the Moon, Mars, Mercury, Ceres, Europa, Callisto and Titan, with the same market, jobs and shipyard as
the stations in orbit. Pick one with **Tab**, press **P**, and on arrival press **F** for clearance and **F** again for the landing computer.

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

- **Left display**: the ship, with hull, fuel, cargo and engines, and heat when there is any.
- **Centre display**: radar (inner half ahead, outer half behind), a chart of the Solar System or of the planet's moons, and
  speed. In low flight the chart gives way to compass, height, climb and position.
- **Right display**: destination, distance, closing speed, arrival time, autopilot and job.
  *At this speed* is how long you would take without changing speed. *By autopilot* includes speeding up and braking.
- **Strip** over the displays: date, time setting, messages, place and credits.
- **Lower console**: seven pages. The pilot leans in to use them, and Esc sits back.

| Page | Key | |
| --- | --- | --- |
| Navigation | Tab | Every destination, with distance, flight time and fuel |
| Map | M | The Solar System in 3D: drag to turn, scroll to zoom, click a body to select it |
| Trade | K | Market while docked, best prices anywhere |
| Missions | I | Job board while docked, jobs under way |
| Inventory | Y | Cargo and survey findings; right arrow for mining rigs |
| Ship | U | Condition, fuel, repairs, parts; right arrow for the shipyard |
| Pilot | 7 | Ranks as trader, explorer and miner, lifetime figures; right arrow for every place seen |

**1** to **7** open a page at any time. The up and down arrows choose, and Enter presses the main button. In Trade, the left and
right arrows set the tonnes, **B** buys and **N** sells.

## Controls

| Flying | |
| --- | --- |
| W / S | Thrust forward / reverse |
| Right button held | Steer with the mouse. The settings can swap this, so that the bare mouse steers and the right button looks |
| Arrow keys | Pitch and turn without a mouse. Near a berth with clearance: slide |
| A / D | Turn left / right (can be switched to roll in the settings) |
| Q / E | Roll |
| Shift | Boost while thrusting: three times the power, 1.5 times the fuel per km/s |
| X | Stop the ship |
| Z | Flight assist on / off |

| Travelling | |
| --- | --- |
| T | Target the ship, rock or world nearest the nose. Attackers come first |
| P | Autopilot on / off. With a star as the destination: jump, or call the jump off |
| F | Ask for clearance at a station within 10 km or a port. Again: let the computer fly in. Over open ground: land. Docked or landed: leave |
| B | Mining laser on / off. On the ground: set up a rig, or load from it. Near a ship that wants something: help it, or pay. Out of fuel at an empty star: call a tanker |
| R | Scan the planet or moon you are at, a rock, or a ship's hold |
| G | Enter or leave orbit |
| J | Cruise: fly towards the nose as fast as is safe, or up to a targeted ship |
| . / , | Time faster / slower (`]` and `[` also work) |

| Fighting | |
| --- | --- |
| Space | Fire the lasers |
| Enter | Launch a missile at the target |

| Views | |
| --- | --- |
| C / V | Cockpit / outside view. Pressed again, look straight ahead |
| Mouse, right drag, wheel | Outside: steer, look round the ship, zoom |
| L / O | Body labels / orbit lines |
| 0 | Call the targeted ship, or the nearest station |
| 8 / 9 | Answer on the radio |
| N | Sound on / off (on the Trade page it sells) |
| H or Esc | Help, settings and pause |

**Controllers and joysticks** work as soon as you press a button on them. On a usual controller the left stick steers, the triggers
thrust and reverse, the shoulder buttons roll and the right stick looks round. A docks and chooses, B stops and closes, X is the autopilot,
Y targets what is ahead, and with attackers near A fires and X sends a missile. The cross changes the time and moves through lists. Every axis and button can be changed on the help page.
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
  core/    Engine (main loop), Simulation (flight and commands), TradeDesk, JobDesk, SurveyDesk, MinerDesk, FleetDesk, JumpDesk, RadioDesk, GameState, SaveSystem
  sim/     OrbitalMechanics, SolarSystem, CelestialBody, Spacecraft, FlightPhysics,
           Navigation, Atmosphere, TimeControl, Stations, Economy, Inventory, Missions,
           Approach, Asteroids, Rigs, Career, Traffic, Pilots, Sector, Route. No Three.js and no DOM in here.
  data/    Planets and moons, nearby stars, stations, goods, ships, weapons, upgrades, survey findings, bright stars, coastlines
  cockpit/ Cabin geometry and materials, head camera, displays, and what they show
  render/  Renderer, planet textures and shaders, sky, ships, cameras, asteroids, sighting marks, 3D map
  audio/   Every sound, made with Web Audio, and what calls for each
  ui/      Title and help page, keyboard, mouse and controller, number formats
tests/     Simulation tests: autopilot trips to every body and station, docking, trading, missions, ships, upgrades, air and scooping, docking by hand, mining, ranks, traffic, fights, the law, every other star, jumps, orbits, saves, cockpit sight lines, clear berths and pads
docs/      Architecture and simulation reference
```

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): modules, frame pipeline, performance targets.
- [docs/SIMULATION.md](docs/SIMULATION.md): coordinates, scales, orbits and flight physics.

Two address options help when working on the game: `?debug` exposes `engine` in the browser
console, and `?textures=1024` halves planet detail for slower graphics hardware.

To change the look of the cockpit, start with `src/cockpit/config.ts`: colours, light, field of view, and the size and
place of panels and windows are all there.

To add a ship, add its figures to `src/data/ships.ts`, its looks to `src/render/ships/` and its outline to `src/cockpit/plans.ts`.
To add a station or a tradable good, add it to `src/data/stations.ts` or `src/data/commodities.ts`
(every station needs a figure for every good). To add a planet or moon, add an entry to `src/data/bodies.ts` and a surface style to
`src/render/PlanetBaker.ts`. Orbits, map, navigation and autopilot pick it up from there.

To add a star, add a line to `src/data/catalogue.ts`. Its planets and stations follow from its name, its light and who lives there.

To change what people say on the radio, edit `src/data/voices.ts`. To change their faces, replace the pictures in `images/characters` and run `python3 scripts/make-faces.py`.

## Credits

Orbital elements: NASA JPL approximate positions of the planets. Coastlines:
[Natural Earth](https://www.naturalearthdata.com) (public domain). Typeface: B612 Mono
(SIL Open Font License). Faces on the radio: cut from the pictures in `images/characters`. Everything else is generated in code when the game starts.
