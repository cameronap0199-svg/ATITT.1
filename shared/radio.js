// Radio catalog (GDD 10): Music, Audiobooks and the Dev Team Podcast.
// Music is procedural: each track is a compact spec the client's synth engine performs
// (key, mode, tempo, chord progression, instruments, seed), so the whole soundtrack ships
// as data. To use a recording instead, give the track `src` (a path relative to index.html,
// e.g. 'client/audio/t-canopy.mp3', or a URL on a host that allows cross-origin audio) and
// `duration` in seconds; the synth fields can then be left out. Recordings play through
// the same Music volume and Radio controls.
// Spoken content is read aloud with the platform's speech synthesis and always has a full
// transcript (accessible completion path, GDD 13.5.2). All of this is placeholder content
// written for the prototype; replace freely.

// ---------------------------------------------------------------------------
// Music
// ---------------------------------------------------------------------------
const T = (id, title, o) => ({ id, title, kind: 'track', artist: 'The Knotwood Ensemble', region: 'Knotwood Forest', ...o });
export const TRACKS = [
  // Songs of the Canopy — the free default soundtrack
  T('t-canopy', 'Under the Canopy', { album: 'al-canopy', mood: 'Wistful', genre: 'Folk', bpm: 84, key: 'D', mode: 'dorian', prog: [1, 7, 4, 1, 6, 7, 1, 1], inst: { lead: 'flute', pad: 'warm', bass: 'soft', drums: 'brush', arp: 'harp' }, seed: 11, bars: 48 }),
  T('t-mossbed', 'Mossbed Lullaby', { album: 'al-canopy', mood: 'Calm', genre: 'Lullaby', bpm: 66, key: 'G', mode: 'major', prog: [1, 5, 6, 4], inst: { lead: 'musicbox', pad: 'glass', bass: 'soft', drums: 'none', arp: 'none' }, seed: 12, bars: 40 }),
  T('t-hearth', 'Hearthstone Hollow', { album: 'al-canopy', mood: 'Warm', genre: 'Folk', bpm: 96, key: 'A', mode: 'mixolydian', prog: [1, 7, 4, 1], inst: { lead: 'fiddle', pad: 'warm', bass: 'pluck', drums: 'brush', arp: 'pluck' }, seed: 13, bars: 48 }),
  T('t-fog', 'Morning Fog', { album: 'al-canopy', mood: 'Mysterious', genre: 'Ambient', bpm: 72, key: 'E', mode: 'aeolian', prog: [1, 6, 3, 7], inst: { lead: 'bell', pad: 'airy', bass: 'drone', drums: 'none', arp: 'none' }, seed: 14, bars: 40 }),
  T('t-lanes', 'Three Lanes Home', { album: 'al-canopy', mood: 'Hopeful', genre: 'Folk', bpm: 104, key: 'C', mode: 'major', prog: [1, 4, 6, 5], inst: { lead: 'flute', pad: 'warm', bass: 'pluck', drums: 'hand', arp: 'harp' }, seed: 15, bars: 48, identity: 'Hearth Wren' }),
  T('t-catarabbit', 'Catarabbit Waltz', { album: 'al-canopy', mood: 'Playful', genre: 'Waltz', bpm: 132, key: 'F', mode: 'major', meter: 3, prog: [1, 4, 5, 1, 6, 2, 5, 1], inst: { lead: 'musicbox', pad: 'warm', bass: 'pluck', drums: 'none', arp: 'harp' }, seed: 16, bars: 48, identity: 'Catarabbit' }),
  T('t-void', 'Edge of the Void', { album: 'al-canopy', mood: 'Tense', genre: 'Battle', bpm: 120, key: 'C', mode: 'phrygian', prog: [1, 2, 1, 7], inst: { lead: 'saw', pad: 'dark', bass: 'pulse', drums: 'taiko', arp: 'pulse' }, seed: 17, bars: 48 }),
  T('t-knotted', 'The Knotted Heart', { album: 'al-canopy', mood: 'Epic', genre: 'Orchestral', bpm: 92, key: 'D', mode: 'aeolian', prog: [1, 6, 3, 7, 1, 4, 5, 5], inst: { lead: 'horn', pad: 'strings', bass: 'soft', drums: 'taiko', arp: 'harp' }, seed: 18, bars: 56 }),
  // Lanterns in the Mire
  T('t-gloamfen', 'Gloamfen at Dusk', { album: 'al-mire', mood: 'Melancholy', genre: 'Ambient', bpm: 70, key: 'B', mode: 'aeolian', prog: [1, 4, 6, 5], inst: { lead: 'bell', pad: 'dark', bass: 'drone', drums: 'none', arp: 'pluck' }, seed: 21, bars: 40, faction: 'Scaled' }),
  T('t-grobbler', "Grobbler's Pond", { album: 'al-mire', mood: 'Playful', genre: 'Folk', bpm: 100, key: 'G', mode: 'dorian', prog: [1, 4, 1, 7], inst: { lead: 'reed', pad: 'warm', bass: 'pluck', drums: 'hand', arp: 'pluck' }, seed: 22, bars: 44, identity: 'Grobbler' }),
  T('t-lamplighter', 'The Drowned Lamplighter', { album: 'al-mire', mood: 'Haunting', genre: 'Ballad', bpm: 60, key: 'D', mode: 'harmonic', prog: [1, 4, 5, 1], inst: { lead: 'voice', pad: 'airy', bass: 'drone', drums: 'none', arp: 'harp' }, seed: 23, bars: 40, identity: 'Drowned Lamplighter' }),
  T('t-kelpie', 'Still Pool', { album: 'al-mire', mood: 'Mysterious', genre: 'Ambient', bpm: 64, key: 'F#', mode: 'aeolian', prog: [1, 7, 6, 7], inst: { lead: 'glass', pad: 'airy', bass: 'drone', drums: 'none', arp: 'none' }, seed: 24, bars: 36, identity: 'Kelpie of the Still Pool' }),
  T('t-choir', 'Where the Choir Sleeps', { album: 'al-mire', mood: 'Haunting', genre: 'Choral', bpm: 56, key: 'C', mode: 'aeolian', prog: [1, 6, 4, 5], inst: { lead: 'voice', pad: 'choir', bass: 'drone', drums: 'none', arp: 'none' }, seed: 25, bars: 36, faction: 'Ghoul' }),
  T('t-wisp', 'Willowisp Procession', { album: 'al-mire', mood: 'Eerie', genre: 'March', bpm: 88, key: 'A', mode: 'phrygian', prog: [1, 2, 7, 1], inst: { lead: 'bell', pad: 'dark', bass: 'pulse', drums: 'brush', arp: 'pluck' }, seed: 26, bars: 44 }),
  // Brass & Bramble — Knot-Bot workshop sessions
  T('t-foundry', 'Foundry Morning', { album: 'al-brass', mood: 'Busy', genre: 'Clockwork', bpm: 116, key: 'E', mode: 'mixolydian', prog: [1, 7, 4, 1], inst: { lead: 'chip', pad: 'organ', bass: 'pulse', drums: 'clock', arp: 'chip' }, seed: 31, bars: 48, faction: 'Knot-Bot' }),
  T('t-kettle', 'Kettle-Bot Steams', { album: 'al-brass', mood: 'Cheerful', genre: 'Clockwork', bpm: 124, key: 'Bb', mode: 'major', prog: [1, 6, 2, 5], inst: { lead: 'chip', pad: 'organ', bass: 'pluck', drums: 'clock', arp: 'musicbox' }, seed: 32, bars: 44, identity: 'Kettle-Bot' }),
  T('t-trtl', 'TRT-L on Patrol', { album: 'al-brass', mood: 'Tense', genre: 'Battle', bpm: 128, key: 'D', mode: 'phrygian', prog: [1, 2, 1, 6], inst: { lead: 'saw', pad: 'organ', bass: 'pulse', drums: 'taiko', arp: 'chip' }, seed: 33, bars: 48, identity: 'TRT-L' }),
  T('t-blueprint', "Dr. Knotwood's Blueprint", { album: 'al-brass', mood: 'Curious', genre: 'Clockwork', bpm: 98, key: 'A', mode: 'dorian', prog: [1, 4, 7, 3], inst: { lead: 'musicbox', pad: 'glass', bass: 'pluck', drums: 'clock', arp: 'chip' }, seed: 34, bars: 44, identity: 'Dr. Knotwood' }),
  T('t-gearmouse', 'Gearmouse Scramble', { album: 'al-brass', mood: 'Playful', genre: 'Clockwork', bpm: 144, key: 'G', mode: 'major', prog: [1, 5, 4, 5], inst: { lead: 'chip', pad: 'none', bass: 'pulse', drums: 'clock', arp: 'chip' }, seed: 35, bars: 40, identity: 'Gearmouse' }),
  T('t-sanctum', 'Clockwork Sanctum', { album: 'al-brass', mood: 'Epic', genre: 'Orchestral', bpm: 90, key: 'C', mode: 'aeolian', prog: [1, 6, 7, 5], inst: { lead: 'horn', pad: 'organ', bass: 'soft', drums: 'taiko', arp: 'musicbox' }, seed: 36, bars: 52 }),
  // The Tear Suite
  T('t-tear1', 'I. The Sky Opens', { album: 'al-tear', mood: 'Ominous', genre: 'Orchestral', bpm: 64, key: 'C#', mode: 'locrian', prog: [1, 2, 6, 7], inst: { lead: 'horn', pad: 'dark', bass: 'drone', drums: 'taiko', arp: 'none' }, seed: 41, bars: 40 }),
  T('t-tear2', 'II. Aurora', { album: 'al-tear', mood: 'Wonder', genre: 'Ambient', bpm: 76, key: 'E', mode: 'lydian', prog: [1, 2, 1, 5], inst: { lead: 'glass', pad: 'airy', bass: 'soft', drums: 'none', arp: 'harp' }, seed: 42, bars: 44 }),
  T('t-tear3', 'III. Déjà Vu', { album: 'al-tear', mood: 'Uneasy', genre: 'Ambient', bpm: 82, key: 'A', mode: 'harmonic', prog: [1, 6, 4, 5], inst: { lead: 'musicbox', pad: 'dark', bass: 'drone', drums: 'clock', arp: 'pluck' }, seed: 43, bars: 40 }),
  T('t-tear4', 'IV. Stopped Time', { album: 'al-tear', mood: 'Still', genre: 'Ambient', bpm: 52, key: 'F', mode: 'aeolian', prog: [1, 4, 1, 5], inst: { lead: 'bell', pad: 'glass', bass: 'drone', drums: 'none', arp: 'none' }, seed: 44, bars: 32 }),
  T('t-tear5', 'V. The Pact', { album: 'al-tear', mood: 'Resolute', genre: 'Orchestral', bpm: 96, key: 'D', mode: 'major', prog: [1, 5, 6, 4, 1, 5, 4, 1], inst: { lead: 'horn', pad: 'strings', bass: 'soft', drums: 'taiko', arp: 'harp' }, seed: 45, bars: 56 }),
  // Hearthside Lullabies
  T('t-burdock', "Granny Burdock's Kettle", { album: 'al-hearth', mood: 'Cozy', genre: 'Lullaby', bpm: 70, key: 'F', mode: 'major', prog: [1, 6, 4, 5], inst: { lead: 'musicbox', pad: 'warm', bass: 'soft', drums: 'none', arp: 'harp' }, seed: 51, bars: 40, identity: 'Granny Burdock' }),
  T('t-wren', 'Hearth Wren Sings', { album: 'al-hearth', mood: 'Gentle', genre: 'Lullaby', bpm: 76, key: 'C', mode: 'major', prog: [1, 4, 1, 5], inst: { lead: 'flute', pad: 'warm', bass: 'soft', drums: 'none', arp: 'harp' }, seed: 52, bars: 40, identity: 'Hearth Wren' }),
  T('t-snow', 'First Snow on the Cabin', { album: 'al-hearth', mood: 'Calm', genre: 'Ambient', bpm: 60, key: 'Eb', mode: 'major', prog: [1, 5, 6, 3, 4, 1, 4, 5], inst: { lead: 'glass', pad: 'airy', bass: 'soft', drums: 'none', arp: 'musicbox' }, seed: 53, bars: 40 }),
  T('t-firefly', 'Firefly Hollow', { album: 'al-hearth', mood: 'Dreamy', genre: 'Ambient', bpm: 68, key: 'A', mode: 'lydian', prog: [1, 2, 4, 1], inst: { lead: 'bell', pad: 'glass', bass: 'soft', drums: 'none', arp: 'harp' }, seed: 54, bars: 36 }),
  T('t-pell', "Ranger Pell's Watch", { album: 'al-hearth', mood: 'Wistful', genre: 'Folk', bpm: 80, key: 'G', mode: 'mixolydian', prog: [1, 7, 4, 1], inst: { lead: 'fiddle', pad: 'warm', bass: 'pluck', drums: 'brush', arp: 'pluck' }, seed: 55, bars: 44, identity: 'Ranger Pell' }),
  // Singles
  T('t-predator', "Predator's Moon", { album: null, single: true, mood: 'Fierce', genre: 'Battle', bpm: 138, key: 'E', mode: 'phrygian', prog: [1, 2, 7, 1], inst: { lead: 'saw', pad: 'dark', bass: 'pulse', drums: 'taiko', arp: 'pulse' }, seed: 61, bars: 48, source: { type: 'quest' } }),
  T('t-harvest', 'Harvest Festival Reel', { album: null, single: true, mood: 'Joyful', genre: 'Reel', bpm: 150, key: 'D', mode: 'major', prog: [1, 4, 5, 1], inst: { lead: 'fiddle', pad: 'warm', bass: 'pluck', drums: 'hand', arp: 'pluck' }, seed: 62, bars: 48, source: { type: 'level', level: 12 } }),
  T('t-speyeder', 'Speyeder Silk', { album: null, single: true, mood: 'Creeping', genre: 'Ambient', bpm: 74, key: 'B', mode: 'locrian', prog: [1, 2, 1, 5], inst: { lead: 'pluck', pad: 'dark', bass: 'drone', drums: 'clock', arp: 'pluck' }, seed: 63, bars: 40, identity: 'Speyeder', source: { type: 'shop', price: { primary: 25 } } }),
];

