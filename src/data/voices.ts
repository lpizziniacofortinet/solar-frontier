/** Who is heard on the radio. */
export type Role = 'tower' | 'docker' | 'officer' | 'police' | 'pilot' | 'pirate';

/** Everyone has a name of their own kind, so that no two people in one conversation share it. */
export const SURNAMES: Record<Role, string[]> = {
  tower: ['Achterberg', 'Tanaka', 'Moreau', 'Haddad', 'Lindqvist', 'Quayle', 'Mbeki', 'Costa', 'Ito', 'Sorensen'],
  docker: ['Kowalczyk', 'Duarte', 'Brandt', 'Teague', 'Oyelaran', 'Marchetti', 'Petrov', 'Halloran', 'Yilmaz', 'Nakamura'],
  officer: ['Castellan', 'Adeyemi', 'Bergstrom', 'Ransome', 'Silvestri', 'Rahman'],
  police: ['Novak', 'Okafor', 'Ferreira', 'Lund', 'Varga', 'Mensah', 'Keller', 'Ibarra'],
  pilot: ['Marlowe', 'Dufresne', 'Osei', 'Hart', 'Calloway', 'Zielinski', 'Aoki', 'Reyes', 'Fenn', 'Larsen', 'Toure', 'Whitlock', 'Santoro', 'Bishara'],
  pirate: ['Voss', 'Crane', 'Mordaunt', 'Sable', 'Kestrel', 'Drago', 'Rook', 'Vane'],
};

/** Their pictures, in `src/assets/faces`. */
export const FACES: Record<Role, string[]> = {
  tower: ['tower-a', 'tower-b', 'tower-c', 'tower-d'],
  docker: ['docker-a', 'docker-b', 'docker-c', 'docker-d'],
  officer: ['officer-a', 'officer-b', 'officer-c'],
  police: ['police-a', 'police-b', 'police-c', 'police-d'],
  pilot: ['pilot-a', 'pilot-b', 'pilot-c', 'pilot-d'],
  pirate: ['pirate-a', 'pirate-b', 'pirate-c', 'pirate-d'],
};

/** People who are not human. They live round other stars and are never met in the Solar System. */
export const ALIENS: Partial<Record<Role, { face: string; names: string[] }[]>> = {
  docker: [{ face: 'engineer', names: ['Skorrik', 'Thazz', 'Okkru', 'Grell'] }],
  pilot: [{ face: 'medic', names: ['Luumea', 'Oolani', 'Sessiri', 'Nuvelle'] }],
  pirate: [{ face: 'corsair', names: ['Krahaar', 'Skree', 'Tarrok', 'Ikkaru'] }, { face: 'hunter', names: ['Vorrgas', 'Drazhk', 'Zurrak', 'Morrgun'] }],
};
/** How many of them there are among those who call at another star. */
export const ALIEN_SHARE = 0.4;

/**
 * What they say. Each entry is one of several ways to say it: a list of lines, spoken one after the other.
 * Words in braces are filled in by `RadioDesk`. Lines of up to about 100 characters fit on the screen.
 */
