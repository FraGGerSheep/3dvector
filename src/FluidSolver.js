// ============================================================
// FluidSolver.js — 3D Incompressible Navier-Stokes Solver
// Grid-based Eulerian approach with Semi-Lagrangian advection
// ============================================================

// ---- Compact 3D Simplex Noise (CPU) ----
const F3 = 1 / 3, G3 = 1 / 6;
const grad3 = [[1,1,0],[-1,1,0],[1,-1,0],[-1,-1,0],[1,0,1],[-1,0,1],[1,0,-1],[-1,0,-1],[0,1,1],[0,-1,1],[0,1,-1],[0,-1,-1]];
const perm = new Uint8Array(512);
(function initPerm() {
  const p = [];
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) { const j = (i * 16807 + 13) % (i + 1); [p[i], p[j]] = [p[j], p[i]]; }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
})();

export function noise3D(x, y, z) {
  const s = (x + y + z) * F3;
  const i = Math.floor(x + s), j = Math.floor(y + s), k = Math.floor(z + s);
  const t = (i + j + k) * G3;
  const x0 = x - (i - t), y0 = y - (j - t), z0 = z - (k - t);
  let i1, j1, k1, i2, j2, k2;
  if (x0 >= y0) {
    if (y0 >= z0) { i1=1;j1=0;k1=0;i2=1;j2=1;k2=0; }
    else if (x0 >= z0) { i1=1;j1=0;k1=0;i2=1;j2=0;k2=1; }
    else { i1=0;j1=0;k1=1;i2=1;j2=0;k2=1; }
  } else {
    if (y0 < z0) { i1=0;j1=0;k1=1;i2=0;j2=1;k2=1; }
    else if (x0 < z0) { i1=0;j1=1;k1=0;i2=0;j2=1;k2=1; }
    else { i1=0;j1=1;k1=0;i2=1;j2=1;k2=0; }
  }
  const x1=x0-i1+G3, y1=y0-j1+G3, z1=z0-k1+G3;
  const x2=x0-i2+2*G3, y2=y0-j2+2*G3, z2=z0-k2+2*G3;
  const x3=x0-1+3*G3, y3=y0-1+3*G3, z3=z0-1+3*G3;
  const ii=i&255, jj=j&255, kk=k&255;
  const gi0=perm[ii+perm[jj+perm[kk]]]%12;
  const gi1=perm[ii+i1+perm[jj+j1+perm[kk+k1]]]%12;
  const gi2=perm[ii+i2+perm[jj+j2+perm[kk+k2]]]%12;
  const gi3=perm[ii+1+perm[jj+1+perm[kk+1]]]%12;
  let n0=0,n1=0,n2=0,n3=0;
  let t0=0.6-x0*x0-y0*y0-z0*z0; if(t0>0){t0*=t0;n0=t0*t0*(grad3[gi0][0]*x0+grad3[gi0][1]*y0+grad3[gi0][2]*z0);}
  let t1=0.6-x1*x1-y1*y1-z1*z1; if(t1>0){t1*=t1;n1=t1*t1*(grad3[gi1][0]*x1+grad3[gi1][1]*y1+grad3[gi1][2]*z1);}
  let t2=0.6-x2*x2-y2*y2-z2*z2; if(t2>0){t2*=t2;n2=t2*t2*(grad3[gi2][0]*x2+grad3[gi2][1]*y2+grad3[gi2][2]*z2);}
  let t3=0.6-x3*x3-y3*y3-z3*z3; if(t3>0){t3*=t3;n3=t3*t3*(grad3[gi3][0]*x3+grad3[gi3][1]*y3+grad3[gi3][2]*z3);}
  return 32 * (n0+n1+n2+n3);
}