export const ALBUMS = [
  { id: 'al-canopy', title: 'Knotwood: Songs of the Canopy', artist: 'The Knotwood Ensemble', cover: { icon: '🌳', css: 'linear-gradient(135deg,#0f2418,#3c6e3f)' }, desc: 'The default soundtrack rotation: forest folk, lullabies and the drums of the Void.', source: { type: 'default' }, tracks: [] },
  { id: 'al-mire', title: 'Lanterns in the Mire', artist: 'The Knotwood Ensemble', cover: { icon: '🏮', css: 'linear-gradient(135deg,#0b1a14,#2f5d4d 60%,#d8a64a)' }, desc: 'Night music from Gloamfen Marsh, where the lamps are lit by hands that are not quite there.', source: { type: 'level', level: 5 }, tracks: [] },
  { id: 'al-brass', title: 'Brass & Bramble: Workshop Sessions', artist: 'Kettle-Bot & the Foundry Five', cover: { icon: '⚙️', css: 'linear-gradient(135deg,#1f160b,#8a6326 60%,#e7c46a)' }, desc: 'Clockwork grooves recorded (by ear) in Dr. Knotwood\'s workshop. Some tracks contain steam.', source: { type: 'shop', price: { primary: 100 } }, tracks: [] },
  { id: 'al-tear', title: 'The Tear Suite', artist: 'The Knotwood Ensemble', cover: { icon: '🌌', css: 'radial-gradient(circle at 70% 30%,#c86bff,#2a0d45 45%,#05020a)' }, desc: 'Five movements for the night the sky tore open.', source: { type: 'quest' }, tracks: [] },
  { id: 'al-hearth', title: 'Hearthside Lullabies', artist: 'The Knotwood Ensemble', cover: { icon: '🕯️', css: 'linear-gradient(135deg,#2a160b,#7a4a24 60%,#f0c27a)' }, desc: 'Quiet songs for long nights at Granny Burdock\'s cabin.', source: { type: 'shop', price: { primary: 100 } }, tracks: [] },
];
for (const t of TRACKS) if (t.album) ALBUMS.find((a) => a.id === t.album).tracks.push(t.id);
// Duration in seconds: a recording states its own; a procedural track's follows from
// its length in bars, meter and tempo.
export function trackDuration(t) {
  if (!t) return 0;
  if (t.duration) return Math.round(t.duration);
  if (!t.bars || !t.bpm) return 0;
  return Math.round((t.bars * (t.meter || 4) * 60) / t.bpm);
}

