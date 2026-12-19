// Optional integration. Use a disposable component project and the game's
// real loader and terrain modules, without writing to the game checkout.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildComponents } from 'threefold/components';
import { buildScripts } from '../packages/scripts/build.mjs';

const cwd = path.resolve(process.env.COZY_RAILWAYS ?? fileURLToPath(new URL('../../cozy-railways/', import.meta.url)));
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'threefold-cozy-'));
try {
  const source = path.join(temp,'src');
  fs.mkdirSync(source);
  fs.writeFileSync(path.join(source,'probe.ts'), `
    import { pickingFrame, projectPoint, screenRay, type Point3 } from 'threefold/stdlib/picking'
    import { walkGrid } from 'threefold/stdlib/grid'
    export default function probe(eye: Point3, target: Point3, fov: number, point: Point3,
      depth: (this: void, x: number, z: number) => number) {
      const camera = pickingFrame({eye,target,fov}, 16/9)
      const uv = projectPoint(camera, point)
      if (!uv || uv.u < 0 || uv.u > 1 || uv.v < 0 || uv.v > 1) return
      const {origin:p,direction:d} = screenRay(camera,uv.u,uv.v)
      // Cozy centres its 2 m cells at even X/Z and excavates in 1 m layers.
      let hit: Point3 | undefined
      walkGrid((p.x+1)/2,p.y,(p.z+1)/2,d.x/2,d.y,d.z/2,110,(x,y,z) => {
        if (y < -depth(x,z)) {
          hit = {x,y,z}
          return true
        }
      })
      return hit
    }
  `);
  // Compile the loader as Cozy does, then exercise the same game code as
  // nested lifecycle modules. Both builds live entirely in the temp folder.
  const result = await buildScripts([
    {key:'probe',file:path.join(source,'probe.ts')},
    {key:'loader',file:path.join(cwd,'gameplay/loader.ts')},
  ], path.join(temp,'bundle.lua'), {cacheDir:path.join(temp,'cache')});
  if (!result.ok) throw Error(JSON.stringify(result.diagnostics));
  fs.cpSync(path.join(cwd,'gameplay'),path.join(source,'gameplay'),{recursive:true});
  fs.mkdirSync(path.join(source,'generated'));
  for (const file of fs.readdirSync(path.join(cwd,'generated'))) {
    if (file.endsWith('.ts')) fs.copyFileSync(path.join(cwd,'generated',file),path.join(source,'generated',file));
  }
  fs.writeFileSync(path.join(source,'entry.ts'), 'export function init() {}');
  const warnings = [];
  const files = buildComponents({source, project:temp, entries:{'entry.script':'entry.ts'},
    onWarning: warning => warnings.push(warning)});
  const modules = files.filter(f => f.startsWith('gameplay/') && f.endsWith('.lua'))
    .map(f => path.basename(f,'.lua')).sort();
  if (!modules.includes('loader') || !modules.includes('bore')) throw Error('Missing gameplay modules');
  console.log('Compiled', modules.length, 'Cozy Railways modules with', warnings.length, 'warnings');
  for (const warning of warnings) console.warn(warning.trim().replace(path.relative(process.cwd(), source)+path.sep, ''));
  const names = modules.map(name => JSON.stringify(name)).join(',');
  execFileSync(process.env.LUA ?? 'luajit', ['-'], {cwd, stdio:['pipe','inherit','inherit'],
    env:{...process.env, THREEFOLD_PROBE:temp},
    input:`
      unpack=unpack or table.unpack
      math.atan2=math.atan2 or math.atan
      package.path=os.getenv('THREEFOLD_PROBE')..'/?.lua;'..package.path
      local compiled=require('bundle')
      local game={placement=require('generated.placement').default}
      for _,name in ipairs({${names}}) do
        game[name]=require('gameplay.'..name).default
      end
      package.loaded['generated.gameplay']=game
      local probe=compiled.probe
      local yard=require('src.feature.yard')
      yard.init({moves={}})
      local loader,grid=require('src.feature.digger'),require('src.core.grid')
      yard.view=5
      loader.x,loader.z,loader.yaw=-40,41.15,0
      local original=loader.overhead
      loader.overhead=false
      local cab=loader.lens()
      loader.overhead=true
      local overhead=loader.lens()
      loader.overhead=original
      assert(cab>overhead and overhead>0)
      local count,occluded=0,0
      local function check(layer)
        local cells=loader.scoop()
        assert(#cells==4)
        for _,c in ipairs(cells) do
          local x,z=c.x*2,c.z*2
          assert(grid.depth(c.x,c.z)==layer and grid.height(x,z)==-layer)
          for i=0,8 do
            local blend=i/8
            local eye={x=x+.15,y=1.65+14*blend,z=z+1.5*(1-blend)}
            local point={x=x,y=-layer,z=z}
            local target={x=x+.12,y=-layer,z=z-.08}
            local hit=probe(eye,target,math.rad(cab+(overhead-cab)*blend),point,grid.depth)
            -- At the deepest cut the low camera sees the near bank first
            -- on the two front squares (1.5 * 4 / 5.65 > 1 metre).
            local bank=layer==4 and i==0 and c.z==19
            if bank then occluded=occluded+1 end
            assert(hit and hit.x==c.x and hit.z==(bank and 20 or c.z) and hit.y==(bank and -1 or -layer-1),('layer %d step %d expected %d %d got %s %s %s'):format(layer,i,c.x,c.z,hit and hit.x,hit and hit.y,hit and hit.z))
            count=count+1
          end
        end
      end
      check(0)
      for layer=1,4 do yard.input('use'); check(layer) end
      for layer=3,0,-1 do yard.input('secondary'); check(layer) end
      assert(occluded==2 and count==324)
      print('PASS '..count..' picks during excavation and refill, '..cab..' to '..overhead..' degrees')
      -- Verify the bundle compiler's loader against the same upstream tests.
      game.loader=compiled.loader
      for _,name in ipairs({'loader-crossing','loader-delivery','loader-edge','loader-fill',
                            'bore','bore-crossing','fittings','shaft-ladder','shaft-roof','shaft-stairs',
                            'earth-patch','terrain-buffers','district-buffers'}) do
        for id in pairs(package.loaded) do
          if id:match('^src%.') then package.loaded[id]=nil end
        end
        dofile('tests/'..name..'.lua')
      end
    `});
} finally {
  fs.rmSync(temp,{recursive:true,force:true});
}
