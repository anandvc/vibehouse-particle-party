import './styles.css';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { io } from 'socket.io-client';
import QRCode from 'qrcode';
import { createIcons, Disc3, Radio, RadioTower, Sparkles, Sun, Users, Waves, Zap } from 'lucide';

const lucideIcons = { Disc3, Radio, RadioTower, Sparkles, Sun, Users, Waves, Zap };

createIcons({ icons: lucideIcons });

let socket = null;
const canvas = document.querySelector('#stage');
const connectionStatus = document.querySelector('#connectionStatus');
const guestCount = document.querySelector('#guestCount');
const guestList = document.querySelector('#guestList');
const recentPulse = document.querySelector('#recentPulse');
const joinUrl = document.querySelector('#joinUrl');
const qrCanvas = document.querySelector('#qrCanvas');
const joinForm = document.querySelector('#joinForm');
const nameInput = document.querySelector('#nameInput');
const swatches = [...document.querySelectorAll('.swatch')];
const pulseButtons = [...document.querySelectorAll('.pulse-action')];
const modeTabs = [...document.querySelectorAll('.mode-tab')];

const isTouch = matchMedia('(pointer: coarse)').matches;
const processorCount = navigator.hardwareConcurrency || 8;
const particleCount = isTouch ? 3600 : processorCount >= 8 ? 6800 : 5200;
const palette = ['#5eead4', '#f97316', '#a78bfa', '#f43f5e', '#22c55e', '#38bdf8', '#facc15'];
const modeIndex = {
  nebula: 0,
  bloom: 1,
  orbit: 2,
  comet: 3
};

let selectedColor = localStorage.getItem('vibehouse-color') || palette[Math.floor(Math.random() * palette.length)];
let localGuest = null;
let participants = [];
let activeMode = 'nebula';
let roomEnergy = 0.35;
let targetEnergy = 0.35;
let pointer = { x: 0, y: 0, active: false };
let lastTap = { x: 0, y: 0 };
let pulseCooldown = 0;
const pulses = [];
const toastQueue = [];

swatches.forEach((button) => {
  const color = button.dataset.color;
  button.classList.toggle('active', color === selectedColor);
  button.addEventListener('click', () => {
    selectedColor = color;
    localStorage.setItem('vibehouse-color', selectedColor);
    swatches.forEach((swatch) => swatch.classList.toggle('active', swatch === button));
  });
});

function hexToRgb(hex) {
  const value = hex.replace('#', '');
  const parsed = Number.parseInt(value, 16);
  return {
    r: ((parsed >> 16) & 255) / 255,
    g: ((parsed >> 8) & 255) / 255,
    b: (parsed & 255) / 255
  };
}

function setConnection(text, connected) {
  connectionStatus.classList.toggle('online', connected);
  connectionStatus.innerHTML = `<i data-lucide="${connected ? 'radio-tower' : 'radio'}"></i>${text}`;
  createIcons({ icons: lucideIcons });
}

function cleanClientName(value) {
  const fallback = `Guest ${Math.floor(Math.random() * 90) + 10}`;
  return String(value || fallback)
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 18) || fallback;
}

function createLocalGuest(payload = {}) {
  localGuest = {
    id: 'local',
    name: cleanClientName(payload.name),
    color: payload.color || selectedColor,
    vibe: payload.vibe || 'spark',
    joinedAt: Date.now()
  };
  participants = [localGuest];
  renderGuests();
  return localGuest;
}

function enterSoloMode() {
  setConnection('Solo', false);
  if (!localGuest) {
    createLocalGuest({
      name: localStorage.getItem('vibehouse-name') || '',
      color: selectedColor
    });
  }
}

function renderGuests() {
  guestCount.textContent = String(participants.length);
  guestList.innerHTML = '';

  for (const participant of participants.slice(0, 12)) {
    const item = document.createElement('div');
    item.className = 'guest-chip';
    item.innerHTML = `
      <span class="guest-dot" style="--guest-color: ${participant.color}"></span>
      <span>${participant.name}</span>
    `;
    guestList.append(item);
  }
}

