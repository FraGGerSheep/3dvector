// ============================================================
// MarchingCubes.js — Isosurface extraction with lookup tables
// ============================================================

// Edge table: 256 entries — bitmask of which edges are intersected
const EDGE_TABLE = [
0x0,0x109,0x203,0x30a,0x406,0x50f,0x605,0x70c,0x80c,0x905,0xa0f,0xb06,0xc0a,0xd03,0xe09,0xf00,
0x190,0x99,0x393,0x29a,0x596,0x49f,0x795,0x69c,0x99c,0x895,0xb9f,0xa96,0xd9a,0xc93,0xf99,0xe90,
0x230,0x339,0x33,0x13a,0x636,0x73f,0x435,0x53c,0xa3c,0xb35,0x83f,0x936,0xe3a,0xf33,0xc39,0xd30,
0x3a0,0x2a9,0x1a3,0xaa,0x7a6,0x6af,0x5a5,0x4ac,0xbac,0xaa5,0x9af,0x8a6,0xfaa,0xea3,0xda9,0xca0,
0x460,0x569,0x663,0x76a,0x66,0x16f,0x265,0x36c,0xc6c,0xd65,0xe6f,0xf66,0x86a,0x963,0xa69,0xb60,
0x5f0,0x4f9,0x7f3,0x6fa,0x1f6,0xff,0x3f5,0x2fc,0xdfc,0xcf5,0xfff,0xef6,0x9fa,0x8f3,0xbf9,0xaf0,
0x650,0x759,0x453,0x55a,0x256,0x35f,0x55,0x15c,0xe5c,0xf55,0xc5f,0xd56,0xa5a,0xb53,0x859,0x950,
0x7c0,0x6c9,0x5c3,0x4ca,0x3c6,0x2cf,0x1c5,0xcc,0xfcc,0xec5,0xdcf,0xcc6,0xbca,0xac3,0x9c9,0x8c0,
0x8c0,0x9c9,0xac3,0xbca,0xcc6,0xdcf,0xec5,0xfcc,0xcc,0x1c5,0x2cf,0x3c6,0x4ca,0x5c3,0x6c9,0x7c0,
0x950,0x859,0xb53,0xa5a,0xd56,0xc5f,0xf55,0xe5c,0x15c,0x55,0x35f,0x256,0x55a,0x453,0x759,0x650,
0xaf0,0xbf9,0x8f3,0x9fa,0xef6,0xfff,0xcf5,0xdfc,0x2fc,0x3f5,0xff,0x1f6,0x6fa,0x7f3,0x4f9,0x5f0,
0xb60,0xa69,0x963,0x86a,0xf66,0xe6f,0xd65,0xc6c,0x36c,0x265,0x16f,0x66,0x76a,0x663,0x569,0x460,
0xca0,0xda9,0xea3,0xfaa,0x8a6,0x9af,0xaa5,0xbac,0x4ac,0x5a5,0x6af,0x7a6,0xaa,0x1a3,0x2a9,0x3a0,
0xd30,0xc39,0xf33,0xe3a,0x936,0x83f,0xb35,0xa3c,0x53c,0x435,0x73f,0x636,0x13a,0x33,0x339,0x230,
0xe90,0xf99,0xc93,0xd9a,0xa96,0xb9f,0x895,0x99c,0x69c,0x795,0x49f,0x596,0x29a,0x393,0x99,0x190,
0xf00,0xe09,0xd03,0xc0a,0xb06,0xa0f,0x905,0x80c,0x70c,0x605,0x50f,0x406,0x30a,0x203,0x109,0x0
];

// Tri table encoded as hex strings (edge indices 0-b, f=terminator)
const TRI_HEX = [
"","083","019","183","12a","028a3","0192a","132a",
"23b","0823b","019b23","1ab93","13a02b","8a0b","91a0b","91ab",
"048","1940","0598","1985","12a048","0a2194","098512a","5912a",
"23b480","23b194","23b985","5b9312","13a048b2","08ab29","91a50b","b591a",
"045","8350","1904","983","045a12","2a835","1a9054","a9c85",
"53b20","b2053","53b019","953b1","015a13b","a8053","9a1b05","9a1b5",
"5948","914","0859","518","594812a","12a914","2a8059","12a85",
"4b923","49b23","05b923","519b3","594813ab","1b9a4","05ab9","5ab9",
"467","80674","019476","91376","12a467","0678a2a","476019a2","a21937",
"73b264","3b80467","019476b3","764b931","601b3a2","0a8b67","476019ab","67ab91",
"4038","0834","019384","9138","12a038","1204a82","019382a1","91382a",
"0382b3","0b328","019b32","91b32","02b013a","a08b","019ab","9ab",
"95a67","095a867","01a679","1a6789","125679","025689","019567","156789",
"95a67b32","095a68723b","01a67923b","1a6789b23","01b3a6579","08b56a9","019b56a","56a9b",
"56a49","056a489","01956a4","56a4891","1256a49","0256a489","0195a6","56a891",
"2356a49b","0562349b","01923b56a","56a91b23","01b3256a9","08b256a9","01956ab","956ab",
"568","086","1950","1908","12a568","08a268","19056a2","a21908",
"568b32","60b328","195068b3","190b329","13a568b2","068ab2","195068ab","ab9108",
"650","680","01950","198","012a65","0a268","019a265","a2198",
"650b32","608b32","01950b23","198b23","012ab365","068ab2","0195ab","ab918",
"856","058","1985","1589","12a586","0a258","12a1985","12a589",
"568b32","058b23","1985b23","159b23","12ab3586","058ab2","12a1985b","12a59b",
"89","6089","019","6109","12a89","12a6089","12a019","12a610",
"89b32","6089b32","019b32","6109b32","12ab389","12a6089b3","12a019b3","12a610b3"
];

