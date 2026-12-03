// THE HILL — story, cast, dialogue and mission scripts.
// All characters, families and criminal businesses are fictional. Streets, parks and landmarks are real.
import { G, rand, pick, dist } from './util.js';
import { M, at, road, nearestNode, raceLoop } from './map.js';
import { aiFlee, aiChase, aiGoto, aiStop } from './cars.js';

// voice: [speaker id in the libritts_r model, speed (higher = slower), pitch factor]
export const CAST = {
  vin: { name: 'Vinnie', short: 'Vinnie', model: 'Male_Adult_07', color: '#f2c94c', letter: 'V', voice: [43, 1.04, 0.97] },
  sal: { name: 'Uncle Sal', short: 'Uncle Sal', model: 'Male_Adult_13', color: '#e8a05a', letter: 'S', voice: [137, 1.14, 0.95], talk: 'talk', look: { hat: 'cap', hatColor: 0x5a5448 } },
  don: { name: 'Don Moretti', short: 'Don Moretti', model: 'Male_Adult_03', color: '#d9d9d9', letter: 'D', voice: [499, 1.26, 0.92], talk: 'talkCool', look: { hat: 'fedora', hatColor: 0x3a3632, bandColor: 0x141210 } },
  frank: { name: 'Frankie Lombardo', short: 'Frankie', model: 'Business_Male_04', color: '#e5484d', letter: 'F', voice: [339, 1.08, 0.94], talk: 'talkAngry', look: { glasses: true } },
  nicky: { name: 'Nicky Nose', short: 'Nicky', model: 'Business_Male_01', color: '#5fb3ff', letter: 'N', voice: [523, 0.93, 1.03], talk: 'talkExcited', look: { hat: 'fedora', hatColor: 0x4a3a2c, bandColor: 0x1a1410 } },
  tony: { name: 'Tony Two-Tone', short: 'Tony', model: 'Male_Adult_20', color: '#9ad36a', letter: 'T', voice: [641, 1.0, 1.0] },
  rosa: { name: 'Rosa', short: 'Rosa', model: 'Female_Adult_04', color: '#ff8fb1', letter: 'R', voice: [266, 1.02, 0.96] },
  declan: { name: "Declan O'Malley", short: "O'Malley", model: 'Business_Male_03', color: '#4fbf6b', letter: 'O', voice: [797, 1.05, 0.96], talk: 'talkAngry', look: { hat: 'cap', hatColor: 0x3a4438 } },
  bell: { name: 'Victor Bellanca', short: 'Bellanca', model: 'Business_Male_02', color: '#b58cff', letter: 'B', voice: [182, 1.12, 0.94], talk: 'talkCool', look: { hat: 'fedora', hatColor: 0x16161a, bandColor: 0x5a1a1a } },
  brooks: { name: 'Det. Brooks', short: 'Brooks', model: 'Police_Male_07', color: '#7aa2c8', letter: 'P', voice: [132, 1.03, 0.98] },
  paulie: { name: 'Paulie Gallo', short: 'Paulie', model: 'Business_Male_07', color: '#c9a55a', letter: 'G', voice: [36, 0.98, 1.02], talk: 'talkExcited' },
  irish: { name: 'Dogtown Thug', short: 'Thug', model: 'Male_Adult_12', color: '#4fbf6b', letter: 'I', voice: [380, 0.98, 1.0], look: { hat: 'cap', hatColor: 0x4a4a40 } },
  kc: { name: 'Kansas City Man', short: 'KC', model: 'Business_Male_05', color: '#b58cff', letter: 'K', voice: [564, 1.04, 0.97], look: { hat: 'fedora', hatColor: 0x26262a, glasses: true } },
  shop: { name: 'Shopkeeper', short: 'Shopkeeper', model: 'Male_Adult_08', color: '#cccccc', letter: 'M', voice: [841, 1.0, 1.0] },
  gino: { name: 'Gino', short: 'Gino', model: 'Male_Adult_13', color: '#cccccc', letter: 'G', voice: [533, 1.06, 1.0], look: { glasses: false } },
  bomber: { name: 'Bomber', short: 'Bomber', model: 'Male_Adult_04', color: '#4fbf6b', letter: 'X', voice: [806, 1.0, 1.0] },
};
export const lineId = (cs, i) => `${cs}_${i}`;
const IR = ['Male_Adult_12', 'Male_Adult_20', 'Male_Adult_04'], KC = ['Business_Male_02', 'Business_Male_05', 'Business_Male_03'], TR = ['Business_Male_01', 'Business_Male_05', 'Business_Male_02'], MO = ['Business_Male_03', 'Business_Male_01'];
const ring = (p, n, r, r2 = r) => Array.from({ length: n }, (_, i) => ({ x: p.x + Math.sin(i / n * 6.283 + 0.4) * (i % 2 ? r : r2), z: p.z + Math.cos(i / n * 6.283 + 0.4) * (i % 2 ? r : r2), h: i / n * 6.283 + 0.4 + Math.PI }));
const P = () => G.player;
const far = (a, b) => dist(a.x, a.z, b.x, b.z);
// spawn a hostile car out of sight that drives in after the player
function ambushCar(m, type, models, faction, o = {}) {
  const pl = P(), a = Math.random() * 6.283, n = nearestNode(pl.x + Math.sin(a) * (o.d || 130), pl.z + Math.cos(a) * (o.d || 130), q => q.nb.some(l => l.e.cls !== 6));
  return m.hitCar(type, { x: n.x, z: n.z, h: Math.atan2(pl.x - n.x, pl.z - n.z) }, models, faction, o);
}
async function waves(m, list, text) { // list of arrays of crew cars / ped arrays; next wave when the current one is dead
  for (const make of list) { const things = make(); if (text) m.obj(text); await m.until(() => things.every(t => Array.isArray(t) ? t.every(q => q.dead) : t.crew ? m.crewDead(t) : t.dead)); await m.wait(1.5); }
}

