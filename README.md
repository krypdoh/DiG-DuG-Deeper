# DiG-DuG ReLoaDeD

A voxel, true-3D reimagining of the classic arcade digger, built with Three.js, Vite and TypeScript. Tunnel through layered dirt, pump up puffballs and fire-breathing drakes, drop rocks on them, and shred through it all to a heavy-guitar soundtrack.

All characters, models, melodies and sound effects are original. No external art or audio assets are used: models are built from voxels in code and every sound is synthesized live with the Web Audio API.

## Running it

Requires [Node.js](https://nodejs.org/) 18 or newer.

```bash
npm install
npm run dev
```

Vite prints the local address (port 5199 by default, e.g. http://localhost:5199/). Press any key once on the page to enable sound, since browsers block audio until you interact.

| Command           | What it does                                   |
| ----------------- | ---------------------------------------------- |
| `npm run dev`     | Start the dev server with hot reload           |
| `npm run build`   | Type-check and build a static site into `dist/` |
| `npm run preview` | Serve the production build locally             |

The build uses relative paths, so `dist/` can be hosted from any static web server or subfolder.

## Controls

| Key                         | Action                          |
| --------------------------- | ------------------------------- |
| Arrow keys / WASD           | Move and dig                    |
| Space / Ctrl                | Fire the pump (tap to inflate)  |
| Enter                       | Start game                      |
| P / Esc                     | Pause                           |
| M                           | Mute / unmute (remembered)      |
| C                           | Toggle the CRT screen effect    |
| O (gamepad Y)               | Options: sound, music and effects volume, 60 fps cap, antialiasing (remembered) |

## Gameplay

- **Dig** tunnels through four colored layers of dirt.
- **Biomes**: every 10 rounds the field descends through Topsoil, Clay, Stone, Geode, Crystal, and Magma. Two rare biomes appear once every 30 rounds: green Toxic (rounds 14, 44, ...) and brown-and-yellow Gold (rounds 19, 49, ...). The dirt, grass, sky, and round banner change with the biome.
- **Monsters** pace in their caves at the start of a round, then chase through tunnels once a walking path exists. If they cannot reach you, they wait, then ghost. Pookas outpace a digging hero and are quicker than Fygars, which lag and stop to breathe fire. Digging is slower than walking an open tunnel. Monsters get a little quicker each round until round 20, then hold that pace.
- **Ghosts**: a disconnected monster becomes eyes-only and travels through dirt toward your tile, entering a tunnel it touches. It stays eyes-only until more than halfway into that tunnel, then appears and chases if a path exists. You can pump a ghost as it enters a tunnel; it appears and inflates. A falling rock still crushes ghosts. Touching a ghost does not cost a life; once it rematerializes, contact can still catch you.
- **Pump** enemies until they pop. Inflated monsters freeze, and you can walk through them. Enemies popped in deeper layers are worth more, and drakes are worth double when popped horizontally.
- **Escape**: the last monster flees to the surface and runs off the left edge. If it must cross dirt, it ghosts upward and toward the exit; once it hits a tunnel that leads to the top, it stays in that tunnel. Later leftover Fygars may hunt for a while, then still try to escape.
- **Rocks** fall when you dig out from under them. Crushing several enemies with one rock scores big, and crushing three or more sets off three seconds of fireworks (press F three times in a row to set them off any time). A crumbled boulder sometimes leaves a gem behind: silver nugget 500, gold nugget 1,000, sapphire 2,500, emerald 4,000, ruby 6,000, diamond 10,000. These stay until collected. A very rare super diamond shivers in place and is worth 50,000.
- **Water and magma**: from round 2, one square in the bottom layer hides a water or magma pocket. Dig into it and the liquid floods every connected tunnel, faster over time (magma is slower than water), its leading edge rolling forward in waves. Anything fully submerged dies. Each monster holds its ground until the liquid reaches the row it's on, then runs for the surface and escapes off the left edge. The round clears once every monster has drowned or escaped.
- **Gems**: four gems are buried in each round. They appear when you dig or drop a rock through their cell. Deeper gems are worth 100, 200, 400, or 800.
- **Combos**: pop enemies in quick succession for a score multiplier of up to x8.
- **Bonus vegetable**: appears in the center of the field after two rocks have fallen.
- **Bonus rounds**: after rounds 3, 7, 12, 18, 25, 33, 42, 50, then every 10th round, a short score-only bonus plays. The round number stays put, a miss costs no life, and a perfect clear pays extra.
- **Overdrive**: grab the guitar pick power-up for a longer, piercing pump that hooks every enemy in line, with its own shred soundtrack.
- **Extra lives** at 10,000 points and every 40,000 after that.
- The main theme only plays while you walk, and pauses when you stop.

## Project layout

```
src/
  main.ts        entry point
  core/          game loop, state machine, input, constants
  entities/      player, pump, enemies, rocks, pickups
  world/         dirt grid, biomes, and level generation
  render/        Three.js renderer, voxel models, particles
  ui/            HUD overlay and pixel font
  audio/         synthesized heavy-guitar music and sound effects
```

### Audio

The `src/audio` module is pure Web Audio with no samples:

- **Guitar** (`Guitar.ts`): each note is a pair of detuned sawtooths with a pick-noise transient, a slight sharp-then-settle pitch, and a string-damping filter that tracks pitch. Notes feed a persistent amp: two oversampled WaveShaper stages at moderate gain, mid and presence EQ, and a 4x12 cabinet impulse response generated in code and played through a `ConvolverNode`, followed by a low cut and a 250 Hz mud cut.
- **Double-tracking**: rhythm guitars are panned hard left and right, and every hit gets its own small timing, tuning and pick-strength variation so the two sides sound like separate takes.
- **Lead space** (`Space.ts`): the lead alone gets a synthesized room reverb and a tempo-synced ping-pong delay. Rhythm guitars, bass and drums stay dry.
- **Drums and bass** (`Drums.ts`): synthesized kick, snare, hats and crash. The kick is short and clicky so double-kick passages stay tight. The bass sits on its own bus, which ducks under each kick.
- **Timing**: oversampled WaveShapers add browser-dependent latency (about 8 ms through the amp in Chrome). On unlock, `calibrateLatency()` measures it with a tiny offline render, and guitar and bass notes are scheduled that much early so they land on the drums.
- **Music** (`Music.ts`): a lookahead step sequencer playing tracks written in a compact text notation: the title riff, the walking-gated main theme, the Overdrive shred loop, and short stingers for round start, round clear and game over.

`renderTrack()` in `Music.ts` schedules a track onto any context, so it can be rendered with an `OfflineAudioContext` to analyse or export the mix.

The game talks to it through a small API exported from `src/audio/index.ts` (`audio.playMusic`, `audio.sfx`, `audio.setWalking`, `audio.toggleMute`, and so on).