async function renderNetworkLink() {
  try {
    const response = await fetch('/api/network');
    if (!response.ok) throw new Error('Realtime endpoint unavailable');
    const data = await response.json();
    const currentHost = window.location.host;
    const lanUrl = data.urls.find((url) => !url.includes('localhost')) || `${window.location.protocol}//${currentHost}`;
    joinUrl.textContent = lanUrl.replace(/^https?:\/\//, '');
    await QRCode.toCanvas(qrCanvas, lanUrl, {
      margin: 1,
      width: 132,
      color: {
        dark: '#0b0b0f',
        light: '#f8fafc'
      }
    });
    return true;
  } catch {
    const fallback = window.location.href;
    joinUrl.textContent = fallback.replace(/^https?:\/\//, '');
    await QRCode.toCanvas(qrCanvas, fallback, { margin: 1, width: 132 });
    return false;
  }
}

const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  alpha: true,
  powerPreference: 'high-performance'
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.18;

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x050507, 0.032);

const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.1, 140);
camera.position.set(0, 4.4, 18);

const renderScene = new RenderPass(scene, camera);
const bloomPass = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 1.45, 0.65, 0.04);
const composer = new EffectComposer(renderer);
composer.addPass(renderScene);
composer.addPass(bloomPass);

const ambient = new THREE.AmbientLight(0xffffff, 0.5);
scene.add(ambient);

const keyLight = new THREE.PointLight(0x66fff0, 18, 48);
keyLight.position.set(-8, 8, 10);
scene.add(keyLight);

const flareLight = new THREE.PointLight(0xff5f7d, 16, 44);
flareLight.position.set(7, -4, 8);
scene.add(flareLight);

const starGeometry = new THREE.BufferGeometry();
const starPositions = new Float32Array(1400 * 3);
const starColors = new Float32Array(1400 * 3);
for (let index = 0; index < 1400; index += 1) {
  const radius = 34 + Math.random() * 48;
  const theta = Math.random() * Math.PI * 2;
  const phi = Math.acos(2 * Math.random() - 1);
  starPositions[index * 3] = radius * Math.sin(phi) * Math.cos(theta);
  starPositions[index * 3 + 1] = radius * Math.cos(phi) * 0.58;
  starPositions[index * 3 + 2] = radius * Math.sin(phi) * Math.sin(theta);
  const color = new THREE.Color(palette[index % palette.length]);
  starColors[index * 3] = color.r * 0.7;
  starColors[index * 3 + 1] = color.g * 0.7;
  starColors[index * 3 + 2] = color.b * 0.7;
}
starGeometry.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
starGeometry.setAttribute('color', new THREE.BufferAttribute(starColors, 3));
const starMaterial = new THREE.PointsMaterial({
  size: 0.045,
  vertexColors: true,
  transparent: true,
  opacity: 0.42,
  depthWrite: false,
  blending: THREE.AdditiveBlending
});
const starField = new THREE.Points(starGeometry, starMaterial);
scene.add(starField);

const particleGeometry = new THREE.BufferGeometry();
const positions = new Float32Array(particleCount * 3);
const colors = new Float32Array(particleCount * 3);
const sizes = new Float32Array(particleCount);
const seeds = [];
const baseColor = new THREE.Color();

for (let index = 0; index < particleCount; index += 1) {
  const lane = index / particleCount;
  const ring = Math.sqrt(lane);
  const angle = lane * Math.PI * 28 + Math.random() * 0.7;
  const radius = 1.8 + ring * 8.8 + Math.random() * 0.7;
  const height = (Math.random() - 0.5) * (5.4 + ring * 5.2);
  const shell = Math.random();
  const speed = 0.18 + Math.random() * 0.75;
  const drift = Math.random() * Math.PI * 2;
  const color = palette[index % palette.length];
  baseColor.set(color);

  seeds.push({ lane, ring, angle, radius, height, shell, speed, drift, r: baseColor.r, g: baseColor.g, b: baseColor.b });
  positions[index * 3] = Math.cos(angle) * radius;
  positions[index * 3 + 1] = height;
  positions[index * 3 + 2] = Math.sin(angle) * radius;
  colors[index * 3] = baseColor.r;
  colors[index * 3 + 1] = baseColor.g;
  colors[index * 3 + 2] = baseColor.b;
  sizes[index] = 0.11 + Math.random() * 0.34;
}

particleGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
particleGeometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
particleGeometry.setAttribute('size', new THREE.BufferAttribute(sizes, 1));

const particleMaterial = new THREE.ShaderMaterial({
  uniforms: {
    uPixelRatio: { value: Math.min(window.devicePixelRatio, 2) },
    uTime: { value: 0 },
    uEnergy: { value: roomEnergy }
  },
  vertexShader: `
    attribute float size;
    varying vec3 vColor;
    uniform float uPixelRatio;
    uniform float uEnergy;

    void main() {
      vColor = color;
      vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
      float depthScale = 1.0 / max(0.12, -mvPosition.z);
      gl_PointSize = size * (58.0 + uEnergy * 52.0) * uPixelRatio * depthScale;
      gl_Position = projectionMatrix * mvPosition;
    }
  `,
  fragmentShader: `
    varying vec3 vColor;

    void main() {
      vec2 uv = gl_PointCoord - 0.5;
      float distanceToCenter = length(uv);
      float core = smoothstep(0.5, 0.02, distanceToCenter);
      float halo = smoothstep(0.5, 0.16, distanceToCenter) * 0.42;
      gl_FragColor = vec4(vColor * (core + halo), core + halo);
    }
  `,
  vertexColors: true,
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending
});

const particleCloud = new THREE.Points(particleGeometry, particleMaterial);
scene.add(particleCloud);

const ribbonGroup = new THREE.Group();
scene.add(ribbonGroup);

const avatarGroup = new THREE.Group();
scene.add(avatarGroup);
const avatars = new Map();

function createAvatar(participant) {
  const group = new THREE.Group();
  const color = new THREE.Color(participant.color);
  const body = new THREE.Mesh(
    new THREE.SphereGeometry(0.18, 20, 20),
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending
    })
  );
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.36, 0.012, 8, 52),
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.7,
      blending: THREE.AdditiveBlending
    })
  );
  ring.rotation.x = Math.PI / 2;
  group.add(body, ring);
  avatarGroup.add(group);
  avatars.set(participant.id, group);
  return group;
}

function updateAvatars(time) {
  const liveIds = new Set(participants.map((participant) => participant.id));

  for (const [id, group] of avatars.entries()) {
    if (!liveIds.has(id)) {
      avatarGroup.remove(group);
      avatars.delete(id);
    }
  }

  participants.forEach((participant, index) => {
    const group = avatars.get(participant.id) || createAvatar(participant);
    const angle = time * 0.18 + index * ((Math.PI * 2) / Math.max(1, participants.length));
    const radius = 7.5 + Math.sin(time * 0.4 + index) * 0.7;
    group.position.set(Math.cos(angle) * radius, 3.9 + Math.sin(angle * 1.8) * 0.85, Math.sin(angle) * radius);
    group.rotation.z += 0.015;
    group.rotation.y += 0.018;
  });
}

