# Simulation reference

Units are kilometres, seconds, km/s and radians, in double precision. "Game km" are the
compressed kilometres that the game works in.

## Coordinates

The world frame is centred on the Sun, or on the star that the ship is at, does not rotate, and is right-handed with **Y up**:

| Axis | Direction |
| --- | --- |
| +X | Vernal equinox (J2000) |
| +Y | North pole of the ecliptic |
| −Z | Ecliptic longitude 90° |

Published ecliptic coordinates (x, y, z) become (x, z, −y). Seen from +Y, planets orbit anticlockwise.
Ship axes are +X right, +Y up and −Z out of the nose.

### Precision

A 32-bit float is only good to about 4 km at Neptune's distance, which would make a 23 m ship
shake violently. Three measures avoid that:

1. **Local frames.** The ship's position and velocity are stored relative to a *reference body*,
   the innermost one whose sphere of influence contains the ship. The frame moves with that
   body but does not rotate. Crossing a boundary converts both, so nothing jumps. A frame's
   boundary is 10% wider on the way out, which prevents flicker.
2. **64-bit world positions.** A double resolves about 7 micrometres at Neptune.
3. **Camera-relative drawing.** The camera's world position is subtracted in 64-bit before
   anything reaches the GPU. Space is drawn in km around a camera at the origin with a
   logarithmic depth buffer. The ship and cockpit are a second pass, in metres.

## Scale

| What | Scale | Result |
| --- | --- | --- |
| Distances between planets | 1:100 | 1 AU is 1,495,979 game km |
| Planet and moon radii, moon orbits | 1:10 | Earth's radius is 637 km, the Moon is 38,440 km away |
| Sun's radius | 1:30 | 23,190 km |
| Orbital periods, rotation, tilt | real | A year is 365.26 days |

Planetary systems keep their true proportions: the Moon looks as large from Earth as it does
in reality, and Saturn's rings and moons are spaced correctly. The gaps between planets are
ten times tighter than that, but correct relative to one another. The Sun has its own scale because
at 1:10 it would look ten times too large; at 1:30 it appears a little over three times its real size.

The interface always shows game km (or millions of them, "M km"), the same km that speeds use. Distance
divided by speed therefore gives the time shown.

**Seen from afar, worlds are drawn larger than they are.** True to scale, other planets would be less than
a pixel. `drawnRadius()` in `render/BodyView.ts` gives each a least apparent size, which fades out on
approach. Only the picture changes: distances, collisions, eclipses and arrival all use the true radius.

**Charted space ends at 40 AU**, beyond Neptune. A ship that reaches the edge stops, and the
autopilot can bring it back.

## Orbits

Each orbit has a semi-major axis *a*, eccentricity *e*, inclination *i*, ascending node Ω,
longitude of periapsis ϖ and mean longitude *L* at J2000, plus a period *P*. For a time *t*:

```
M = (L − ϖ) + 2πt / P            mean anomaly
M = E − e sin E                  solved for E by Newton's method
p = a (cos E − e)                position in the orbital plane
q = a √(1 − e²) sin E
```

The result is rotated by ω = ϖ − Ω, then *i*, then Ω. Velocity is the exact derivative.

Positions depend only on time, so nothing drifts, and any date can be evaluated at once. This is why
×1,000,000 is as accurate as ×1. Planets do not pull on each other.

- Planet orbits use the ecliptic. Moons use their planet's equator, except ours, which uses the ecliptic.
- Poles come from published right ascension and declination. Uranus lies on its side, and Venus
  and Uranus turn backwards.
- Large moons are tidally locked and always face their planet.
- Planet elements are from JPL. Moon starting positions are approximate.
- The game starts on 1 June 3201. JPL's elements are fitted to 1800–2050, so the planets'
  positions then are plausible, not a prediction.

## Flight

The standard ship accelerates at 0.2 km/s² (about 20 g; the crew is presumably well cushioned).
Its tank holds 24,000 km/s of velocity change. Ship speed has no limit.

**Attitude** runs on real time even when time is accelerated, so the ship stays steerable.
Turn rate follows the stick with a 0.2 s lag.

**With flight assist**, sideways drift is steered into the direction of the nose at up to full
engine power, keeping speed the same. Gravity is cancelled. A ship at rest stays at rest relative
to its reference body, and so travels with it.