export const MISSIONS = [
  // ============================== ACT I — ASSOCIATE ==============================
  {
    id: 'm01', title: 'Welcome Home', giver: 'sal', start: 'depot', reward: 200,
    cs: {
      intro: { at: 'depot', time: 18.4, cast: 'vin sal', title: ['THE HILL', 'St. Louis, Missouri, 1983'], lines: [
        'sal: Vincenzo! Five years, and they send you home on a bus. Madonn\'.',
        'vin: Uncle Sal. You got old.',
        'sal: And you got ugly. Come here.',
        'sal: You kept your mouth shut in there. The whole Hill knows it. The Don knows it.',
        'vin: I did what I was supposed to do.',
        'sal: That\'s why you still got a family to come home to. Now drive. My eyes ain\'t what they was.'] },
      outro: { at: 'bakery', cast: 'vin sal rosa', lines: [
        'rosa: Look what the state of Missouri dragged in.',
        'vin: Rosa. You run the place now?',
        'rosa: Somebody\'s got to. Pop gives the cannoli away for free.',
        'sal: Tomorrow you start earning. Tonight, you eat.'] },
    },
    lines: {
      a: ['sal', 'Take Kingshighway south. The Hill ain\'t changed. Same bricks, same saints, same sins.'],
      b: ['sal', 'The Irish from Dogtown been sniffing around our trucks. And Kansas City sends flowers to funerals they ain\'t invited to.'],
      c: ['vin', 'And the Don?'],
      d: ['sal', 'Carmine\'s tired. Frankie Lombardo runs the day to day now. Watch that one. He smiles like a butcher counts ribs.'],
      e: ['sal', 'There she is. Caruso\'s Bakery. Forty years on Marconi Avenue. Park out front.'],
    },
    async run(m) {
      await m.cs('intro');
      const car = m.car('sentinel', road('depot', 6), { color: 0xcfc4ae, invuln: false });
      m.failIf(() => car.dead, 'Sal\'s car was destroyed.');
      m.help(`Walk with the left stick or WASD. Press <b>${G.input.usingPad ? 'Y' : 'F'}</b> next to a car to get in.`);
      await m.enter(car, 'Get in <b>Uncle Sal\'s car</b>.');
      m.help('Accelerate with <b>RT</b> or <b>W</b>, brake with <b>LT</b> or <b>S</b>. Follow the yellow line on the map.');
      const go = m.goto(road('bakery'), { r: 5, car, stop: true, text: 'Drive Sal home to <b>Caruso\'s Bakery</b> on the Hill.' });
      (async () => { await m.wait(4); await m.talk('a'); await m.wait(9); await m.talk('b', 'c', 'd'); await m.until(() => far(P(), M.LOC.bakery) < 150); await m.say('e'); })().catch(() => {});
      await go;
      await m.cs('outro');
    },
    unlock() { G.unlock('safehouse'); },
  },
  {
    id: 'm02', title: 'Collection Day', giver: 'sal', start: 'bakery', reward: 600,
    cs: {
      intro: { at: 'bakery', time: 10, cast: 'vin sal', lines: [
        'sal: Three shops are light this week. Vitale\'s deli, Gino the barber, and the laundromat on Macklind.',
        'sal: You ask nice. You\'re a Caruso. If nice don\'t work... you\'re still a Caruso.',
        'vin: How much?',
        'sal: Two hundred a piece. And Vinnie, nobody gets hurt who don\'t need it.'] },
      outro: { at: 'bakery', cast: 'vin sal', lines: [
        'sal: Dogtown. On Macklind. In daylight.',
        'sal: That\'s O\'Malley getting brave. I gotta tell Frankie.',
        'vin: Tell him I\'m available.'] },
    },
    lines: {
      deli: ['shop', 'Tell Sal I\'m good for it. Here. And take a sandwich, you look like prison.'],
      gino: ['gino', 'Take it. And tell your uncle the Irish were in here asking who collects on Marconi.'],
      ir1: ['irish', 'This block pays Dogtown now, guinea. Walk away.'],
      vin1: ['vin', 'Wrong neighborhood, fellas.'],
      owner: ['shop', 'God bless you, Vinnie. They wanted five hundred a week! Here, here, take it.'],
    },
    async run(m) {
      await m.cs('intro');
      m.help('A blue car blip marks a ride. Any parked car will do, too.');
      const shopA = m.ped('shop', at('deli', 1.2, 1), { anim: 'idle' });
      await m.goto(at('deli', 2.4, 1), { r: 2.2, onFoot: true, text: 'Collect from <b>Vitale Bros. Salumeria</b>.' });
      await m.talk('deli'); P().money += 200; G.audio.cash();
      const g = m.ped('gino', at('barber', 1.2, 1), { anim: 'idle' });
      await m.goto(at('barber', 2.4, 1), { r: 2.2, onFoot: true, text: 'Collect from <b>Gino\'s Barber Shop</b>.' });
      await m.talk('gino'); P().money += 200; G.audio.cash();
      const owner = m.ped('Male_Adult_13', at('laundry', 1, -3), { anim: 'nervous' });
      const thugs = m.squad(IR, 'irish', [at('laundry', 2.5, 0), at('laundry', 3, 1.5)], { weapon: 'fist', hp: 55 });
      await m.goto(at('laundry', 7, 0), { r: 6, text: 'Collect from the <b>Macklind Laundromat</b>.' });
      m.bind('irish', thugs[0]); await m.talk('ir1', 'vin1');
      m.help(`Punch with <b>${G.input.usingPad ? 'RT or B' : 'Left Mouse'}</b>. Knock them both down.`);
      for (const t of thugs) { t.ai.alert = true; t.ai.mode = 'combat'; t.ai.target = P(); }
      await m.kill(thugs, 'Teach the <b>Dogtown thugs</b> some manners.');
      m.bind('shop', owner); await m.talk('owner'); P().money += 200; G.audio.cash();
      await m.goto(at('bakery', 2.5, 0), { r: 2.5, onFoot: true, text: 'Go back to <b>Uncle Sal</b>.' });
      await m.cs('outro');
    },
  },
  {
    id: 'm03', title: 'Hot Wheels', giver: 'tony', start: 'chop', reward: 1500,
    cs: { intro: { at: 'chop', time: 21.5, cast: 'vin tony', lines: [
      'tony: You\'re Sal\'s nephew. I\'m Tony. They call me Two-Tone, \'cause every car leaves here a different color.',
      'tony: A dentist in Clifton Heights just bought a Bavaro 325. Midnight blue. He don\'t deserve it.',
      'vin: And you do?',
      'tony: A guy in Chicago does. Bring it here without a scratch and I\'ll cut you in.'] } },
    lines: {
      alarm: ['tony', 'The alarm! Lose the cops before you bring it here. I got enough heat with the ovens next door.'],
      clean: ['tony', 'Nobody on your tail? Beautiful. Bring her home, easy on the paint.'],
      done: ['tony', 'Not a scratch. Okay, a few scratches. You got a future, kid. I always need cars: check the list on my door.'],
    },
    async run(m) {
      await m.cs('intro');
      const car = m.car('bavaro', road('mansion', 30), { color: 0x1a2a5a });
      m.failIf(() => car.dead, 'The Bavaro was destroyed.');
      await m.enter(car, 'Steal the <b>Bavaro 325</b> in Clifton Heights.');
      m.wanted(2); m.say('alarm').catch(() => {});
      await m.wait(1);
      await m.loseCops('Lose the cops. Get out of sight and stay there.');
      m.say('clean').catch(() => {});
      m.meter('Condition', () => car.hp / car.def.hp);
      m.failIf(() => car.hp < car.def.hp * 0.3, 'The Bavaro is a wreck. Tony can\'t sell that.');
      await m.goto(road('chop'), { r: 5, car, stop: true, text: 'Deliver the car to <b>Two-Tone Auto Body</b>.' });
      m.meter(null); await m.say('done');
      const pl = P(); if (pl.car === car) { const { exitCar } = await import('./player.js'); exitCar(); } car.locked = true;
    },
    unlock() { G.unlock('chop'); G.unlock('respray'); },
  },
  {
    id: 'm04', title: 'Special Delivery', giver: 'rosa', start: 'bakery', reward: 800,
    cs: {
      intro: { at: 'bakery', time: 8, cast: 'vin rosa', lines: [
        'rosa: The van\'s loaded. Four orders, and the last one is a wedding cake for Don Moretti\'s granddaughter.',
        'vin: I just got made a collector and you want me driving cannoli?',
        'rosa: I want you meeting the Don with a cake in your hands instead of a gun. Trust me, it\'s the better first impression.',
        'rosa: Drive it like there\'s a baby in the back. Every dent comes out of your end.'] },
      outro: { at: 'mansion', cast: 'vin don', lines: [
        'don: So. Salvatore\'s nephew. You carried five years for this family and now you carry my granddaughter\'s cake.',
        'vin: Whatever needs carrying, Don Carmine.',
        'don: Good answer. A family is not the men with the guns, Vincent. It is the bread, the weddings, the funerals.',
        'don: Remember that when Frankie starts giving you orders.'] },
    },
    lines: { a: ['vin', 'Bread run. Five years inside and I\'m a bread man.'], b: ['rosa', 'Vinnie, I can hear that engine from here. Slow. Down.'] },
    async run(m) {
      await m.cs('intro');
      const van = m.car('cargo', road('bakery', 7));
      m.failIf(() => van.dead, 'The bakery van was destroyed.');
      await m.enter(van, 'Get in the <b>bakery van</b>.');
      m.meter('The cake', () => van.hp / van.def.hp);
      m.failIf(() => van.hp < van.def.hp * 0.45, 'The cake is ruined.');
      const t = m.timer(330, 'Deliveries');
      m.say('a').catch(() => {});
      const stops = [['grotto', 'Ristorante La Grotta'], ['bocce', 'the Italia-America Bocce Club'], ['church', 'St. Ambrose']];
      for (const [k, name] of stops) { await m.goto(road(k), { r: 5, car: van, stop: true, text: `Deliver to <b>${name}</b>.` }); G.audio.cash(); P().money += 60; t.add(25); G.ui.toast('Delivered. +$60', 'cash'); }
      m.say('b').catch(() => {});
      await m.goto(road('mansion'), { r: 5, car: van, stop: true, text: 'Take the wedding cake to <b>Don Moretti\'s house</b> in Clifton Heights.' });
      t.stop(); m.meter(null);
      await m.cs('outro');
    },
  },
  {
    id: 'm05', title: 'Dogtown Manners', giver: 'nicky', start: 'club', reward: 1000,
    cs: { intro: { at: 'club', time: 20.5, cast: 'vin nicky frank', lines: [
      'nicky: Vinnie Caruso! They let you out, or you dig a tunnel?',
      'vin: Nicky Nose. Still talking.',
      'nicky: Frankie wants a message sent to the Clover Leaf, up on Tamm. That\'s O\'Malley\'s bar.',
      'nicky: No guns. Bats. We break the place, we break a few heads, we leave.',
      'frank: And Caruso. Leave the bartender\'s hands alone. He needs \'em to write O\'Malley a letter.'] } },
    lines: {
      a: ['nicky', 'You drive, I\'ll navigate. Dogtown\'s north, past the highway. Follow the smell of boiled cabbage.'],
      b: ['nicky', 'Batter up!'],
      c: ['irish', 'Yer dead, the lot of ye!'],
      d: ['nicky', 'That green Monarch is O\'Malley\'s pride and joy. Give it a tune-up.'],
      e: ['nicky', 'Sirens! That\'s the party over. Drive!'],
      f: ['nicky', 'Ha! Did you see his face? Frankie\'s gonna love this. Drinks are on me, which never happens.'],
    },
    async run(m) {
      await m.cs('intro');
      m.give('bat');
      const nicky = m.ped('nicky', at('club', 3, 2), { faction: 'moretti', weapon: 'bat', hp: 400 }); m.follow(nicky);
      m.failIf(() => nicky.dead, 'Nicky was killed.');
      const car = m.car('aria', road('club', 8), { color: 0x1c1c1e });
      await m.enter(car, 'Get in the car with <b>Nicky</b>.');
      m.say('a').catch(() => {});
      const thugs = m.squad(IR, 'irish', ring(at('pub', 5, 0), 5, 3.5, 5), { weapon: ['bat', 'fist', 'fist'], hp: 70 });
      const suv = m.car('monarch', road('pub', -9)); suv.locked = true;
      await m.goto(road('pub', 14), { r: 9, text: 'Drive to <b>The Clover Leaf</b> in Dogtown.' });
      m.heatMul = 0.2;
      m.say('b').catch(() => {}); for (const t of thugs) { t.ai.alert = true; t.ai.mode = 'combat'; t.ai.target = P(); }
      m.bind('irish', thugs[0]); setTimeout(() => m.say('c').catch(() => {}), 2500);
      await m.kill(thugs, 'Beat down <b>O\'Malley\'s crew</b>.');
      m.say('d').catch(() => {});
      const b = m.blip(suv, { color: '#e5484d' }); m.obj('Wreck <b>O\'Malley\'s Monarch</b>. Hit it with the bat or ram it.');
      await m.until(() => suv.hp < suv.def.hp * 0.5 || suv.dead); m.unblip(b);
      m.heatMul = 1; m.wanted(2); m.say('e').catch(() => {});
      await m.wait(1); await m.loseCops('Lose the cops.');
      await m.goto(road('club'), { r: 6, text: 'Get back to the <b>Moretti Social Club</b>.' });
      await m.say('f');
    },
  },
  {
    id: 'm06', title: 'The Truck', giver: 'frank', start: 'club', reward: 2500, rank: 'Soldier',
    cs: {
      intro: { at: 'club', time: 11.5, cast: 'vin frank', lines: [
        'frank: Caruso. Sal says you can drive. I say prove it.',
        'frank: A Mule box truck full of cigarettes, no tax stamps, leaves the rail yards off Manchester at noon. It belongs to O\'Malley.',
        'frank: I want it to belong to me. Bring it to our warehouse on Knox.',
        'vin: And the driver?',
        'frank: Is not my problem.'] },
      made: { at: 'club', time: 23, cast: 'vin don frank sal', lines: [
        'don: Vincent Caruso. Your father knelt in this room. Your uncle knelt in this room.',
        'don: You come in alive, and you go out dead. This family comes before your mother, your wife, your God. Do you understand?',
        'vin: I understand.',
        'don: Then you are with us. A friend of ours.',
        'sal: Your father is watching, Vincenzo. I know it.',
        'frank: Congratulations, soldier. Now you really can\'t quit.'] },
    },
    lines: {
      a: ['frank', 'There\'s a pistol under the seat of the car out front. Call it a signing bonus.'],
      b: ['irish', 'It\'s the Italians! Run him off the road!'],
      c: ['vin', 'Truck\'s mine. Now to keep it in one piece.'],
      d: ['frank', 'It\'s here? In one piece? Huh. Maybe Sal ain\'t a liar after all.'],
    },
    async run(m) {
      await m.cs('intro');
      m.give('pistol', 60); m.say('a').catch(() => {});
      m.help(`Hold <b>${G.input.usingPad ? 'LT' : 'Right Mouse'}</b> to aim, <b>${G.input.usingPad ? 'RT' : 'Left Mouse'}</b> to fire. In a car, fire with <b>${G.input.usingPad ? 'B' : 'Left Mouse'}</b>.`);
      const ride = m.car('ingol', road('club', 8));
      const start = road('railyard');
      const truck = m.car('mule', start, { hp: 300 }); truck.driverModel = IR[0];
      m.failIf(() => truck.dead, 'The truck was destroyed.');
      const esc = m.hitCar('aria', { x: start.x - Math.sin(start.h) * 12, z: start.z - Math.cos(start.h) * 12, h: start.h }, IR.slice(0, 2), 'irish', { color: 0x2f6a3a }); aiStop(esc);
      aiStop(truck); truck.driver = 'ai';
      await m.goto(start, { r: 70, text: 'Find O\'Malley\'s <b>cigarette truck</b> at the rail yards on Manchester.' });
      aiFlee(truck, { speed: 0.85 }); aiChase(esc, P());
      truck.onJacked = () => { const d = m.ped(IR[0], { x: truck.x + 3, z: truck.z }, { faction: 'irish', weapon: 'pistol', mode: 'combat', hp: 60 }); d.ai.target = P(); };
      m.bind('irish', null); m.say('b').catch(() => {});
      const b = m.blip(truck, { color: '#5fb3ff' }); m.obj('Stop the <b>truck</b> and take it. Shoot the tyres out from under it or ram it, then pull the driver out.');
      m.failIf(() => P().car !== truck && far(P(), truck) > 380, 'The truck got away.');
      await m.until(() => P().car === truck); m.unblip(b);
      m.say('c').catch(() => {});
      ambushCar(m, 'aria', IR.slice(0, 2), 'irish', { color: 0x2f6a3a }); setTimeout(() => { if (!m.done) ambushCar(m, 'pico', IR.slice(1, 3), 'irish', { color: 0x2f6a3a }); }, 25000);
      await m.goto(road('imports'), { r: 7, car: truck, stop: true, text: 'Drive the truck to <b>Moretti Imports</b> on Knox.' });
      m.fails.length = 0; await m.say('d');
      await m.cs('made');
    },
    unlock() { G.unlock('guns'); },
  },
  // ============================== ACT II — SOLDIER ==============================
  {
    id: 'm07', title: 'Night Shift', giver: 'rosa', start: 'bakery', reward: 2000,
    cs: {
      intro: { at: 'bakery', time: 22.5, cast: 'vin rosa', lines: [
        'rosa: Vinnie, there\'s a car been circling the block since ten. Green sedan. Dogtown, I\'d bet the register on it.',
        'vin: Where\'s Sal?',
        'rosa: In the back with the books. He says it\'s nothing. He always says it\'s nothing.',
        'vin: Lock the door. Stay away from the glass.'] },
      outro: { at: 'bakery', cast: 'vin sal rosa', lines: [
        'sal: They shot at my daughter.',
        'rosa: Pop, I\'m fine. The window isn\'t.',
        'sal: Forty years I baked bread on this street. This ain\'t business no more.',
        'vin: Then we stop treating it like business.'] },
    },
    lines: { a: ['irish', 'Light it up, boys! Compliments of Mister O\'Malley!'], b: ['vin', 'Here they come again!'], c: ['rosa', 'Vinnie! More of them, from Shaw!'] },
    async run(m) {
      await m.cs('intro'); m.music('tense'); m.heatMul = 0.15;
      if (!P().owned.pistol) m.give('pistol', 48); else m.give('pistol', 36);
      const rosa = m.ped('rosa', at('bakery', 0.2, 0), { faction: 'civ', hp: 260 }); rosa.stance = 'crouch';
      m.failIf(() => rosa.dead, 'Rosa was killed.'); m.meter('Rosa', () => rosa.hp / 260);
      const hostile = q => { q.ai.target = Math.random() < 0.35 ? rosa : P(); };
      const wave = (n, type) => () => { const cars = []; for (let i = 0; i < n; i++) { const c = ambushCar(m, type, IR.slice(0, 2 + (i % 2)), 'irish', { color: 0x2f6a3a, d: 110, weapon: ['pistol', 'pistol', 'smg'] }); cars.push(c); } return cars; };
      m.say('a').catch(() => {});
      await waves(m, [wave(1, 'aria')], 'Defend <b>Caruso\'s Bakery</b>.');
      m.say('b').catch(() => {}); await waves(m, [wave(2, 'pico')], 'Defend <b>Caruso\'s Bakery</b>.');
      m.say('c').catch(() => {}); await waves(m, [wave(2, 'aria')], 'Hold them off. Last wave.');
      m.meter(null);
      await m.cs('outro');
    },
  },
  {
    id: 'm08', title: 'The Bookie', giver: 'frank', start: 'club', reward: 2500,
    cs: {
      intro: { at: 'club', time: 15, cast: 'vin frank', lines: [
        'frank: Paulie Gallo. Runs book out of a cigar shop on Hampton. He\'s been shaving my end for a year.',
        'frank: He thinks \'cause he\'s fat and funny I can\'t count.',
        'vin: You want him dead?',
        'frank: I want him scared. And I want the ledger. A dead man don\'t pay what he owes.'] },
      caught: { at: null, cast: 'vin paulie', lines: [
        'paulie: Okay, okay! Not the face! The ledger\'s in the glove box!',
        'vin: Frankie says hello, Paulie.',
        'paulie: It ain\'t Frankie\'s money I been skimming, kid. Open the book. Ask yourself who he\'s been paying in Kansas City.',
        'vin: ...What?',
        'paulie: I didn\'t say nothing. I\'m a fat, funny man.'] },
    },
    lines: { a: ['paulie', 'Oh no. No no no. Tell Frankie I moved to Florida!'], b: ['vin', 'Pull over, Paulie! Don\'t make me dent it!'], c: ['frank', 'The ledger. Good. Nobody opened it, right? ...Right. Go buy yourself something.'] },
    async run(m) {
      await m.cs('intro');
      const paulie = m.ped('paulie', at('cigars', 1.5, 0), { hp: 200 });
      const car = m.car('regale', road('cigars', 6), { hp: 400 }); car.floorHp = 60;
      await m.goto(at('cigars', 12, 0), { r: 14, text: 'Find <b>Paulie Gallo</b> at his cigar shop on Hampton.' });
      await m.say('a');
      paulie.enterCar(car); car.driver = 'ai'; aiFlee(car, { speed: 0.95 }); car.onJacked = () => { car.hp = 60; };
      m.failIf(() => paulie.dead, 'Paulie is dead. Frankie wanted him breathing.');
      m.failIf(() => far(P(), car) > 360, 'Paulie got away.');
      const b = m.blip(car, { color: '#e5484d' }); m.obj('Chase <b>Paulie</b> down. Ram his car until it quits.'); m.meter('Paulie\'s car', () => (car.hp - 60) / 340);
      setTimeout(() => m.say('b').catch(() => {}), 9000);
      await m.until(() => car.hp <= 130 || car.driver !== 'ai');
      m.unblip(b); m.meter(null); aiStop(car); await m.until(() => car.speed < 2); m.fails.length = 0;
      paulie.leaveCar(); paulie.stance = 'crouch'; paulie.invuln = true;
      await m.goto({ x: paulie.x, z: paulie.z }, { r: 3.5, onFoot: true, text: 'Walk up to <b>Paulie</b>.' });
      m.def.cs.caught.at = { x: paulie.x, z: paulie.z, h: P().h + Math.PI }; paulie.remove();
      await m.cs('caught');
      G.ui.toast('You took the ledger.', 'info');
      await m.goto(at('club', 2.5, 0), { r: 2.5, onFoot: true, text: 'Take the ledger to <b>Frankie</b> at the Social Club.' });
      await m.say('c');
    },
  },
  {
    id: 'm09', title: 'Cops and Cannoli', giver: 'nicky', start: 'bocce', reward: 2000,
    cs: {
      intro: { at: 'bocce', time: 13, cast: 'vin nicky', lines: [
        'nicky: Envelope day. Detective Ray Brooks, Second District. He\'s on the pad since before you went away.',
        'vin: A cop.',
        'nicky: Our cop. He loses paperwork, we lose less sleep. He walks his dog in Tower Grove Park at two.',
        'nicky: Hand him the envelope, say something nice about the dog, come home.'] },
      meet: { at: 'towergrove', cast: 'vin brooks', lines: [
        'brooks: You\'re the Caruso kid. You look like your mugshot.',
        'vin: Detective. Nicky sends his love.',
        'brooks: Nicky sends twelve hundred dollars. A word of advice, free: the Irish know your face now.',
        'brooks: And kid? When this town changes hands, be standing next to the right people.',
        'vin: What\'s that supposed to mean?',
        'brooks: It means have a nice day.'] },
    },
    lines: { a: ['irish', 'There he is! That\'s the one from the Clover Leaf!'], b: ['vin', 'So much for a walk in the park.'], c: ['nicky', 'He said WHAT about changing hands? ...Cops. They talk like fortune cookies.'] },
    async run(m) {
      await m.cs('intro');
      await m.goto(at('towergrove', 4, 0), { r: 4, onFoot: true, text: 'Meet <b>Detective Brooks</b> in Tower Grove Park.' });
      await m.cs('meet'); m.heatMul = 0.2; m.music('tense');
      const c = M.LOC.towergrove;
      const sq = m.squad(IR, 'irish', ring(c, 5, 28, 34), { weapon: ['pistol', 'pistol', 'bat'], hp: 75, passive: false });
      for (const q of sq) { q.ai.mode = 'combat'; q.ai.target = P(); }
      m.bind('irish', sq[0]); m.say('a').catch(() => {}); setTimeout(() => m.say('b').catch(() => {}), 3500);
      await m.kill(sq, 'An ambush. Take out the <b>Dogtown crew</b>.');
      const car2 = ambushCar(m, 'aria', IR.slice(0, 3), 'irish', { color: 0x2f6a3a, weapon: ['pistol', 'smg', 'pistol'] });
      await waves(m, [() => [car2]], 'More of them. Finish it.');
      m.heatMul = 1; await m.loseCops();
      await m.goto(at('bocce', 2.5, 0), { r: 2.5, onFoot: true, text: 'Go back to <b>Nicky</b> at the Bocce Club.' });
      await m.say('c');
    },
  },
  {
    id: 'm10', title: 'Wheelman', giver: 'nicky', start: 'bocce', reward: 5000,
    cs: { intro: { at: 'bocce', time: 14, cast: 'vin nicky', lines: [
      'nicky: Jewelry exchange in the Grove. Me and two guys go in, you keep the motor warm.',
      'nicky: Tony gave us an Ingol Quattra. All wheel drive, two hundred horses. Try not to hit a church.',
      'vin: How long inside?',
      'nicky: Ninety seconds. If it\'s longer, start praying. If it\'s shorter, start driving.'] } },
    lines: {
      a: ['nicky', 'Park right out front. Keep it running. Do not, I repeat, do not get a ticket.'],
      b: ['nicky', 'Go go go go go!'],
      c: ['nicky', 'Left! No, your other left!'],
      d: ['nicky', 'We lose them, we\'re rich. We don\'t, we\'re roommates.'],
      e: ['tony', 'Get it inside, quick! ...Is that a bullet hole? That\'s coming out of Nicky\'s share.'],
    },
    async run(m) {
      await m.cs('intro');
      const car = m.car('ingol', road('bocce', 8), { color: 0x15161a, hp: 220 });
      m.failIf(() => car.dead, 'The getaway car was destroyed.');
      const nicky = m.ped('nicky', at('bocce', 3, 2), { faction: 'moretti', weapon: 'pistol', hp: 500 }); m.follow(nicky); nicky.ai.passive = true;
      m.failIf(() => nicky.dead, 'Nicky was killed.');
      await m.enter(car, 'Get in the <b>Ingol Quattra</b>.');
      m.say('a').catch(() => {});
      await m.goto(road('jewelry'), { r: 5, car, stop: true, text: 'Drive the crew to the <b>Grove Diamond Exchange</b>.' });
      m.unfollow(nicky); nicky.leaveCar(); nicky.ai.mode = 'goto'; Object.assign(nicky.ai, { gx: M.LOC.jewelry.x, gz: M.LOC.jewelry.z, run: true, onArrive: () => { nicky.body.root.visible = false; nicky.invuln = true; } });
      const t = m.timer(45, 'Crew inside', () => {});
      m.obj('Wait for the crew. <b>Stay in the car</b> and keep it out front.');
      m.failIf(() => t.left > 0 && far(P(), M.LOC.jewelry) > 45, 'You left the crew behind.');
      await m.until(() => t.left <= 20); G.audio.bell(); m.wanted(2); m.music('tense');
      await m.until(() => t.left <= 0);
      nicky.body.root.visible = true; nicky.invuln = false; m.follow(nicky); m.say('b').catch(() => {});
      await m.until(() => nicky.inCar === car);
      m.wanted(3); await m.wait(1);
      setTimeout(() => m.say('c').catch(() => {}), 6000); setTimeout(() => m.say('d').catch(() => {}), 20000);
      await m.loseCops('Lose the cops. The whole district is looking for this car.');
      await m.goto(road('chop'), { r: 6, car, stop: true, text: 'Get the car to <b>Two-Tone Auto Body</b>.' });
      await m.say('e');
    },
  },
  {
    id: 'm11', title: 'Funeral for a Friend', giver: 'sal', start: 'bakery', reward: 0,
    cs: {
      intro: { at: 'bakery', time: 9, cast: 'vin sal', lines: [
        'sal: Vinnie. Walk with me to the car. I got a sit-down with the Don.',
        'sal: I been looking at Paulie\'s ledger. Frankie had it one night, and I had a copy made before he did. Numbers don\'t lie. People do.',
        'vin: What did you find?',
        'sal: Something I gotta say to Carmine\'s face before I say it to anyone else. Even you.',
        'sal: Go help Rosa. I\'ll be back for lunch.'], keep: ['sal'] },
      funeral: { at: 'cemetery', time: 16.5, cast: 'vin don frank rosa', lines: [
        'don: Salvatore Caruso was the best of us. He baked bread for this neighborhood for forty years.',
        'frank: We\'ll get the Irish for this, Vincent. Every one. You got my word.',
        'rosa: Your word. He\'s got your word, Frankie.',
        'don: Vincent. Declan O\'Malley. Do it, and nobody on this Hill will ever question you again.'] },
    },
    lines: {
      sal: ['vin', 'SAL!'],
      a: ['vin', 'You. You\'re not walking away from this.'],
      b: ['bomber', 'It was a job! Dogtown paid... O\'Malley paid... but the address... the address came from your side...'],
    },
    async run(m) {
      const kept = await m.cs('intro');
      const sal = kept.sal, car = m.car('sentinel', road('bakery', 7), { color: 0xcfc4ae }); car.locked = true;
      sal.ai.mode = 'goto'; Object.assign(sal.ai, { gx: car.x - Math.cos(car.h) * 1.6, gz: car.z + Math.sin(car.h) * 1.6, run: false });
      m.obj('Watch Sal to his car.'); G.cinematic = true;
      await m.until(() => sal.ai.mode === 'stand' || m.t > 14);
      sal.remove(); await m.wait(1.2);
      car.explode(); m.say('sal').catch(() => {}); m.music('tense');
      await m.wait(2.5); G.cinematic = false;
      const n = nearestNode(car.x + 60, car.z + 40, q => q.nb.some(l => l.e.cls !== 6));
      const bcar = m.car('pico', { x: n.x, z: n.z, h: 0 }, { hp: 260, color: 0x3a3a3a }); bcar.floorHp = 50; bcar.driver = 'ai'; aiFlee(bcar, { speed: 1.0 });
      const ride = m.car('bavaro', road('bakery', -9));
      m.say('a').catch(() => {});
      const b = m.blip(bcar, { color: '#e5484d' }); m.obj('The <b>bomber</b> is getting away. Run him down.'); m.meter('Bomber\'s car', () => (bcar.hp - 50) / 210);
      m.failIf(() => far(P(), bcar) > 400, 'The bomber got away.');
      bcar.onJacked = () => { bcar.hp = 50; };
      await m.until(() => bcar.hp <= 110 || bcar.driver !== 'ai'); m.unblip(b); m.meter(null);
      aiStop(bcar); await m.until(() => bcar.speed < 2); m.fails.length = 0;
      const bomber = m.ped('bomber', { x: bcar.x + 2.5, z: bcar.z + 1 }, { faction: 'irish', weapon: 'pistol', mode: 'combat', hp: 90, passive: false }); bomber.ai.target = P();
      await m.kill([bomber], 'Deal with the <b>bomber</b>.');
      await m.say('b');
      await m.wait(1.5);
      await m.cs('funeral');
    },
  },
  {
    id: 'm12', title: 'Clover Cut', giver: 'nicky', start: 'club', reward: 6000, rank: 'Capo',
    cs: {
      intro: { at: 'club', time: 22, cast: 'vin nicky', lines: [
        'nicky: O\'Malley\'s holed up at the rail yards. He\'s moving everything out tonight. Trucks, guns, cash.',
        'nicky: Frankie gave us four guys. I\'m one of \'em, so really three.',
        'vin: I only need one. Him.',
        'nicky: Then let\'s go to work.'] },
      outro: { at: 'mansion', time: 7, cast: 'vin don frank', lines: [
        'don: It\'s done?',
        'vin: It\'s done.',
        'don: Your uncle had a crew. Marconi to Macklind, Shaw to Southwest. It\'s yours now, capo.',
        'frank: Capo. That\'s fast. Sal waited twenty years.',
        'don: Sal was patient. Vincent is necessary.'] },
    },
    lines: {
      a: ['nicky', 'Take the SMG. Tonight we don\'t send messages, we send flowers.'],
      b: ['declan', 'Caruso! I was paid to light the fuse, boy. Ask who drew the map!'],
      c: ['nicky', 'He\'s running! Blue Bavaro! Don\'t let him reach the highway!'],
      d: ['vin', 'That was for Sal.'],
    },
    async run(m) {
      await m.cs('intro'); m.heatMul = 0.15;
      m.give('smg', 150); m.say('a').catch(() => {});
      const nicky = m.ped('nicky', at('club', 3, 2), { faction: 'moretti', weapon: 'smg', hp: 500 }); m.follow(nicky);
      const boys = [0, 1].map(i => { const q = m.ped(MO[i], at('club', 4, -2 - i), { faction: 'moretti', weapon: 'pistol', hp: 220 }); m.follow(q); return q; });
      m.failIf(() => nicky.dead, 'Nicky was killed.');
      const car = m.car('monarch', road('club', 8));
      const y = M.LOC.railyard; m.music('tense');
      const guards = m.squad(IR, 'irish', ring({ x: y.bx, z: y.bz }, 10, 16, 30), { weapon: ['pistol', 'smg', 'pistol', 'shotgun'], hp: 85, extra: { sight: 38 } });
      const declan = m.ped('declan', { x: y.bx + 4, z: y.bz + 2 }, { faction: 'irish', weapon: 'pistol', mode: 'guard', hp: 200 }); declan.ai.sight = 30;
      const getaway = m.car('bavaro', road('railyard', 10), { color: 0x1a2a5a, hp: 330 }); getaway.locked = true;
      await m.goto(road('railyard', -30), { r: 12, text: 'Drive to the <b>rail yards</b> off Manchester.' });
      await m.kill(guards.slice(0, 7), 'Clear out <b>O\'Malley\'s men</b>.');
      await m.say('b'); m.say('c').catch(() => {});
      declan.invuln = true; declan.enterCar(getaway); getaway.locked = false; getaway.driver = 'ai'; aiFlee(getaway, { speed: 1.0 });
      getaway.onJacked = () => { declan.invuln = false; declan.leaveCar(); declan.ai.mode = 'combat'; declan.ai.target = P(); };
      const b = m.blip(getaway, { color: '#e5484d' }); m.obj('<b>O\'Malley</b> is making a run for it. Destroy his car.'); m.meter('O\'Malley\'s car', () => getaway.hp / 330);
      m.failIf(() => !declan.dead && far(P(), declan) > 420, 'O\'Malley got away.');
      await m.until(() => getaway.dead || declan.dead || !declan.inCar);
      if (declan.inCar && getaway.dead) { declan.invuln = false; declan.die(P()); }
      m.unblip(b); m.meter(null);
      if (!declan.dead) await m.kill([declan], 'Finish <b>O\'Malley</b>.');
      await m.say('d'); await m.wait(1);
      await m.cs('outro');
    },
    unlock() { G.unlock('rackets'); },
  },
  // ============================== ACT III — CAPO ==============================
  {
    id: 'm13', title: 'New Management', giver: 'rosa', start: 'bakery', reward: 3000,
    cs: { intro: { at: 'bakery', time: 12, cast: 'vin rosa', lines: [
      'rosa: So you\'re the boss of the block now. Pop would\'ve hated it. And been proud.',
      'rosa: With the Irish gone, everybody\'s nervous. Three places stopped paying, because nobody knows who to pay.',
      'vin: They pay us. Same as always. And we look after them, same as always.',
      'rosa: Then go tell them. And Vinnie... there\'s men from Kansas City eating at La Grotta every night this week.'] } },
    lines: {
      a: ['kc', 'This deli\'s under new protection. Kansas City protection. Take a walk, paisan.'],
      b: ['vin', 'You\'re a long way from home.'],
      c: ['gino', 'Vinnie! Thank God. Same arrangement as with Sal, yes? Here. And a free haircut, you need it.'],
      d: ['kc', 'Mister Bellanca sends his respects. He says the Hill is a nice little town. Be a shame if it stayed little.'],
      e: ['vin', 'Tell Mister Bellanca the Hill is full. Enjoy the veal. It\'s your last plate.'],
    },
    async run(m) {
      await m.cs('intro'); m.heatMul = 0.3;
      const goons = m.squad(KC, 'kc', [at('deli', 2.5, 0), at('deli', 3, 2), at('deli', 3, -2)], { weapon: ['pistol', 'pistol', 'fist'], hp: 80 });
      await m.goto(at('deli', 9, 0), { r: 7, text: 'Visit <b>Vitale Bros. Salumeria</b>.' });
      m.bind('kc', goons[0]); await m.talk('a', 'b');
      for (const q of goons) { q.ai.alert = true; q.ai.mode = 'combat'; q.ai.target = P(); }
      await m.kill(goons, 'Run the <b>Kansas City men</b> off the block.');
      const g = m.ped('gino', at('barber', 1.2, 1), { anim: 'idle' });
      await m.goto(at('barber', 2.4, 1), { r: 2.2, onFoot: true, text: 'Visit <b>Gino\'s Barber Shop</b>.' });
      await m.say('c'); P().money += 300; G.audio.cash();
      const kc = m.ped('kc', at('grotto', 1.5, 0), { anim: 'arms', invuln: true });
      const kc2 = m.ped(KC[1], at('grotto', 1.5, 1.5), { anim: 'idle', invuln: true });
      await m.goto(at('grotto', 3.2, 0), { r: 2.2, onFoot: true, text: 'Visit <b>Ristorante La Grotta</b>.' });
      await m.talk('d', 'e');
    },
  },
  {
    id: 'm14', title: 'Race Night', giver: 'tony', start: 'chop', reward: 10000,
    cs: { intro: { at: 'chop', time: 22, cast: 'vin tony', lines: [
      'tony: Kansas City sent a guy. Calls himself Speedy. Drives a yellow Toro Furia, runs his mouth at every light on Kingshighway.',
      'tony: He bet ten grand nobody on the Hill can beat him around Tower Grove Park.',
      'vin: I don\'t race.',
      'tony: You do tonight. I pulled a Toro out of a container this morning. It\'s red. It\'s angry. Don\'t scratch it.'] } },
    lines: { a: ['kc', 'Nice car. Shame about the driver.'], b: ['tony', 'Ten grand! And the look on his face. That part\'s free.'], c: ['vin', 'Two laps. Let\'s see what Kansas City\'s got.'] },
    async run(m) {
      await m.cs('intro');
      const car = m.car('toro', road('chop', 8), { color: 0xc8102e, hp: 200 });
      m.failIf(() => car.dead, 'The Toro was destroyed.');
      await m.enter(car, 'Get in the <b>Toro Furia</b>.');
      const cps = raceLoop('Tower Grove Park'), s = cps[0];
      const rival = m.car('toro', { x: s.x + 4, z: s.z + 4, h: s.h }, { color: 0xe0b010, hp: 400, invuln: true }); rival.locked = true;
      await m.goto(s, { r: 8, car, stop: true, text: 'Drive to the start line at <b>Tower Grove Park</b>.' });
      m.bind('kc', null); await m.talk('a', 'c');
      G.traffic.cars = 0.35; m.heatMul = 0;
      for (const n of ['3', '2', '1', 'GO!']) { G.ui.bigText(n); G.audio.ui(n === 'GO!'); await m.wait(0.9); }
      const order = [...cps.slice(1), cps[0], ...cps.slice(1), cps[0]];
      let ri = 0; rival.driver = 'ai'; rival.invuln = false; rival.floorHp = 200; aiGoto(rival, order[0].x, order[0].z, { speed: 1.9, reckless: true });
      m.failIf(() => { const t = order[ri]; if (t && (rival.ai.arrived || far(rival, t) < 22)) { ri++; if (order[ri]) aiGoto(rival, order[ri].x, order[ri].z, { speed: 1.9, reckless: true }); } return ri >= order.length; }, 'Speedy won the race.');
      for (let i = 0; i < order.length; i++) {
        m.obj(`Win the race. Checkpoint <b>${i + 1} / ${order.length}</b>`);
        await m.goto(order[i], { r: 14, car, color3: 0x5fb3ff });
        G.audio.pickup();
      }
      m.fails.length = 0; G.traffic.cars = 1; aiStop(rival);
      await m.say('b');
    },
    unlock() { G.unlock('races'); },
  },
  {
    id: 'm15', title: 'The Rat', giver: 'rosa', start: 'bakery', reward: 3500,
    cs: {
      intro: { at: 'bakery', time: 13.5, cast: 'vin rosa', lines: [
        'rosa: I finished Pop\'s books. He was tracking payments. Every month, our money goes into Lombardo Meats. And every month, something comes out to Kansas City.',
        'vin: Frankie.',
        'rosa: I can\'t prove it. But somebody from his plant drives to the Botanical Garden every Thursday. Today is Thursday.',
        'vin: Then I\'ll go smell the roses.'] },
      meet: { at: 'garden', cast: 'brooks kc', lines: [
        'brooks: Lombardo wants the old man gone by the feast day. Bellanca gets the Hill, Frankie gets the chair.',
        'kc: And the Caruso kid?',
        'brooks: The same way his uncle went. I\'ll make sure the report says Irish.',
        'kc: You hear that? Somebody\'s in the bushes.'], keep: ['kc'] },
    },
    lines: { a: ['vin', 'Grey sedan, leaving the plant. Not too close, Vinnie. Not too close.'], b: ['vin', 'Son of a bitch. Frankie. It was Frankie.'], c: ['kc', 'It\'s Caruso! Kill him!'] },
    async run(m) {
      await m.cs('intro');
      const tcar = m.car('sentinel', road('meat', 10), { color: 0x8a8a8a, invuln: true }); tcar.locked = true; tcar.driver = 'ai'; aiStop(tcar);
      await m.goto(road('meat', -40), { r: 14, text: 'Drive to <b>Lombardo Meat Packing</b> on Manchester.' });
      m.say('a').catch(() => {});
      const g = road('garden'); aiGoto(tcar, g.x, g.z, { speed: 1.4 });
      const b = m.blip(tcar, { color: '#5fb3ff' }); m.obj('Tail the <b>grey sedan</b>. Keep your distance, but don\'t lose it.');
      let spot = 0, lost = 0; m.meter('Spotted', () => spot);
      m.failIf(() => { const d = far(P(), tcar), dt = G.dt; if (d < 20) spot += dt * 0.4; else spot = Math.max(0, spot - dt * 0.12); if (d > 150) lost += dt; else lost = 0; return spot >= 1; }, 'They spotted you.');
      m.failIf(() => lost > 7, 'You lost them.');
      m.failIf(() => G.wanted > 1, 'The cops scared them off.');
      await m.until(() => (tcar.ai && tcar.ai.arrived) || far(tcar, g) < 25);
      m.unblip(b); m.meter(null); m.fails.length = 0;
      await m.goto(at('garden', 10, 0), { r: 10, text: 'Get close enough to listen. On foot.' , onFoot: true });
      const kept = await m.cs('meet');
      await m.say('b'); m.heatMul = 0.3; m.music('tense');
      const men = [kept.kc, ...m.squad(KC, 'kc', ring(M.LOC.garden, 3, 9), { weapon: ['pistol', 'smg'], hp: 85, passive: false })];
      kept.kc.invuln = false; kept.kc.faction = 'kc'; kept.kc.setWeapon('pistol');
      for (const q of men) { q.ai.mode = 'combat'; q.ai.alert = true; q.ai.target = P(); }
      m.bind('kc', kept.kc); m.say('c').catch(() => {});
      await m.kill(men, 'Kill the <b>Kansas City men</b>.');
      m.heatMul = 1; m.wanted(2); await m.wait(1); await m.loseCops('Brooks called it in. Lose the cops.');
    },
  },
  {
    id: 'm16', title: 'Burn Notice', giver: 'nicky', start: 'club', reward: 5000,
    cs: { intro: { at: 'club', time: 20, cast: 'vin nicky', lines: [
      'nicky: You\'re telling me Frankie the Butcher sold us to Kansas City. Frankie. Who came to my kid\'s christening.',
      'vin: With whose money, Nicky?',
      'nicky: ...Okay. Say I believe you. We can\'t touch him without proof. He\'s the underboss.',
      'vin: So we touch Bellanca. He\'s got three stash houses south of the Hill. We burn them, Kansas City stops paying, Frankie starts sweating.'] } },
    lines: { a: ['nicky', 'Molotovs. My nonna\'s recipe. Throw it at the front door and step back.'], b: ['nicky', 'One down! I can see the smoke from Marconi!'], c: ['nicky', 'Two! Bellanca\'s gonna need a new accountant.'], d: ['nicky', 'That\'s all three. Get out of there before the whole south side shows up.'] },
    async run(m) {
      await m.cs('intro'); m.give('molotov', 9); m.say('a').catch(() => {}); m.heatMul = 0.4;
      m.help(`Select the Molotov with <b>${G.input.usingPad ? 'LB / RB' : 'Q / E'}</b>. Aim up to throw farther.`);
      const t = m.timer(540, 'Before they move the cash');
      const keys = ['stash3', 'stash1', 'stash2'], said = ['b', 'c', 'd'];
      for (let i = 0; i < 3; i++) {
        const k = keys[i], L = M.LOC[k];
        const guards = m.squad(KC, 'kc', [at(k, 2, 2), at(k, 2.5, -2), at(k, 6, 0)], { weapon: ['pistol', 'smg', 'pistol'], hp: 80, extra: { sight: 26 } });
        const b = m.blip(L, { route: true, big: true, color: '#ff8a3c' }); m.obj(`Burn the <b>Kansas City stash house</b> (${i + 1} of 3). Throw a Molotov at the front door.`);
        if ((P().ammo.molotov || 0) < 2) m.give('molotov', 3);
        await m.until(() => G.fires.some(f => dist(f.x, f.z, L.x, L.z) < 6));
        m.unblip(b); G.ui.toast('Stash house burning.', 'info'); m.say(said[i]).catch(() => {}); t.add(20);
        if ((P().ammo.molotov || 0) < 3) m.give('molotov', 3);
      }
      t.stop(); m.heatMul = 1; m.wanted(Math.max(G.wanted, 2)); await m.wait(1); await m.loseCops();
    },
  },
  {
    id: 'm17', title: 'Sit-Down', giver: 'don', start: 'mansion', reward: 8000, rank: 'Underboss',
    cs: {
      intro: { at: 'mansion', time: 19.5, cast: 'vin don frank', lines: [
        'don: Vincent. Frankie tells me you are starting a war with Kansas City without my blessing.',
        'vin: Don Carmine, Frankie is the war. He killed Sal.',
        'don: That is a heavy thing to say in my house.',
        'frank: The kid\'s grieving, Carmine. He sees ghosts.',
        'don: Enough. Tonight. La Grotta. Bellanca comes, we all sit, we settle it like men.',
        'vin: And if it\'s a trap?',
        'don: Then at least the food is good.'] },
      sit: { at: 'grotto', time: 21.5, cast: 'don bell frank vin', lines: [
        'bell: Don Moretti. You look well. For a man with so little time.',
        'don: Victor. Say what you came to say.',
        'bell: Your underboss already said it for me.',
        'frank: Nothing personal, Carmine. It\'s just, you got old.',
        'vin: Get down! Don Carmine, get down!'], keep: ['don'] },
      hosp: { at: 'hospital', cast: 'vin don', lines: [
        'don: Vincent... you were right. I was a fool.',
        'don: Until I stand again... you speak for me. Underboss.',
        'vin: Rest, Don Carmine. I\'ll hold the Hill.'] },
    },
    lines: { a: ['don', 'Drive slow, Vincent. An old man likes to look at his neighborhood.'], b: ['vin', 'He\'s hit. Hold on, Don Carmine, I\'m getting you to the hospital.'], c: ['don', 'Forty years... and it\'s Frankie. Always watch the ones who smile.'] },
    async run(m) {
      const k0 = await m.cs('intro');
      const don0 = m.ped('don', at('mansion', 3, 1), { faction: 'moretti', hp: 400 }); m.follow(don0); don0.ai.passive = true;
      const car = m.car('regale', road('mansion', 8), { hp: 400 });
      m.failIf(() => car.dead, 'The Don\'s car was destroyed.'); m.failIf(() => don0.dead, 'Don Moretti was killed.');
      await m.enter(car, 'Get in the <b>Don\'s Regale</b>.'); m.say('a').catch(() => {});
      await m.goto(road('grotto'), { r: 6, car, stop: true, text: 'Drive Don Moretti to <b>Ristorante La Grotta</b>.' });
      m.unfollow(don0); don0.remove(); m.fails.length = 0;
      const kept = await m.cs('sit'); m.music('tense'); m.heatMul = 0.1;
      const don = kept.don; don.invuln = false; don.hp = 320; don.faction = 'moretti'; don.stance = 'crouch'; don.ai.mode = 'stand';
      m.failIf(() => don.dead, 'Don Moretti was killed.'); m.meter('Don Moretti', () => don.hp / 320);
      const sq = m.squad(KC, 'kc', ring(at('grotto', 12, 0), 5, 11, 15), { weapon: ['pistol', 'smg', 'shotgun'], hp: 85, passive: false });
      for (const q of sq) { q.ai.mode = 'combat'; q.ai.target = Math.random() < 0.3 ? don : P(); }
      await m.kill(sq, 'Protect <b>Don Moretti</b>.');
      const c1 = ambushCar(m, 'monarch', KC, 'kc', { weapon: ['smg', 'pistol', 'pistol'] });
      await waves(m, [() => [c1]], 'More Kansas City guns. Protect the Don.');
      await m.say('b'); don.stance = null; don.limp = true; m.follow(don); don.ai.passive = true;
      const t = m.timer(210, 'The Don is bleeding');
      await m.until(() => P().car && don.inCar === P().car); m.say('c').catch(() => {});
      ambushCar(m, 'aria', KC.slice(0, 2), 'kc', { weapon: 'smg' });
      await m.goto(road('hospital'), { r: 8, stop: true, text: 'Get the Don to <b>St. Louis General Hospital</b> on Kingshighway.' });
      t.stop(); m.meter(null); m.unfollow(don); don.remove();
      await m.cs('hosp');
    },
  },
  // ============================== ACT IV — UNDERBOSS ==============================
  {
    id: 'm18', title: 'Blood in the Sauce', giver: 'rosa', start: 'bakery', reward: 5000,
    cs: { intro: { at: 'bakery', time: 16, cast: 'vin rosa', lines: [
      'rosa: Frankie\'s men are going door to door. Pay Lombardo or burn. Half the Hill\'s afraid, the other half\'s waiting to see who wins.',
      'vin: They\'ll see.',
      'rosa: They\'re hitting the club right now, Vinnie. Nicky\'s inside.'] } },
    lines: { a: ['nicky', 'Took you long enough! I\'m down to harsh language in here!'], b: ['nicky', 'Cars! Two of them, coming up Marconi!'], c: ['nicky', 'That\'s the last of \'em. You know what this means, right? It\'s us or Frankie now.'] },
    async run(m) {
      await m.cs('intro'); m.music('tense'); m.heatMul = 0.1;
      m.give('shotgun', 24);
      const nicky = m.ped('nicky', at('club', 0.5, 0), { faction: 'moretti', weapon: 'pistol', hp: 500, mode: 'guard', passive: false });
      m.failIf(() => nicky.dead, 'Nicky was killed.'); m.meter('Nicky', () => nicky.hp / 500);
      const sq = m.squad(TR, 'traitor', ring(at('club', 13, 0), 8, 10, 16), { weapon: ['pistol', 'smg', 'pistol', 'shotgun'], hp: 85, passive: false });
      for (const q of sq) { q.ai.mode = 'combat'; q.ai.target = Math.random() < 0.5 ? nicky : P(); }
      await m.goto(road('club', 25), { r: 28, text: 'Get to the <b>Moretti Social Club</b>.' });
      m.say('a').catch(() => {});
      await m.kill(sq, 'Kill <b>Lombardo\'s men</b>.');
      m.say('b').catch(() => {});
      await waves(m, [() => [ambushCar(m, 'bavaro', TR, 'traitor', { weapon: ['smg', 'pistol', 'shotgun'] }), ambushCar(m, 'aria', TR.slice(0, 2), 'traitor', { weapon: 'pistol' })]], 'Hold the club.');
      m.meter(null); await m.say('c');
    },
  },
  {
    id: 'm19', title: 'Line in the Sand', giver: 'nicky', start: 'club', reward: 6000,
    cs: { intro: { at: 'club', time: 11, cast: 'vin nicky', lines: [
      'nicky: Frankie\'s crews took the barber, the deli and La Grotta overnight. Our places. Sal\'s places.',
      'vin: Then we take them back before lunch. Every block they hold, the neighborhood believes in him a little more.',
      'nicky: Three places, maybe a dozen guys. I\'ll bring the car around.',
      'vin: Bring the big car.'] } },
    lines: { a: ['nicky', 'Barber first. Gino\'s got a shotgun under the chair he\'s too scared to use.'], b: ['nicky', 'Deli\'s clear! Vitale says free salami for life. I\'m holding him to it.'], c: ['nicky', 'La Grotta. That\'s where they tried to kill the Don. Let\'s return the favor.'], d: ['vin', 'The Hill is ours again. Now for the butcher.'] },
    async run(m) {
      await m.cs('intro'); m.heatMul = 0.2;
      const nicky = m.ped('nicky', at('club', 3, 2), { faction: 'moretti', weapon: 'smg', hp: 500 }); m.follow(nicky);
      m.failIf(() => nicky.dead, 'Nicky was killed.');
      const car = m.car('monarch', road('club', 8));
      const spots = [['barber', 'Gino\'s Barber Shop', 'a', 4], ['deli', 'Vitale Bros. Salumeria', 'b', 4], ['grotto', 'Ristorante La Grotta', 'c', 6]];
      m.say('a').catch(() => {});
      for (const [k, name, line, n] of spots) {
        const sq = m.squad(TR, 'traitor', ring(at(k, 6, 0), n, 4, 7), { weapon: ['pistol', 'smg', 'shotgun', 'pistol'], hp: 85, extra: { sight: 30 } });
        await m.goto(road(k, 18), { r: 16, text: `Take back <b>${name}</b>.` });
        await m.kill(sq, `Clear <b>Lombardo's men</b> out of ${name}.`);
        P().money += 500; G.audio.cash();
        if (line !== 'a') m.say(line).catch(() => {});
        await m.wait(2);
      }
      await m.say('d');
    },
  },
  {
    id: 'm20', title: 'The Detective', giver: 'nicky', start: 'club', reward: 6000,
    cs: {
      intro: { at: 'club', time: 17, cast: 'vin nicky', lines: [
        'nicky: Brooks. The cop. He\'s the one who makes Frankie\'s messes disappear.',
        'nicky: He drinks at the Clover Leaf now that there\'s no Irish left to arrest him.',
        'vin: I don\'t want him dead. I want him talking. To the Don. To everybody.',
        'nicky: Kidnap a detective. Sure. What\'s the worst that could happen.'] },
      talk: { at: 'church', cast: 'vin brooks', lines: [
        'brooks: You can\'t prove a thing, Caruso.',
        'vin: I don\'t need a judge, Detective. I need you to say it once, out loud, in front of the Don.',
        'brooks: And then?',
        'vin: And then you retire. Somewhere warm. Breathing.',
        'brooks: ...Lombardo keeps everything at the plant. The ledgers. The Kansas City money. All of it.'] },
    },
    lines: { a: ['brooks', 'Caruso? Oh, hell no.'], b: ['vin', 'Running from a guy with a bakery. Some detective.'], c: ['brooks', 'All right! All right. I\'m getting in. Watch the suit.'], d: ['vin', 'St. Ambrose. Seems right. You\'ve got a lot to confess.'] },
    async run(m) {
      await m.cs('intro');
      const brooks = m.ped('brooks', at('pub', 1.5, 0), { hp: 300, invuln: true });
      const car = m.car('cruiser', road('pub', 7), { hp: 420 }); car.floorHp = 70;
      await m.goto(at('pub', 14, 0), { r: 15, text: 'Find <b>Detective Brooks</b> at the Clover Leaf in Dogtown.' });
      await m.say('a'); brooks.enterCar(car); car.driver = 'ai'; car.siren = true; aiFlee(car, { speed: 0.95 }); car.onJacked = () => { car.hp = 70; };
      m.wanted(2); m.failIf(() => far(P(), car) > 380, 'Brooks got away.');
      const b = m.blip(car, { color: '#e5484d' }); m.obj('Run <b>Brooks</b> off the road. Don\'t kill him.'); m.meter('Brooks\' car', () => (car.hp - 70) / 350);
      setTimeout(() => m.say('b').catch(() => {}), 8000);
      await m.until(() => car.hp <= 140 || car.driver !== 'ai'); m.unblip(b); m.meter(null); aiStop(car); car.siren = false; await m.until(() => car.speed < 2); m.fails.length = 0;
      brooks.leaveCar(); brooks.stance = 'crouch';
      await m.goto({ x: brooks.x, z: brooks.z }, { r: 3.2, onFoot: true, text: 'Grab <b>Brooks</b>.' });
      await m.say('c'); brooks.stance = null; brooks.faction = 'moretti'; m.follow(brooks); brooks.ai.passive = true;
      m.obj('Get in a car. Brooks will follow.'); await m.until(() => P().car && brooks.inCar === P().car);
      m.say('d').catch(() => {});
      await m.loseCops('Lose the cops before you go anywhere near the church.');
      await m.goto(road('church'), { r: 7, stop: true, text: 'Take Brooks to <b>St. Ambrose</b>.' });
      m.unfollow(brooks); brooks.remove();
      await m.cs('talk');
    },
  },
  {
    id: 'm21', title: "Butcher's Bill", giver: 'don', start: 'hospital', reward: 10000,
    cs: {
      intro: { at: 'hospital', time: 5.2, cast: 'vin don', lines: [
        'don: I baptized Frankie\'s son. I gave him my table.',
        'don: Forty years I kept this family from eating itself.',
        'vin: Give the word, Don Carmine.',
        'don: There is no word for this. Just go. And Vincent... bring me his ring.'] },
      end: { at: null, cast: 'vin', lines: ['vin: The butcher\'s bill, Frankie. Paid in full.', 'vin: One more, Uncle Sal. One more and it\'s done.'] },
    },
    lines: {
      a: ['nicky', 'The plant\'s crawling. Front gate\'s on Manchester. We go in loud.'],
      b: ['frank', 'You shoulda stayed in Potosi, kid!'],
      c: ['frank', 'Sal begged, you know. Right before the key turned... no, wait. He didn\'t get the chance.'],
      d: ['frank', 'Bellanca\'s... already here. You\'re king of... nothing.'],
      e: ['nicky', 'He\'s bolting! Black Bavaro, out the back!'],
    },
    async run(m) {
      await m.cs('intro'); m.heatMul = 0.1; m.music('tense');
      m.give('rifle', 180); m.give('smg', 90); P().armor = 100;
      const car = m.car('monarch', road('hospital', 8));
      const k = 'meat', L = M.LOC.meat;
      const nicky = m.ped('nicky', road(k, -34), { faction: 'moretti', weapon: 'smg', hp: 500, mode: 'guard' });
      const boys = [0, 1].map(i => m.ped(MO[i], road(k, -36 - i * 2), { faction: 'moretti', weapon: 'pistol', hp: 260, mode: 'guard' }));
      m.failIf(() => nicky.dead, 'Nicky was killed.');
      const sq = m.squad(TR, 'traitor', [...ring(at(k, 9, 0), 6, 7, 12), ...ring(at(k, 6, 26), 3, 5), ...ring(at(k, 6, -26), 3, 5)], { weapon: ['pistol', 'smg', 'shotgun', 'rifle'], hp: 90, extra: { sight: 42 } });
      const frank = m.ped('frank', at(k, 3, 0), { faction: 'traitor', weapon: 'shotgun', mode: 'guard', hp: 380, accuracy: 1.1 }); frank.invuln = true;
      const getaway = m.car('bavaro', road(k, 26), { color: 0x15161a, hp: 420 }); getaway.locked = true; getaway.floorHp = 60;
      await m.goto(road(k, -30), { r: 12, text: 'Drive to <b>Lombardo Meat Packing</b> on Manchester.' });
      m.say('a').catch(() => {}); [nicky, ...boys].forEach(q => m.follow(q));
      await m.kill(sq.slice(0, 9), 'Fight through <b>Lombardo\'s men</b>.');
      await m.say('b'); m.say('e').catch(() => {});
      frank.enterCar(getaway); getaway.locked = false; getaway.driver = 'ai'; aiFlee(getaway, { speed: 1.0 }); getaway.onJacked = () => { getaway.hp = 60; };
      const b = m.blip(getaway, { color: '#e5484d' }); m.obj('<b>Frankie</b> is running. Wreck his car.'); m.meter('Frankie\'s car', () => (getaway.hp - 60) / 360);
      m.failIf(() => far(P(), getaway) > 420 && frank.inCar, 'Frankie got away.');
      setTimeout(() => m.say('c').catch(() => {}), 12000);
      await m.until(() => getaway.hp <= 130 || getaway.driver !== 'ai'); m.unblip(b); m.meter(null); aiStop(getaway); await m.until(() => getaway.speed < 3);
      frank.leaveCar(); frank.invuln = false; frank.ai.mode = 'combat'; frank.ai.alert = true; frank.ai.target = P();
      m.meter('Frankie', () => frank.hp / 380);
      await m.kill([frank], 'Kill <b>Frankie Lombardo</b>.'); m.meter(null);
      await m.say('d'); await m.wait(1.2);
      m.def.cs.end.at = { x: P().x, z: P().z, h: P().h + Math.PI }; await m.cs('end');
    },
  },
  {
    id: 'm22', title: 'Kansas City Shuffle', giver: 'rosa', start: 'bakery', reward: 15000,
    cs: { intro: { at: 'bakery', time: 23, cast: 'vin rosa', lines: [
      'rosa: Bellanca\'s at the Parkview Hotel on Kingshighway. Top floor, forty men, and a convoy leaving for the highway at midnight.',
      'rosa: If he gets back to Kansas City, he comes back with an army.',
      'vin: Then he doesn\'t get back.',
      'rosa: Vinnie. Pop would say, come home for dinner after.',
      'vin: Set a place.'] } },
    lines: {
      a: ['vin', 'Three cars. The black Regale in the middle is Bellanca. Everything else is in the way.'],
      b: ['bell', 'You think the Hill matters? It\'s a parking lot with a church!'],
      c: ['bell', 'Kill him! Somebody kill him!'],
      d: ['vin', 'It matters to me.'],
    },
    async run(m) {
      await m.cs('intro'); m.heatMul = 0.1; m.music('tense');
      m.give('rifle', 150); P().armor = 100;
      const ride = m.car('demonio', road('bakery', 8));
      const h = road('hotel');
      const boss = m.car('regale', h, { hp: 520 }); boss.floorHp = 70; boss.locked = true;
      const e1 = m.hitCar('monarch', { x: h.x + Math.sin(h.h) * 11, z: h.z + Math.cos(h.h) * 11, h: h.h }, KC, 'kc', { weapon: ['smg', 'rifle', 'pistol'] });
      const e2 = m.hitCar('monarch', { x: h.x - Math.sin(h.h) * 11, z: h.z - Math.cos(h.h) * 11, h: h.h }, KC, 'kc', { weapon: ['smg', 'pistol', 'shotgun'] });
      aiStop(e1); aiStop(e2);
      await m.goto(h, { r: 85, text: 'Get to the <b>Parkview Hotel</b> on Kingshighway before the convoy leaves.' });
      m.say('a').catch(() => {});
      const bell = m.ped('bell', { x: boss.x, z: boss.z }, { faction: 'kc', weapon: 'pistol', hp: 320, mode: 'guard', invuln: true }); bell.enterCar(boss);
      const w = M.BOUNDS, dest = nearestNode(w.x0 + 60, 0, q => q.nb.some(l => l.e.cls === 0));
      boss.driver = 'ai'; aiGoto(boss, dest.x, dest.z, { speed: 1.05, reckless: true }); aiChase(e1, P()); aiChase(e2, P());
      boss.onJacked = () => { boss.hp = 70; };
      const b = m.blip(boss, { color: '#e5484d' }); m.obj('Stop <b>Bellanca\'s Regale</b> before it reaches the city limits on I-44.'); m.meter('Bellanca\'s car', () => (boss.hp - 70) / 450);
      m.failIf(() => bell.inCar && (far(boss, dest) < 40 || boss.ai.arrived), 'Bellanca made it out of St. Louis.');
      m.failIf(() => bell.inCar && far(P(), boss) > 520, 'Bellanca got away.');
      await m.until(() => boss.hp <= 150 || boss.driver !== 'ai'); m.unblip(b); m.meter(null); aiStop(boss); await m.until(() => boss.speed < 3);
      bell.leaveCar(); bell.invuln = false; bell.ai.mode = 'combat'; bell.ai.alert = true; bell.ai.target = P();
      const guards = m.squad(KC, 'kc', ring({ x: boss.x, z: boss.z }, 3, 3.5), { weapon: ['smg', 'rifle'], hp: 110, passive: false }); for (const q of guards) { q.ai.mode = 'combat'; q.ai.target = P(); }
      await m.say('b'); m.say('c').catch(() => {});
      m.meter('Bellanca', () => bell.hp / 320);
      await m.kill([bell, ...guards], 'Kill <b>Victor Bellanca</b>.'); m.meter(null);
      await m.say('d'); await m.wait(1.5); m.wanted(0);
    },
  },
  {
    id: 'm23', title: 'King of the Hill', giver: 'don', start: 'church', reward: 25000, rank: 'Boss',
    cs: { finale: { at: 'church', time: 19.3, cast: 'vin don nicky rosa', title: ['KING OF THE HILL', 'St. Ambrose, Wilson Avenue'], lines: [
      'don: They rang the bells for Sal this morning. I asked them to.',
      'don: I am going to sit in my garden and grow tomatoes, Vincent. The family needs a younger back.',
      'vin: Don Carmine, I\'m not...',
      'don: Nobody is. That is the secret.',
      'nicky: So what do we call you now? Don Vinnie?',
      'rosa: I call him late for dinner.',
      'vin: Five years ago I got on a bus with nothing. Tonight, every brick on this Hill answers to me.',
      'vin: Uncle Sal used to say the bread only rises if you give it time. He never said what it costs.'] } },
    lines: {},
    async run(m) { G.audio.bell(); m.music('theme'); await m.cs('finale'); },
  },
];
// Every voiced line in the game: used by tools/gen_voices.py
export function allLines() {
  const out = [];
  for (const m of MISSIONS) {
    for (const k in m.cs || {}) m.cs[k].lines.forEach((l, i) => { const ci = l.indexOf(': '); out.push({ id: lineId(`${m.id}_${k}`, i), who: l.slice(0, ci), text: l.slice(ci + 2) }); });
    for (const k in m.lines) out.push({ id: `${m.id}_${k}`, who: m.lines[k][0], text: m.lines[k][1] });
  }
  return out;
}
