// ============================================================
// ExplosionSim.js — Fluid Sim + Three.js MarchingCubes + Cel-Shading
// ============================================================
import * as THREE from 'three';
import { MarchingCubes } from 'three/addons/objects/MarchingCubes.js';
import { FluidSolver } from './FluidSolver.js';
import { shockwaveVert, shockwaveFrag } from './shaders.js';

const LIGHT_DIR = new THREE.Vector3(0.5, 0.8, 0.3).normalize();
const clamp01 = t => Math.max(0, Math.min(1, t));
const remap = (t, a, b) => clamp01((t - a) / (b - a));
const easeOutCubic = t => { t = clamp01(t); return 1 - Math.pow(1 - t, 3); };

export class ExplosionSim {
  constructor(scene) {
    this.scene = scene;
    this.time = 0;
    this.N = 64;
    this.solver = new FluidSolver(this.N);
    this.detonated = false;
    this.simStepsPerFrame = 2;
    this.globalTemp = 1.0; // overall temperature for coloring

    this._createExplosionMesh();
    this._createGround();
    this._createShockwave();
  }

  _createExplosionMesh() {
    // Use Three.js built-in MarchingCubes — handles tables + meshing internally
    this.celMat = new THREE.MeshPhongMaterial({
      color: 0xff8800,
      specular: 0x222222,
      shininess: 5,
      flatShading: true,
      side: THREE.DoubleSide,
    });

    // Custom shader material for cel-shading with height-based coloring
    this.celMat = new THREE.ShaderMaterial({
      vertexShader: /* glsl */ `
        varying vec3 vNormal;
        varying vec3 vWorldPos;
        void main() {
          vNormal = normalize(normalMatrix * normal);
          vWorldPos = (modelMatrix * vec4(position, 1.0)).xyz;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uLightDir;
        uniform float uGlobalTemp;

        varying vec3 vNormal;
        varying vec3 vWorldPos;

        void main() {
          vec3 norm = normalize(vNormal);
          float NdotL = max(0.0, dot(norm, normalize(uLightDir)));
          // 3-step cel-shading quantization
          float stepped = floor(NdotL * 3.0 + 0.5) / 3.0;

          // Height-based + global temperature color ramp (world Y 0..40)
          float h = clamp(vWorldPos.y / 38.0, 0.0, 1.0);
          float t = clamp(uGlobalTemp * (0.5 + 0.5 * h), 0.0, 1.0);

          // Smooth color transitions
          vec3 cCool = vec3(0.12, 0.10, 0.09);
          vec3 cSmoke = vec3(0.2, 0.16, 0.13);
          vec3 cDarkFire = vec3(0.65, 0.22, 0.05);
          vec3 cFire = vec3(0.85, 0.28, 0.05);
          vec3 cYellow = vec3(1.0, 0.75, 0.2);
          vec3 cWhite = vec3(1.0, 1.0, 0.92);

          vec3 c = mix(cCool, cSmoke, smoothstep(0.0, 0.15, t));
          c = mix(c, cDarkFire, smoothstep(0.15, 0.3, t));
          c = mix(c, cFire, smoothstep(0.3, 0.45, t));
          c = mix(c, cYellow, smoothstep(0.45, 0.8, t));
          c = mix(c, cWhite, smoothstep(0.8, 1.0, t));

          float emissive = smoothstep(0.4, 1.0, t) * 0.5;
          vec3 color = c * (0.3 + 0.7 * stepped) + c * emissive;

          // Fresnel Rim Light
          float rim = pow(1.0 - max(0.0, dot(norm, normalize(-vWorldPos))), 3.0);
          color += vec3(0.15, 0.12, 0.08) * rim;

          gl_FragColor = vec4(color, 1.0);
        }
      `,
      uniforms: {
        uLightDir: { value: LIGHT_DIR },
        uGlobalTemp: { value: 1.0 },
      },
      side: THREE.DoubleSide,
    });

    this.mc = new MarchingCubes(this.N, this.celMat, false, false, 200000);
    this.mc.isolation = 0.14;
    // Non-square: 16 wide × 40 tall — world Y goes 0 → 40 (grid bottom = ground)
    this.mc.scale.set(8, 20, 8);
    this.mc.position.set(0, 20, 0);
    this.scene.add(this.mc);
  }

