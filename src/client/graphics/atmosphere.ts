import * as T from 'three'
import { skyName, texture } from './assets.js'

export type Quality = 'low' | 'high' | 'ultra'
export const SUN = new T.Vector3(-0.61, 0.465, -0.73).normalize()

export function renderer(canvas: HTMLCanvasElement) {
  const gl = new T.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
    alpha: false,
  })
  gl.outputColorSpace = T.SRGBColorSpace
  gl.shadowMap.type = T.PCFShadowMap
  gl.toneMapping = T.ACESFilmicToneMapping
  gl.toneMappingExposure = 1.07
  return gl
}
export function setSize(gl: T.WebGLRenderer, camera: T.PerspectiveCamera, quality: Quality, scale = 1) {
  const w = window.innerWidth,
    h = window.innerHeight
  const max = quality === 'ultra' ? 4_820_000 : quality === 'low' ? 1_030_000 : 2_430_000
  const ratio = Math.min(devicePixelRatio, Math.sqrt(max / (w * h))) * scale
  gl.setPixelRatio(ratio)
  gl.setSize(w, h, false)
  camera.aspect = w / h
  camera.updateProjectionMatrix()
}

export async function lighting(scene: T.Scene, snow: boolean, quality: Quality, garage = false) {
  const sky = await texture(skyName(snow))
  const fog = new T.Color(snow ? 0xc3ced3 : 0xb8b2a2)
  scene.fog = new T.FogExp2(fog, snow ? 0.0096 : 0.00742)
  scene.background = fog
  scene.environment = sky
  scene.environmentIntensity = snow ? 0.98 : 0.91
  const env = new T.HemisphereLight(snow ? 0xd1e4ff : 0xc7d7f6, snow ? 0xc4bdb7 : 0x998264, snow ? 1.43 : 1.19)
  const sun = new T.DirectionalLight(snow ? 0xfffff9 : 0xffdfaa, snow ? 1.47 : 3.56)
  if (!garage) {
    const mat = new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        panorama: { value: sky },
        lightDir: { value: SUN },
        fogTint: { value: fog },
        snowy: { value: snow ? 1 : 0 },
      },
      vertexShader: `
        varying vec3 viewDir;
        void main(){
          viewDir=position;
          vec4 projected=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);
          gl_Position=projected.xyww;
        }`,
      fragmentShader: `
        uniform sampler2D panorama;
        uniform vec3 lightDir, fogTint;
        uniform float snowy;
        varying vec3 viewDir;
        void main(){
          vec3 dir=normalize(viewDir);
          float h=dir.y;
          float a=atan(dir.z,dir.x)-atan(lightDir.z,lightDir.x);
          vec2 uv=vec2(.584+a*.15915494,.494+asin(clamp(h,-1.,1.))*.224);
          vec3 clouds=texture2D(panorama,uv).rgb;
          float l=dot(dir,lightDir);
          float glow=pow(max(l,0.),9.);
          vec3 col=pow(clouds,vec3(1.35))*vec3(.88,1.,1.16)*1.065;
          col += (1.-snowy*.78)*vec3(1.,.675,.285)*(.226*glow+1.16*pow(glow,14.)+3.6*pow(glow,174.));
          col = mix(fogTint,col,smoothstep(-.03,.21,h)*.91);
          gl_FragColor=vec4(col,1.);
          #include <colorspace_fragment>
        }`,
    })
    const dome = new T.Mesh(new T.SphereGeometry(1, 32, 18), mat)
    dome.frustumCulled = false
    dome.renderOrder = 3
    scene.add(dome)
  }
  sun.castShadow = quality !== 'low' || garage
  const size = garage ? 2048 : quality === 'ultra' ? 4096 : 2048
  const range = garage ? 8 : quality === 'ultra' ? 56 : 43
  sun.shadow.mapSize.set(size, size)
  Object.assign(sun.shadow.camera, { left: -range, right: range, top: range, bottom: -range, near: 1, far: 245 })
  sun.shadow.camera.updateProjectionMatrix()
  sun.shadow.normalBias = garage ? 0.012 : 0.051
  sun.shadow.bias = garage ? -0.00007 : -0.00025
  sun.shadow.radius = garage ? 2 : 1.58
  sun.shadow.intensity = snow ? 0.67 : 0.9
  scene.add(sun, sun.target, env)
  const center = new T.Vector3()
  const east = new T.Vector3().crossVectors(SUN, new T.Vector3(0, 1, 0)).normalize()
  const north = new T.Vector3().crossVectors(SUN, east).normalize()
  const delta = (2 * range) / size
  return {
    sun,
    env,
    follow(x: number, z: number) {
      // Snap in light space, keeping static edges stable as the tank moves.
      center.set(x, 0, z)
      const dx = Math.round(center.dot(east) / delta) * delta
      const dy = Math.round(center.dot(north) / delta) * delta
      sun.target.position.copy(east).multiplyScalar(dx).addScaledVector(north, dy)
      sun.position.copy(sun.target.position).addScaledVector(SUN, 112)
    },
  }
}