function makeRibbon(color, power) {
  const curve = new THREE.CatmullRomCurve3(
    Array.from({ length: 7 }, (_, index) => {
      const step = index / 6;
      const angle = step * Math.PI * 2 + Math.random() * 0.6;
      return new THREE.Vector3(
        Math.cos(angle) * (1.8 + step * 8.5),
        (Math.random() - 0.5) * 5.5,
        Math.sin(angle) * (1.8 + step * 8.5)
      );
    })
  );
  const geometry = new THREE.TubeGeometry(curve, 90, 0.018 + power * 0.012, 8, false);
  const material = new THREE.MeshBasicMaterial({
    color: new THREE.Color(color),
    transparent: true,
    opacity: 0.88,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.userData.createdAt = performance.now();
  ribbonGroup.add(mesh);
}

function addPulse(payload) {
  const color = payload.color || selectedColor;
  pulses.push({
    x: payload.x || 0,
    y: payload.y || 0,
    power: payload.power || 1,
    color,
    colorRgb: hexToRgb(color),
    createdAt: performance.now(),
    name: payload.name || 'Guest',
    vibe: payload.vibe || 'spark'
  });
  targetEnergy = Math.min(1, targetEnergy + 0.18 * (payload.power || 1));
  makeRibbon(color, payload.power || 1);
  recentPulse.textContent = `${payload.name || 'Someone'} sent a ${payload.vibe || 'spark'} pulse`;
  toastQueue.unshift({ text: recentPulse.textContent, color, createdAt: performance.now() });
  toastQueue.length = Math.min(toastQueue.length, 5);
}

function emitPulse(vibe = 'spark', power = 1) {
  if (pulseCooldown > 0) return;
  pulseCooldown = 120;
  const payload = {
    x: lastTap.x || pointer.x || 0,
    y: lastTap.y || pointer.y || 0,
    power,
    color: selectedColor,
    vibe
  };

  if (socket?.connected) {
    socket.emit('guest:pulse', payload);
  } else {
    const guest = localGuest || createLocalGuest({ color: selectedColor });
    addPulse({ ...payload, name: guest.name });
  }
}

function setMode(mode) {
  activeMode = mode;
  modeTabs.forEach((tab) => tab.classList.toggle('active', tab.dataset.mode === mode));
}

function isControlTarget(target) {
  return target instanceof Element && Boolean(target.closest('button, input, label, .join-panel, .topbar'));
}

function joinParty(event) {
  event.preventDefault();
  const name = nameInput.value || localStorage.getItem('vibehouse-name') || '';
  localStorage.setItem('vibehouse-name', name);
  if (socket?.connected) {
    socket.emit('guest:join', {
      name,
      color: selectedColor,
      vibe: 'spark'
    });
  } else {
    const guest = createLocalGuest({ name, color: selectedColor, vibe: 'spark' });
    recentPulse.textContent = `${guest.name} joined the room`;
  }
  joinForm.classList.add('joined');
}

joinForm.addEventListener('submit', joinParty);
nameInput.value = localStorage.getItem('vibehouse-name') || '';

pulseButtons.forEach((button) => {
  button.addEventListener('click', () => {
    const vibe = button.dataset.vibe;
    const power = Number(button.dataset.power || 1);
    emitPulse(vibe, power);
  });
});

modeTabs.forEach((button) => {
  button.addEventListener('click', () => {
    setMode(button.dataset.mode);
    if (socket?.connected) {
      socket.emit('room:mode', button.dataset.mode);
    }
  });
});

window.addEventListener('pointermove', (event) => {
  pointer = {
    x: (event.clientX / window.innerWidth) * 2 - 1,
    y: -((event.clientY / window.innerHeight) * 2 - 1),
    active: true
  };
});

window.addEventListener('pointerdown', (event) => {
  if (isControlTarget(event.target)) return;
  lastTap = {
    x: (event.clientX / window.innerWidth) * 2 - 1,
    y: -((event.clientY / window.innerHeight) * 2 - 1)
  };
  emitPulse('tap', event.pointerType === 'touch' ? 1.05 : 0.7);
});

window.addEventListener('keydown', (event) => {
  if (event.code === 'Space') {
    event.preventDefault();
    emitPulse('drop', 1.55);
  }
  if (event.key >= '1' && event.key <= '4') {
    const mode = ['nebula', 'bloom', 'orbit', 'comet'][Number(event.key) - 1];
    setMode(mode);
    if (socket?.connected) {
      socket.emit('room:mode', mode);
    }
  }
});

function startRealtime() {
  if (socket) return;
  socket = io({
    reconnectionAttempts: 5,
    timeout: 2500
  });

  socket.on('connect', () => {
    setConnection('Live', true);
    socket.emit('guest:join', {
      name: localStorage.getItem('vibehouse-name') || '',
      color: selectedColor,
      vibe: 'spark'
    });
  });

  socket.on('connect_error', () => {
    if (!socket?.connected) {
      enterSoloMode();
    }
  });

  socket.on('disconnect', () => {
    setConnection('Offline', false);
  });

  socket.on('guest:ready', (guest) => {
    localGuest = guest;
  });

  socket.on('guest:joined', (guest) => {
    recentPulse.textContent = `${guest.name} joined the room`;
  });

  socket.on('room:state', (state) => {
    participants = state.participants || [];
    targetEnergy = state.energy ?? targetEnergy;
    if (state.mode) setMode(state.mode);
    renderGuests();
  });

  socket.on('room:pulse', addPulse);
  socket.on('room:mode', setMode);
  socket.on('room:energy', (energy) => {
    targetEnergy = energy;
  });
}


window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setSize(window.innerWidth, window.innerHeight);
  bloomPass.setSize(window.innerWidth, window.innerHeight);
  particleMaterial.uniforms.uPixelRatio.value = Math.min(window.devicePixelRatio, 2);
});

