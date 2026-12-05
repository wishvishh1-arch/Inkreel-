# Inkreel

Draw, animate and play, all in the browser.

- **Animate**: a frame-by-frame 2D studio with layers, onion skin, fill, undo and playback. Pages come in six shapes (16:9, 9:16, 1:1, 4:5, 4:3, 21:9) at 720p, 1080p, 2K or 4K. Export MP4 video and pictures from 480p to 4K, GIFs up to 1080p, sprite sheets and project files. Work saves on the device.
- **Play**: draw & guess. One player draws a secret word and everyone else races to guess it in the chat. Play with anyone through quick match, or make a private room and send friends the link.
- **3D studio**: start from an empty stage or a ready-made scene (living room, park, street or beach). Add from a searchable library of 67 ready-made objects in six groups (home, nature, town, food, vehicles, fun), each with colours you can change and a clay, plastic or cartoon finish. Small things land on top of a selected table, desk or counter, and anything can be dropped onto what's below it. There are also shapes (cube, ball, cylinder, cone, pyramid, donut, capsule, flat square), 3D text, a poseable character, lamps and spotlights, or you can import your own GLB, glTF, OBJ and STL models. Move, turn and resize things with handles or by typing numbers, group them, and pick colours and finishes (matte, plastic, shiny, metal, glass, glow, cartoon). Set the sky (day, sunset, night, studio or a plain colour), sun, ground, shadows and haze. Animate anything, the camera included, with keys on a timeline, and give the character ready-made poses or a walk. Export MP4 video and PNG pictures from 480p to 4K, GLB models with their movement, and project files. Work saves on the device.

## Run it on your computer

You need [Node.js](https://nodejs.org) 20 or newer.

```bash
npm install
npm start
```

Then open http://localhost:3000. To try the game alone, open the page in two browser windows.

`npm run dev` starts the server with short timers, which is handy for testing. `npm test` runs the game-rule tests.

## Put it online (free, on Render)

1. Sign in at [render.com](https://render.com) with your GitHub account.
2. Click **New +**, then **Blueprint**, and pick this repository. Render reads `render.yaml` and sets everything up.
3. Click **Apply**. After a couple of minutes your site is live at an address like `https://inkreel.onrender.com`.

On the free plan the server goes to sleep after 15 minutes with nobody on it. The next visitor waits about a minute while it wakes up. A paid plan keeps it awake.

## How it fits together

| Path | What it does |
| --- | --- |
| `public/index.html` | The app page: the animation studio, the Play screens and the 3D studio's layout |
| `public/s3d/`, `public/studio3d.css` | The 3D studio, built on [three.js](https://threejs.org). It loads the first time the 3D tab opens. `props.js` draws the ready-made objects from simple parts, and `scenes.js` lays out the ready-made scenes |
| `tools/make-3d-thumbs.cjs` | Renders the pictures in the 3D studio's Add and New dialogs (`public/s3d/props.webp` and `scenes.webp`). Run it with the site running locally after changing an object or a scene |
| `public/play.js`, `public/play.css` | The draw & guess client |
| `public/vendor/` | Libraries served from the site, so nothing depends on other servers: MP4 and GIF encoders ([mp4-muxer](https://github.com/Vanilagy/mp4-muxer) and [gifenc](https://github.com/mattdesl/gifenc), both MIT), three.js 0.187 with the add-ons the 3D studio uses (`three3d.js`, MIT), and the [Rubik](https://github.com/googlefonts/rubik) Bold font for 3D text (`rubik-bold.typeface.json`, SIL Open Font License 1.1). Their licences are in the same folder |
| `server/index.js` | Web server and WebSocket rooms (`/ws`), plus `/api/stats` and `/healthz` |
| `server/game.js` | Game rules: turns, hints, scoring, kicking, settings |
| `server/words.js` | The built-in word list |
| `server/filter.js` | Name and chat clean-up, including the swear filter |

The server decides everything that matters: who draws, the secret word, timers and points. The word is only ever sent to the drawer and to players who have guessed it.

## Safety

- Names and chat pass through a swear filter. Messages that give away the word are blocked.
- Public rooms can vote a player out. In private rooms the host can remove players. Removed players can't rejoin that room.
- Each address can open a limited number of connections, and chat, drawing and joining are rate-limited.
