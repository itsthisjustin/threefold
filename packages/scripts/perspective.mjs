import fs from 'node:fs'
import path from 'node:path'
import { STDLIB } from './build.mjs'
import { LIGHT_TEX_WIDTH } from '../compiler/lightgrid.mjs'

const literal = n => Number.isInteger(n) ? n.toFixed(1) : String(n)

// Install the optional outdoor camera pipeline in a clean staged Defold project.
export function installPerspective({ project, passes = {}, effects = {}, lightIds = [] }) {
  const dir = path.join(project, 'main/renderer/preview.render')
  const settings = { scale: 1, ambient_scale: 0.5, radius: 0.46, ao: 0, bloom: 0, grade: 0, blur: 0 }
  const { bodycam = false, sky = false, shafts = [], antialias = false, bodycamGrain = 1, bodycamFringe = 1,
    supersampleLimit, ...numeric } = effects
  if (![bodycam, sky, antialias].every(v => typeof v === 'boolean')) throw Error('Invalid effect flag')
  if (![bodycamGrain, bodycamFringe].every(v => Number.isFinite(v) && v >= 0 && v <= 1))
    throw Error('Expected bodycamGrain and bodycamFringe between 0 and 1')
  if (supersampleLimit !== undefined) {
    if (!Number.isSafeInteger(supersampleLimit) || supersampleLimit < 1)
      throw Error('Expected a positive pixel count for supersampleLimit')
    settings.supersampleLimit = supersampleLimit
  }
  if (!Array.isArray(shafts) || (shafts.length && !sky)) throw Error('Light shafts require sky')
  let linked = false
  const shaftCalls = shafts.map(point => {
    if (Array.isArray(point)) {
      if (point.length !== 4 || !point.every(Number.isFinite) || point[3] <= 0)
        throw Error('Expected light shaft [x, y, z, spread]')
      const [x, y, z, spread] = point.map(literal)
      return `air+=vec3(1.,.66,.36)*shaft(ray,farT,vec3(${x},${y},${z}),${spread});`
    }
    const { light, offset = [0, 0, 0], spread } = point ?? {}
    if (typeof light !== 'string' || !light || !Array.isArray(offset) || offset.length !== 3 ||
        !offset.every(Number.isFinite) || !Number.isFinite(spread) || spread <= 0)
      throw Error('Expected a shaft with a light ID, positive spread and optional [x, y, z] offset')
    const index = lightIds.indexOf(light)
    if (index < 0) throw Error('Unknown shaft light: ' + light)
    if (index !== lightIds.lastIndexOf(light)) throw Error('Ambiguous shaft light: ' + light)
    // Match the light grid's packed order, including on cached scene builds.
    const texel = index * 4
    const coord = `ivec2(${texel % LIGHT_TEX_WIDTH},${Math.floor(texel / LIGHT_TEX_WIDTH)})`
    linked = true
    return `air+=linkedShaft(ray,farT,${coord},vec3(${offset.map(literal).join(',')}),${literal(spread)});`
  }).join('\n  ')
  for (const [key, value] of Object.entries(numeric)) {
    if (!Object.hasOwn(settings, key) || !Number.isFinite(value)) throw Error('Invalid effect ' + key)
    settings[key] = value
  }
  if (settings.scale <= 0 || (antialias && (settings.scale < 1 || settings.scale > 2)))
    throw Error('Expected a positive scale and 1 to 2 for antialias')
  const fxdir = path.join(project, 'stdlib/postfx') + '/'
  const template = path.join(STDLIB, 'postfx') + '/'
  const file = dir + '_script'
  let source = fs.readFileSync(file, 'utf8')
  let resources = fs.readFileSync(dir, 'utf8')
  if (source.includes('local fx=require')) throw Error('Perspective already installed. Stage a fresh renderer before rebuilding.')
  const passesEnabled = { ambient: settings.ao !== 0, glow: settings.bloom !== 0, meter: bodycam }
  for (const [name, enabled] of Object.entries(passesEnabled)) {
    if (!enabled) continue
    const id = name === 'meter' ? 'bodycam_meter' : 'postfx_' + name
    resources += `\nmaterials { name: "${id}" material: "/stdlib/postfx/${name}.material" }\n`
  }
  // Free unused shadow override samplers only when the scene proves them unnecessary.
  for (const kind of ['skinned', 'morph', 'instanced']) {
    if (passes[kind] !== false) continue
    const name = 'threefold_' + kind + '_shadow'
    resources = resources.replace(new RegExp('materials\\s*\\{\\s*name: "' + name + '"[^}]*\\}'), '')
    const frustum = kind === 'instanced' ? ', mtx_light' : ''
    const call = '    draw_deformed_depth(self, "' + name + '", self.' + kind + '_pred, self.' + kind + '_double_pred' + frustum + ')'
    source = source.replace(call, '')
    if (source.includes(name) || resources.includes(name))
      throw Error('Renderer override changed for ' + kind)
  }
  function insert(marker, body) {
    if (source.split(marker).length !== 2) throw Error('Renderer changed at ' + marker)
    source = source.replace(marker, body + '\n    ' + marker)
  }
  insert(
    'self.gui_pred =',
    'self.fx = fx.new({' +
      Object.entries(settings)
        .map(([k, v]) => k + '=' + v)
        .join(',') +
      '})',
  )
  insert(
    'local view = look_at(self.eye, self.target)',
    `if w<1 or h<1 then return end
    fx.begin(self.fx,w,h)
    render.clear({[graphics.BUFFER_TYPE_COLOR0_BIT]=self.clear_color,[graphics.BUFFER_TYPE_DEPTH_BIT]=1})`,
  )
  const messages = []
  const setup = []
  const constants = []
  if (bodycam) {
    messages.push('if message_id == hash("bodycam") then self.optics=message.optics self.sensor=message.sensor return end')
    constants.push('optics', 'sensor', 'prevRight', 'prevUp', 'prevForward', 'shutterPath')
  }
  if (sky || bodycam) {
    messages.push('if message_id == hash("weather") then self.weather=message.weather self.clock=message.clock return end')
    constants.push('weather')
    setup.push('self.fx.constants.weather=self.weather or vmath.vector4(0)')
    insert('if message_id == hash("threefold_camera") then', messages.join('\n    '))
  }
  if (sky) {
    constants.push('clock_fx', 'horizon', 'viewer', 'lantern', 'localShaft')
    setup.push(`self.fx.constants.clock_fx=self.clock or vmath.vector4(0)
    local ray=self.target-self.eye; self.fx.constants.horizon=vmath.vector4(ray.x,ray.y,ray.z,self.clear_color.x)
    self.fx.constants.viewer=vmath.vector4(self.eye.x,self.eye.y,self.eye.z,0)
    local L=self.local_light; self.fx.constants.localShaft=L and vmath.vector4(L.eye.x,L.eye.y,L.eye.z,L.shaft or 0) or vmath.vector4(0)
    local B=self.beam; self.fx.constants.lantern=B and vmath.vector4(B.eye.x,B.eye.y,B.eye.z,math.tan(.5*B.fov)) or vmath.vector4(0,0,0,0)`)
  }
  if (bodycam) setup.push('meter(self)')
  insert(
    '-- viewmodel pass',
    `if self.shadow then render.disable_texture("shadow_map") end
    if self.local_light then render.disable_texture("local_map") end
    if self.beam then render.disable_texture("beam_map") end
    if self.light_tex then render.disable_texture("light_data") end
    if self.probe_tex then render.disable_texture("probe_data") end
    ${setup.join('\n    ')}
    fx.finish(self.fx,self.near,self.far,self.fov,12${linked ? ',self.light_tex' : ''})
    ${bodycam ? 'render.disable_texture("meter_tex")' : ''}
    render.enable_state(graphics.STATE_DEPTH_TEST)
    if self.shadow then render.enable_texture("shadow_map",self.shadow_target,graphics.BUFFER_TYPE_DEPTH_BIT) end
    if self.local_light then render.enable_texture("local_map",self.local_target,graphics.BUFFER_TYPE_DEPTH_BIT) end
    if self.beam then render.enable_texture("beam_map",self.beam_target,graphics.BUFFER_TYPE_DEPTH_BIT) end
    if self.light_tex then render.enable_texture("light_data",self.light_tex) end
    if self.probe_tex then render.enable_texture("probe_data",self.probe_tex) end`,
  )
  const read = name => fs.readFileSync(template + name, 'utf8')
  const uniforms = read('lens.glsl').replace('uniform fs_uniforms {',
    'uniform fs_uniforms {\n' + constants.map(name => '    highp vec4 ' + name + ';').join('\n'))
  let shader = read('finish.fp')
  let material = read('finish.material')
  function replaceOnce(marker, replacement) {
    if (shader.split(marker).length !== 2) throw Error('Finish pass changed at ' + marker)
    shader = shader.replace(marker, replacement)
  }
  const skySource = sky ? read('sky.glsl').replace('// LIGHT_SHAFTS', shaftCalls) : ''
  if (linked) {
    material += `
samplers {
    name: "light_data"
    wrap_u: WRAP_MODE_CLAMP_TO_EDGE
    wrap_v: WRAP_MODE_CLAMP_TO_EDGE
    filter_min: FILTER_MODE_MIN_NEAREST
    filter_mag: FILTER_MODE_MAG_NEAREST
}
`
  }
  replaceOnce('#include "/stdlib/postfx/lens.glsl"', uniforms + (linked ? '#define THREEFOLD_LINKED_SHAFTS\n' : '') + skySource)
  const camera = bodycam ? `#define BODYCAM_GRAIN ${literal(bodycamGrain)}
#define BODYCAM_FRINGE ${literal(bodycamFringe)}
${read('bodycam.glsl')}` : ''
  const resolve = antialias ? (sky ? '#define THREEFOLD_RESOLVE_SKY\n' : '') + read('resolve.glsl') : ''
  replaceOnce('float visibility(float z)', [camera, resolve, 'float visibility(float z, vec2 uv)'].join('\n'))
  replaceOnce('vec3 bloom()', 'vec3 bloom(vec2 uv)')
  const pixelArg = antialias ? ', vec4 pixel' : ''
  replaceOnce('vec3 lensColor(float z)', `vec3 lensColor(float z, vec2 uv${pixelArg})`)
  if (antialias) replaceOnce('vec4 pixel = texture(scene_tex,uv);', '')
  if (bodycam) {
    replaceOnce('vec3 base = pixel.rgb;', 'vec3 base = optics.x > .5 ? shutter(uv,z,pixel.rgb) : pixel.rgb;')
    replaceOnce('frag = vec4(sqrt(max(mix(c,graded,look.w),vec3(0.0))),1.0);',
      `vec3 rgb = sqrt(max(mix(c,graded,look.w),vec3(0.0)));
    frag = vec4(optics.x > .5 ? sensorColor(rgb,uv) : rgb,1.0);`)
    material += '\nsamplers { name: "meter_tex" wrap_u: WRAP_MODE_CLAMP_TO_EDGE wrap_v: WRAP_MODE_CLAMP_TO_EDGE filter_min: FILTER_MODE_MIN_NEAREST filter_mag: FILTER_MODE_MAG_NEAREST }\n'
  }
  replaceOnce('float z = depthAt(uv);',
    `vec2 sampleUV = ${bodycam ? 'optics.x > .5 ? lensUV(uv) : uv' : 'uv'};
    float z = depthAt(sampleUV);${antialias ? '\n    float skyWeight; vec4 pixel = resolveScene(sampleUV,z,skyWeight);' : ''}`)
  const base = `lensColor(z,sampleUV${antialias ? ',pixel' : ''})` + (passesEnabled.ambient ? ' * visibility(z,sampleUV)' : '')
  let color = `vec3 c = ${base};`
  if (sky) {
    color = antialias
      ? `vec3 c = skyWeight >= 1. ? vec3(0.) : ${base};
    if(skyWeight>0.) c=mix(c,atmosphere(sampleUV),skyWeight);`
      : `vec3 c = z > lens.y*.99 ? atmosphere(sampleUV) : ${base};`
    color += '\n    if(horizon.w<.27 || lantern.w>0.) c+=mist(sampleUV,z);'
  }
  replaceOnce('vec3 c = lensColor(z) * visibility(z);', color)
  if (sky) replaceOnce('vec2 edge = uv-.5;', 'c = storm(sampleUV,z,c);\n    vec2 edge = uv-.5;')
  if (passesEnabled.glow) replaceOnce('look.z*bloom()', 'look.z*bloom(sampleUV)')
  else shader = shader.replace(/^    c \+= look\.z.*$/m, '')
  for (const [name, fn] of [['ambient', 'float visibility'], ['glow', 'vec3 bloom']]) {
    if (passesEnabled[name]) continue
    replaceOnce(`uniform sampler2D ${name}_tex;`, '')
    shader = shader.replace(new RegExp('^' + fn + '\\([^]*?^}', 'm'), '')
    material = material.replace(new RegExp('samplers {\\s*name: "' + name + '_tex"[^}]*}'), '')
  }
  material += constants.map(name => `\nfragment_constants { name: "${name}" type: CONSTANT_TYPE_USER }\n`).join('')
  fs.mkdirSync(fxdir, { recursive: true })
  for (const name of ['screen.go', 'screen.mesh', 'screen.buffer', 'screen.vp', 'lens.glsl'])
    fs.copyFileSync(template + name, fxdir + name)
  for (const [name, enabled] of Object.entries(passesEnabled)) {
    if (enabled) for (const ext of ['.fp', '.material']) fs.copyFileSync(template + name + ext, fxdir + name + ext)
  }
  if (bodycam) fs.copyFileSync(template + 'meter.lua', fxdir + 'meter.lua')
  fs.copyFileSync(template + 'pipeline.lua', fxdir + 'pipeline.lua')
  fs.writeFileSync(dir, resources)
  const meter = bodycam ? 'local meter=require "stdlib.postfx.meter"\n' : ''
  fs.writeFileSync(file, meter + 'local fx=require "stdlib.postfx.pipeline"\n' + source)
  fs.writeFileSync(fxdir + 'finish.fp', shader)
  fs.writeFileSync(fxdir + 'finish.material', material)
}