// ---------------------------------------------------------------------------
// Audiobooks
// ---------------------------------------------------------------------------
export const AUDIOBOOKS = [
  {
    id: 'book-lantern-road', title: 'The Lantern Road', author: 'M. Thistlewood', narrator: 'Wren Ashby (synthesised)', category: 'Main narrative',
    cover: { icon: '🏮', css: 'linear-gradient(135deg,#120d1f,#4b2a5e 55%,#e0a24a)' }, region: 'Knotwood Forest',
    related: ['Ranger Pell', 'Granny Burdock', 'Dr. Knotwood', 'Catarabbit', 'Drowned Lamplighter'],
    desc: 'The night the sky tore, a ranger, a healer and a missing inventor set out to keep the lanterns of Knotwood burning.',
    source: { type: 'default' }, spoilers: false,
    chapters: [
      { title: 'The Night the Sky Tore', text: `Ranger Pell was on Watchers' Rise when the sky came apart. It did not thunder. It did not flash. It simply opened, the way a seam opens when the thread is pulled, and behind the stars there was a colour Pell had no word for.

Below him the forest held its breath. Every owl stopped mid-call. Every frog in Gloamfen Marsh went quiet at once, which Pell had never heard in forty years of listening. Then, very far off, something began to sing. It was not a bird.

Pell lit his lantern, because that is what rangers do when they do not know what else to do, and he started down the hill. By the time he reached the Old Signpost, the lanterns of every cabin in Knotwood were lit as well. Nobody had told anyone. Everyone simply knew.

At the bottom of the path a Catarabbit sat frozen in the road, ears rotating like two slow weathervanes. It did not run. Catarabbits always run. Pell knelt and saw that one hind leg was twisted, and that its fur, where the strange light touched it, had turned the colour of the Tear.

"Easy," he said. "Easy now. I know someone who mends things."` },
      { title: "Granny Burdock's Kettle", text: `Granny Burdock opened the door before he knocked. She always did. Her cabin smelled of nettle broth and old books, and a small brass Kettle-Bot was already whistling on the stove, as if it had expected company.

"Put it by the fire," she said, and Pell set the Catarabbit down on a folded blanket. It thumped once, hard, with its good leg. "Yes, yes. You're very brave. Hold still."

She worked the way she always worked: fast hands, slow voice. Moss for the swelling, a splint of willow, a spoonful of something that made the creature's ears finally stop turning. Then she looked at the strange-coloured fur for a long time and did not say anything.

"You've seen this before," Pell said.

"Once." She poured two cups of tea. The Kettle-Bot hummed. "When I was a girl, a light like that fell into the marsh, and the Drowned Lamplighter first walked the causeway. Dr. Knotwood said it was a crack in something very old. He said there were three things holding the world straight, and that if one of them ever split…"

"Where is the Doctor now?"

Granny Burdock put her cup down. "That," she said, "is what worries me. His workshop went dark three nights ago."` },
      { title: 'The Workshop in the Roots', text: `Dr. Knotwood's workshop was built inside the roots of the Great Knot, and its door was a gear the size of a cartwheel. Pell had to put his shoulder to it. Inside, the lamps were out and the Knot-Bots stood where they had stopped, mid-step, mid-sweep, mid-sentence, like a clock that had forgotten what time it was.

Blueprints covered every surface. Most of them were for ordinary things: a better pump, a kinder snare, a mechanical heron to keep the fish honest. But pinned to the wall above the workbench was a sheet of paper so dense with lines it looked like a thicket. In the middle, in the Doctor's cramped handwriting: IF IT TEARS, LIGHT THE ROAD.

A small Gearmouse crept out from under the bench, clicked twice, and ran up Pell's sleeve. In its mouth was a brass key.

"Light the road," Pell said. "Which road?"

The Gearmouse ran down his arm, across the floor, and out the door, and stopped, waiting, on the path that led toward the marsh. Toward the causeway. Toward the lamps that nobody living had ever lit.` },
      { title: 'Lanterns on the Road', text: `They went together in the end: Pell with his lantern, Granny Burdock with her bag of remedies, the Catarabbit riding in the bag because it refused to be left behind, and the Gearmouse leading the way.

The causeway across Gloamfen was lined with old iron lamps, cold for as long as anyone remembered. At the first one stood a figure in a drowned man's coat, holding a pole with a wick at the end that burned blue and did not drip.

"You're late," said the Drowned Lamplighter. Its voice sounded like water heard from under the ice. "He said someone would come."

Pell held out the brass key. The Lamplighter took it, opened the first lamp, and touched its wick to the dark inside. The flame that answered was gold, warm, ordinary. Behind it, one by one, all the way across the marsh, the other lamps woke.

Above them the Tear was still open. It would be open for a long time. But under it, now, there was a road with a light on it, and at the end of the road, for the first time in three nights, a window in the Great Knot flickered back.

"He's alive," Granny Burdock said.

"He's waiting," said the Lamplighter. "Keep the lanterns lit. The rest is a longer story."` },
    ],
  },
  {
    id: 'book-burdock', title: "Burdock's Remedies", author: 'Granny Burdock, as told to M. Thistlewood', narrator: 'Hazel Moore (synthesised)', category: 'Character story',
    cover: { icon: '🌿', css: 'linear-gradient(135deg,#13200f,#43612a 55%,#c2a35a)' }, region: 'Knotwood Forest',
    related: ['Granny Burdock', 'Mossback Boar', 'Gearmouse', 'Hollowhare'],
    desc: 'Three house calls from the most stubborn healer in the forest, with recipes you should absolutely not try at home.',
    source: { type: 'shop', price: { primary: 150 } }, spoilers: false,
    chapters: [
      { title: 'A Thorn for the Boar', text: `The Mossback Boar came to my door with a bramble thorn in its foot the size of my thumb, and it was very rude about it. Boars always are. They charge first and apologise never.

I told it to sit. It did not sit. I told it again, in the voice I use on grandchildren and rangers, and it sat.

The trick with a thorn is not the pulling. Anyone can pull. The trick is the moss after: a pad of it, damp, packed with crushed yarrow and a little honey from the Beekeeper's Field, tied with a strip of linen so the boar cannot chew it off before morning. It will try. Let it try.

By the next evening the swelling was down, and the boar came back with a gift: half a turnip, slightly chewed. I have had worse payment from people with hands.` },
      { title: 'Rust in the Gearmouse', text: `Knot-Bots do not get sick, the Doctor likes to say. They get worn. I say that a thing which shivers in the rain and sneezes steam is close enough to sick for me.

The Gearmouse that lives under my stove had a squeak in its left hip, and it was getting worse. I took it apart on a clean cloth, every little screw in its own thimble, and found what I expected: rust, and a nest of dust, and one very small acorn that I suspect it had been saving.

A drop of rendered goose fat. A bit of fine sand. A great deal of patience. When I put it back together it ran three laps around the kitchen and then sat on my slipper and refused to move for an hour.

I returned the acorn. One must respect savings.` },
      { title: 'The Hare Who Could Not Sleep', text: `Some patients you do not choose. The Hollowhare came on a cold night, thin as a shadow, with eyes like two coins at the bottom of a well. It had been dead, I think, for a long time, and it had not been sleeping well since.

There is no remedy for being dead. I am old enough to know that. But there are remedies for being lonely, and for being cold, and for being afraid of the dark, and those I have in every cupboard.

So I made it a bed by the fire, and I told it the story of the Lantern Road, and I hummed the song the Hearth Wren sings at dusk. Somewhere in the second verse, the hare closed its terrible eyes.

In the morning it was gone. But the blanket was folded, very neatly, at the foot of the hearth. I keep it there still, in case it comes back.` },
    ],
  },
  {
    id: 'book-hollow-log', title: 'Tales from the Hollow Log', author: 'Various Knotwood storytellers', narrator: 'Ashby & Moore (synthesised)', category: 'Anthology',
    cover: { icon: '🪵', css: 'linear-gradient(135deg,#2a1a0d,#6b4a2b 60%,#a8c070)' }, region: 'Knotwood Forest',
    related: ['Catarabbit', 'Klik', 'Grobbler', 'Speyeder'],
    desc: 'Short stories told around the Hollow Log on the longest night of the year.',
    source: { type: 'level', level: 5 }, spoilers: false,
    chapters: [
      { title: 'The Catarabbit Who Froze', text: `Everyone knows that a Catarabbit freezes when you look at it. What nobody knows is why.

The young ones say it is because Catarabbits think they are invisible when they are still. The old ones say it is because a Catarabbit is listening so hard to you that it forgets to move. My grandmother said neither. She said a Catarabbit freezes because it is deciding whether you are worth knowing.

I watched one for a whole afternoon once. It froze. Its ears turned, slowly, left and then right. It thumped, once. Then it walked right up to me and sat on my boot.

I have never been so proud in my life.` },
      { title: 'Klik and the Clock', text: `Klik is a small bird with a big opinion about time. It lives in the tower of the Old Mill and clicks its beak once for every second, which would be charming if it were accurate.

It is not accurate. Klik clicks faster when it is excited and slower when it is sleepy, and so the whole village runs a little fast in spring and a little slow in winter, and nobody has minded for a hundred years.

The day the Broken Clock was found in the mill race, the Doctor offered to fix it. The village held a meeting. They voted to keep Klik.

"A clock tells you what time it is," said Widow Pennywort. "Klik tells you what time it feels like. That is much more useful."` },
      { title: "The Grobbler's Pond", text: `The Grobbler is the largest frog in Gloamfen and also the most polite. It will not eat a fly without asking first. Most flies say no, and the Grobbler goes hungry, and that is why it is always grumbling.

One summer a Speyeder strung a web across the pond and caught every fly before the Grobbler could ask. The Grobbler was outraged. It puffed up to twice its size and croaked so loudly that the web shook loose and every fly escaped at once.

The Speyeder was furious. The flies were delighted. The Grobbler, who had won, felt terrible, and spent the rest of the evening helping the Speyeder rebuild its web, very politely, one thread at a time.

They are friends now. Nobody understands it, least of all the flies.` },
    ],
  },
  {
    id: 'book-gloamfen-poems', title: 'Poems of the Gloamfen', author: 'Riverwitch Moll', narrator: 'Moll (synthesised)', category: 'Poetry collection',
    cover: { icon: '🌫️', css: 'linear-gradient(135deg,#0b1418,#2d4a52 60%,#9bb7b0)' }, region: 'Knotwood Forest',
    related: ['Riverwitch Moll', 'Kelpie of the Still Pool', 'Willowisp Procession'],
    desc: 'Short verses from the marsh, written on reed paper and read aloud by the river.',
    source: { type: 'quest' }, spoilers: false,
    chapters: [
      { title: 'Still Pool', text: `Do not drink from the still pool,
however clear, however cool.
The water there is very old
and keeps the faces it is told.

I looked once, when I was small.
I do not think I left at all.
Some evenings, when the reeds are thin,
I hear myself still looking in.` },
      { title: 'Procession', text: `They walk at dusk, the willowisps,
a line of candles without wicks,
a quiet march from bank to bank
where once a little ferry sank.

They do not hurry. Nor do I.
We nod, as neighbours, passing by.
The dead have errands, like the rest:
some to the east, and some the west.` },
      { title: 'Lantern Song', text: `Light the lamp and leave the door
a little open, nothing more.
Whoever's walking home tonight
will need to borrow some of the light.

The sky is torn. The marsh is wide.
There's room for everyone inside.` },
    ],
  },
  {
    id: 'book-field-guide', title: "Ranger Pell's Field Notes", author: 'Ranger Pell', narrator: 'Pell (synthesised)', category: 'In-universe recording',
    cover: { icon: '📓', css: 'linear-gradient(135deg,#1e2a36,#4b6378 60%,#d6c7a1)' }, region: 'Knotwood Forest',
    related: ['Ranger Pell', 'Zoyoke', 'TRT-L', 'Gär-Gär'],
    desc: 'Recordings from a ranger\'s pocket journal: tracks, habits and a few warnings, in his own words.',
    source: { type: 'shop', price: { primary: 150 } }, spoilers: true,
    chapters: [
      { title: 'On Zoyoke', text: `Entry, late autumn. Zoyoke tracks again on the Poacher's Run, four toes and a drag mark. It moves like a dog and hunts like a wolf and, as far as I can tell, is neither.

It has never attacked a person. It has followed me home three times. On the third time it sat outside my door until dawn, and when I opened it, there was a dead snare on the step, chewed through.

I do not know what Zoyoke is. I know it does not like traps. Neither do I.` },
      { title: 'On TRT-L', text: `Entry, first frost. TRT-L was patrolling the Knot-Bot Scrapyard again, tracks and claws, slow as a glacier. I asked the Doctor once what it was built for. He said "keeping," and nothing else.

Keeping what, I asked. Keeping, he said.

It lets me pass. It lets the foxes pass. Last week it did not let a poacher pass, and the poacher has not come back. I have decided that I approve of keeping.` },
      { title: 'On Gär-Gär', text: `Entry, the night of the Tear. Gär-Gär flew over Watchers' Rise three times, low enough that I felt the wind of it. It has never done that before.

The old rangers said that when Gär-Gär circles, it is counting. They never said what it counts.

Tonight I counted with it. Three passes. Three lanes on every arm of the forest. Three of whatever holds the sky up. I hope I am wrong. I usually am, about Gär-Gär.` },
    ],
  },
];