function computeParticle(seed, index, time, energy, mode) {
  const baseAngle = seed.angle + time * seed.speed * (0.45 + energy);
  const wave = Math.sin(time * 0.8 + seed.drift + seed.ring * 8);
  let radius = seed.radius + wave * (0.5 + energy * 1.1);
  let y = seed.height + Math.sin(baseAngle * 1.7 + time) * (0.45 + seed.shell * energy);
  let angle = baseAngle;

  if (mode === 'bloom') {
    const bloom = 1 + Math.sin(time * 0.9 + seed.ring * 12) * 0.18 + energy * 0.58;
    radius = (2.3 + seed.ring * 9.7) * bloom;
    y = Math.sin(seed.drift + time * 0.75) * (2 + seed.ring * 5.5) * bloom;
    angle += Math.sin(time + seed.ring * 10) * 0.38;
  }

  if (mode === 'orbit') {
    const orbit = 5 + seed.ring * 6;
    radius = orbit + Math.sin(time * 1.4 + seed.drift) * (0.8 + energy * 1.3);
    y = Math.sin(angle * 2.8 + time * 1.2) * (1.2 + seed.shell * 3.6);
    angle = seed.angle + time * (0.65 + seed.shell * 0.8);
  }

  if (mode === 'comet') {
    const sweep = (seed.lane * 18 + time * 0.9) % 1;
    radius = 2.8 + sweep * 12.8;
    angle = seed.angle + sweep * Math.PI * 3.6 + time * 0.55;
    y = (0.5 - sweep) * 8 + Math.sin(time * 2 + seed.drift) * 1.2;
  }

  let x = Math.cos(angle) * radius;
  let z = Math.sin(angle) * radius;

  const pointerInfluence = pointer.active ? 0.22 : 0;
  if (pointerInfluence > 0) {
    const px = pointer.x * 9;
    const py = pointer.y * 5;
    const dx = x - px;
    const dy = y - py;
    const distance = Math.sqrt(dx * dx + dy * dy) + 0.001;
    const force = Math.max(0, 1 - distance / 7) * pointerInfluence;
    x += (dx / distance) * force * 2.6;
    y += (dy / distance) * force * 1.9;
    z += Math.sin(distance + time * 3) * force * 2.8;
  }

  let red = seed.r;
  let green = seed.g;
  let blue = seed.b;
  let brightness = 0.62 + energy * 0.72 + seed.shell * 0.28;

  for (let pulseIndex = pulses.length - 1; pulseIndex >= 0; pulseIndex -= 1) {
    const pulse = pulses[pulseIndex];
    const age = (performance.now() - pulse.createdAt) / 1000;
    if (age > 2.45) {
      pulses.splice(pulseIndex, 1);
      continue;
    }
    const originX = pulse.x * 8.5;
    const originY = pulse.y * 5.5;
    const dx = x - originX;
    const dy = y - originY;
    const dz = z * 0.35;
    const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
    const ring = age * (7.2 + pulse.power * 3.5);
    const impact = Math.exp(-Math.pow(distance - ring, 2) / (2.4 + pulse.power * 1.8)) * (1 - age / 2.45) * pulse.power;
    if (impact > 0.002) {
      const safeDistance = distance || 1;
      x += (dx / safeDistance) * impact * 2.6;
      y += (dy / safeDistance) * impact * 2;
      z += (dz / safeDistance + 0.2) * impact * 3.4;
      brightness += impact * 1.65;
      const blend = Math.min(0.82, impact * 1.15);
      red += (pulse.colorRgb.r - red) * blend;
      green += (pulse.colorRgb.g - green) * blend;
      blue += (pulse.colorRgb.b - blue) * blend;
    }
  }

  const offset = index * 3;
  positions[offset] = x;
  positions[offset + 1] = y;
  positions[offset + 2] = z;
  colors[offset] = Math.min(1.5, red * brightness);
  colors[offset + 1] = Math.min(1.5, green * brightness);
  colors[offset + 2] = Math.min(1.5, blue * brightness);
}