export const LINES = {
  // --- Stations and ports
  cleared: [
    ['{ship}, {place} control. You are cleared to {dock}. Bring her in by hand, or let the computer do it.'],
    ['{place} control. I have you, {ship}. The way in is yours, no hurry.'],
    ['Good to see you, {ship}. {place} is ready for you. Watch your speed on the way in.'],
  ],
  computer: [
    ['{place} control. I have your computer on the line, {ship}. Hands off and enjoy the view.'],
    ['{ship}, {place} control. We are bringing you in. Sit back.'],
  ],
  fast: [
    ['{ship}, {place} control. You are coming in far too fast. Stop first, then ask me again.'],
    ['Slow down, {ship}! Nobody docks at that speed. Not twice, anyway.'],
  ],
  lapsed: [['{ship}, you have left the approach. Your slot at {place} goes to the next in line.']],
  docked: [
    ['Welcome to {place}. We are long on {cheap} today, if you have the room.'],
    ['Clamps are on. If you carry {dear}, sell it here. We never have enough of it.'],
    ['There you are, {ship}. {cheap} is cheap today, and everyone is asking for {dear}.'],
  ],
  dockedAlien: [
    ['Human ship! Good. Your bolts are the right size for my small hands. {cheap} is cheap today.'],
    ['Welcome to {place}. I have four arms and still no time. Bring {dear}, take {cheap}, mind the tail.'],
  ],
  byHand: [
    ['By hand, and hardly a scratch! We had bets on that, you know. Welcome to {place}.'],
    ['Now that is how you dock a ship. Welcome to {place}, pilot.'],
  ],
  launched: [
    ['{ship}, you are clear of {place}. Safe flying.'],
    ['{place} control to {ship}. The lane is clear. Come back and see us.'],
    ['You are free to go, {ship}. Mind the traffic outside.'],
  ],
  // --- Overheard near a station
  overheard: [
    ['tower:{other}, {place} control. Hold where you are, your berth is still taken.', 'pilot:Holding. Tell them to hurry up, I have {load} getting old in here.'],
    ['pilot:{place} control, {other}. Coming up on you with {load}.', 'tower:I see you, {other}. You are third in line. Again.'],
    ['tower:{other}, your left lamp is out.', 'pilot:It has been out since {from}, control. I steer by the right one.'],
    ['pilot:Control, how is the coffee at {place} these days?', 'tower:Hot, {other}. That is the best I can say for it.'],
    ['tower:{other}, you are cleared to go. Next stop {to}?', 'pilot:{to} it is. If the {load} sells, dinner is on me.'],
  ],
  passing: [
    ['Morning, {ship}. {other} here, bound for {to}. Quiet out here today.'],
    ['{ship}, this is {other}. Nice looking ship. Mine is older than I am.'],
    ['{other} to {ship}. I have {load} for {to} and a pump that rattles. Fly well.'],
  ],
  passingAlien: [
    ['Warm currents, {ship}. {other}, for {to}. Your kind always flies so straight. It is charming.'],
    ['{ship}, this is {other}. I have {load} aboard. I am told humans will buy anything. Is it true?'],
    ['{other} to {ship}. You came from the yellow star? So far, in so small a shell. Swim safely.'],
  ],
  bulletin: [
    ['Trade bulletin. {good} is wanted at {place}, at {price} credits a tonne.'],
    ['All ships: {place} is paying {price} credits a tonne for {good}. First come, first served.'],
  ],
  bulletinDanger: [['Notice to all pilots. Pirates have been seen on the outer routes. Keep your speed up.']],
  // --- Answers to a hail
  hail: [['{other} here. What can I do for you, {ship}?'], ['Go ahead, {ship}. {other} listening.'], ['{other}. Make it quick, I have a slot to catch.']],
  tip: [
    ['They pay {price} credits a tonne for {good} at {place}. I paid {cost} at {source}.'],
    ['{good}. Buy it at {source} for {cost}, sell it at {place} for {price}. You did not hear it from me.'],
  ],
  farewell: [['And you. Keep her pointed forwards.'], ['Safe flying, {ship}.'], ['Same to you. See you at {to}, maybe.']],
  police: [['{other}. Everything all right out there, {ship}?'], ['Patrol {other}. Go ahead.']],
  policeCalm: [['Nothing on the board near here. Stay within sight of a station and it will stay that way.']],
  policeRough: [['This system is rough. They look for full holds a long way from help. Travel light or travel armed.']],
  policeFine: [['You owe {fine} credits, pilot. Pay at any station before we have to come and ask.']],
  tower: [['{place} control. Go ahead, {ship}.'], ['{place} control, I read you, {ship}.']],
  towerSells: [['{cheap} is cheap here today, and {dear} goes for {price} credits a tonne.']],
  silence: [['Nothing but static.']],
  // --- Pirates
  demand: [
    ['Nice ship. Heavy, too. Drop {tonnes} tonnes and you get to keep the rest of it.'],
    ['Good day, {ship}. This is a toll road. {tonnes} tonnes, out of the airlock, please.'],
    ['Cut your engines. {tonnes} tonnes of cargo and we never met.'],
  ],
  paid: [['A pleasure. Do fly this way again.'], ['See? Nobody had to get hurt. Off you go.']],
  bluffed: [['Police? Here? ...Forget the cargo. We are leaving.'], ['You are bluffing. ...No. Not worth finding out.']],
  called: [['Ha! I have the police channel on in here. They are not coming.'], ['Good try. Now it is all of your cargo.']],
  refused: [['Then we do it the loud way.'], ['Brave. Stupid, but brave.']],
  timeUp: [['Time is up. Do not say I did not ask nicely.'], ['I counted to thirty. That was me being patient.']],
  taunt: [['Hold still, will you?'], ['You should have paid!'], ['I am going to enjoy that ship of yours.']],
  hunted: [['So you are the one they sent. They could have sent someone good.'], ['I know that ship. You are after the bounty. Come and take it.']],
  flees: [['Enough! You can keep your cargo!'], ['I am hit! We are done here.']],
  shaken: [['Run, then. I have the plates of your ship.'], ['Fast little thing. Next time.']],
  // --- Trouble, and thanks
  dry: [
    ['Mayday, this is {other}. My tank is dry and nobody is stopping. Please, anyone.'],
    ['This is {other}. I read the fuel gauge wrong. Go on, laugh, but please bring some.'],
  ],
  attacked: [['Mayday, mayday! {other}, under attack! Is anyone out there?'], ['This is {other}! They are shooting at us! Anyone, please!']],
  fuelled: [['You are a lifesaver. {pay} credits, and a drink if we ever meet.'], ['She runs! Take {pay} credits, and thank you.']],
  saved: [['They are gone... Thank you, {ship}. It is not much, but take 600 credits.'], ['I thought that was it for us. We owe you, {ship}.']],
  patrol: [['{other} here. We see them, {ship}. Hold on, we are on our way.'], ['This is {other}. Break off, all of you, or be fired on. {ship}, stay close to us.']],
  wanted: [['{ship}, there is a warrant out on you. Stop your engines.'], ['Found you. Heave to, {ship}, or we open fire.']],
  check: [['{ship}, {other}. Routine check. Hold your course and we will come alongside.'], ['{other} to {ship}. We would like a look in your hold. It will not take long.']],
  clean: [['All in order. Sorry to keep you, pilot.'], ['Nothing but honest freight. Safe flying, {ship}.']],
  seized: [['Well, well. That is not on your papers. We are taking it, and the fine is {fine} credits.']],
  stray: [['Hey! Watch where you are shooting!'], ['Are you mad? Cease fire!']],
  convoy: [['{ship}, am I glad to see you. {other}, two minutes from the dock, with company. Keep them off me!']],
  inPort: [['We made it. The first round is on me, {ship}.'], ['Clamps on. I will tell everyone who brought us in.']],
  beacon: [['...anyone... this is the crew of {other}... air for a few hours... please hurry...']],
  aboard: [['We had given up. All of us. Thank you, {ship}.']],
  // --- Work
  // The first line takes the job on or closes it, the second says what it is worth.
  jobFreight: [
    ['Mission accepted, {ship}. Your freight is on board, and it goes to {to}.', 'You have {time}. {pay} credits when it arrives in one piece. Do not drop it.'],
    ['That is a yes? Good. Mission accepted. Everything is strapped down and bound for {to}.', '{pay} credits on delivery, within {time}. Safe flying, {ship}.'],
    ['Mission accepted. {to} has been asking for this all week, {ship}.', 'Be there within {time} and {pay} credits are yours.'],
  ],
  jobUrgent: [
    ['Mission accepted, and thank you. They need this at {to} right now, {ship}.', 'You have {time}, no more. {pay} credits if you make it. Go!'],
    ['Mission accepted. This is an emergency, {ship}. People at {to} are counting on you.', '{time} on the clock, {pay} credits at the end of it. Fly fast.'],
  ],
  jobGoods: [
    ['Mission accepted. We need {tonnes} tonnes of {good}. Where you get it is your business.', 'Bring it here within {time} and we pay {pay} credits. No questions.'],
    ['You will do it? Mission accepted, then. {tonnes} tonnes of {good}, delivered to our door.', '{pay} credits, if it is here within {time}.'],
  ],
  jobPeople: [
    ['Mission accepted? Wonderful. So this is the ship. Cosy. To {to}, please, and gently.', 'I have to be there within {time}. {pay} credits when I step off.'],
    ['We are strapped in, {ship}. Is it always this loud? To {to}, please.', 'Mission accepted, as you pilots say. {pay} credits, if we arrive within {time}.'],
  ],
  jobSurvey: [
    ['Mission accepted, {ship}. We need good readings of {to}. Get close and hold her steady.', '{pay} credits for a clean set, within {time}. Our people cannot wait to see it.'],
    ['Good, mission accepted. Nobody has looked at {to} properly in years, {ship}.', 'Scan it within {time} and {pay} credits are yours.'],
  ],
  jobRace: [
    ['Think you are fast, {ship}? Mission accepted, then! First stop {to}. The clock is running.', '{pay} credits if you finish within {time}. I say you will not.'],
  ],
  jobBounty: [
    ['Mission accepted. The {quarry} has hurt a lot of people. It was last seen at {to}.', 'You have {time}, and {pay} credits wait for you. Be careful, {ship}. It will fight.'],
    ['Mission accepted, {ship}. Find the {quarry}, near {to}, and put an end to this.', '{pay} credits. The trail goes cold in {time}. Good hunting.'],
  ],
  jobEscort: [
    ['Mission accepted. The {quarry} is coming in to {to} with raiders behind it, {ship}.', 'Bring it home within {time}. {pay} credits, and a crew that gets to see their families.'],
  ],
  jobRescue: [
    ['Mission accepted, {ship}. We have a beacon from the {quarry}, near {to}. Find them.', 'Their air lasts {time}. It pays {pay} credits, but I think you would go anyway.'],
  ],
  jobDone: [
    ['Mission complete, {ship}! It is all here, and not a scratch on it.', 'You have been credited {pay} credits. Come and see us when you want more work.'],
    ['That is the last of it. Mission complete, and on time. I could get used to that.', '{pay} credits have been credited to you. Good work, {ship}.'],
    ['We have signed for everything, {ship}. Mission complete.', 'You have been credited {pay} credits. Spend them on something silly.'],
  ],
  jobDonePeople: [
    ['Here at last! That was a smooth trip. Mostly. Mission complete, pilot.', 'You have been credited {pay} credits. Thank you for the ride, {ship}.'],
    ['Solid floor! I had nearly forgotten. Mission complete, {ship}.', '{pay} credits have been credited to you. I will tell my friends.'],
  ],
  jobDoneRace: [['Mission complete... I do not believe it. You must have bent something, {ship}.', 'Fine. You have been credited {pay} credits. I want a rematch.']],
  jobDoneSurvey: [
    ['The readings are in, and they are beautiful. Mission complete, {ship}.', 'You have been credited {pay} credits, and worth every one of them.'],
  ],
  jobDoneHard: [
    ['It is done, then. Mission complete, {ship}. People will sleep better tonight.', 'You have been credited {pay} credits. We will remember this.'],
    ['Mission complete. That was well flown, {ship}. I was not sure anyone could do it.', '{pay} credits have been credited to you, with our thanks.'],
  ],
  jobLate: [
    ['{ship}, the mission is off. We had an agreement. I will have to find someone else.'],
    ['Mission failed, {ship}. No pay for this one. I expected better.'],
  ],
  // --- Other stars
  arrived: [['Welcome to {star}, {ship}. This is {power} space. The main port is {place}.'], ['{ship}, {star} traffic. We saw you come out. {place} will be glad of the company.']],
  misjump: [['{ship}? You are not where anyone expected you. Check your hull, then call {place}.']],
  tanker: [['One tank, long way out, {ship}. Next time, look at the gauge before you jump.']],
  // --- The first minutes
  welcome: [['Good morning, {ship}. The licence is yours, and so is the ship. Try not to bend either.', 'Press Tab, pick a world, and let the autopilot take you. Trade when you get there.', 'If you see a ship you like, point at it, press T, then 0 to talk. Good luck out there.']],
} as const satisfies Record<string, readonly (readonly string[])[]>;
export type Topic = keyof typeof LINES;
