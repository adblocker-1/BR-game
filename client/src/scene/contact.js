import * as THREE from 'three';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

// Kontaktschatten aus der bereits gerenderten Tiefe. Gegenüberliegende
// Proben heben die Neigung ebener Flächen auf. Tiefensprünge verwerfen,
// damit an Silhouetten kein breiter dunkler Saum entsteht.
export function contactPass(composer, camera) {
  for (const target of [composer.renderTarget1, composer.renderTarget2]) {
    target.depthTexture = new THREE.DepthTexture(target.width, target.height);
  }
  const pass = new ShaderPass({
    uniforms: {
      tDiffuse: { value: null }, tDepth: { value: null },
      clip: { value: new THREE.Vector2(camera.near, camera.far) },
      pixel: { value: new THREE.Vector2() }, focalLength: { value: 1 }, focus: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader: `
      varying vec2 vUv;
      uniform sampler2D tDiffuse, tDepth;
      uniform vec2 clip, pixel;
      uniform float focalLength, focus;
      float depthAt(vec2 uv) {
        float z = texture2D(tDepth, uv).x;
        return clip.x * clip.y / (clip.y - z * (clip.y - clip.x));
      }
      void main(){
        vec4 color = texture2D(tDiffuse,vUv);
        float z = depthAt(vUv);
        // Im Studio nur den Hintergrund weichzeichnen. Keine Figurfarbe in den Rand mischen.
        if(focus > 0. && z > focus + 0.55){
          float radius = smoothstep(0.55,5.,z-focus)*min(12.,0.009/pixel.y);
          vec2 dir = vec2(1.,0.);
          float weight = 1.;
          for(int i=1;i<=20;i++){
            dir = mat2(-0.73737,0.67549,-0.67549,-0.73737)*dir;
            vec2 uv = vUv + dir*pixel*radius*sqrt(float(i)/20.);
            float w = step(focus+0.55,depthAt(uv));
            color.rgb += texture2D(tDiffuse,uv).rgb*w;
            weight += w;
          }
          color.rgb *= vec3(0.74,0.8,0.87)/weight;
        } else if(z < 72.){
          float radius = clamp(0.38*focalLength/z, 3., 25.);
          vec2 dir = vec2(0.93,0.368);
          float occlusion = 0.;
          for(int i=0;i<8;i++){
            dir = mat2(0.362,0.932,-0.932,0.362)*dir;
            float span = (float(i)+1.)*radius/8.;
            vec2 offset = dir*pixel*span;
            float a = z-depthAt(vUv+offset), b = z-depthAt(vUv-offset);
            float local = max(0.008,span*z/focalLength);
            float nearA = 1.-smoothstep(local,local*5.,abs(a));
            float nearB = 1.-smoothstep(local,local*5.,abs(b));
            float dip = (a*nearA + b*nearB)/local;
            occlusion += smoothstep(0.10,1.3,dip);
          }
          color.rgb *= 1.-vec3(0.066,0.061,0.052)*occlusion*(1.-smoothstep(42.,72.,z));
        }
        gl_FragColor = color;
      }`,
  });
  const render = pass.render.bind(pass);
  pass.render = (renderer, write, read, dt, mask) => {
    pass.uniforms.focus.value = camera.userData.focusDistance ?? 0;
    pass.uniforms.tDepth.value = read.depthTexture;
    pass.uniforms.pixel.value.set(1/read.width, 1/read.height);
    pass.uniforms.focalLength.value = 0.5 * read.height * camera.projectionMatrix.elements[5];
    render(renderer, write, read, dt, mask);
  };
  return pass;
}