function animate(now) {
  const time = now / 1000;
  pulseCooldown = Math.max(0, pulseCooldown - 16);
  roomEnergy += (targetEnergy - roomEnergy) * 0.045;
  roomEnergy = Math.max(0.2, roomEnergy * 0.998);
  targetEnergy = Math.max(0.24, targetEnergy * 0.997);

  particleMaterial.uniforms.uTime.value = time;
  particleMaterial.uniforms.uEnergy.value = roomEnergy;
  bloomPass.strength = 1.15 + roomEnergy * 1.25;
  bloomPass.radius = 0.45 + roomEnergy * 0.25;

  const mode = activeMode || 'nebula';
  for (let index = 0; index < particleCount; index += 1) {
    computeParticle(seeds[index], index, time, roomEnergy, mode);
  }

  particleGeometry.attributes.position.needsUpdate = true;
  particleGeometry.attributes.color.needsUpdate = true;

  particleCloud.rotation.y = Math.sin(time * 0.18) * 0.15 + modeIndex[mode] * 0.018;
  particleCloud.rotation.x = Math.sin(time * 0.12) * 0.05;
  starField.rotation.y = time * 0.012;
  avatarGroup.rotation.y = time * 0.05;
  updateAvatars(time);

  camera.position.x += ((pointer.x || 0) * 1.2 - camera.position.x) * 0.025;
  camera.position.y += (4.2 + (pointer.y || 0) * 0.6 - camera.position.y) * 0.025;
  camera.lookAt(0, 0, 0);

  for (const ribbon of [...ribbonGroup.children]) {
    const age = (performance.now() - ribbon.userData.createdAt) / 1000;
    ribbon.material.opacity = Math.max(0, 0.88 * (1 - age / 1.45));
    ribbon.rotation.y += 0.018;
    ribbon.rotation.x += 0.006;
    if (age > 1.45) {
      ribbon.geometry.dispose();
      ribbon.material.dispose();
      ribbonGroup.remove(ribbon);
    }
  }

  keyLight.intensity = 12 + roomEnergy * 28;
  flareLight.intensity = 10 + roomEnergy * 26;
  composer.render();
  requestAnimationFrame(animate);
}

renderGuests();
setConnection('Connecting', false);
renderNetworkLink().then((canUseRealtime) => {
  if (canUseRealtime) {
    startRealtime();
  } else {
    enterSoloMode();
  }
});
requestAnimationFrame(animate);
