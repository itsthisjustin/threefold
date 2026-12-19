// Perspective camera, depth sampled in [0,1]. Work in positive view depth.
uniform highp sampler2D depth_tex;
uniform fs_uniforms {
    highp vec4 frame; // inverse source width, height, vertical half tangent, aspect
    highp vec4 lens;  // near, far, focus distance, blur radius
    highp vec4 look;  // AO radius, AO gain, bloom gain, grade mix
};
float depthAt(vec2 p) {
    float d = texture(depth_tex, p).r;
    return lens.x * lens.y / (lens.y - (lens.y - lens.x) * d);
}
