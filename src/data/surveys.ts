/** What a scan of each body finds, and what a station pays for the data. */
export interface Survey {
  value: number;
  /** Short readings: name and figure. */
  readings: [string, string][];
  finding: string;
}

export const SURVEYS: Record<string, Survey> = {
  sun: { value: 700, readings: [['Surface', '5,500 °C'], ['Made of', 'hydrogen, helium'], ['Core', 'about 15 million °C']],
    finding: 'Dark spots are regions cooled by knots of magnetic field. The largest could swallow a planet.' },
  mercury: { value: 520, readings: [['Surface', '430 to −180 °C'], ['Air', 'almost none'], ['Core', 'very large, iron']],
    finding: 'Radar-bright water ice survives in polar craters that the Sun never reaches.' },
  venus: { value: 480, readings: [['Surface', '465 °C'], ['Air', 'carbon dioxide'], ['Pressure', '92 times Earth']],
    finding: 'Under the cloud lie broad lava plains and thousands of volcanoes.' },
  earth: { value: 80, readings: [['Surface', '15 °C on average'], ['Air', 'nitrogen, oxygen'], ['Oceans', '71% of the surface']],
    finding: 'Free oxygen, methane and liquid water together: the clearest sign of life in the system.' },
  moon: { value: 160, readings: [['Surface', '120 to −130 °C'], ['Air', 'none'], ['Crust', 'thicker on the far side']],
    finding: 'Water ice is mixed into the soil of permanently shaded craters at the south pole.' },
  mars: { value: 360, readings: [['Surface', '−60 °C on average'], ['Air', 'thin carbon dioxide'], ['Highest peak', 'Olympus Mons, 22 km']],
    finding: 'Dry river deltas and buried ice show that water once ran here.' },
  phobos: { value: 340, readings: [['Shape', 'irregular, 22 km'], ['Inside', 'loose and porous'], ['Orbit', 'falling slowly']],
    finding: 'Mars is pulling it in. In tens of millions of years it will break up or crash.' },
  deimos: { value: 340, readings: [['Shape', 'irregular, 12 km'], ['Surface', 'smoothed by dust'], ['Orbit', 'drifting outwards']],
    finding: 'Deep dust has filled most of its craters.' },
  ceres: { value: 620, readings: [['Surface', '−105 °C'], ['Crust', 'clay, salt and ice'], ['Bright spots', 'sodium carbonate']],
    finding: 'The white spots in Occator crater are salt, left by brine that welled up from below and dried.' },
  jupiter: { value: 760, readings: [['Cloud tops', '−145 °C'], ['Made of', 'hydrogen, helium'], ['Day', 'under 10 hours']],
    finding: 'The Great Red Spot is a storm rooted hundreds of kilometres down.' },
  europa: { value: 900, readings: [['Surface', '−160 °C'], ['Crust', 'water ice'], ['Below', 'salt ocean']],
    finding: 'The magnetic readings fit a global ocean under the ice, with more water than all of Earth\'s seas.' },
  ganymede: { value: 860, readings: [['Surface', '−160 °C'], ['Crust', 'ice and rock'], ['Magnetic field', 'its own']],
    finding: 'The only moon known to make its own magnetic field. Its aurorae glow over both poles.' },
  callisto: { value: 840, readings: [['Surface', '−140 °C'], ['Crust', 'ice and rock'], ['Age', 'about 4 billion years']],
    finding: 'The Valhalla impact left rings that spread across 3,800 km.' },
  saturn: { value: 1100, readings: [['Cloud tops', '−180 °C'], ['Density', 'less than water'], ['Rings', 'mostly water ice']],
    finding: 'A six-sided jet stream circles the north pole.' },
  enceladus: { value: 1300, readings: [['Surface', '−200 °C'], ['Crust', 'fresh ice'], ['Below', 'salt ocean']],
    finding: 'Jets at the south pole spray ocean water into space and feed Saturn\'s E ring.' },
  titan: { value: 1250, readings: [['Surface', '−180 °C'], ['Air', 'nitrogen, methane'], ['Pressure', '1.5 times Earth']],
    finding: 'Rivers of liquid methane run into seas near the north pole.' },
  uranus: { value: 1700, readings: [['Cloud tops', '−200 °C'], ['Tilt', '98 degrees'], ['Rings', '13, dark and narrow']],
    finding: 'It rolls round the Sun on its side, so each pole has 42 years of daylight.' },
  neptune: { value: 2200, readings: [['Cloud tops', '−200 °C'], ['Winds', 'up to 2,000 km/h'], ['Colour', 'methane haze']],
    finding: 'The fastest winds in the Solar System blow here, driven by heat from within.' },
};
