components {
  id: "relay"
  component: "/threefold/runtime/relay.script"
}
embedded_components {
  id: "collision"
  type: "collisionobject"
  data: "type: COLLISION_OBJECT_TYPE_KINEMATIC\nmass: 0.0\nfriction: 0.0\nrestitution: 0.0\ngroup: \"player\"\nmask: \"world\"\nembedded_collision_shape {\n  shapes {\n    shape_type: TYPE_CAPSULE\n    position { x: 0.0 y: 0.9 z: 0.0 }\n    rotation { x: 0.0 y: 0.0 z: 0.0 w: 1.0 }\n    index: 0\n    count: 2\n  }\n  data: 0.24\n  data: 1.32\n}\n"
}
