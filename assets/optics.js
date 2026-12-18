/*
 * One opaque triangle. The table and the machined parts share exactly the same sampling grid.
 * studio/optics.cpp traces the rays once for each locked camera. In the fragment shader the
 * source moves through those paths. No depth buffer, temporal noise, feedback or alpha sorting.
 */
(() => {
  if (document.documentElement.classList.contains('preview')) return;
  const panel = document.querySelector('.optics');
  const control = document.querySelector('.motion');
  const canvas = panel.querySelector('canvas');
  const bento = panel.dataset.scene.startsWith('bento');
  const narrow = matchMedia('(max-width: 759px)');
  const mobileCamera = { gallery:'compact', network:'mobile' }[panel.dataset.scene];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let stopped = reduced.matches;
  try { stopped = (sessionStorage.getItem('tc-motion') ?? (stopped ? 'off' : 'on')) === 'off'; } catch {}
  const vertex = `#version 300 es
    out vec2 tex;
    void main() {
      vec2 p = vec2(gl_VertexID == 1 ? 2.0 : 0.0, gl_VertexID == 2 ? 2.0 : 0.0);
      gl_Position = vec4(p*2.0-1.0, 0., 1.);
      tex = vec2(p.x,1.0-p.y);
    }`;
  const fragment = `#version 300 es
    precision highp float;
    uniform highp sampler2D clearGlass;
    uniform highp sampler2D transport;
    uniform float t;
    uniform vec2 wave;
    uniform bool bento;
    uniform vec2 coverScale;
    uniform vec2 coverOffset;
    in vec2 tex;
    out vec4 pixel;
    float gaussian(float x) { return exp(-x*x); }
    // Interpolate decoded optical lengths. Rounding a packed high byte during
    // normalized mip filtering would produce stripes at the byte boundaries.
    float arrival(ivec2 p,ivec2 hi) {
      vec2 packedTime = texelFetch(transport,clamp(p,ivec2(0),hi),0).rg;
      return dot(packedTime,vec2(4080.,15.))/1024.-1.25;
    }
    float opticalTime(vec2 uv) {
      ivec2 size = textureSize(transport,0);
      vec2 pos = uv*vec2(size)-.5;
      ivec2 p = ivec2(floor(pos)), hi = ivec2(size.x,size.y/2)-1;
      vec2 f = fract(pos);
      float a = mix(arrival(p,hi),arrival(p+ivec2(1,0),hi),f.x);
      float b = mix(arrival(p+ivec2(0,1),hi),arrival(p+ivec2(1,1),hi),f.x);
      return mix(a,b,f.y);
    }
    void main(){
      vec2 st = clamp(tex * coverScale + coverOffset, 0.0, 1.0);
      float bias = bento ? -.3 : 0.;
      vec3 base = texture(clearGlass, st, bias).rgb;
      float margin = 1.0 / float(textureSize(transport,0).y);
      if (bento) margin = max(margin, fwidth(st.y));
      vec2 uv = vec2(st.x,clamp(st.y*.5, margin, .5-margin));
      vec3 route = texture(transport, uv, bias).rgb;
      vec3 light = texture(transport, uv+vec2(0.,.5), bias).rgb;
      float density = min(1.,route.b*1.72);
      float edge = light.r;
      vec2 moments = bento ? (light.gb*255.-128.)/127. : light.gb*2.-1.;
      float glow = max(0.,dot(moments,wave));
      vec3 caustic = (bento ? vec3(-.154,-.062,.132) : vec3(-.15,-.079,.106))*glow;
      if (density == 0. && edge == 0.) {
        pixel = vec4(base+caustic,1.);
        return;
      }
      float phase = opticalTime(uv);
      // Reduce the clock before subtracting it from the per-texel phase.
      // The exact end of a Bento sweep then samples its first frame.
      float travel = bento ? mod(t,.635) : t;
      float d = mod(phase-.226-travel+.3175,.635)-.3175;
      float beam = gaussian(d/.096);
      float core = gaussian(d/.047);
      float front = gaussian((d-.059)/.013);
      float tail = gaussian((d+.065)/.047);
      if (bento) {
        // The narrow bevel reflections stay white as the pulse traverses
        // the thicker cobalt walls. Matches the poster in studio/optics.cpp.
        float q = min(1., route.b*1.35)*(.44*beam+.79*core);
        vec3 trans = exp(-vec3(4.4,2.04,.04)*q);
        vec3 glass = base*trans + vec3(.038,.066,.192)*q;
        glass += vec3(.01,.285,.215)*(tail*min(1., route.b*1.59));
        float rim = edge*(.74*(1.-trans.x)+.19*tail+.92*front+.5*gaussian((d-.057)/.005));
        pixel = vec4(glass+vec3(.79,.93,1.)*rim+caustic,1.);
        return;
      }
      float opticalDepth = (beam*.56+core*.65)*density;
      vec3 transmittance = exp(-vec3(3.9,1.97,.012)*opticalDepth);
      vec3 color = base*transmittance+vec3(.065,.105,.35)*opticalDepth*1.25;
      float rim = edge*edge*(front*.98+tail*.21);
      color += vec3(.12,.37,.63)*(tail*density)+vec3(.71,1.,1.24)*rim;
      color += vec3(.85,.94,1.)*(edge*gaussian((d-.056)/.004)*.8);
      color += caustic;
      pixel = vec4(color,1.);
    }`;

  const capFragment = `#version 300 es
    precision highp float;
    uniform highp sampler2D clearGlass;
    uniform highp sampler2D transport;
    uniform float t;
    in vec2 tex;
    out vec4 pixel;
    float gaussian(float x) { return exp(-x*x); }
    float arrival(ivec2 p,ivec2 hi) {
      vec2 packedTime = texelFetch(transport,clamp(p,ivec2(0),hi),0).rg;
      return dot(packedTime,vec2(4080.,15.))/1024.-1.25;
    }
    float opticalTime(vec2 uv) {
      ivec2 size = textureSize(transport,0);
      vec2 pos = uv*vec2(size)-.5;
      ivec2 p = ivec2(floor(pos)), hi = ivec2(size.x,size.y/2)-1;
      vec2 f = fract(pos);
      float a = mix(arrival(p,hi),arrival(p+ivec2(1,0),hi),f.x);
      float b = mix(arrival(p+ivec2(0,1),hi),arrival(p+ivec2(1,1),hi),f.x);
      return mix(a,b,f.y);
    }
    void main() {
      vec4 base = texture(clearGlass, tex);
      if (base.a < .004) { pixel = vec4(0.); return; }
      float margin = 1.0 / float(textureSize(transport,0).y);
      vec2 uv = vec2(tex.x, clamp(tex.y*.5, margin, .5-margin));
      float density = texture(transport, uv).b;
      float edge = texture(transport, uv + vec2(0., .5)).r;
      float phase = opticalTime(uv);
      float period = 1.27;
      float travel = mod(t*4., period);
      float d = mod(phase - .14 - travel + period*.5, period) - period*.5;
      float beam = gaussian(d/.16);
      float core = gaussian(d/.065);
      float front = gaussian((d-.072)/.022);
      float tail = gaussian((d+.095)/.078);
      float q = min(1., density*1.6)*(.52*beam + .88*core);
      vec3 col = base.rgb * mix(vec3(.92,.96,1.), vec3(.22,.48,1.25), q);
      col += vec3(.02,.32,.78)*(core*min(1.,density*1.5)*.65);
      col += vec3(.14,.74,.96)*(tail*min(1.,density*1.6)*.72);
      float rim = edge*(.55*core + 1.25*front + .38*tail + .95*gaussian((d-.068)/.011));
      col += vec3(.85,.97,1.20)*rim;
      col = min(col, vec3(1.));
      pixel = vec4(col*base.a, base.a);
    }`;

  let frame = 0, last = 0, clock = 0, visible = true, ready = false;
  let gl, timeLocation, waveLocation, coverScaleLoc, coverOffsetLoc, texAspect = 1, generation = 0, program;
  const textures = [];
  const capRenderers = [];
  function paint() {
    const t = clock / 9800;
    const tScaled = t*.635;
    if (ready) {
      gl.uniform1f(timeLocation, tScaled);
      gl.uniform2f(waveLocation, Math.cos(t*Math.PI*2), Math.sin(t*Math.PI*2));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    for (const c of capRenderers) c.paint(tScaled);
  }
  function tick(now) {
    if (last) clock = (clock+Math.min(now-last, 65))%9800;
    last = now;
    paint();
    frame = requestAnimationFrame(tick);
  }
  function sync() {
    cancelAnimationFrame(frame);
    last = 0;
    const label = stopped ? 'Animer la lumière' : 'Figer la lumière';
    control.setAttribute('aria-label', label);
    control.title = label;
    document.documentElement.classList.toggle('paused', stopped);
    if (ready && visible && !document.hidden && !stopped) frame = requestAnimationFrame(tick);
  }
  function size() {
    if (!ready) return;
    const box = panel.getBoundingClientRect();
    const dpr = Math.min(2, devicePixelRatio || 1, Math.sqrt(3500000 / Math.max(1,box.width*box.height)));
    const width = Math.max(1,Math.round(box.width*dpr)), height = Math.max(1,Math.round(box.height*dpr));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      gl.viewport(0,0,width,height);
    }
    const viewAspect = width / height;
    let sx = 1, sy = 1;
    if (viewAspect > texAspect) {
      sy = texAspect / viewAspect;
    } else {
      sx = viewAspect / texAspect;
    }
    gl.uniform2f(coverScaleLoc, sx, sy);
    // Match the CSS poster's focal point when the wordmark stacks on phones.
    const position = bento ? getComputedStyle(panel).backgroundPositionX : '50%';
    const anchor = position.endsWith('%') ? parseFloat(position)/100 : .5;
    gl.uniform2f(coverOffsetLoc, (1 - sx) * anchor, (1 - sy) * 0.5);
    paint();
  }
  function shader(type, source) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh,source);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(sh));
    return sh;
  }
  async function plates(scene) {
    // file: treats even neighboring image files as different origins in WebGL.
    // In that case the same two maps are supplied as embedded local resources.
    let urls = ['-clear','-rays'].map(suffix => './assets/glass/'+scene+suffix+'.webp');
    if (location.protocol === 'file:') {
      const file = document.createElement('script');
      await new Promise((resolve,reject) => {
        file.onload = resolve;
        file.onerror = reject;
        file.src = './assets/glass/'+scene+'-local.js';
        document.head.append(file);
      });
      urls = file.plates;
      file.remove();
    }
    return Promise.all(urls.map(async url => {
      const pic = new Image();
      pic.src = url;
      await pic.decode();
      return pic;
    }));
  }
  function fallback() {
    ready = false;
    canvas.hidden = true;
    control.hidden = true;
    sync();
  }
  async function init(sequence) {
    const scene = (mobileCamera && narrow.matches) ? mobileCamera : panel.dataset.scene;
    if (!bento || !ready) fallback();
    gl = canvas.getContext('webgl2', {alpha:false, antialias:false, depth:false, stencil:false, powerPreference:'low-power'});
    if (!gl) return fallback();
    const pics = await plates(scene);
    if (sequence !== generation || gl.isContextLost()) return;
    if (program) gl.deleteProgram(program);
    textures.splice(0).forEach(texture => gl.deleteTexture(texture));
    program = gl.createProgram();
    for (const sh of [shader(gl.VERTEX_SHADER,vertex), shader(gl.FRAGMENT_SHADER,fragment)]) {
      gl.attachShader(program,sh);
      gl.deleteShader(sh);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    gl.uniform1i(gl.getUniformLocation(program,'bento'), bento ? 1 : 0);
    gl.disable(gl.DITHER);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL,gl.NONE);
    pics.forEach((pic,i) => {
      gl.activeTexture(gl.TEXTURE0+i);
      textures[i] = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D,textures[i]);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,pic);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.uniform1i(gl.getUniformLocation(program,i?'transport':'clearGlass'),i);
    });
    texAspect = (pics[0].naturalWidth || 1) / Math.max(1, pics[0].naturalHeight || 1);
    timeLocation = gl.getUniformLocation(program,'t');
    waveLocation = gl.getUniformLocation(program,'wave');
    coverScaleLoc = gl.getUniformLocation(program,'coverScale');
    coverOffsetLoc = gl.getUniformLocation(program,'coverOffset');
    ready = true;
    size();
    canvas.hidden = false;
    control.hidden = false;
    sync();
  }
  function start() {
    const sequence = ++generation;
    init(sequence).catch(error => {
      if (sequence !== generation) return;
      console.error(error);
      fallback();
    });
  }
  canvas.addEventListener('webglcontextlost', e => {
    e.preventDefault();
    generation++;
    program = null;
    textures.length = 0;
    fallback();
  });
  canvas.addEventListener('webglcontextrestored',start);
  control.addEventListener('click',() => {
    stopped = !stopped;
    try { sessionStorage.setItem('tc-motion',stopped ? 'off':'on'); } catch {}
    sync();
  });
  if (mobileCamera) narrow.addEventListener('change',start);
  reduced.addEventListener('change',e => { stopped = e.matches; sync(); });
  new ResizeObserver(size).observe(panel);
  new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; sync(); }).observe(panel);
  document.addEventListener('visibilitychange',sync);
  window.addEventListener('pageshow',() => { size(); sync(); });
  window.setOpticsScene = (nextScene) => {
    if (bento && panel.dataset.scene === nextScene) return;
    panel.dataset.scene = nextScene;
    panel.style.backgroundImage = `url('./assets/glass/${nextScene}.webp')`;
    start();
  };
  async function initCapital() {
    const wraps = [...document.querySelectorAll('.brand-cap')];
    if (!wraps.length) return;
    let urls = ['./assets/glass/capital.webp', './assets/glass/capital-rays.webp'];
    if (location.protocol === 'file:') {
      const file = document.createElement('script');
      await new Promise((resolve,reject) => {
        file.onload = resolve; file.onerror = reject;
        file.src = './assets/glass/capital-local.js';
        document.head.append(file);
      });
      urls = file.plates;
      file.remove();
    }
    const pics = await Promise.all(urls.map(async url => {
      const pic = new Image(); pic.src = url; await pic.decode(); return pic;
    }));
    for (const wrap of wraps) {
      const c = wrap.querySelector('canvas.cap-gl');
      const img = wrap.querySelector('img');
      if (!c || !img) continue;
      const cgl = c.getContext('webgl2', {alpha:true, premultipliedAlpha:true, antialias:false, depth:false, stencil:false, powerPreference:'low-power'});
      if (!cgl) continue;
      const mk = (type, src) => {
        const sh = cgl.createShader(type);
        cgl.shaderSource(sh, src); cgl.compileShader(sh);
        if (!cgl.getShaderParameter(sh, cgl.COMPILE_STATUS)) throw Error(cgl.getShaderInfoLog(sh));
        return sh;
      };
      const prog = cgl.createProgram();
      for (const sh of [mk(cgl.VERTEX_SHADER, vertex), mk(cgl.FRAGMENT_SHADER, capFragment)]) {
        cgl.attachShader(prog, sh); cgl.deleteShader(sh);
      }
      cgl.linkProgram(prog);
      if (!cgl.getProgramParameter(prog, cgl.LINK_STATUS)) throw Error(cgl.getProgramInfoLog(prog));
      cgl.useProgram(prog);
      cgl.disable(cgl.DITHER);
      cgl.pixelStorei(cgl.UNPACK_COLORSPACE_CONVERSION_WEBGL, cgl.NONE);
      pics.forEach((pic, i) => {
        cgl.activeTexture(cgl.TEXTURE0 + i);
        const tex = cgl.createTexture();
        cgl.bindTexture(cgl.TEXTURE_2D, tex);
        cgl.texImage2D(cgl.TEXTURE_2D, 0, cgl.RGBA, cgl.RGBA, cgl.UNSIGNED_BYTE, pic);
        cgl.texParameteri(cgl.TEXTURE_2D, cgl.TEXTURE_WRAP_S, cgl.CLAMP_TO_EDGE);
        cgl.texParameteri(cgl.TEXTURE_2D, cgl.TEXTURE_WRAP_T, cgl.CLAMP_TO_EDGE);
        cgl.texParameteri(cgl.TEXTURE_2D, cgl.TEXTURE_MIN_FILTER, cgl.LINEAR_MIPMAP_LINEAR);
        cgl.texParameteri(cgl.TEXTURE_2D, cgl.TEXTURE_MAG_FILTER, cgl.LINEAR);
        cgl.generateMipmap(cgl.TEXTURE_2D);
        cgl.uniform1i(cgl.getUniformLocation(prog, i ? 'transport' : 'clearGlass'), i);
      });
      const tLoc = cgl.getUniformLocation(prog, 't');
      const resize = () => {
        const box = wrap.getBoundingClientRect();
        const dpr = Math.min(2, devicePixelRatio || 1);
        const w = Math.max(1, Math.round(box.width * dpr)), h = Math.max(1, Math.round(box.height * dpr));
        if (c.width !== w || c.height !== h) { c.width = w; c.height = h; cgl.viewport(0, 0, w, h); }
      };
      const paintCap = (ts) => {
        cgl.clearColor(0, 0, 0, 0);
        cgl.clear(cgl.COLOR_BUFFER_BIT);
        cgl.uniform1f(tLoc, ts);
        cgl.drawArrays(cgl.TRIANGLES, 0, 3);
      };
      resize();
      paintCap((clock / 9800) * .635);
      c.hidden = false;
      img.style.opacity = '0';
      new ResizeObserver(() => { resize(); paintCap((clock / 9800) * .635); }).observe(wrap);
      capRenderers.push({ paint: paintCap });
    }
  }
  sync();
  start();
  initCapital().catch(error => console.error(error));
})();