// ---------------------------------------------------------------------------
// Dev Team Podcast — standard episodes are free (GDD 10.4). Hosts are placeholder
// characters for the prototype; confirmed features and ideas are marked as such.
// ---------------------------------------------------------------------------
export const PODCAST_HOSTS = {
  mara: { name: 'Mara', role: 'Creative direction (placeholder host)', voice: 0 },
  theo: { name: 'Theo', role: 'Systems design (placeholder host)', voice: 1 },
  ines: { name: 'Ines', role: 'Audio (placeholder host)', voice: 2 },
  kofi: { name: 'Kofi', role: 'AI engineering (placeholder host)', voice: 3 },
};
export const PODCAST = [
  {
    id: 'pod-1', number: 1, title: 'Welcome to Knotwood', date: '2026-10-01', hosts: ['mara', 'theo'], cover: { icon: '🎙️', css: 'linear-gradient(135deg,#1d1530,#7b3f5e)' },
    desc: 'What A Tear in the Trinity is, what is confirmed for the first set, and what is still an idea.',
    chapters: [{ title: 'Introductions', at: 0 }, { title: 'The first set', at: 3 }, { title: 'Confirmed vs. ideas', at: 6 }],
    lines: [
      ['mara', 'Welcome to the very first Dev Team Podcast. I am Mara, and I look after the creative direction.'],
      ['theo', 'And I am Theo. I design systems, which mostly means I make spreadsheets and then apologise for them.'],
      ['mara', 'Today is the big picture. A Tear in the Trinity is a tactical card game set in a dark fantasy world, and the first region is Knotwood Forest.'],
      ['theo', 'Confirmed: the Knotwood set has two hundred and eighty cards across seven card types. Identities, Zones, Structures, Equipment, Consumables, Actions and Events.'],
      ['mara', 'Also confirmed: one versus one, two versus two and four-player free-for-all, all on the same plus-shaped battlefield with the Void in the middle.'],
      ['theo', 'Not confirmed, and I want to be very clear: anything we say about future regions today is an idea, not a promise.'],
      ['mara', 'Exactly. When we talk about things still in development, we will say so. Thanks for listening, and keep the lanterns lit.'],
    ],
  },
  {
    id: 'pod-2', number: 2, title: 'A Battlefield with a Hole in It', date: '2026-10-15', hosts: ['theo', 'kofi'], cover: { icon: '🗺️', css: 'linear-gradient(135deg,#0f2418,#5d8a4a)' },
    desc: 'Lanes, Zones, Structures and why the middle of the map is empty on purpose.',
    chapters: [{ title: 'The plus shape', at: 0 }, { title: 'Why a Void', at: 2 }, { title: 'Territory', at: 4 }],
    lines: [
      ['theo', 'Every player starts on one arm of a plus-shaped board. Each arm has three Lanes, and each Lane is five tiles wide.'],
      ['kofi', 'And in the middle there is the Void: fifteen by fifteen, nobody owns it, and you cannot build there.'],
      ['theo', 'The Void is the stage. It is where armies meet. If you want to reach someone else\'s Structures, you have to cross it.'],
      ['kofi', 'Territory works in a strict order. A Lane, then a Zone to claim it, then a Structure on that Zone, then Identities living in the Structure.'],
      ['theo', 'So it is not a mana curve. It is a property ladder. Lose the Structure, and your Lane becomes capturable after a fair chance to rebuild.'],
      ['kofi', 'Which is a nightmare to teach a computer, and we will talk about that next time.'],
    ],
  },
  {
    id: 'pod-3', number: 3, title: 'Seven Card Types, One Forest', date: '2026-11-01', hosts: ['mara', 'theo'], cover: { icon: '🃏', css: 'linear-gradient(135deg,#2a160b,#f0c27a)' },
    desc: 'How the Knotwood set was built: classes, factions and a lot of creatures with opinions.',
    chapters: [{ title: 'Classes', at: 0 }, { title: 'Factions', at: 3 }, { title: 'Favourite cards', at: 5 }],
    lines: [
      ['mara', 'Identities belong to one of five classes: Hydrologist, Understory, Poacher, Forager and Silviculturist.'],
      ['theo', 'Classes shape stats. A Poacher hits hard. A Silviculturist stays near home and keeps things growing.'],
      ['mara', 'Factions are about who the creatures are: Feathered, Pelted, Scaled, Artho, Knot-Bot, Ghoul, Unnatural and the folk we call Characters.'],
      ['theo', 'Mixed-faction decks are completely allowed. There are no forced ratios. Build what you love.'],
      ['mara', 'My favourite card is Catarabbit. It freezes when you look at it. That is the whole personality, and I adore it.'],
      ['theo', 'Mine is Kettle-Bot, because it is a kettle, and it is also a robot, and nobody stopped us.'],
    ],
  },
  {
    id: 'pod-4', number: 4, title: 'Teaching the Forest to Think', date: '2026-11-15', hosts: ['kofi', 'theo'], cover: { icon: '🧠', css: 'linear-gradient(135deg,#102030,#9fd3c7)' },
    desc: 'How computer opponents play by the same rules, make believable mistakes and never cheat.',
    chapters: [{ title: 'Same rules', at: 0 }, { title: 'Believable mistakes', at: 2 }, { title: 'Personalities', at: 4 }],
    lines: [
      ['kofi', 'The first rule of our computer opponents: they play the same game you do. Same cards, same draws, same rules. No peeking at your hand.'],
      ['theo', 'So how do you make one easier?'],
      ['kofi', 'You make it think less carefully. It considers fewer moves, it misjudges some positions, and sometimes it simply misses an option. A strong one does those things less often.'],
      ['theo', 'And personalities?'],
      ['kofi', 'Eight of them. Aggressor, Guardian, Expansionist, Tactician, Opportunist, Manipulator, Survivalist and Generalist. A personality is a preference, never a restriction.'],
      ['theo', 'And to be clear for listeners: computer opponents are always disclosed in match details. No pretending.'],
    ],
  },
  {
    id: 'pod-5', number: 5, title: 'Songs for a Haunted Wood', date: '2026-12-01', hosts: ['ines', 'mara'], cover: { icon: '🎻', css: 'linear-gradient(135deg,#0b1a14,#d8a64a)' },
    desc: 'The Radio, the default soundtrack and why every faction gets its own instruments.',
    chapters: [{ title: 'The Radio', at: 0 }, { title: 'Leitmotifs', at: 2 }, { title: 'What is next', at: 4 }],
    lines: [
      ['ines', 'The Radio is the one place music lives in the game. There are no separate battle music slots. You choose what you listen to, and it follows you everywhere.'],
      ['mara', 'Including into matches.'],
      ['ines', 'Including into matches. Each faction leans on its own instruments: brass and clockwork percussion for Knot-Bots, bells and drones for the Ghouls, reeds for the marsh.'],
      ['mara', 'And the prototype soundtrack is generated live, right?'],
      ['ines', 'Right now, yes. Every track is a little recipe: a key, a mode, a tempo, a chord progression. It is a placeholder until recorded music arrives. That part is an idea in development, not a final decision.'],
    ],
  },
  {
    id: 'pod-6', number: 6, title: 'Letters from the Mailbox', date: '2026-12-05', hosts: ['mara', 'theo', 'kofi'], cover: { icon: '✉️', css: 'linear-gradient(135deg,#1a1a1a,#d4af37)' },
    desc: 'Community questions about quests, card levels and whether the Catarabbit is okay.',
    chapters: [{ title: 'Quests', at: 0 }, { title: 'Card levels', at: 2 }, { title: 'The Catarabbit question', at: 4 }],
    lines: [
      ['mara', 'Our first question: do I have to log in every day? No. Quests are optional, and missing a day costs you nothing.'],
      ['theo', 'Second: do card levels make cards stronger? No. A level one hundred card plays exactly like a level one card. Levels are about your history with it.'],
      ['kofi', 'Third, and we got this one a lot: is the Catarabbit okay?'],
      ['mara', 'The Catarabbit is fine. It is just deciding whether you are worth knowing.'],
      ['theo', 'That is canon now. Sorry, lore team.'],
    ],
  },
];

