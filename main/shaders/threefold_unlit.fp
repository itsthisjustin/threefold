#version 140
// threefold unlit fragment program (Points, Lines, Sprites): Three.js's
// PointsMaterial / LineBasicMaterial / SpriteMaterial: colour x vertex colour x
// map, opacity, alphaTest, fog, then the same tone mapping and output encoding
// as threefold.fp (they are tone mapped in Three.js too).

in highp vec2 var_texcoord0;
in mediump vec4 var_color;
in highp float var_dist;

out vec4 out_fragColor;

uniform fs_uniforms
{
    mediump vec4 base_color;   // rgb sRGB, a = opacity
    mediump vec4 unlit_tex;    // x = map on, y = alpha test, z = fog on
    mediump vec4 params;       // z = fog density, w = fog on (scene)
    mediump vec4 fog_color;
};

uniform mediump sampler2D tex0;

#include "/main/shaders/threefold_color.glsl"

void main()
{
    vec4 c = vec4(to_linear(base_color.rgb) * to_linear(var_color.rgb), base_color.a * var_color.a);
    if (unlit_tex.x > 0.5) {
        vec4 t = texture(tex0, var_texcoord0);
        c.rgb *= to_linear(t.rgb);
        c.a *= t.a;
    }
    if (c.a < unlit_tex.y) discard;
    vec3 color = c.rgb;
    if (params.w > 0.5 && unlit_tex.z > 0.5) {
        float fog_amount = clamp(1.0 - exp(-params.z * params.z * var_dist * var_dist), 0.0, 1.0);
        color = mix(color, to_linear(fog_color.rgb), fog_amount);
    }
    out_fragColor = vec4(display_color(color), c.a);
}
