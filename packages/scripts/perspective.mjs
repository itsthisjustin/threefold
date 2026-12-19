import fs from 'node:fs'
import path from 'node:path'
import { STDLIB } from './build.mjs'

// Install the optional outdoor camera pipeline in a clean staged Defold project.
export function installPerspective({ project, passes = {}, effects = {} }) {
  const dir = path.join(project, 'main/renderer/preview.render')
  const settings = { scale: 1, ambient_scale: 0.5, radius: 0.46, ao: 1, bloom: 0, grade: 0, blur: 0 }
  for (const [key, value] of Object.entries(effects)) {
    if (!Object.hasOwn(settings, key) || !Number.isFinite(value)) throw Error('Invalid effect ' + key)
    settings[key] = value
  }
  const fxdir = path.join(project, 'stdlib/postfx') + '/'
  const template = path.join(STDLIB, 'postfx') + '/'
  const file = dir + '_script'
  let source = fs.readFileSync(file, 'utf8')
  let resources = fs.readFileSync(dir, 'utf8')
  if (resources.includes('bodycam_meter')) throw Error('Perspective already installed. Stage a fresh renderer before rebuilding.')
  resources += `
materials { name: "postfx_ambient" material: "/stdlib/postfx/ambient.material" }
materials { name: "bodycam_meter" material: "/stdlib/postfx/meter.material" }
materials { name: "postfx_glow" material: "/stdlib/postfx/glow.material" }
`
  // Free unused shadow override samplers only when the scene proves them unnecessary.
  for (const kind of ['skinned', 'morph']) {
    if (passes[kind] !== false) continue
    const name = 'threefold_' + kind + '_shadow'
    resources = resources.replace(new RegExp('materials\\s*\\{\\s*name: "' + name + '"[^}]*\\}'), '')
    source = source.replace(
      new RegExp(
        '    render.enable_material\\("' +
          name +
          '"\\)\\n    render.draw\\(self\\.' +
          kind +
          '_pred, [^\\n]*\\n    render.disable_material\\(\\)\\n',
      ),
      '',
    )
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
  insert(
    'if message_id == hash("threefold_camera") then',
    `if message_id == hash("bodycam") then self.optics=message.optics self.sensor=message.sensor return end
    if message_id == hash("weather") then self.weather=message.weather self.clock=message.clock return end`,
  )
  insert(
    '-- viewmodel pass',
    `if self.shadow then render.disable_texture("shadow_map") end
    if self.local_light then render.disable_texture("local_map") end
    if self.beam then render.disable_texture("beam_map") end
    if self.light_tex then render.disable_texture("light_data") end
    if self.probe_tex then render.disable_texture("probe_data") end
    self.fx.constants.weather=self.weather or vmath.vector4(0)
    self.fx.constants.clock_fx=self.clock or vmath.vector4(0)
    local ray=self.target-self.eye; self.fx.constants.horizon=vmath.vector4(ray.x,ray.y,ray.z,self.clear_color.x)
    self.fx.constants.viewer=vmath.vector4(self.eye.x,self.eye.y,self.eye.z,self.local_light and self.local_light.eye.x or -1000)
    local B=self.beam; self.fx.constants.lantern=B and vmath.vector4(B.eye.x,B.eye.y,B.eye.z,math.tan(.5*B.fov)) or vmath.vector4(0,0,0,0)
    meter(self)
    fx.finish(self.fx,self.near,self.far,self.fov,12)
    render.disable_texture("meter_tex")
    render.enable_state(graphics.STATE_DEPTH_TEST)
    if self.shadow then render.enable_texture("shadow_map",self.shadow_target,graphics.BUFFER_TYPE_DEPTH_BIT) end
    if self.local_light then render.enable_texture("local_map",self.local_target,graphics.BUFFER_TYPE_DEPTH_BIT) end
    if self.beam then render.enable_texture("beam_map",self.beam_target,graphics.BUFFER_TYPE_DEPTH_BIT) end
    if self.light_tex then render.enable_texture("light_data",self.light_tex) end
    if self.probe_tex then render.enable_texture("probe_data",self.probe_tex) end`,
  )
  const uniforms = fs
    .readFileSync(template + 'lens.glsl', 'utf8')
    .replace(
      'uniform fs_uniforms {',
      'uniform fs_uniforms {\n    highp vec4 optics; highp vec4 sensor; highp vec4 horizon; highp vec4 viewer; highp vec4 lantern; highp vec4 weather; highp vec4 clock_fx;',
    )
  const pathConstants = ['prevRight', 'prevUp', 'prevForward', 'shutterPath']
  const sky = fs.readFileSync(template + 'sky.glsl', 'utf8')
  const camera = fs.readFileSync(template + 'bodycam.glsl', 'utf8')
  let shader = fs.readFileSync(template + 'finish.fp', 'utf8')
  // Patch just the staged SDK finish pass. Fail the build on upstream drift.
  function replaceOnce(marker, replacement) {
    if (shader.split(marker).length !== 2) throw Error('Finish pass changed at ' + marker)
    shader = shader.replace(marker, replacement)
  }
  replaceOnce('#include "/stdlib/postfx/lens.glsl"', uniforms.replace('highp vec4 optics;', 'highp vec4 optics; ' +
    pathConstants.map(name => 'highp vec4 ' + name + ';').join(' ')) + '\n' + sky)
  replaceOnce('float visibility(float z)', camera + '\nfloat visibility(float z, vec2 uv)')
  replaceOnce('vec3 bloom()', 'vec3 bloom(vec2 uv)')
  replaceOnce('vec3 lensColor(float z)', 'vec3 lensColor(float z, vec2 uv)')
  replaceOnce('vec3 base = pixel.rgb;', 'vec3 base = optics.x > .5 ? shutter(uv,z) : pixel.rgb;')
  replaceOnce(
    'float z = depthAt(uv);',
    `vec2 sampleUV = optics.x > .5 ? lensUV(uv) : uv;
    float z = depthAt(sampleUV);`,
  )
  replaceOnce(
    'vec3 c = lensColor(z) * visibility(z);',
    `vec3 c = z > lens.y*.99 ? atmosphere(sampleUV) : lensColor(z,sampleUV) * visibility(z,sampleUV);
    if(horizon.w<.27 || lantern.w>0.) c+=mist(sampleUV,z);`,
  )
  replaceOnce('look.z*bloom()', 'look.z*bloom(sampleUV)')
  replaceOnce('vec2 edge = uv-.5;', 'c = storm(sampleUV,z,c);\n    vec2 edge = uv-.5;')
  replaceOnce(
    'frag = vec4(sqrt(max(mix(c,graded,look.w),vec3(0.0))),1.0);',
    `vec3 rgb = sqrt(max(mix(c,graded,look.w),vec3(0.0)));
    frag = vec4(optics.x > .5 ? sensorColor(rgb,uv) : rgb,1.0);`,
  )
  // Check all shader and renderer hooks before modifying the project.
  fs.cpSync(template, fxdir, { recursive: true })
  fs.writeFileSync(dir, resources)
  fs.writeFileSync(
    file,
    'local meter=require "stdlib.postfx.meter"\nlocal fx=require "stdlib.postfx.pipeline"\n' + source,
  )
  fs.writeFileSync(fxdir + 'finish.fp', shader)
  fs.appendFileSync(
    fxdir + 'finish.material',
    pathConstants.map(name => `fragment_constants { name: "${name}" type: CONSTANT_TYPE_USER }\n`).join('') +
    `fragment_constants { name: "optics" type: CONSTANT_TYPE_USER }
fragment_constants { name: "sensor" type: CONSTANT_TYPE_USER }
samplers { name: "meter_tex" wrap_u: WRAP_MODE_CLAMP_TO_EDGE wrap_v: WRAP_MODE_CLAMP_TO_EDGE filter_min: FILTER_MODE_MIN_NEAREST filter_mag: FILTER_MODE_MAG_NEAREST }
` +
      '\nfragment_constants { name: "horizon" type: CONSTANT_TYPE_USER }\nfragment_constants { name: "viewer" type: CONSTANT_TYPE_USER }\nfragment_constants { name: "lantern" type: CONSTANT_TYPE_USER }\nfragment_constants { name: "weather" type: CONSTANT_TYPE_USER }\nfragment_constants { name: "clock_fx" type: CONSTANT_TYPE_USER }\n',
  )
}
