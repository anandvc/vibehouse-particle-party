# Vibehouse Particle Party

A web-based 3D particle party room built with Three.js, Vite, Express, and Socket.IO.

Guests can join from the QR code on the same Wi-Fi network, pick a color, and send shared pulses into the same live particle field.

## Run Locally

```bash
npm install
npm run dev
```

Open the local URL shown in the terminal. Other devices on the same Wi-Fi network can scan the QR code or open the LAN URL.

## Deploy

```bash
npm run build
vercel deploy -y
```

The Vercel deployment is configured as a static Vite app. Since Vercel does not host persistent Socket.IO WebSocket servers, the public Vercel version runs with a solo browser fallback. The LAN/local server keeps the full multiplayer party-room behavior.