// ---- Fluid Grid ----
export class FluidGrid {
  constructor(N) {
    this.N = N;
    const s = N * N * N;
    this.density = new Float32Array(s);
    this.density0 = new Float32Array(s);
    this.temp = new Float32Array(s);     // temperature
    this.temp0 = new Float32Array(s);
    this.vx = new Float32Array(s);  this.vy = new Float32Array(s);  this.vz = new Float32Array(s);
    this.vx0 = new Float32Array(s); this.vy0 = new Float32Array(s); this.vz0 = new Float32Array(s);
    this.pressure = new Float32Array(s);
    this.divergence = new Float32Array(s);
  }
  idx(x, y, z) { return x + y * this.N + z * this.N * this.N; }
  at(f, x, y, z) {
    const N = this.N;
    x = Math.max(0, Math.min(N - 1, x));
    y = Math.max(0, Math.min(N - 1, y));
    z = Math.max(0, Math.min(N - 1, z));
    return f[this.idx(x, y, z)];
  }
  // Trilinear interpolation
  sample(f, x, y, z) {
    const N = this.N;
    x = Math.max(0.5, Math.min(N - 1.5, x));
    y = Math.max(0.5, Math.min(N - 1.5, y));
    z = Math.max(0.5, Math.min(N - 1.5, z));
    const i0 = Math.floor(x), j0 = Math.floor(y), k0 = Math.floor(z);
    const i1 = i0 + 1, j1 = j0 + 1, k1 = k0 + 1;
    const sx = x - i0, sy = y - j0, sz = z - k0;
    return (1-sz)*((1-sy)*((1-sx)*this.at(f,i0,j0,k0)+sx*this.at(f,i1,j0,k0))
                         +sy*((1-sx)*this.at(f,i0,j1,k0)+sx*this.at(f,i1,j1,k0)))
              +sz*((1-sy)*((1-sx)*this.at(f,i0,j0,k1)+sx*this.at(f,i1,j0,k1))
                         +sy*((1-sx)*this.at(f,i0,j1,k1)+sx*this.at(f,i1,j1,k1)));
  }
}

// ---- Navier-Stokes Solver ----
export class FluidSolver {
  constructor(N = 64) {
    this.N = N;
    this.grid = new FluidGrid(N);
    this.h = 1.0 / N;           // cell size
    this.dt = 0.04;              // smaller timestep for stability
    this.buoyancyAlpha = 5.0;    // moderate buoyancy
    this.ambientTemp = 0.0;
    this.vortexStrength = 0.0;   // set by timeline
    this.vortexCenter = N / 2;   // Y position of vortex ring
    this.vortexRadius = N * 0.25; // major radius of torus
    this.turbulenceStrength = 0.0;
    this.turbulenceTime = 0;
    this.jacobiIters = 15;
    this.cooling = 0.995;        // temperature decay per step
    this.entrainStrength = 0;    // inward pull to form narrow stem
  }

  step() {
    const g = this.grid, N = this.N;

    // Compute density center of mass (Y axis) to dynamically move vortexCenter
    let massY = 0, totalMass = 0;
    for (let k = 1; k < N-1; k++) {
      for (let j = 1; j < N-1; j++) {
        for (let i = 1; i < N-1; i++) {
          const d = g.density[g.idx(i, j, k)];
          if (d > 0.1) {
            massY += j * d;
            totalMass += d;
          }
        }
      }
    }
    if (totalMass > 0) {
      // Smoothly track center of mass
      const targetCenter = massY / totalMass;
      this.vortexCenter = this.vortexCenter * 0.95 + targetCenter * 0.05;
    }

    // Swap buffers
    [g.vx, g.vx0] = [g.vx0, g.vx];
    [g.vy, g.vy0] = [g.vy0, g.vy];
    [g.vz, g.vz0] = [g.vz0, g.vz];
    [g.density, g.density0] = [g.density0, g.density];
    [g.temp, g.temp0] = [g.temp0, g.temp];

    // 1. Add external forces to velocity
    this._addForces(g.vx0, g.vy0, g.vz0);

    // 2. Advect velocity
    this._advect(g.vx, g.vx0, g.vx0, g.vy0, g.vz0);
    this._advect(g.vy, g.vy0, g.vx0, g.vy0, g.vz0);
    this._advect(g.vz, g.vz0, g.vx0, g.vy0, g.vz0);

    // 3. Pressure projection (enforce incompressibility)
    this._project();

    // 4. Advect scalar fields through corrected velocity
    this._advect(g.density, g.density0, g.vx, g.vy, g.vz, true);
    this._advect(g.temp, g.temp0, g.vx, g.vy, g.vz, true);

    // 5. Cool temperature
    for (let i = 0; i < N*N*N; i++) {
      g.temp[i] *= this.cooling;
    }

    // 6. Open top: let gas flow out instead of being killed at the ceiling
    for (let k = 0; k < N; k++)
    for (let i = 0; i < N; i++) {
      g.density[g.idx(i, N-1, k)] = g.density[g.idx(i, N-2, k)] * 0.90;
      g.temp[g.idx(i, N-1, k)]    = g.temp[g.idx(i, N-2, k)]    * 0.90;
    }
  }

