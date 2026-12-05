# Inkreel

Draw, animate and play, all in the browser.

- **Animate**: a frame-by-frame 2D studio with layers, onion skin, fill, undo and playback. Pages come in six shapes (16:9, 9:16, 1:1, 4:5, 4:3, 21:9) at 720p, 1080p, 2K or 4K. Export MP4 video and pictures from 480p to 4K, GIFs up to 1080p, sprite sheets and project files. Work saves on the device.
- **Play**: draw & guess. One player draws a secret word and everyone else races to guess it in the chat. Play with anyone through quick match, or make a private room and send friends the link.
- **3D**: coming next.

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
| `public/index.html` | The whole app page: the animation studio and the Play screens |
| `public/play.js`, `public/play.css` | The draw & guess client |
| `public/vendor/` | MP4 and GIF encoders ([mp4-muxer](https://github.com/Vanilagy/mp4-muxer) and [gifenc](https://github.com/mattdesl/gifenc), both MIT), served from the site so export works without other servers |
| `server/index.js` | Web server and WebSocket rooms (`/ws`), plus `/api/stats` and `/healthz` |
| `server/game.js` | Game rules: turns, hints, scoring, kicking, settings |
| `server/words.js` | The built-in word list |
| `server/filter.js` | Name and chat clean-up, including the swear filter |

The server decides everything that matters: who draws, the secret word, timers and points. The word is only ever sent to the drawer and to players who have guessed it.

## Safety

- Names and chat pass through a swear filter. Messages that give away the word are blocked.
- Public rooms can vote a player out. In private rooms the host can remove players. Removed players can't rejoin that room.
- Each address can open a limited number of connections, and chat, drawing and joining are rate-limited.
