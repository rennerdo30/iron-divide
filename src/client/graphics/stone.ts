import * as T from 'three'

/** Keep the scale of stratified stone independent of boulder size. Project the
 * rock surface in world space and put snow only on its upward-facing ledges. */
export function boulders(mat: T.MeshStandardMaterial, cold: boolean) {
  const geometry = new T.IcosahedronGeometry(0.531, 5)
  const pos = geometry.attributes.position
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      y = pos.getY(i),
      z = pos.getZ(i)
    const seam = Math.sin(14 * y + 3 * z + 2 * x)
    const noise =
      0.074 * Math.sin(12 * x + 7 * z) + 0.052 * Math.sin(17 * z - 16 * y) + 0.047 * Math.cos(18 * y - 2 * x)
    const swell = 1 + noise + 0.086 * seam - 0.058 * y
    const py = (y > 0 ? 1 : -1) * Math.pow(Math.abs(1.883 * y), 0.69) * 0.537
    pos.setXYZ(i, x * swell, py * (1.04 + noise * 0.46) + x * 0.041 + z * 0.112, z * swell)
  }
  geometry.computeVertexNormals()
  mat.customProgramCacheKey = () => 'ledge' + cold
  mat.onBeforeCompile = (gl) => {
    const decl = 'varying vec3 stonePosition;\n'
    gl.vertexShader =
      decl +
      gl.vertexShader.replace(
        '#include <project_vertex>',
        `
      stonePosition=(modelMatrix*instanceMatrix*vec4(transformed,1.)).xyz;
      #include <project_vertex>
    `
      )
    gl.fragmentShader =
      decl +
      gl.fragmentShader.replace('#include <map_fragment>', '').replace(
        '#include <normal_fragment_maps>',
        `
      vec3 outward=transformNormalByInverseViewMatrix(normal,viewMatrix);
      vec3 w=pow(abs(outward),vec3(4.));
      w/=max(.001,w.x+w.y+w.z);
      vec3 pt=stonePosition*vec3(.246,.317,.246);
      vec3 rock=texture2D(map,pt.zy).rgb*w.x+texture2D(map,pt.xz).rgb*w.y+texture2D(map,pt.xy).rgb*w.z;
      vec2 grain=texture2D(normalMap,pt.zy).xy*w.x+texture2D(normalMap,pt.xz).xy*w.y+texture2D(normalMap,pt.xy).xy*w.z-.5;
      float weather=texture2D(map,pt.xz*.68+pt.y*.41).g;
      diffuseColor.rgb*=rock*(.88+weather*2.24);
      float ice=0.;
      ${
        cold
          ? `
        float level=outward.y+grain.x*.53+grain.y*.97+weather*.7+.08*sin(pt.x*38.+pt.y*16.)+.041*sin(pt.z*42.);
        ice=smoothstep(.27,.55,level);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.543,.571,.598)*(.91+.64*weather+grain.y*.24),ice);
      `
          : ''
      }
      vec3 bump=vec3(grain.xy,grain.x-grain.y)*1.65*(1.-.91*ice);
      normal=normalize(normal+mat3(viewMatrix)*bump);
    `
      )
  }
  return geometry
}
