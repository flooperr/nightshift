# Nightshift

A freeway sandbox on a five-lane recreation of I-5 and I-405 in Southern California. The portable HTML edition opens in a browser with a double-click. It includes the full game, both renderers, all vehicle assets, and synthesized audio. Solo modes work offline. Private rooms use a WebSocket server.

The run begins 0.12 miles before Avery Parkway on I-5 North, follows Exit 94A onto I-405 North at the El Toro Y, and ends where I-405 rejoins I-5 near Mission Hills. The highways bend along the mapped northbound alignment. Advance signs use in-game distances to published interchange mileposts or the mapped Exit 94A fork, and the left cockpit HUD lists the upcoming exits and their live distances. The game follows the I-405 branch automatically. Lane widths, roadside scenery, and the sign gantries are stylized.

Route data comes from Caltrans [I-5 exit inventory](https://dot.ca.gov/-/media/dot-media/programs/safety-programs/documents/exit/f0017888-5.pdf), [I-405 exit inventory](https://dot.ca.gov/-/media/dot-media/programs/safety-programs/documents/exit/f0017884-405-a11y.pdf), and [State Highway Network Postmiles](https://data.ca.gov/@caltrans/state-highway-network-postmiles) (CC BY). The Exit 94A connector uses geometry from [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL). The path is smoothed and resampled for the game.

## Run the source

Use Node.js 20 or newer. From this directory, run `npm ci`, then `npm run dev`, and open [http://localhost:4173](http://localhost:4173).

| Action | Keyboard |
| --- | --- |
| Accelerate | W or ↑ |
| Steer | A/D or ←/→ |
| Brake | S, ↓, or Space |
| Shift up | Left click or E |
| Shift down | Right click or Q |
| Toggle sound | M |
| Toggle side mirrors | G |
| Look down at the pedals and center console | Hold V |
| Pause | Esc |

Phones and tablets have on-screen driving controls. Tap Start Run to enable browser audio. The synthesized inline-six engine follows the RPM, throttle load, and gear changes. Traffic impacts and barrier scrapes use separate sound layers with impact intensity and stereo position.
The side mirrors show live traffic behind you from the driver’s seat. In WebGL they render the same scene and vehicles as the main camera. The compatibility renderer uses multiple views of the same models, with projected geometry for close passes in the mirrors.

The gearbox is automatic until a shift input. Each shift input gives you manual control for five seconds of driving. The first eight redlines are at 31, 48, 65, 83, 101, 119, 135, and 150 mph. Ninth is optional overdrive. Under throttle, selecting one or two gears too high weakens acceleration, three holds speed, and four or more loses speed. Downshifts that would exceed the 7,500 RPM redline are blocked.

Nightshift is played from the left-hand driver’s seat. The default traffic density is 75%. Set density from 0–100% in the pause menu. The setting applies when you resume and carries over to new runs. At 75%, most cars cruise at 70–92 mph, with occasional cars targeting 100–130 mph. At 90–100%, roughly 90–120 cars cruise around 40–62 mph. Traffic starts at staggered distances. Each driver makes small steering corrections within their lane and adjusts speed around neighboring vehicles. The room server shares these corrections with every driver.

Steer through freeway bends. With the wheel centered, the car holds its heading and can scrape the barrier. Pass close and fast to earn points. Chain passes within about five seconds to build a multiplier up to ×8. Runs start at a standstill and end at Mission Hills. Collisions slow the car and reset the combo, and you can drive on immediately. The car tops out at 150 mph. The game saves your best score, traffic density, and audio setting in your browser.

## Drive with friends

One player chooses **Drive with Friends → Create Room** and shares the six-character code. The other players enter it under **Join Room**. The host can start with 2–4 drivers, and everyone starts from Avery Parkway in separate lanes. Use separate browser windows or devices to test.

Players see the same traffic, including merges, turn signals, and brake lights. The friends panel matches cars to names by color and shows the gap to each driver. The lead vehicle slows at a quarter mile ahead of the last driver and can accelerate as the group closes up. Friends' cars can pass through each other. Traffic and barriers still cause impacts. Opening the online menu brakes your car while the other drivers keep moving.

### Host the game and rooms together

Run these commands from the source folder:

```sh
npm ci
npm run build
npm start
```

The generated HTML is excluded from Git. Docker builds it on every deploy. On a clean checkout, `npm start` builds it if missing. After updating an existing checkout, run `npm run build` before restarting. Run `npm run build` to generate `dist/index.html` on its own.

Open [http://localhost:4173](http://localhost:4173), or open the deployment URL when hosting it online with a Node.js or Docker host. The server uses the host's `PORT` environment variable. Use a single running instance for rooms and enable WebSocket upgrades at `/rooms`. The included Dockerfile builds and serves the game on port 4173 by default. Test the source and production file set with `npm test` before deploying. The first connection to a sleeping room server waits up to 75 seconds. `GET /health` reports that the process is accepting requests. A room lives until every driver leaves or the server restarts.

### Keep the website on Netlify

Deploy the website ZIP to Netlify. Run the included Node.js room server on a host that provides HTTPS and WebSocket upgrades. Each player can enter its address under **Room server settings**, for example `wss://your-server.example/rooms`. To give everyone the same server by default, build with `NIGHTSHIFT_ROOM_SERVER=wss://your-server.example/rooms npm run build` and publish the generated `dist/index.html`. A previously saved URL can be changed in Room server settings.

## Rendering and assets

The primary renderer uses Three.js with WebGL 2, batched geometry, instancing, and adaptive supersampling targeting 60 FPS. Every graphics mode renders at least at native resolution. Performance and Ultra Low get their speed from simpler content instead: simpler vehicle and cockpit models and, in Ultra Low, fewer lights, effects and roadside objects. All presets share the blue-hour panorama. The road lens widens with speed while the interior uses a separate fixed projection with independent depth. Browsers without WebGL 2 automatically get a projected Canvas 2D compatibility view. Both renderers use the same simulation and input. Frame rate depends on the browser and hardware.

The eight traffic vehicles have distinct badges, grilles and lighting patterns inspired by production cars. Each has a detailed mesh and a simpler version for distant traffic or lower graphics settings. The Canvas renderer uses twelve angles of each vehicle. Rebuild the models and then the image atlas from the repository root with Blender 4.3.

```sh
blender -b -t 2 -P art/build_cars.py
blender -b -P art/render_traffic.py
blender -b -t 2 -P art/build_stingray.py
blender -b -P art/render_traffic.py -- --sport
```

The wheel and recessed instrument panel sit to the left of the portrait navigation display. The uninterrupted dashboard curves into the door trim. Hold V to inspect the driver's footwell, metal pedals, footrest, center tunnel and passenger trim. Release V to restore the forward view. The switches and drive-mode selectors are decorative.

The cabin blends cool skylight with a warm exposure as the car passes under each streetlight. Both exposures use the same camera and geometry. The full cockpit uses baked contact shading, a clear-coated carbon weave, leather grain and moving specular highlights. The smaller model keeps the same mounting points with fewer facets and simpler surfaces. The Canvas renderer composites separate Cycles renders of the cabin and wheel around the live gauges and navigation screen. The three window panes sample the scene in WebGL. Canvas uses a clipped scene offset.

Run these commands from the repository root with Blender 4.3 to rebuild the editable scene, both GLBs and the Canvas layers. The first command replaces the editable scene, so make geometry changes in the generator or save a separate copy of hand edits first.

```sh
blender -b -t 2 -P art/build_cockpit.py
blender -b -t 2 -P art/build_cockpit.py -- --low
blender -b art/cockpit.blend -P art/render_cockpit.py
blender -b art/cockpit.blend -P art/render_cockpit.py -- --lamp
```

The freeway uses six scenery styles and two depth layers of buildings in front of a distant ridge. Scenery and overpass placements are artistic approximations based on distance along the route. The mapped freeway and exits remain independent of those placements. Pavement, wear and repair marks are anchored to the freeway in both renderers. High detail traffic uses distance to animate the alloy wheels.

The offline texture utilities require a C++17 compiler and libwebp. Apply the filter only once per fresh set of Cycles renders. It preserves the transparent edges and reduces sampling noise on dark surfaces.

```sh
g++ -std=c++17 -O3 art/pavement.cpp -l:libwebp.so.7 -o /tmp/nightshift-pave
/tmp/nightshift-pave
g++ -std=c++17 -fopenmp -O3 art/resolve.cpp -l:libwebp.so.7 -o /tmp/nightshift-resolve
/tmp/nightshift-resolve assets/fascia*.webp assets/wheel*.webp assets/traffic.webp assets/stingray.webp
```

Run `npm test` to check driving, near misses, damage, traffic lane changes, acceleration, the top-speed cap, and gear shifts. Run `node bundle.mjs` to regenerate the portable edition. Bundling uses esbuild 0.25.12 from npm or an executable specified in `ESBUILD_BINARY`.

Three.js r180 and the Barlow Condensed and Space Grotesk fonts are vendored with their licenses in `vendor/` and `assets/`.

## Cash Run

Choose **Casual Drive** to drive normally, or choose **Cash Run** to earn game money. The first $1,000 unlocks at two completed miles, followed by $1,000 at every completed mile after that. Traffic collisions and distinct barrier impacts fill the ten-hit meter. The tenth collision ends the attempt and wipes unbanked money.

Follow a blue **Cash Out** sign, steer through the opening on the right, and drive over the payout line to end the run and bank the cash. Exits that are very close together share a signed ramp. Your bank balance is saved in the browser and survives wrecks and restarts.


**Cash Run** locks traffic density at 75%. **Hard Cash Run** locks density at 95%, requires manual shifting from the start, and pays $2,000 per completed mile from mile 2. Both modes use the same bank balance. Press E to shift up or Q to shift down, or use the mouse or touch shift controls shown in the game.

## Mountain Run

Choose **Mountain Run** for a timed stage on a fictional two-lane canyon road: 3.6 miles of sweepers, tight corners and hairpins, with no traffic. Choose **Mountain Manual** to drive the same stage with manual gears only. Each version keeps its own best time.

The car has pure grip. It goes exactly where you steer, and the tires hold about 2 g, so the tightest line you can take widens with speed. Hairpins allow just over 50 mph. Yellow warning signs before each tight corner post an advisory speed, and chevron boards mark the outside of the sharpest bends. The view stays locked to the car, so the road swings across the windshield as you turn. Guardrails and the rock cut slow you down.

The canyon has a rock cut, guardrails with reflectors, pines and boulders, lit cabins on the hillside, and a valley with town lights, drifting mist and a moonlit lake. Snow-capped ridgelines with blinking radio masts line the horizon. Mountain Run needs the WebGL renderer.