  // ---- Forces: Buoyancy + Toroidal Vortex + Curl-Noise Turbulence ----
  _addForces(vx, vy, vz) {
    const g = this.grid, N = this.N, dt = this.dt;
    const cx = N / 2, cz = N / 2; // center XZ

    for (let k = 1; k < N-1; k++)
    for (let j = 1; j < N-1; j++)
    for (let i = 1; i < N-1; i++) {
      const idx = g.idx(i, j, k);
      const T = g.temp0[idx];

      // --- Buoyancy: hot gas rises ---
      if (T > this.ambientTemp) {
        vy[idx] += this.buoyancyAlpha * (T - this.ambientTemp) * dt;
      }

      // --- Toroidal Vortex (mushroom cap roll) ---
      if (this.vortexStrength > 0) {
        const dx = i - cx, dz = k - cz;
        const r = Math.sqrt(dx * dx + dz * dz) + 0.001;
        const dy = j - this.vortexCenter;
        // Distance from torus spine
        const dr = r - this.vortexRadius;
        const dist = Math.sqrt(dr * dr + dy * dy) + 0.001;
        const sigma = N * 0.2;
        const falloff = Math.exp(-dist * dist / (2 * sigma * sigma));
        // Poloidal angle in the cross-section
        const phi = Math.atan2(dy, dr);
        // Poloidal velocity (creates the rolling motion)
        const vPol_r = -Math.sin(phi) * this.vortexStrength * falloff;
        const vPol_y = Math.cos(phi) * this.vortexStrength * falloff;
        // Convert radial back to Cartesian
        const nx = dx / r, nz = dz / r;
        vx[idx] += vPol_r * nx * dt;
        vy[idx] += vPol_y * dt;
        vz[idx] += vPol_r * nz * dt;
      }

      // --- Entrainment: inward pull at low altitude → narrow stem ---
      if (this.entrainStrength > 0 && j < N * 0.50) {
        const edx = i - cx, edz = k - cz;
        const er = Math.sqrt(edx * edx + edz * edz) + 0.001;
        const altFrac = j / (N * 0.50);
        const inward = this.entrainStrength * Math.max(0, 1 - altFrac);
        vx[idx] -= (edx / er) * inward * dt;
        vz[idx] -= (edz / er) * inward * dt;
      }

      // --- Curl-Noise Turbulence (Kolmogorov micro-scale) ---
      if (this.turbulenceStrength > 0) {
        const s = 0.15, t2 = this.turbulenceTime;
        const e = 0.5;
        // Curl of noise = divergence-free turbulent velocity
        const curlX = (noise3D(i*s, (j+e)*s, k*s + t2) - noise3D(i*s, (j-e)*s, k*s + t2)) / (2*e)
                    - (noise3D(i*s, j*s, (k+e)*s + t2) - noise3D(i*s, j*s, (k-e)*s + t2)) / (2*e);
        const curlY = (noise3D(i*s, j*s, (k+e)*s + t2) - noise3D(i*s, j*s, (k-e)*s + t2)) / (2*e)
                    - (noise3D((i+e)*s, j*s, k*s + t2) - noise3D((i-e)*s, j*s, k*s + t2)) / (2*e);
        const curlZ = (noise3D((i+e)*s, j*s, k*s + t2) - noise3D((i-e)*s, j*s, k*s + t2)) / (2*e)
                    - (noise3D(i*s, (j+e)*s, k*s + t2) - noise3D(i*s, (j-e)*s, k*s + t2)) / (2*e);
        const ts = this.turbulenceStrength * dt;
        vx[idx] += curlX * ts;
        vy[idx] += curlY * ts;
        vz[idx] += curlZ * ts;
      }
    }
    this.turbulenceTime += dt * 2;
  }

  // ---- Semi-Lagrangian Advection ----
  _advect(dst, src, velX, velY, velZ, isScalar = false) {
    const g = this.grid, N = this.N, dt = this.dt;
    const dtN = dt * N * 0.8; // reduced multiplier for cohesion
    for (let k = 1; k < N-1; k++)
    for (let j = 1; j < N-1; j++)
    for (let i = 1; i < N-1; i++) {
      const idx = g.idx(i, j, k);
      const x = i - dtN * velX[idx];
      const y = j - dtN * velY[idx];
      const z = k - dtN * velZ[idx];
      dst[idx] = g.sample(src, x, y, z);
    }
    if (isScalar) {
      this._setBoundaryScalar(dst);
    } else {
      this._setBoundaryVel(dst);
    }
  }

