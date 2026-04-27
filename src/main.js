// ============================================================
// main.js — Scene, camera, renderer, post-processing, render loop
// ============================================================
import * as THREE from 'three';
import { ExplosionSim } from './ExplosionSim.js';
import { PostProcess } from './PostProcess.js';
import './style.css';

// ---- Renderer ----
const canvas = document.getElementById('canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setClearColor(0x0a0a0f);

// ---- Scene ----
const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x0a0a0f, 0.003);

// ---- Camera ----
const camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.1, 600);
camera.position.set(22, 10, 32);
camera.lookAt(0, 10, 0);

// ---- Post-processing (Sobel outlines + bloom) ----
let postProcess = null;
try {
  postProcess = new PostProcess(renderer, window.innerWidth, window.innerHeight);
} catch (e) {
  console.warn('Post-processing init failed, falling back:', e);
}

// ---- Explosion simulation ----
const explosion = new ExplosionSim(scene);
window.__explosion = explosion; // debug

// ---- HUD ----
const timeDisplay = document.getElementById('time-display');
const restartBtn = document.getElementById('restart-btn');
const fpsDisplay = document.getElementById('fps-display');
restartBtn.addEventListener('click', () => explosion.reset());

// ---- Clock ----
const clock = new THREE.Clock();
let frameCount = 0, fpsTime = 0;

const camBase = new THREE.Vector3(22, 10, 32);
const camLook = new THREE.Vector3(0, 10, 0);

// ---- Flash overlay (DOM-based for compatibility) ----
const flashEl = document.createElement('div');
flashEl.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;background:white;pointer-events:none;opacity:0;z-index:5;transition:none;';
document.body.appendChild(flashEl);

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  explosion.update(dt);
  const t = explosion.time;

  // Camera: slow pull-back + rise tracking the mushroom cloud
  const pull = 1 + Math.min(t * 0.010, 0.18);
  camera.position.x = camBase.x * pull;
  camera.position.y = camBase.y + Math.min(t * 0.30, 8);
  camera.position.z = camBase.z * pull;
  camLook.y = 10 + Math.min(t * 0.90, 18); // follows cap to world-y ≈ 28
  camera.lookAt(camLook);

  // Flash overlay
  flashEl.style.opacity = explosion.getFlashAlpha();

  // Render with post-processing (Sobel outlines + bloom)
  if (postProcess) {
    postProcess.render(scene, camera, explosion.getFlashAlpha());
  } else {
    renderer.render(scene, camera);
  }

  // HUD
  timeDisplay.textContent = `T+ ${t.toFixed(2)}s`;
  frameCount++;
  fpsTime += dt;
  if (fpsTime >= 1) {
    if (fpsDisplay) fpsDisplay.textContent = `${Math.round(frameCount / fpsTime)} FPS`;
    frameCount = 0; fpsTime = 0;
  }
}
animate();

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  if (postProcess) postProcess.resize(window.innerWidth, window.innerHeight);
});
