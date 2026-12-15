import * as T from 'three'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'
import type { Quality } from './atmosphere.js'

const vertexShader = /* glsl */ `
varying vec2 tex;
void main() {
  tex=uv;
  gl_Position=vec4(position.xy,0.,1.);
}
`
const ambient = /* glsl */ `
varying vec2 tex;
uniform sampler2D depthMap;
uniform vec2 span, planes, pixel;
vec3 at(vec2 p) {
  float d=texture2D(depthMap,p).x;
  float z=planes.x*planes.y/(planes.y-(planes.y-planes.x)*d);
  return vec3((2.*p-1.)*span,-1.)*z;
}
void main() {
  vec3 center=at(tex);
  vec3 dx=at(tex+vec2(pixel.x,0.))-center, dx2=center-at(tex-vec2(pixel.x,0.));
  vec3 dy=at(tex+vec2(0.,pixel.y))-center, dy2=center-at(tex-vec2(0.,pixel.y));
  vec3 n=normalize(cross(abs(dx.z)<abs(dx2.z)?dx:dx2,abs(dy.z)<abs(dy2.z)?dy:dy2));
  float z=-center.z;
  float obscurance=0.;
  float radius=min(3.45,.73+z*.026);
  if(z<132.){
    float offset=6.2831853*fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.0671,.00584))));
    vec2 v=vec2(cos(offset),sin(offset));
    for(int i=0;i<14;i++){
      float k=(float(i)+.72)/14.;
      vec2 uv=tex+v*radius*(k*k*.95+.05)/(2.*span*z);
      vec3 d=at(uv)-center;
      float dis=dot(d,d);
      float visible=max(0.,dot(n,d)*inversesqrt(.0001+dis)-.093);
      obscurance+=visible*(1.-smoothstep(.0,radius*radius,dis));
      v=mat2(-.737369,.67549,-.67549,-.737369)*v;
    }
  }
  gl_FragColor=vec4(clamp(1.-obscurance*.136,.36,1.),min(z,500.),0.,1.);
}
`

const bright = /* glsl */ `
varying vec2 tex;
uniform sampler2D picture;
uniform vec2 pixel;
void main() {
  vec3 glow=vec3(0.);
  for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++){
    vec3 c=texture2D(picture,tex+vec2(float(x),float(y))*pixel*1.48).rgb;
    glow+=min(vec3(6.),max(vec3(0.),c-.645));
  }
  gl_FragColor=vec4(glow/9.,1.);
}
`
const gaussian = /* glsl */ `
varying vec2 tex;
uniform sampler2D source;
uniform vec2 strideUv;
void main() {
  vec3 c=texture2D(source,tex).rgb*.22;
  for(int j=1;j<=4;j++){
    float f=float(j)*1.75-.31;
    vec2 d=f*strideUv;
    float w=j==1?.199:j==2?.121:j==3?.053:.017;
    c+=(texture2D(source,tex+d).rgb+texture2D(source,tex-d).rgb)*w;
  }
  gl_FragColor=vec4(c,1.);
}
`
const composite = /* glsl */ `
varying vec2 tex;
uniform sampler2D picture, shade, bloom, depthMap;
uniform vec2 pixel, planes;
uniform float clock, flare, hurt, frost;
float contact(){
  float d=texture2D(depthMap,tex).x;
  float z=planes.x*planes.y/(planes.y-(planes.y-planes.x)*d);
  float sum=.012, total=.012;
  for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++){
    vec2 v=texture2D(shade,tex+vec2(float(x),float(y))*pixel*1.9).rg;
    float w=1.-smoothstep(.02,.13+.046*z,abs(v.y-z));
    sum+=v.r*w;
    total+=w;
  }
  return sum/total;
}
void main(){
  vec2 uv=tex-.5;
  float vignette=smoothstep(.08,.54,dot(uv,uv));
  vec3 c=texture2D(picture,tex).rgb;
  c*=contact();
  c+=texture2D(bloom,tex).rgb*.213;
  c*=1.-.322*vignette;
  float l=dot(c,vec3(.2126,.7152,.0722));
  c=mix(vec3(l),c,.847);
  vec3 cool=vec3(.81,.96,1.18);
  vec3 warm=mix(vec3(1.106,1.036,.93),vec3(.98,1.,1.02),frost);
  c*=mix(cool,warm,smoothstep(.0,.422,l));
  c+=vec3(1.,.42,.127)*flare*.13;
  c=mix(c,c*vec3(.68,.294,.195)+vec3(.277,.015,.0),hurt*smoothstep(.028,.33,dot(uv,uv)));
  gl_FragColor=vec4(c,1.);
  #include <tonemapping_fragment>
  gl_FragColor.rgb=clamp(gl_FragColor.rgb*1.039-.003,0.,1.)+.003;
  #include <colorspace_fragment>
  float grain=fract(52.982*fract(dot(gl_FragCoord.xy+mod(clock,13.),vec2(.0671,.00584))));
  gl_FragColor.rgb+=(grain-.5)*.019;
}
`

