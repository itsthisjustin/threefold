-- Run from the SDK root after building Bellwether. Use the same compiled
-- game, world, narrow phase and Lua process for both search strategies.
local root = os.getenv('BELLWETHER') or '../bellwether'
package.path = root .. '/.build/project/?.lua;' .. package.path
local Game, S, world = require('game'), require('spatial'), require('world')
local g = Game.new(world)
assert(g.interactions, 'Rebuild Bellwether with the grid index first')
local empty = {}
-- Original static rectangle + full interaction scan.
local function reference(self,x,y,z,dx,dy,dz,range)
    local hit
    local function test(o)
        local t = S.ray(o,o.t or 0,x,y,z,dx,dy,dz,range)
        if t and t < range then hit,range = o,t end
    end
    local x2,z2 = x+dx*range,z+dz*range
    for i=math.floor(math.min(x,x2)/6),math.floor(math.max(x,x2)/6) do
        for k=math.floor(math.min(z,z2)/6),math.floor(math.max(z,z2)/6) do
            for _,o in ipairs(self.cells[i*1024+k] or empty) do test(o) end
        end
    end
    for _,o in ipairs(self.world.objects) do if self:present(o) then test(o) end end
    return hit,range
end

-- Compare movement against the previous scan at and around the moving parts.
local function blocked(self,x,z)
    local cell=math.floor(x/6)*1024+math.floor(z/6)
    for _,o in ipairs(self.cells[cell] or empty) do
        if S.overlap(o,x,z,0,self.floor) then return true end
    end
    for _,o in ipairs(self.world.objects) do
        if o.kind~='pull' and o.kind~='item' and o.kind~='file' and o.kind~='relic'
            and self:present(o) and S.overlap(o,x,z,o.t,self.floor) then return true end
    end
end

-- Travel changes both the van's position and orientation.
local transport = require('transport')
for stop=7,0,-1 do
    transport.park(g,stop)
    local van = g.by.van
    local z = van.z + van.d/2 + 1
    local expected,d = reference(g,van.x,van.y,z,0,0,-1,2)
    local actual,e = g:ray(van.x,van.y,z,0,0,-1,2)
    assert(expected == van and actual == van and math.abs(d-e)<1e-8, 'van at stop '..stop)
    assert(g:blocked(van.x,van.z), 'missing van collision at stop '..stop)
end
print('PASS parked van at all eight stops')

local rays = {}
for _,o in ipairs(world.objects) do
    for n=0,7 do
        local angle = n*math.pi/4
        local dx,dz = math.cos(angle),math.sin(angle)
        local distance = n%2 == 0 and 1.5 or 7
        rays[#rays+1] = {o.x-dx*distance,o.y,o.z-dz*distance,dx,0,dz,distance+1}
    end
    rays[#rays+1] = {o.x,o.y+2,o.z,0,-1,0,4}
end
-- Long oblique traces across cell boundaries, plus the Willow Street walk.
for i=0,399 do
    local angle = i*.17
    rays[#rays+1] = {i*.15,1.65,-2,math.cos(angle),-.1,math.sin(angle),i%2==0 and 2.2 or 32}
end
local unpack = table.unpack or unpack
local hits,probes,positions = 0,0,0
for _,phase in ipairs({0,.5,1}) do
    for _,o in ipairs(world.objects) do o.t = phase end
    for _,o in ipairs(world.objects) do
        local x,z=S.pose(o,phase)
        for _,offset in ipairs({0,.23,-.23,.75,-.75}) do
            local px,pz=x+offset,z-offset
            assert(blocked(g,px,pz)==g:blocked(px,pz), 'movement changed near '..o.id)
            positions=positions+1
        end
    end
    for n,r in ipairs(rays) do
        local expected,d = reference(g,unpack(r))
        local actual,e = g:ray(unpack(r))
        assert(expected == actual and math.abs(d-e)<1e-8, ('ray %d pose %.1f: %s/%g vs %s/%g'):format(
            n,phase,expected and expected.id or '-',d,actual and actual.id or '-',e))
        if actual then hits = hits+1 end
        probes = probes+1
    end
end
print(('PASS %d movement probes'):format(positions))
print(('PASS %d rays (%d hits), %d solids, %d interactions'):format(probes,hits,#world.solids,#world.objects))

local function time(fn)
    collectgarbage('collect')
    local start = os.clock()
    for _,r in ipairs(rays) do fn(g,unpack(r)) end
    return (os.clock()-start)*1e6/#rays
end
local before,after = {},{}
for i=1,5 do
    if i%2==0 then after[i]=time(g.ray); before[i]=time(reference)
    else before[i]=time(reference); after[i]=time(g.ray) end
end
table.sort(before)
table.sort(after)
print(('%s, median of 5 passes, %d rays/pass, open pose: %.2f -> %.2f us/ray (%.2fx)'):format(
    jit and jit.version or _VERSION,#rays,before[3],after[3],before[3]/after[3]))

-- Count work separately so instrumentation does not affect the timings.
-- Includes narrow-phase recursion into individual drawer and tray parts.
local original = S.ray
local function boxTests(fn)
    local n = 0
    S.ray = function(...)
        n = n+1
        return original(...)
    end
    for _,r in ipairs(rays) do fn(g,unpack(r)) end
    S.ray = original
    return n
end
local scanned,indexed = boxTests(reference),boxTests(g.ray)
print(('Box tests per pass: %d -> %d (%.1f%% fewer)'):format(scanned,indexed,100*(1-indexed/scanned)))
assert(indexed < scanned, 'grid no longer reduces narrow-phase work')
