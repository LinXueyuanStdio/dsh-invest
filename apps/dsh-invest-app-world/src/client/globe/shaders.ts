// 自定义材质直接在显示色空间采样色表，让图例、国界内的读数与宿主涨跌色一致。
export const vertex = `
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 local;
  void main() {
    vUv = uv;
    local = position;
    vNormal = normalMatrix * normal;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
  }
`;

export const surface = `
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 local;
  uniform sampler2D atlas;
  uniform sampler2D palette;
  uniform float focus;
  uniform float selected;

  float idAt(vec2 p) { return floor(texture2D(atlas, p).r * 255. + .5); }
  float hash(vec3 p) {
    p = fract(p * .1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }
  float noise(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f*f*(3.-2.*f);
    vec3 d = vec3(1., 0., 1.);
    return mix(
      mix(mix(hash(i), hash(i+d.xyy), f.x), mix(hash(i+d.yxy), hash(i+d.xxy), f.x), f.y),
      mix(mix(hash(i+d.yyx), hash(i+d.xyx), f.x), mix(hash(i+d.yxx), hash(i+1.), f.x), f.y), f.z);
  }
  void main() {
    vec3 n = normalize(vNormal);
    float facing = max(0., n.z);
    float light = max(0., dot(n, normalize(vec3(-.46,.65,.85))));
    float id = idAt(vUv);
    vec4 ink = texture2D(palette, vec2((id+.5)/256., .5));
    bool emphasized = id == focus || id == selected;
    vec2 dx = dFdx(vUv) * (emphasized ? 1.9 : .78);
    vec2 dy = dFdy(vUv) * (emphasized ? 1.9 : .78);
    vec4 adjacent = vec4(idAt(vUv+dx), idAt(vUv-dx), idAt(vUv+dy), idAt(vUv-dy));
    float edge = min(1., dot(step(vec4(.5), abs(adjacent-id)), vec4(.49)));
    vec3 p = normalize(local) * 11.;
    float relief = .56*noise(p) + .26*noise(p*3.7) + .13*noise(p*11.) + .05*noise(p*32.);
    vec3 col;
    vec2 grid = vUv * vec2(18.,9.);
    vec2 line = abs(fract(grid+.5)-.5) / max(fwidth(grid), vec2(.0001));
    float graticule = 1.-smoothstep(.0, 1., min(line.x,line.y));
    if (id < .5) {
      col = mix(vec3(.008,.039,.096), vec3(.025,.25,.44), .67*light+.32*relief);
      col += vec3(.02,.055,.09)*cos(42.*relief)*.09;
      col += vec3(.08,.24,.38)*graticule*.46;
      col += vec3(.13,.48,.67)*edge;
    } else {
      col = ink.rgb * (.78 + .22*light + .17*(relief-.5));
      if (ink.a < .5) {
        col += .05 * step(.68, fract((gl_FragCoord.x + gl_FragCoord.y)/9.));
      }
      col = mix(col, vec3(.012,.062,.115), edge*.65);
      if (emphasized) {
        vec3 accent = id == selected ? vec3(1.,.83,.42) : vec3(.93,1.,1.);
        col = mix(col,accent,.12+.86*edge);
      }
    }
    float rim = 1.-facing;
    col *= 1.-.38*rim*rim;
    col += vec3(.12,.43,.78)*pow(rim,3.5) + vec3(.52,.88,1.)*pow(rim,14.);
    gl_FragColor = vec4(col, 1.);
  }
`;

export const atmosphere = `
  varying vec3 local;
  void main() {
    float d = max(0.,length(local.xy)-1.);
    float halo = (.66*exp(-d*55.) + .3*exp(-d*11.)) * (1.-smoothstep(.26,.48,d));
    gl_FragColor = vec4(.12,.56,1.,halo*(.87+.25*local.y));
  }
`;

// 装饰性轨道不连接国家，避免暗示存在资金流向数据。
export const orbit = `
  varying vec3 local;
  uniform float phase;
  void main() {
    float angle = atan(local.y, local.x) / 6.2831853;
    float trail = fract(phase-angle);
    float radius = abs(length(local.xy)-1.18);
    float line = 1.-smoothstep(0.,fwidth(length(local.xy))*1.2,radius);
    float spark = exp(-abs(fract(trail+.5)-.5)*750.-radius*135.);
    float intensity = line*(.17+.72*exp(-trail*22.)) + spark*1.4;
    gl_FragColor = vec4(.54,.86,1.,intensity);
  }
`;
