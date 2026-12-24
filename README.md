<p align="center">
  <img src="docs/cover.jpg" alt="Solar Frontier: a battered freighter leaves a wheel station over a ringed planet" width="100%">
</p>

<h3 align="center">One small ship. The whole Solar System. Thirty-one other stars.<br>Nobody is going to tell you what to do.</h3>

<p align="center">
  <a href="https://lpizziniacofortinet.github.io/solar-frontier/"><b>Play in your browser</b></a> ·
  <a href="#fly-in-two-minutes">Fly now</a> ·
  <a href="docs/MANUAL.md">Pilot's manual</a> ·
  <a href="docs/MANUAL.md#controls">Controls</a> ·
  <a href="#under-the-hood">Under the hood</a>
</p>

---

It is 3201. You have a used Wayfarer, 1,000 credits, and a licence that the office is already sorry it gave you.

Haul rare metals from Mars. Skim fuel off Jupiter with the hull glowing. Cut an asteroid open and sell the pieces. Talk your way past a pirate,
or don't talk. Then buy a hyperdrive, point the nose at a star you can see from your own back garden, and leave.

**Solar Frontier** is a 3D space flight and trading game that runs in a browser tab, in the spirit of *Frontier: Elite II*. No levels, no
chosen one, no account, nothing to install. Just a cockpit, a clock you can speed up a million times, and a very large place.

![The Wayfarer under full thrust above the rings of Saturn](docs/screenshots/saturn.jpg)

## Your office has a window

Every number lives on a screen, and every screen is bolted to a real, modelled cabin. Look round with the mouse, lean in, press the switches.
There is no floating interface between you and the view.

![Cleared to dock at Tharsis High, a hollowed asteroid above Mars](docs/screenshots/mars.jpg)

## Worlds you can land on

Fly from orbit down to the dust with no loading screen. Thirteen stations and ports wait round our own Sun, each with its own design: twin
counter-turning wheels over Earth, a mine on the Moon, a methane harbour on Titan with a tanker at the pier. Land at a port, or on any level bit of ground.

| | |
| --- | --- |
| ![Dust flies as the ship settles at Littrow Base on the Moon](docs/screenshots/landing.jpg) | ![Kraken Harbour on Titan](docs/screenshots/kraken.jpg) |
| **Littrow Base, the Moon.** Mind the dust. | **Kraken Harbour, Titan.** The sea is methane. |
| ![Meridian Station](docs/screenshots/meridian.jpg) | ![Asgard Outpost on Callisto](docs/screenshots/asgard.jpg) |
| **Meridian Station, Earth.** Somebody lives behind each of those windows. | **Asgard Outpost, Callisto.** Where crews go to do nothing. |

## Thirty-one more suns

The stars, their places and their light are real. The rest is waiting for you: planets, stations, governments, prices, and trouble. Plot a course on the star
map, charge the drive for ten seconds, and hold on. Some systems have nobody in them, and no fuel. Look at the gauge **before** you jump.

| | |
| --- | --- |
| ![The star map](docs/screenshots/star-map.jpg) | ![Inside the jump](docs/screenshots/jump.jpg) |

## Somebody is calling

A screen folds down, and there is a face on it. Tower controllers, dockers, police, passengers, rivals, and people who would like a share of your cargo.
Answer them, ask what sells, or bluff.

![A feathered corsair wants five tonnes of your cargo, near Alpha Centauri](docs/screenshots/alien-pirate.jpg)

And once you leave home, **not everyone out there is human.**

![Some of the people you will meet](docs/screenshots/crew.jpg)

## Pick a living

| | |
| --- | --- |
| ![Over the atmosphere, far too fast](docs/screenshots/entry.jpg) | ![Cutting an asteroid](docs/screenshots/mining.jpg) |
| **Fly it like you stole it.** Air drags, hulls burn. Scoop free fuel from a gas giant if you dare. | **Dig.** Laser rocks in the belt, or leave mining rigs on lonely moons and come back rich. |
| ![Twin lasers on a pirate](docs/screenshots/fight.jpg) | ![The market at Meridian Station](docs/screenshots/trade.jpg) |
| **Fight, run or pay.** Lasers, missiles, shields, bounties and police with long memories. | **Trade.** Prices drift by the day and move when you do. The good margins are far away. |

- **Six ships**, from a courier that turns on a coin to a 160 tonne freighter that does not turn at all
- **Nine kinds of work**: freight, emergencies, passengers, surveys, races, rescues, escorts, bounties, and shopping for desperate stations
- **An autopilot, a docking computer and a landing computer**, or do it all by hand and hear the docker admit that they had bets on it
- **Real orbits and Newtonian flight** under a helpful flight assist, which you can switch off
- **Ranks** as trader, explorer, miner and fighter
- **Not in the mood to be shot at?** One switch sends the pirates home. You can play the whole game in peace

## Fly in two minutes

**The short way:** open `Play Solar Frontier.html` in a desktop browser. That single file is the whole game.

**From the source**, with [Node.js](https://nodejs.org) 20.19 or later:

```sh
npm install
npm run dev
```

Then open the address it prints, usually <http://localhost:5173>. You need a browser with WebGL 2, and a keyboard. Controllers and joysticks work too.

| Your first five minutes | |
| --- | --- |
| **Tab**, choose Mars, **Enter** | Set a destination |
| **P** | Autopilot |
| **.** and **,** | Time faster, slower |
| **F**, then **F** again | Ask for clearance, then let the computer fly you in |
| **K** | Buy low. Sell somewhere else |
| **T**, then **0** | Point at a ship and talk to it |
| **H** | Every key, and the settings |

The rest is in the **[pilot's manual](docs/MANUAL.md)**.

## Under the hood

TypeScript, Three.js and WebGL 2, with no backend and no game engine. Planets, stations, ships, cockpit, music and every sound are made by code when the game
starts. The only pictures in it are the cover and the faces on the radio. The simulation runs at a fixed 60 steps a second, apart from the drawing, and knows nothing of the screen.

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server with live reload |
| `npm run build` | Type check, then build to `dist/` for any static host |
| `npm run preview` | Serve the production build locally |
| `npm run build:single` | Build one self-contained file, `dist-single/solar-frontier.html` |
| `npm test` | Simulation tests |
| `npm run typecheck` | Type check only |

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

- [docs/MANUAL.md](docs/MANUAL.md): how to play, and every key.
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

To change what people say on the radio, edit `src/data/voices.ts`. To change their faces, put pictures in `images/characters`,
name them in `scripts/make-faces.py` and run it, then list the faces in `voices.ts`. The full-size drawings are not in the repository.

## Credits

Orbital elements: NASA JPL approximate positions of the planets. Coastlines:
[Natural Earth](https://www.naturalearthdata.com) (public domain). Typeface: B612 Mono
(SIL Open Font License). The cover and the faces on the radio are drawings. Everything else is generated in code when the game starts.