// Decode hex tri table at init
const TRI_TABLE = TRI_HEX.map(hex => {
  const arr = [];
  for (let i = 0; i < hex.length; i++) {
    const v = parseInt(hex[i], 16);
    if (v === 15) break;
    arr.push(v);
  }
  return arr;
});

// Edge to vertex pairs
const EDGE_VERTS = [
  [0,1],[1,2],[2,3],[3,0],  // bottom face
  [4,5],[5,6],[6,7],[7,4],  // top face
  [0,4],[1,5],[2,6],[3,7]   // vertical
];

// Corner offsets (x,y,z) for a unit cube
const CORNERS = [
  [0,0,0],[1,0,0],[1,0,1],[0,0,1],
  [0,1,0],[1,1,0],[1,1,1],[0,1,1]
];

/**
 * Extract isosurface from a 3D scalar field.
 * Returns { positions: Float32Array, normals: Float32Array, temperatures: Float32Array, count: number }
 */
export function marchingCubes(field, tempField, N, threshold, worldScale) {
  const positions = [];
  const normals = [];
  const temperatures = [];

  function idx(x, y, z) { return x + y * N + z * N * N; }

  function sampleGrad(x, y, z) {
    const gx = (field[idx(Math.min(x+1,N-1),y,z)] - field[idx(Math.max(x-1,0),y,z)]) * 0.5;
    const gy = (field[idx(x,Math.min(y+1,N-1),z)] - field[idx(x,Math.max(y-1,0),z)]) * 0.5;
    const gz = (field[idx(x,y,Math.min(z+1,N-1))] - field[idx(x,y,Math.max(z-1,0))]) * 0.5;
    return [gx, gy, gz];
  }

  function interpVert(x1,y1,z1,v1, x2,y2,z2,v2) {
    if (Math.abs(threshold - v1) < 0.00001) return [x1,y1,z1];
    if (Math.abs(threshold - v2) < 0.00001) return [x2,y2,z2];
    const mu = (threshold - v1) / (v2 - v1);
    return [x1 + mu*(x2-x1), y1 + mu*(y2-y1), z1 + mu*(z2-z1)];
  }

  for (let k = 0; k < N-1; k++)
  for (let j = 0; j < N-1; j++)
  for (let i = 0; i < N-1; i++) {
    // Get corner values
    const vals = CORNERS.map(c => field[idx(i+c[0], j+c[1], k+c[2])]);
    // Determine cube index
    let cubeIdx = 0;
    for (let c = 0; c < 8; c++) {
      if (vals[c] > threshold) cubeIdx |= (1 << c);
    }
    if (EDGE_TABLE[cubeIdx] === 0) continue;

    // Interpolate vertices on edges
    const edgeVerts = new Array(12);
    const edgeTemps = new Array(12);
    for (let e = 0; e < 12; e++) {
      if (EDGE_TABLE[cubeIdx] & (1 << e)) {
        const [c0, c1] = EDGE_VERTS[e];
        const p0 = CORNERS[c0], p1 = CORNERS[c1];
        edgeVerts[e] = interpVert(
          i+p0[0], j+p0[1], k+p0[2], vals[c0],
          i+p1[0], j+p1[1], k+p1[2], vals[c1]
        );
        // Temperature interpolation
        const t0 = tempField[idx(i+p0[0], j+p0[1], k+p0[2])];
        const t1 = tempField[idx(i+p1[0], j+p1[1], k+p1[2])];
        const mu = Math.abs(vals[c1] - vals[c0]) < 0.0001 ? 0.5 : (threshold - vals[c0]) / (vals[c1] - vals[c0]);
        edgeTemps[e] = t0 + mu * (t1 - t0);
      }
    }

    // Generate triangles
    const tris = TRI_TABLE[cubeIdx];
    for (let t = 0; t < tris.length; t += 3) {
      const v0 = edgeVerts[tris[t]];
      const v1 = edgeVerts[tris[t+1]];
      const v2 = edgeVerts[tris[t+2]];
      if (!v0 || !v1 || !v2) continue;

      // Compute face normal
      const ax = v1[0]-v0[0], ay = v1[1]-v0[1], az = v1[2]-v0[2];
      const bx = v2[0]-v0[0], by = v2[1]-v0[1], bz = v2[2]-v0[2];
      let nx = ay*bz - az*by, ny = az*bx - ax*bz, nz = ax*by - ay*bx;
      const len = Math.sqrt(nx*nx + ny*ny + nz*nz) || 1;
      nx /= len; ny /= len; nz /= len;

      // Scale to world coordinates and center
      const half = N / 2;
      for (const v of [v0, v1, v2]) {
        positions.push((v[0] - half) * worldScale, (v[1]) * worldScale, (v[2] - half) * worldScale);
        normals.push(nx, ny, nz); // flat shading = same normal per face
        temperatures.push(tempField[idx(
          Math.min(Math.round(v[0]), N-1),
          Math.min(Math.round(v[1]), N-1),
          Math.min(Math.round(v[2]), N-1)
        )]);
      }
    }
  }

  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    temperatures: new Float32Array(temperatures),
    count: positions.length / 3
  };
}
