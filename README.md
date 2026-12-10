# ATEM Multi-Switcher

A web app that finds every Blackmagic Design ATEM switcher on your network and lets you jump into any of them by IP and switch live from a browser. You can keep several switchers open at once in tabs.

![Control panel](screenshot.png)

Built on [`atem-connection`](https://github.com/Sofie-Automation/sofie-atem-connection), the open-source library that speaks the same UDP protocol (port 9910) as ATEM Software Control.

## Run it

You need Node.js 18 or newer on a machine on the **same network as the switchers**.

```bash
npm install
npm start
```

Open <http://localhost:3000>, or `http://<that-machine's-ip>:3000` from any phone, tablet or laptop on the LAN.

## Use it from GitHub Pages

The control panel is also published at **<https://officialrrated1231-code.github.io/atem/>**.

GitHub Pages can only host the page itself. A browser can't reach an ATEM directly, so the page still needs the bridge (`npm start` above) running on a computer on the switchers' network:

- **Bridge on the same computer as the browser:** open the Pages URL. It connects to `localhost:3000` automatically. Chrome and Edge may first ask to let the site "access other apps and services on this device"; allow it.
- **Another device, such as an iPad:** open `http://<bridge-ip>:3000` instead. An `https://` page isn't allowed to open an unencrypted connection to another machine on your network.
- **Bridge on a different port:** change the address in the **Bridge** box, or open `…/atem/?bridge=localhost:4000`.

The bridge refuses control from every other website. If you host the page somewhere else, add that site to `ALLOWED_ORIGINS`.

**First-time setup:** in the repository on GitHub, go to **Settings → Pages** and set **Source** to **GitHub Actions**. The workflow in `.github/workflows/pages.yml` then publishes `public/` whenever it changes.

## Bridge settings

Settings, all optional:

| Variable     | Default   | Purpose                                                       |
|--------------|-----------|---------------------------------------------------------------|
| `PORT`       | `3000`    | Web server port                                               |
| `HOST`       | `0.0.0.0` | Interface to listen on (use `127.0.0.1` for this machine only) |
| `ATEM_HOSTS` | (none)    | Comma-separated IPs that always appear, e.g. `10.0.0.50,10.0.0.51` |
| `ALLOWED_ORIGINS` | `https://officialrrated1231-code.github.io` | Other websites allowed to control this bridge, comma-separated |

## How switchers are found

1. **Bonjour/mDNS**: ATEMs advertise themselves as `_blackmagic._tcp` services.
2. **UDP sweep**: at startup, and whenever you press **Scan**, the server sends the ATEM handshake packet to every address in each local `/24` subnet on port 9910. Anything that answers is listed. Under **Scan another subnet** you can sweep a routed subnet such as `10.0.5`.
3. **By IP**: type any address into **Jump to switcher by IP** to connect straight away.

## Controls

- Program and preview buses for each M/E (with an M/E selector on multi-M/E models)
- CUT, AUTO, T-bar, transition style (Mix/Dip/Wipe/DVE/Sting), mix rate, preview transition
- Fade to black
- Upstream keyers on air, downstream keyers (tie, on air, auto)
- Aux output routing
- Macro run and stop
- Streaming and recording indicators (on models that support them)

Keyboard shortcuts: `1`–`0` set preview to cameras 1–10, `Shift` + number sets program, `Space` cuts, `Enter` runs auto, and `[` / `]` move between open switchers.

## Notes

- An ATEM accepts a limited number of simultaneous control connections (about 5 to 8, depending on model). This app connects only when you open a switcher, and disconnects when you close its tab.
- The server holds one connection per switcher and shares it between every browser that is open, so all operators see the same live state.
- There is no login. Anyone who can reach the bridge's port can switch, so run it only on a trusted production network.