  // ---- Pressure Projection (Jacobi) ----
  _project() {
    const g = this.grid, N = this.N;
    const div = g.divergence, p = g.pressure;
    const vx = g.vx, vy = g.vy, vz = g.vz;
    const h = 1.0 / N;

    // Compute divergence
    for (let k = 1; k < N-1; k++)
    for (let j = 1; j < N-1; j++)
    for (let i = 1; i < N-1; i++) {
      const idx = g.idx(i, j, k);
      div[idx] = -0.5 * h * (
        vx[g.idx(i+1,j,k)] - vx[g.idx(i-1,j,k)] +
        vy[g.idx(i,j+1,k)] - vy[g.idx(i,j-1,k)] +
        vz[g.idx(i,j,k+1)] - vz[g.idx(i,j,k-1)]
      );
      p[idx] = 0;
    }

    // Jacobi iteration for pressure
    for (let iter = 0; iter < this.jacobiIters; iter++) {
      for (let k = 1; k < N-1; k++)
      for (let j = 1; j < N-1; j++)
      for (let i = 1; i < N-1; i++) {
        const idx = g.idx(i, j, k);
        p[idx] = (div[idx]
          + p[g.idx(i-1,j,k)] + p[g.idx(i+1,j,k)]
          + p[g.idx(i,j-1,k)] + p[g.idx(i,j+1,k)]
          + p[g.idx(i,j,k-1)] + p[g.idx(i,j,k+1)]
        ) / 6;
      }
      this._setBoundaryVel(p);
    }

    // Subtract pressure gradient from velocity
    for (let k = 1; k < N-1; k++)
    for (let j = 1; j < N-1; j++)
    for (let i = 1; i < N-1; i++) {
      const idx = g.idx(i, j, k);
      vx[idx] -= 0.5 * N * (p[g.idx(i+1,j,k)] - p[g.idx(i-1,j,k)]);
      vy[idx] -= 0.5 * N * (p[g.idx(i,j+1,k)] - p[g.idx(i,j-1,k)]);
      vz[idx] -= 0.5 * N * (p[g.idx(i,j,k+1)] - p[g.idx(i,j,k-1)]);
    }
  }

  // ---- Boundary: zero at edges (Velocity/Pressure) ----
  _setBoundaryVel(f) {
    const N = this.N;
    for (let k = 0; k < N; k++)
    for (let j = 0; j < N; j++) {
      const g = this.grid;
      f[g.idx(0,j,k)] = 0; f[g.idx(N-1,j,k)] = 0;
    }
    for (let k = 0; k < N; k++)
    for (let i = 0; i < N; i++) {
      const g = this.grid;
      f[g.idx(i,0,k)] = 0; f[g.idx(i,N-1,k)] = 0;
    }
    for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const g = this.grid;
      f[g.idx(i,j,0)] = 0; f[g.idx(i,j,N-1)] = 0;
    }
  }

  // ---- Boundary: Neumann / Copy from neighbors (Density/Temp) ----
  _setBoundaryScalar(f) {
    const N = this.N;
    for (let k = 0; k < N; k++)
    for (let j = 0; j < N; j++) {
      const g = this.grid;
      f[g.idx(0,j,k)] = f[g.idx(1,j,k)];
      f[g.idx(N-1,j,k)] = f[g.idx(N-2,j,k)];
    }
    for (let k = 0; k < N; k++)
    for (let i = 0; i < N; i++) {
      const g = this.grid;
      f[g.idx(i,0,k)] = f[g.idx(i,1,k)];
      f[g.idx(i,N-1,k)] = f[g.idx(i,N-2,k)];
    }
    for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const g = this.grid;
      f[g.idx(i,j,0)] = f[g.idx(i,j,1)];
      f[g.idx(i,j,N-1)] = f[g.idx(i,j,N-2)];
    }
  }

  // ---- Inject energy (called by timeline) ----
  injectSphere(cx, cy, cz, radius, densityVal, tempVal) {
    const g = this.grid, N = this.N;
    for (let k = 0; k < N; k++)
    for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const dx = i - cx, dy = j - cy, dz = k - cz;
      const d = Math.sqrt(dx*dx + dy*dy + dz*dz);
      if (d < radius) {
        const idx = g.idx(i, j, k);
        const falloff = 1 - d / radius;
        g.density[idx] += densityVal * falloff;
        g.temp[idx] += tempVal * falloff;
        // Initial upward velocity
        g.vy[idx] += 6.0 * falloff;
      }
    }
  }
}
