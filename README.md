# The Hill

An open-world crime story set in 1983 on the real streets of The Hill, the Italian-American neighborhood of St. Louis, Missouri. It runs in the browser and plays with a controller or with keyboard and mouse.

You are Vinnie Caruso, home after five years inside for the Moretti family. Work your way from associate to boss across 23 story missions with voiced, cinematic cutscenes, then keep earning in free roam.

## Play

Open `index.html` from a web server (GitHub Pages works; opening the file directly from disk does not, because browsers block module loading from `file://`). The first load downloads about 85 MB.

| Action | Controller | Keyboard and mouse |
| --- | --- | --- |
| Move / steer | Left stick | WASD |
| Look | Right stick | Mouse |
| Accelerate / fire | RT | W / Left mouse |
| Brake, reverse / aim | LT | S / Right mouse |
| Sprint / handbrake | A | Shift / Space |
| Jump | X | Space |
| Enter or leave a car | Y | F |
| Punch / shoot from a car | B | Left mouse |
| Change weapon | LB, RB | Q, E or mouse wheel |
| Horn, look behind | L3, R3 | H, C |
| Map | Back | M |
| Pause | Start | Esc |
| Skip a cutscene | A | Enter |

## What is in the game

- **The real map.** About 4.5 by 4 km of St. Louis from OpenStreetMap: The Hill, Dogtown, The Grove, Shaw, Tower Grove Park, the Missouri Botanical Garden, the south edge of Forest Park, Interstates 44 and 64, Kingshighway and Hampton. Real landmarks such as St. Ambrose, Berra Park, Piazza Imo and the Italia-America Bocce Club are where they really are. The story's businesses (Caruso's Bakery, the Moretti Social Club and so on) are fictional and placed at real street corners. The world is flat: bridges and overpasses are level crossings.
- **Story.** 23 missions in four acts, each rank (Soldier, Capo, Underboss, Boss) earned in the story. 248 voiced lines.
- **Driving.** 14 period vehicles with invented names (boxy sedans, a wood-panel wagon, a checker cab, a black-and-white cruiser, the Bavaro 325, the Ingol Quattra, the Toro Furia), grip-limited handling, handbrake slides, damage, fire and explosions. Traffic, parked cars, police pursuit with a five-star wanted level.
- **On foot.** Fists, bat, .38 revolver, machine pistol, pump shotgun, assault rifle and Molotovs. People hit by cars, punches or bullets go into physics ragdolls and get back up if they survive.
- **Free roam.** Gun shop, respray shop, safehouse saves, Two-Tone's car wanted list, street races, payphone contracts, racket envelopes to collect, and 24 hidden bocce balls.
- **Day and night**, with street lamps, lit windows and headlights. Three graphics levels in Settings: High adds ambient occlusion, Medium keeps bloom and the film grade, Low turns post-processing off.

Progress saves in the browser (after every mission, and at the safehouse).

## Rebuilding the data

- `tools/build_map.py <dir of OSM tiles> js/mapdata.js` rebuilds the map from OpenStreetMap extracts.
- `tools/gen_voices.py tools/lines.json audio/vo` regenerates the voice-over. `tools/lines.json` is exported from the running game (`HILL.allLines()`).

Credits and licenses are in [CREDITS.md](CREDITS.md).
