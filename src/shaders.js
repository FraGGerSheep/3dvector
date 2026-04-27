// ============================================================
// shaders.js — Cel-Shading, Sobel Outline, Bloom, Composite
// ============================================================

// ---- Fullscreen quad vertex (shared by post-process passes) ----
export const fullscreenVert = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

// =============================================================
// CEL-SHADING MATERIAL (renders explosion mesh)
// =============================================================
export const celVert = /* glsl */ `
varying vec3 vNormal;
varying vec3 vViewPos;
varying float vTemp;
attribute float temperature;

void main() {
  vNormal = normalize(normalMatrix * normal);
  vViewPos = (modelViewMatrix * vec4(position, 1.0)).xyz;
  vTemp = temperature;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

export const celFrag = /* glsl */ `
uniform vec3 uLightDir;
uniform float uTime;

varying vec3 vNormal;
varying vec3 vViewPos;
varying float vTemp;

void main() {
  vec3 norm = normalize(vNormal);
  float NdotL = max(0.0, dot(norm, normalize(uLightDir)));

  // Quantize lighting into 3 discrete steps (cel-shading)
  float stepped = floor(NdotL * 3.0 + 0.5) / 3.0;

  // Temperature-based color LUT
  // Phase: radiance (white-blue) -> plasma (yellow-orange) -> soot (gray-brown)
  float t = clamp(vTemp, 0.0, 1.0);
  vec3 c;
  if (t > 0.8) {
    // Radiance: white-blue hot core
    float f = (t - 0.8) / 0.2;
    c = mix(vec3(1.0, 0.9, 0.4), vec3(1.0, 1.0, 0.95), f);
  } else if (t > 0.4) {
    // Plasma: yellow -> orange -> deep red
    float f = (t - 0.4) / 0.4;
    c = mix(vec3(0.85, 0.25, 0.05), vec3(1.0, 0.75, 0.15), f);
  } else if (t > 0.1) {
    // Soot/smoke: dark brown -> gray
    float f = (t - 0.1) / 0.3;
    c = mix(vec3(0.18, 0.15, 0.13), vec3(0.6, 0.2, 0.05), f);
  } else {
    // Cool smoke
    float f = t / 0.1;
    c = mix(vec3(0.10, 0.09, 0.08), vec3(0.18, 0.15, 0.13), f);
  }

  // Emissive glow for hot areas
  float emissive = smoothstep(0.3, 1.0, t) * 0.6;

  vec3 color = c * (0.3 + 0.7 * stepped) + c * emissive;
  gl_FragColor = vec4(color, 1.0);
}`;

// =============================================================
// NORMAL + DEPTH MRT OUTPUT (first pass)
// =============================================================
export const mrtFrag = /* glsl */ `
#extension GL_EXT_draw_buffers : require
uniform vec3 uLightDir;

varying vec3 vNormal;
varying vec3 vViewPos;
varying float vTemp;

void main() {
  vec3 norm = normalize(vNormal);
  float NdotL = max(0.0, dot(norm, normalize(uLightDir)));
  float stepped = floor(NdotL * 3.0 + 0.5) / 3.0;

  float t = clamp(vTemp, 0.0, 1.0);
  vec3 c;
  if (t > 0.8) { float f=(t-0.8)/0.2; c=mix(vec3(1.0,0.9,0.4),vec3(1.0,1.0,0.95),f); }
  else if (t > 0.4) { float f=(t-0.4)/0.4; c=mix(vec3(0.85,0.25,0.05),vec3(1.0,0.75,0.15),f); }
  else if (t > 0.1) { float f=(t-0.1)/0.3; c=mix(vec3(0.18,0.15,0.13),vec3(0.6,0.2,0.05),f); }
  else { float f=t/0.1; c=mix(vec3(0.10,0.09,0.08),vec3(0.18,0.15,0.13),f); }
  float emissive = smoothstep(0.3,1.0,t)*0.6;
  vec3 color = c*(0.3+0.7*stepped) + c*emissive;

  gl_FragData[0] = vec4(color, 1.0);                    // color
  gl_FragData[1] = vec4(norm * 0.5 + 0.5, 1.0);         // normal (encoded)
  gl_FragData[2] = vec4(vec3(gl_FragCoord.z), 1.0);      // depth
}`;

// =============================================================
// SOBEL EDGE DETECTION (post-process pass)
// =============================================================
export const sobelFrag = /* glsl */ `
uniform sampler2D uColor;
uniform sampler2D uNormal;
uniform sampler2D uDepth;
uniform vec2 uResolution;
uniform float uOutlineWidth;
uniform vec3 uOutlineColor;

varying vec2 vUv;

float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }

