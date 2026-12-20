// An existing Defold renderer can draw a Mesh and a Model with different
// vertex layouts. A single override shader that expects mtx_world on both
// fails Metal pipeline creation. Pair the predicates in this script only.
export function withInstancePasses(source, { tag = 'model', instanceTag = 'model_instances', overrides = {} } = {}) {
  const name = value => {
    if (typeof value !== 'string' || !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(value))
      throw Error('Invalid render tag or material name: ' + value);
    return JSON.stringify(value);
  };
  if (typeof source !== 'string' || !source.trim()) throw Error('Expected render script source');
  if (tag === instanceTag) throw Error('Instances need a distinct render tag');
  const bindings = Object.entries(overrides).map(([key, value]) => {
    const material = value === false ? 'false' : name(value);
    return `    [${name(key)}] = ${material}, [hash(${name(key)})] = ${material},`;
  });
  return `local render = (function(api)
  local paired = {}
  local active
  local overrides = {
${bindings.join('\n')}
  }
  local layer = setmetatable({}, { __index = api })
  function layer.predicate(tags)
    local predicate = api.predicate(tags)
    if #tags == 1 and (tags[1] == ${name(tag)} or tags[1] == hash(${name(tag)})) then
      paired[predicate] = api.predicate({${name(instanceTag)}})
    end
    return predicate
  end
  function layer.enable_material(material)
    api.enable_material(material)
    active = material
  end
  function layer.disable_material()
    api.disable_material()
    active = nil
  end
  function layer.draw(predicate, ...)
    api.draw(predicate, ...)
    local instances = paired[predicate]
    if not instances then return end
    if not active then return api.draw(instances, ...) end
    local override = overrides[active]
    if override == nil then error("Missing instance material for " .. tostring(active)) end
    if override == false then return end
    api.enable_material(override)
    api.draw(instances, ...)
    api.enable_material(active)
  end
  return layer
end)(render)
` + source;
}