function quad(fragmentShader: string, uniforms: Record<string, T.IUniform>) {
  return new FullScreenQuad(
    new T.ShaderMaterial({ vertexShader, fragmentShader, uniforms, depthTest: false, depthWrite: false })
  )
}

/** Ambient contact, restrained light bleed and the final film response. */
export class Film {
  private scene = new T.WebGLRenderTarget(1, 1, { type: T.HalfFloatType, depthTexture: new T.DepthTexture(1, 1) })
  private ao = new T.WebGLRenderTarget(1, 1, { type: T.HalfFloatType, depthBuffer: false })
  private glow = new T.WebGLRenderTarget(1, 1, { type: T.HalfFloatType, depthBuffer: false })
  private temp = new T.WebGLRenderTarget(1, 1, { type: T.HalfFloatType, depthBuffer: false })
  private xDir = new T.Vector2()
  private yDir = new T.Vector2()
  private horizontal = quad(gaussian, { source: { value: this.glow.texture }, strideUv: { value: this.xDir } })
  private vertical = quad(gaussian, { source: { value: this.temp.texture }, strideUv: { value: this.yDir } })
  private uniforms = {
    picture: { value: this.scene.texture },
    depthMap: { value: this.scene.depthTexture },
    shade: { value: this.ao.texture },
    bloom: { value: this.glow.texture },
    span: { value: new T.Vector2() },
    planes: { value: new T.Vector2() },
    pixel: { value: new T.Vector2() },
    clock: { value: 0 },
    flare: { value: 0 },
    hurt: { value: 0 },
    frost: { value: 0 },
  }
  private pass = quad(ambient, this.uniforms)
  private blur = quad(bright, this.uniforms)
  private out = quad(composite, this.uniforms)
  private enabled = true
  private resolution = new T.Vector2()

  constructor(
    private gl: T.WebGLRenderer,
    quality: Quality,
    winter: boolean
  ) {
    this.enabled = quality !== 'low' && gl.extensions.has('EXT_color_buffer_float')
    this.scene.samples = quality === 'ultra' ? 4 : 2
    this.uniforms.frost.value = winter ? 1 : 0
  }
  draw(scene: T.Scene, cam: T.PerspectiveCamera, t: number, hurt = 0, flare = 0) {
    const { gl, uniforms: u } = this
    if (!this.enabled) {
      gl.render(scene, cam)
      return
    }
    const { x: w, y: h } = gl.getDrawingBufferSize(this.resolution)
    if (w !== this.scene.width || h !== this.scene.height) {
      this.scene.setSize(w, h)
      this.ao.setSize(Math.ceil(w / 2), Math.ceil(h / 2))
      this.glow.setSize(Math.ceil(w / 4), Math.ceil(h / 4))
      this.temp.setSize(this.glow.width, this.glow.height)
      this.xDir.set(1 / this.glow.width, 0)
      this.yDir.set(0, 1 / this.glow.height)
    }
    const sy = Math.tan((cam.fov * Math.PI) / 360)
    u.span.value.set(sy * cam.aspect, sy)
    u.planes.value.set(cam.near, cam.far)
    u.pixel.value.set(1 / w, 1 / h)
    u.clock.value = t
    u.hurt.value = hurt
    u.flare.value = flare
    gl.setRenderTarget(this.scene)
    gl.render(scene, cam)
    gl.setRenderTarget(this.ao)
    this.pass.render(gl)
    gl.setRenderTarget(this.glow)
    this.blur.render(gl)
    gl.setRenderTarget(this.temp)
    this.horizontal.render(gl)
    gl.setRenderTarget(this.glow)
    this.vertical.render(gl)
    gl.setRenderTarget(null)
    this.out.render(gl)
  }
  dispose() {
    this.scene.dispose()
    this.ao.dispose()
    this.glow.dispose()
    this.temp.dispose()
    for (const q of [this.pass, this.blur, this.out, this.horizontal, this.vertical]) {
      q.material.dispose()
      q.dispose()
    }
  }
}