  _createGround() {
    const geo = new THREE.PlaneGeometry(200, 200);
    this.groundMat = new THREE.ShaderMaterial({
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        uniform float uFlash;
        void main() {
          vec2 grid = abs(fract(vUv * 40.0 - 0.5) - 0.5);
          float line = min(grid.x, grid.y);
          float gridAlpha = 1.0 - smoothstep(0.0, 0.05, line);
          vec3 base = vec3(0.06, 0.06, 0.07);
          vec3 gridColor = vec3(0.12, 0.11, 0.13);
          vec3 color = mix(base, gridColor, gridAlpha * 0.5);
          color += vec3(1.0, 0.9, 0.7) * uFlash * 0.5;
          gl_FragColor = vec4(color, 1.0);
        }
      `,
      uniforms: { uFlash: { value: 0 } },
    });
    const mesh = new THREE.Mesh(geo, this.groundMat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = -0.1;
    this.scene.add(mesh);
  }

  _createShockwave() {
    const geo = new THREE.TorusGeometry(1, 0.1, 6, 64);
    this.shockwaveMat = new THREE.ShaderMaterial({
      vertexShader: shockwaveVert,
      fragmentShader: shockwaveFrag,
      uniforms: { uAlpha: { value: 0 } },
      transparent: true, depthWrite: false,
    });
    this.shockwave = new THREE.Mesh(geo, this.shockwaveMat);
    this.shockwave.rotation.x = -Math.PI / 2;
    this.shockwave.position.y = 0.05;
    this.shockwave.visible = false;
    this.shockwave.layers.set(1);
    this.scene.add(this.shockwave);
  }

  update(dt) {
    this.time += dt;
    const t = this.time;

    this._updateTimeline(t);

    for (let i = 0; i < this.simStepsPerFrame; i++) {
      this.solver.step();
    }

    this._updateMCField();
    this._updateShockwave(t);
    this._updateGround(t);
  }

  _updateTimeline(t) {
    const s = this.solver, N = this.N;

    // Detonation — narrow initial fireball near ground
    if (!this.detonated && t > 0.05) {
      this.detonated = true;
      s.injectSphere(N / 2, N * 0.08, N / 2, N * 0.09, 80, 40);
    }

    // Sustained narrow stem injection at base
    if (t > 0.1 && t < 4.5) {
      const strength = (1 - remap(t, 0.1, 4.5)) * 22;
      s.injectSphere(N / 2, N * 0.07, N / 2, N * 0.05, strength, strength * 0.4);
    }

    // Nachlauf-Stem (Mushroom stem injection)
    if (t > 1.0 && t < 4.0) {
      const stemStrength = (1 - remap(t, 1.0, 4.0)) * 5;
      s.injectSphere(N / 2, N * 0.05, N / 2, N * 0.04, stemStrength, stemStrength * 0.6);
    }

    // Physics parameters
    s.buoyancyAlpha = 6 + 6 * clamp01(remap(t, 0, 2));

    const vp = remap(t, 2.0, 6.0);
    s.vortexStrength = easeOutCubic(vp) * 8.0;
    s.vortexRadius = N * (0.1 + easeOutCubic(vp) * 0.15);

    // Entrainment: inward pull creates narrow stem below the cap
    s.entrainStrength = t > 1.0 ? Math.min(3.0, (t - 1.0) * 1.2) : 0;

    s.turbulenceStrength = 0.8 + 1.5 * clamp01(remap(t, 0.5, 3.0));
    s.cooling = 0.998 - remap(t, 5, 20) * 0.008;

    // Global temperature for coloring
    this.globalTemp = 1.0 - remap(t, 1.0, 14.0) * 0.86;
    this.celMat.uniforms.uGlobalTemp.value = this.globalTemp;
  }

  _updateMCField() {
    const g = this.solver.grid;
    const N = this.N;
    const mc = this.mc;

    // Zero the field (don't use mc.reset() — it also clears palette)
    mc.field.fill(0);

    // Three.js MC: field < isolation → inside surface
    // Density values are small (~0.01-0.1 range)
    // field = baseline - density * scale → when density is high, field < isolation (80)
    const scale = 50000;
    const baseline = 82;
    const N2 = N * N;
    for (let z = 0; z < N; z++)
    for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const srcIdx = x + y * N + z * N2;
      const dstIdx = N2 * z + N * y + x;
      mc.field[dstIdx] = baseline - g.density[srcIdx] * scale;
    }

    // CRITICAL: call update() to run the polygonization
    mc.update();
  }

  _updateShockwave(t) {
    const progress = remap(t, 0.1, 3.0);
    const eased = easeOutCubic(progress);
    const scale = 0.5 + eased * 22;
    this.shockwave.scale.set(scale, scale, scale);
    this.shockwaveMat.uniforms.uAlpha.value = (1 - eased * eased) * (t > 0.1 ? 1 : 0) * 0.5;
    this.shockwave.visible = t > 0.1 && t < 3.0;
  }

  _updateGround(t) {
    this.groundMat.uniforms.uFlash.value = t < 0.5 ? Math.max(0, 1 - t * 5) : 0;
  }

  getFlashAlpha(t) {
    if (t === undefined) t = this.time;
    if (t < 0.05) return clamp01(t / 0.05);
    if (t < 0.8) return Math.exp(-(t - 0.05) * 5);
    return 0;
  }

  reset() {
    this.time = 0;
    this.detonated = false;
    this.solver = new FluidSolver(this.N);
    this.mc.reset();
  }
}