void main() {
  vec2 texel = uOutlineWidth / uResolution;
  vec4 color = texture2D(uColor, vUv);

  // Sample normal and depth neighbors
  float dC = texture2D(uDepth, vUv).r;
  vec3 nC = texture2D(uNormal, vUv).rgb;

  // Sobel kernel for depth
  float dL = texture2D(uDepth, vUv + vec2(-texel.x, 0.0)).r;
  float dR = texture2D(uDepth, vUv + vec2( texel.x, 0.0)).r;
  float dT = texture2D(uDepth, vUv + vec2(0.0,  texel.y)).r;
  float dB = texture2D(uDepth, vUv + vec2(0.0, -texel.y)).r;
  float depthEdge = abs(dL - dR) + abs(dT - dB);
  depthEdge = smoothstep(0.001, 0.005, depthEdge);

  // Sobel kernel for normals
  vec3 nL = texture2D(uNormal, vUv + vec2(-texel.x, 0.0)).rgb;
  vec3 nR = texture2D(uNormal, vUv + vec2( texel.x, 0.0)).rgb;
  vec3 nT = texture2D(uNormal, vUv + vec2(0.0,  texel.y)).rgb;
  vec3 nB = texture2D(uNormal, vUv + vec2(0.0, -texel.y)).rgb;
  float normalEdge = length(nL - nR) + length(nT - nB);
  normalEdge = smoothstep(0.3, 0.8, normalEdge);

  float edge = max(depthEdge, normalEdge);

  // If depth is basically 0 or very far, ignore edges to avoid background artifacts
  if (dC < 0.001 || dC > 0.999) {
    edge = 0.0;
  }

  vec3 result = mix(color.rgb, uOutlineColor, edge);
  gl_FragColor = vec4(result, 1.0);
}`;

// =============================================================
// BLOOM (bright extraction + blur)
// =============================================================
export const bloomExtractFrag = /* glsl */ `
uniform sampler2D uColor;
uniform float uThreshold;
varying vec2 vUv;
void main() {
  vec4 c = texture2D(uColor, vUv);
  float brightness = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
  gl_FragColor = brightness > uThreshold ? c : vec4(0.0);
}`;

export const blurFrag = /* glsl */ `
uniform sampler2D uTexture;
uniform vec2 uDirection;
uniform vec2 uResolution;
varying vec2 vUv;
void main() {
  vec2 texel = uDirection / uResolution;
  vec4 sum = vec4(0.0);
  sum += texture2D(uTexture, vUv - 4.0*texel) * 0.0162;
  sum += texture2D(uTexture, vUv - 3.0*texel) * 0.0540;
  sum += texture2D(uTexture, vUv - 2.0*texel) * 0.1216;
  sum += texture2D(uTexture, vUv - 1.0*texel) * 0.1945;
  sum += texture2D(uTexture, vUv) * 0.2270;
  sum += texture2D(uTexture, vUv + 1.0*texel) * 0.1945;
  sum += texture2D(uTexture, vUv + 2.0*texel) * 0.1216;
  sum += texture2D(uTexture, vUv + 3.0*texel) * 0.0540;
  sum += texture2D(uTexture, vUv + 4.0*texel) * 0.0162;
  gl_FragColor = sum;
}`;

// =============================================================
// COMPOSITE (color + bloom + flash overlay)
// =============================================================
export const compositeFrag = /* glsl */ `
uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform float uFlashAlpha;
uniform float uBloomStrength;
varying vec2 vUv;
void main() {
  vec3 scene = texture2D(uScene, vUv).rgb;
  vec3 bloom = texture2D(uBloom, vUv).rgb;
  vec3 color = scene + bloom * uBloomStrength;
  // Flash overlay
  color = mix(color, vec3(1.0, 0.97, 0.9), uFlashAlpha * 0.8);
  // Filmic tone mapping (ACES approximation)
  float a = 2.51; float b = 0.03; float c = 2.43; float d = 0.59; float e = 0.14;
  color = clamp((color * (a * color + b)) / (color * (c * color + d) + e), 0.0, 1.0);
  // Gamma
  color = pow(color, vec3(1.0 / 2.2));
  gl_FragColor = vec4(color, 1.0);
}`;

// =============================================================
// GROUND PLANE
// =============================================================
export const groundVert = /* glsl */ `
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vViewPos;
void main() {
  vUv = uv;
  vNormal = normalize(normalMatrix * normal);
  vViewPos = (modelViewMatrix * vec4(position, 1.0)).xyz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

export const groundFrag = /* glsl */ `
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vViewPos;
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
}`;

// Ground MRT version
export const groundMrtFrag = /* glsl */ `
#extension GL_EXT_draw_buffers : require
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vViewPos;
uniform float uFlash;
void main() {
  vec2 grid = abs(fract(vUv * 40.0 - 0.5) - 0.5);
  float line = min(grid.x, grid.y);
  float gridAlpha = 1.0 - smoothstep(0.0, 0.05, line);
  vec3 base = vec3(0.06, 0.06, 0.07);
  vec3 gridColor = vec3(0.12, 0.11, 0.13);
  vec3 color = mix(base, gridColor, gridAlpha * 0.5);
  color += vec3(1.0, 0.9, 0.7) * uFlash * 0.5;
  gl_FragData[0] = vec4(color, 1.0);
  gl_FragData[1] = vec4(normalize(vNormal) * 0.5 + 0.5, 1.0);
  gl_FragData[2] = vec4(vec3(gl_FragCoord.z), 1.0);
}`;

// =============================================================
// SHOCKWAVE (expanding ring)
// =============================================================
export const shockwaveVert = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
export const shockwaveFrag = /* glsl */ `
uniform float uAlpha;
varying vec2 vUv;
void main() {
  gl_FragColor = vec4(0.95, 0.88, 0.70, uAlpha);
}`;
