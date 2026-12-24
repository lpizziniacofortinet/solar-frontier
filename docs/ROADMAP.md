# Solar Frontier — Missing Features & Roadmap

A review of what is still missing as of **v0.10.0** compared to a complete *Frontier: Elite II* experience, organized by impact and mapped onto the current codebase.

---

## 1. Procedural Audio (Web Audio API)

**Done in v0.11.0** (`src/audio/`). Because Solar Frontier ships with zero external image or audio assets, synthesized Web Audio fits the architecture cleanly (e.g., `src/audio/Sound.ts`, wired into `Engine.advance`).

- **Engines & RCS**: Continuous filtered-noise + sub-bass rumble driven by `ship.thrust` (main, boost, and front retro-thrusters), plus short soft bursts when `ship.angularVelocity` accelerates.
- **Cabin ambience & atmosphere**: Subtle electrical cabin hum; aerodynamic wind rush and hull creak scaling with air density and ground speed inside atmospheres (`earth`, `mars`, `venus`, `titan`).
- **UI & instruments**: Crisp switch clicks on console/key presses (`CockpitScreens` spots), autopilot engage/disengage chimes, target lock tone, scan progress hum + completion chime.
- **Warnings & events**: Proximity/ground-pullup tone, low-fuel alert, impact thud/scrape proportional to collision speed, docking/landing touchdown clunk.
- **Docking computer**: Optional calm melodic cue while the docking computer flies the approach.
- **Settings**: Master volume slider and mute toggle persisted in `SaveSystem.Settings` (`ui/Menu.ts`).

---

## 2. Multiple Purchasable Ships

**Done in v0.12.0** (`src/data/ships.ts`, `src/render/ships/`). Weapon mounts are in use since v0.14.0.

`src/sim/Spacecraft.ts` already defines a `SPACECRAFT` registry of `SpacecraftSpec` entries and `docs/ARCHITECTURE.md` notes this as a natural next step, yet only the starter **HX-4 Wayfarer** exists.

- **Fleet roster** (`src/data/ships.ts` or expanded `src/sim/Spacecraft.ts`):
  - Light courier / scout (high acceleration & turn rate, small hold, long scan range)
  - Starter multi-role (**HX-4 Wayfarer**)
  - Dedicated explorer (large delta-V tank, high sensor multiplier)
  - Medium / heavy freighter (80–160 t hold, slower turn & acceleration)
  - Armed gunship / patrol craft (higher hull & shield capacity, weapon hardpoints)
- **Shipyard UI**: Add a *Shipyard* tab or section in `cockpit/pages/SystemsPage.ts` showing side-by-side specs, trade-in credit (hull + fitted upgrades minus wear), and cargo transfer validation.
- **Distinct exterior models**: Parameterized or per-ship hull builders in `src/render/ShipView.ts` (and optional cockpit trim/tint variations in `src/cockpit/config.ts`).

---

## 3. Simulated NPC Ships, Combat & Law

**Done in v0.14.0** (`src/sim/Traffic.ts`, `src/sim/Pilots.ts`, `src/core/FleetDesk.ts`, `src/render/CraftView.ts`). The cosmetic traffic is gone.

- **Simulated NPC vessels** (`src/sim/Traffic.ts`):
  - Traders, system patrol craft, and pirates flying between stations/ports, visible on the centre radar, targetable with `T`, and inspectable on the right MFD.
- **Weapons & energy shields**:
  - Pulse/beam lasers, gimballed/fixed mounts, and missiles; weapon heat/capacitor management.
  - Rechargeable energy shields distinct from the passive collision `impactDamage` shield.
- **Combat AI & encounters**:
  - Interdiction/pirate ambushes in outer-system approaches, distress beacons, and patrol assistance near stations.
- **Law, crime & reputation**:
  - Illegal / restricted commodities (smuggling high-margin contraband), station security scans, fines, bounties, and wanted status.
- **New mission types** (`src/sim/Missions.ts`):
  - Bounty hunting, convoy escort, and distress rescue jobs.

---

## 4. Deeper Physical & World Interaction

- **Fuel scooping** (done in v0.12.0):
  - Skimming the upper atmosphere of gas/ice giants (`jupiter`, `saturn`, `uranus`, `neptune`) — or the Sun's corona — with a *Fuel Scoop* upgrade to refill delta-V in deep space, balanced by heat/altitude risk.
