// ============================================================
// PostProcess.js — Multi-pass Sobel Outline + Bloom pipeline
// Uses separate render passes instead of MRT for max compatibility
// ============================================================
import * as THREE from 'three';
import {
  fullscreenVert, sobelFrag, bloomExtractFrag, blurFrag, compositeFrag
} from './shaders.js';

export class PostProcess {
  constructor(renderer, width, height) {
    this.renderer = renderer;
    this.width = width;
    this.height = height;

    // ---- Render targets (separate passes) ----
    this.colorTarget = this._createRT(width, height);
    this.normalTarget = this._createRT(width, height);
    this.depthTarget = this._createRT(width, height);

    // ---- Bloom targets (half res) ----
    const bw = Math.floor(width / 2), bh = Math.floor(height / 2);
    this.bloomExtractRT = this._createRT(bw, bh);
    this.bloomPing = this._createRT(bw, bh);
    this.bloomPong = this._createRT(bw, bh);

    // ---- Fullscreen quad ----
    this.quadScene = new THREE.Scene();
    this.quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quadGeo = new THREE.PlaneGeometry(2, 2);

    // ---- Override materials for normal/depth passes ----
    this.normalOverride = new THREE.ShaderMaterial({
      vertexShader: /* glsl */ `
        varying vec3 vNormal;
        attribute float temperature;
        void main() {
          vNormal = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vNormal;
        void main() {
          gl_FragColor = vec4(normalize(vNormal) * 0.5 + 0.5, 1.0);
        }`,
      side: THREE.DoubleSide,
    });

    this.depthOverride = new THREE.ShaderMaterial({
      vertexShader: /* glsl */ `
        attribute float temperature;
        void main() {
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        void main() {
          gl_FragColor = vec4(vec3(gl_FragCoord.z), 1.0);
        }`,
      side: THREE.DoubleSide,
    });

    // ---- Sobel outline ----
    this.sobelMat = new THREE.ShaderMaterial({
      vertexShader: fullscreenVert,
      fragmentShader: sobelFrag,
      uniforms: {
        uColor: { value: null },
        uNormal: { value: null },
        uDepth: { value: null },
        uResolution: { value: new THREE.Vector2(width, height) },
        uOutlineWidth: { value: 1.5 },
        uOutlineColor: { value: new THREE.Vector3(0.02, 0.02, 0.02) },
      },
    });
    this.sobelTarget = this._createRT(width, height);

    // ---- Bloom extract ----
    this.bloomExtractMat = new THREE.ShaderMaterial({
      vertexShader: fullscreenVert,
      fragmentShader: bloomExtractFrag,
      uniforms: {
        uColor: { value: null },
        uThreshold: { value: 0.8 },
      },
    });

    // ---- Blur ----
    this.blurMat = new THREE.ShaderMaterial({
      vertexShader: fullscreenVert,
      fragmentShader: blurFrag,
      uniforms: {
        uTexture: { value: null },
        uDirection: { value: new THREE.Vector2(1, 0) },
        uResolution: { value: new THREE.Vector2(bw, bh) },
      },
    });

    // ---- Composite ----
    this.compositeMat = new THREE.ShaderMaterial({
      vertexShader: fullscreenVert,
      fragmentShader: compositeFrag,
      uniforms: {
        uScene: { value: null },
        uBloom: { value: null },
        uFlashAlpha: { value: 0 },
        uBloomStrength: { value: 0.3 },
      },
    });

    this.quadMesh = new THREE.Mesh(this.quadGeo, this.sobelMat);
    this.quadScene.add(this.quadMesh);
  }

  _createRT(w, h) {
    return new THREE.WebGLRenderTarget(w, h, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type: THREE.HalfFloatType,
    });
  }

  resize(w, h) {
    this.width = w; this.height = h;
    this.colorTarget.setSize(w, h);
    this.normalTarget.setSize(w, h);
    this.depthTarget.setSize(w, h);
    this.sobelTarget.setSize(w, h);
    const bw = Math.floor(w / 2), bh = Math.floor(h / 2);
    this.bloomExtractRT.setSize(bw, bh);
    this.bloomPing.setSize(bw, bh);
    this.bloomPong.setSize(bw, bh);
    this.sobelMat.uniforms.uResolution.value.set(w, h);
    this.blurMat.uniforms.uResolution.value.set(bw, bh);
  }

  render(scene, camera, flashAlpha) {
    const r = this.renderer;
    const clearColor = new THREE.Color(0x0a0a0f);

    // Pass 1: Color (normal scene render)
    r.setRenderTarget(this.colorTarget);
    r.setClearColor(clearColor);
    r.clear();
    r.render(scene, camera);

    // Pass 2: Normals (override all materials)
    // Hide layer 1 (e.g. shockwave) so it doesn't get edges or depth
    camera.layers.disable(1);
    scene.overrideMaterial = this.normalOverride;
    r.setRenderTarget(this.normalTarget);
    r.setClearColor(new THREE.Color(0, 0, 0)); // Black to avoid washed out background
    r.clear();
    r.render(scene, camera);
    scene.overrideMaterial = null;

    // Pass 3: Depth
    scene.overrideMaterial = this.depthOverride;
    r.setRenderTarget(this.depthTarget);
    r.setClearColor(new THREE.Color(0, 0, 0)); // Black to avoid washed out background
    r.clear();
    r.render(scene, camera);
    scene.overrideMaterial = null;
    camera.layers.enable(1);

    // Pass 4: Sobel edge detection
    this.sobelMat.uniforms.uColor.value = this.colorTarget.texture;
    this.sobelMat.uniforms.uNormal.value = this.normalTarget.texture;
    this.sobelMat.uniforms.uDepth.value = this.depthTarget.texture;
    this.quadMesh.material = this.sobelMat;
    r.setRenderTarget(this.sobelTarget);
    r.render(this.quadScene, this.quadCamera);

    // Pass 5: Bloom extract
    this.bloomExtractMat.uniforms.uColor.value = this.sobelTarget.texture;
    this.quadMesh.material = this.bloomExtractMat;
    r.setRenderTarget(this.bloomExtractRT);
    r.render(this.quadScene, this.quadCamera);

    // Pass 6: Blur horizontal
    this.blurMat.uniforms.uTexture.value = this.bloomExtractRT.texture;
    this.blurMat.uniforms.uDirection.value.set(1, 0);
    this.quadMesh.material = this.blurMat;
    r.setRenderTarget(this.bloomPing);
    r.render(this.quadScene, this.quadCamera);

    // Pass 7: Blur vertical
    this.blurMat.uniforms.uTexture.value = this.bloomPing.texture;
    this.blurMat.uniforms.uDirection.value.set(0, 1);
    r.setRenderTarget(this.bloomPong);
    r.render(this.quadScene, this.quadCamera);

    // Pass 8: Composite to screen
    this.compositeMat.uniforms.uScene.value = this.sobelTarget.texture;
    this.compositeMat.uniforms.uBloom.value = this.bloomPong.texture;
    this.compositeMat.uniforms.uFlashAlpha.value = flashAlpha;
    this.quadMesh.material = this.compositeMat;
    r.setRenderTarget(null);
    r.setClearColor(clearColor);
    r.render(this.quadScene, this.quadCamera);
  }
}