**Without assist**, thrust and gravity are all there is. Gravity comes from the reference body
only: GM = g·r², using real surface gravity *g* at the scaled radius *r*. Position and velocity are
integrated by the semi-implicit Euler method in steps of at most 0.27 s, which holds a circular
orbit steady.

**Autopilot** accelerates to about halfway, then brakes with the front thrusters, which are as strong
as the main engines. The nose points along the course throughout.

- Braking follows v = √(2·b·d), where *b* is 85% of engine power and *d* the distance left. The
  other 15% corrects drift, and the last kilometre settles exponentially.
- The braking curve allows for the fuel left. If the tank will run dry on the way, the ship starts
  braking earlier and makes the last part of the stop at limp power, 15% of full.
- After a detour, sideways speed is cancelled
  before the ship closes in, so it does not slide past.
- The arrival time adds up the remaining legs, with the bend at each detour, using positions at the time of arrival.
- If a body blocks the direct line, the autopilot goes round by a point 2.2 radii from its centre, slowing
  only as much as the bend needs.
- It parks at 3 radii from a planet's centre, 4 from a moon's and 6 from the Sun's. Saturn is 3.6, to clear the rings.

**Cruise** flies towards the nose at the highest speed that still allows a stop before whatever is ahead.

**Collisions** happen at the ground, or at the top of the atmosphere where there is one. Contact
under 0.3 km/s is harmless. Harder impacts cost 18% of the hull per km/s, and a lost ship is
returned to a parking position nearby without its cargo.

**Orbit** (G) turns the ship to v = √(GM/r) at right angles to the direction of the planet, then switches flight assist
off. From then on only gravity acts. The Ship screen works out the lowest and highest points from the ship's
energy and angular momentum.

## Air, heat and scooping

Everything is in `sim/Atmosphere.ts`. Air density is 1 at the ground on Earth and falls by a factor of e every 0.6% of a world's radius, the
same as the air that is drawn. Drag is `0.0125 × density × speed²` km/s², which holds a Wayfarer at full thrust to 4 km/s at the ground.

The hull moves towards a settled heat of `1.25 × √density × speed³` percent with a time constant of about four seconds. Computers hold the hull at the
best angle and take 35% of that. Near the Sun there is no friction to speak of, and heat is `95 × (1.2 × radius ÷ distance)⁴` percent. Above
the ship's limit the hull loses 6% a second for every 100 points too many, divided by its armour.

A scoop gathers `0.8 × density × speed` percent of the tank a second, 1.6 at most, and twice that at the second level. It works in the air of the giants and up to
1.8 radii from the Sun's centre. The giants have no ground, and a ship breaks up against the dense gas 0.2% above the drawn edge. Flight assist
will not sink below the height where a scoop works well, 0.6% of the radius up, unless the pilot pushes.

## Ground and landing

Hills are up to about 1 km high, which suits worlds at 1:10. Earth's land follows its real coastlines; hills and
craters everywhere are invented. Below 0.25 radii, flight assist holds the ship still over the turning ground; between 0.25
and 0.4 radii this fades into holding still in space.

With assist on, the ship may only sink as fast as it can still stop, and it climbs for rising ground up to
3.5 s ahead. The landing computer rests 200 m over the site, then sinks at 60 m/s or less. The autopilot parks 5 km south
of a port and just over 2 km up, and goes over the horizon first if the port is on the far side.

## Stations and docking

Stations use real orbital distances (at 1:10) and real periods. Meridian and Tharsis High are in
stationary orbits. The stations themselves are about 600 m across, unscaled, like the ship.

Docking can be requested within 10 km at under 0.5 km/s. The port looks along the spin axis, which
stays still while the wheel turns. The docking computer flies round the wheel if it has to, stops at a gate
1.3 km out, lines up, and glides in at 0.12 km/s. Any thrust from the pilot cancels it.

### By hand

With clearance (F), the berth takes the ship when it is within 30 m along the way in and 16 m of the line, slower than 35 m/s, with the nose within
about 12° of square. A pad takes it within 55 m of its centre, sinking at under 30 m/s and drifting at under 12 m/s, upright to within about 14°.
Outside those limits the ship scrapes along or bumps, by the usual collision rules. Within 2 km the engines answer more gently.

## Mining

The belt's rocks are from about 1 km to nearly 20 km across and come as stony, metal, icy and rare "rich" ones. A rock gives a set number of tonnes
by its size, and the laser reaches 1.5 km. The first laser cuts a tonne in 6 seconds, the second in 3. Flight assist stops the ship short of a
rock ahead, and without it a hit costs hull like any other. Ships faster than 5 km/s are taken to be steered between the rocks.