// Everything free by default (GDD 10.7: default music and standard podcasts are free).
export const RADIO_FREE = [
  ...ALBUMS.filter((a) => a.source.type === 'default').map((a) => a.id),
  ...AUDIOBOOKS.filter((b) => b.source.type === 'default').map((b) => b.id),
  ...PODCAST.map((p) => p.id),
];

export function mediaById(id) {
  return TRACKS.find((x) => x.id === id) || ALBUMS.find((x) => x.id === id) || AUDIOBOOKS.find((x) => x.id === id) || PODCAST.find((x) => x.id === id) || null;
}
// A track is playable if its album (or the single itself) is owned.
export function ownsMedia(owned, id) {
  const m = mediaById(id);
  if (!m) return false;
  if (owned.includes(id)) return true;
  if (m.kind === 'track' && m.album) return owned.includes(m.album);
  return false;
}
export function wordsOf(text) { return text.split(/\s+/).filter(Boolean).length; }
export function spokenDuration(text, rate = 1) { return Math.round((wordsOf(text) / (150 * rate)) * 60); }
// Media unlocked by level (for progression), by quest reward pool.
export function mediaUnlocksAtLevel(level) {
  return [...ALBUMS, ...AUDIOBOOKS, ...TRACKS].filter((m) => m.source && m.source.type === 'level' && m.source.level === level).map((m) => m.id);
}
export const QUEST_MEDIA = [...ALBUMS, ...AUDIOBOOKS, ...TRACKS].filter((m) => m.source && m.source.type === 'quest').map((m) => m.id);