- **Atmospheric flight & re-entry** (done in v0.12.0):
  - Atmospheres on Earth, Mars, Venus, and Titan are currently visual/lighting only (`airShader.ts`). Adding aerodynamic drag, speed-dependent heating/plasma glow on fast entry, and subtle low-altitude turbulence would make planetary descents feel distinct from airless moons.
- **Interactive asteroids & mining** (done in v0.13.0):
  - `src/render/AsteroidView.ts` and `src/render/RockView.ts` are non-collidable scenery. Adding targetable/mineable asteroids in the belt or deployable surface mining rigs on solid moons opens a dedicated miner career loop.
- **Manual docking & manual landing** (done in v0.13.0):
  - Currently `F` hands flight to the docking/landing computer. Allowing players to request clearance (`F`) and fly manually onto a port pad or into a station berth (with alignment guidance on the centre MFD) restores a signature *Elite* skill loop.

---

## 5. Interstellar Travel (Beyond Sol)

**Done in v1.0.0** (`src/data/catalogue.ts`, `src/sim/Sector.ts`, `src/core/JumpDesk.ts`, `src/render/Worlds.ts`).

*Frontier: Elite II* is defined by leaving the Solar System for neighbouring stars.

- **Hyperdrive & jump fuel**:
  - Hyperdrive upgrade tiers determining maximum jump range (light-years) and hyperspace fuel consumption.
- **Star sector & procedural systems**:
  - Replace the single hardcoded `SolarSystem` instance with a star-catalogue loader (nearby real stars like Alpha Centauri, Barnard's Star, Sirius, Tau Ceti, Ross 154, Epsilon Eridani, plus procedural planets/moons/stations per seed).
- **3D Star Map**:
  - Second scale mode in `cockpit/pages/MapPage.ts` / `render/MapView.ts` showing reachable stars, jump-range sphere, system allegiance/economy summary, and multi-jump route planning.
- **Hyperspace sequence**:
  - Jump countdown, arrival cloud / misjump edge cases, and interstellar trade arbitrage.

---

## 6. Quality of Life, Controls & Career Polish

- **Gamepad / HOTAS support**:
  - Poll `navigator.getGamepads()` in `src/ui/Input.ts` with configurable deadzone, axis mapping, and button bindings.
- **Save management**:
  - Multiple save slots plus JSON export/import in `src/ui/Menu.ts` & `src/core/SaveSystem.ts` (currently a single `localStorage` slot).
- **Pilot profile & career ranks** (done in v0.13.0 with Trade, Explorer and Miner; Combat in v0.14.0):
  - Separate *Trade*, *Explorer*, and *Combat* ranks (Elite-style ladder), lifetime statistics, and a browsable visited-worlds codex (building on `GameState.visited` and `GameState.surveys`).
- **Maintainability as features grow**:
  - (Done in v0.12.0.) Split `src/core/Simulation.ts` (~900 lines) into focused command/domain modules (`TradeController`, `MissionController`, `FlightController`) before adding ships, NPCs, and combat.
  - Keep `Play Solar Frontier.html` updated via CI/release scripts rather than committing large diffs on every change if history size becomes a concern.

---

## Suggested Release Sequence

| Milestone | Scope | Why this order |
| --- | --- | --- |
| **v0.11.0** ✓ | Procedural Web Audio + Gamepad support + Save export/import | Largest immediate feel & accessibility upgrade with low architectural risk |
| **v0.12.0** ✓ | Purchasable ships + Fuel scooping + Atmospheric drag/re-entry heat | Deepens the existing Sol trading/exploration loop without needing AI/combat yet |
| **v0.13.0** ✓ | Manual docking/landing + Asteroid/surface mining + Pilot codex/ranks | Completes peaceful *Frontier* careers and skill expression |
| **v0.14.0** ✓ | Simulated NPC traffic + Weapons/shields/combat + Law & bounties | Introduces dynamic risk, encounters, and combat careers |
| **v1.0.0** ✓ | Interstellar hyperdrive + Multi-star sector & star map | Delivers the full *Frontier: Elite II* galaxy-scale loop |