A rig's rate depends on the world's deposits and on the exact spot. Its bunker holds 30 t, or 8 t of rare metals. The ground under
it runs out in time, and two rigs must stand 3 km apart.

## Economy

Prices are calculated, not simulated step by step, so they are the same at any time setting:

```
price = typical price × (1 + 0.38 need) × (1 + 0.28 scarcity) × e^(−0.6 impact / volume)
```

- *need*, from −1 to 1, is what the station makes or lacks (`data/stations.ts`).
- *scarcity*, from −1 to 1, is smooth noise on two scales: 3 days and 24 days.
- *impact* is the player's own net sales in tonnes. It fades with a time constant of 4 days.

Stations buy 3% below that price and sell 3% above it. Every tonne moves the price, and a trade's
total is the area under that curve. So buying and selling straight back always loses money, and
splitting an order gains nothing. Stock and demand follow the same need, scarcity and impact.

A full tank is 40 tonnes at the station's fuel price. Repairs cost 18 credits per percent of hull.

Banned goods (`legalAt` in `data/commodities.ts`) cost 1.45 times as much where they are banned, and are never in stock there.

## Fights

| | Harm | Range | Charge, heat |
| --- | --- | --- | --- |
| Pulse laser | 5 a pulse, four pulses a second (gimballed 3.8) | 4 km | 2.6 and 3.6 a pulse |
| Beam laser | 30 a second (gimballed 22) | 3 km | 17 and 24 a second |
| Missile | 55 | 10 km, 16 s of motor | none |

- A fixed laser hits within 0.8° of the nose. A gimballed one follows a target within 11°.
- Harm goes to the energy shield first, then to the hull, divided by the ship's hull strength. Guns that reach 100% heat stop until they have cooled.
- Other pilots hit less often the further away you are and the faster you cross their sights: `0.78 − 0.12 per km − 0.55 per km/s`, never under 6%.
- Once on each autopilot trip, while braking, chance decides on a meeting: up to 12% for pirates, 32% beyond the asteroid belt, times the danger of the system and never over 60%, both in proportion to what
  the cargo is worth up to 8,000 credits. One trip in ten brings a distress call. Neither happens before the fifth docking or landing.
- Attackers get tougher with the worth of the cargo and the pilot's fights.
- With clearance at a station, the chance of a police check is 14%, or 60% with banned goods on board. The fine is half their value, at least 400 credits.
- Time runs at ×1 while anyone attacks or makes a demand.

## Jumps

- Fuel for a jump of `d` light-years with range `r`: `6 + 39 × (d / r)^1.6` percent of the tank. Time that passes: 12 hours a light-year.
- The drive needs room: 2 radii from the centre of a planet or moon, 4 from that of a star, and 6 km from a station. It charges for 10 seconds with the nose within 1.7° of the star, and a
  pirate's snare holds the countdown.
- Chance of a misjump: 1%, plus 0.15% for each percent of hull under 60, plus 3% over 96% of the range, plus 4% with attackers near. It costs 6 to 20% of the hull. Two in five end at another
  inhabited star within 7 light-years of the goal, the rest 28 AU out.
- Ships arrive at rest, at about 0.8 of the distance of the main world from its star.
- Routes have the fewest jumps. Among those, stops where fuel is sold come first, and then the shortest way.

## Time

Settings are ×1, ×10, ×100 and so on to ×1,000,000. The chosen setting is a request, and the game
uses the highest *safe* one, saying why if that is lower:

| Situation | Limit |
| --- | --- |
| Parked or docked, map open | ×1,000,000 |
| Parked or docked | ×100,000 |
| Moving | ×10,000, less when a body is within about 4 real seconds |
| Autopilot | ×10,000, falling as arrival nears; ×1 while it turns |
| Docking, launching, scanning or jumping | ×1 |
| Landing, over 30 km up | ×10 |
| Low flight | ×1, or ×10 over 8 km up |
| Hovering close to the ground | ×1,000 |
| Entering orbit | ×10 |
| A job's deadline within a few seconds | falls towards ×10 |
| Free fall near a body | ×1,000 |
| Manual thrust | ×100 |

Each tick splits into as many as 64 integration steps, aiming for 0.25 s of game time or less.
