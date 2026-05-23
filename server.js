import express from 'express';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { Server } from 'socket.io';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const requestedPort = Number(process.env.PORT || 3000);
let activePort = requestedPort;
const isProduction = process.env.NODE_ENV === 'production';

const app = express();
const httpServer = http.createServer(app);
const io = new Server(httpServer, {
  connectionStateRecovery: {
    maxDisconnectionDuration: 20_000
  }
});

const palette = ['#5eead4', '#f97316', '#a78bfa', '#f43f5e', '#22c55e', '#38bdf8', '#facc15'];
const modes = new Set(['nebula', 'bloom', 'orbit', 'comet']);
const participants = new Map();
let activeMode = 'nebula';
let roomEnergy = 0.35;

function getNetworkUrls() {
  const urls = [`http://localhost:${activePort}`];
  const interfaces = os.networkInterfaces();

  for (const addresses of Object.values(interfaces)) {
    for (const address of addresses || []) {
      if (address.family === 'IPv4' && !address.internal) {
        urls.push(`http://${address.address}:${activePort}`);
      }
    }
  }

  return [...new Set(urls)];
}

function cleanName(value) {
  const fallback = `Guest ${Math.floor(Math.random() * 90) + 10}`;
  return String(value || fallback)
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 18) || fallback;
}

function normalizeHex(value, fallback) {
  const text = String(value || '').trim();
  return /^#[0-9a-f]{6}$/i.test(text) ? text : fallback;
}

function publicParticipants() {
  return [...participants.values()].map(({ id, name, color, vibe, joinedAt }) => ({
    id,
    name,
    color,
    vibe,
    joinedAt
  }));
}

function emitRoomState() {
  io.emit('room:state', {
    participants: publicParticipants(),
    mode: activeMode,
    energy: roomEnergy
  });
}

app.get('/api/network', (_request, response) => {
  response.json({
    urls: getNetworkUrls(),
    port: activePort
  });
});

io.on('connection', (socket) => {
  socket.emit('room:state', {
    participants: publicParticipants(),
    mode: activeMode,
    energy: roomEnergy
  });

  socket.on('guest:join', (payload = {}) => {
    const color = normalizeHex(payload.color, palette[participants.size % palette.length]);
    const participant = {
      id: socket.id,
      name: cleanName(payload.name),
      color,
      vibe: String(payload.vibe || 'spark').slice(0, 18),
      joinedAt: Date.now()
    };

    participants.set(socket.id, participant);
    socket.emit('guest:ready', participant);
    io.emit('guest:joined', participant);
    emitRoomState();
  });

  socket.on('guest:pulse', (payload = {}) => {
    const participant = participants.get(socket.id) || {
      id: socket.id,
      name: 'Mystery guest',
      color: palette[Math.floor(Math.random() * palette.length)],
      vibe: 'spark'
    };
    const x = Number.isFinite(payload.x) ? Math.max(-1, Math.min(1, payload.x)) : 0;
    const y = Number.isFinite(payload.y) ? Math.max(-1, Math.min(1, payload.y)) : 0;
    const power = Number.isFinite(payload.power) ? Math.max(0.2, Math.min(1.7, payload.power)) : 0.8;
    const color = normalizeHex(payload.color, participant.color);

    roomEnergy = Math.min(1, roomEnergy + 0.12 * power);
    io.emit('room:pulse', {
      id: `${socket.id}-${Date.now()}`,
      participantId: participant.id,
      name: participant.name,
      color,
      x,
      y,
      power,
      vibe: String(payload.vibe || participant.vibe || 'spark').slice(0, 18),
      createdAt: Date.now()
    });
    emitRoomState();
  });

  socket.on('room:mode', (mode) => {
    if (!modes.has(mode)) return;
    activeMode = mode;
    io.emit('room:mode', activeMode);
  });

  socket.on('disconnect', () => {
    if (participants.delete(socket.id)) {
      emitRoomState();
    }
  });
});

setInterval(() => {
  roomEnergy = Math.max(0.22, roomEnergy * 0.94);
  io.emit('room:energy', roomEnergy);
}, 1800);

if (isProduction) {
  const distPath = path.join(__dirname, 'dist');
  app.use(express.static(distPath));
  app.use((request, response, next) => {
    if (request.method === 'GET' && request.accepts('html')) {
      response.sendFile(path.join(distPath, 'index.html'));
      return;
    }
    next();
  });
} else {
  const vite = await createViteServer({
    server: {
      middlewareMode: true,
      hmr: {
        server: httpServer
      }
    },
    appType: 'spa'
  });
  app.use(vite.middlewares);
}

function announceServer() {
  const urls = getNetworkUrls();
  console.log(`Vibehouse Particle Party running on:`);
  for (const url of urls) {
    console.log(`  ${url}`);
  }
}

function listen(port) {
  activePort = port;
  httpServer.removeListener('listening', announceServer);
  httpServer.once('listening', announceServer);
  httpServer.once('error', (error) => {
    if (error.code === 'EADDRINUSE' && !process.env.PORT && port < requestedPort + 20) {
      console.log(`Port ${port} is busy, trying ${port + 1}...`);
      listen(port + 1);
      return;
    }
    throw error;
  });
  httpServer.listen(port, '0.0.0.0');
}

listen(requestedPort);
