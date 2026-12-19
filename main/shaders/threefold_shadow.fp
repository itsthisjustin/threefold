#version 140

// Depth-only pass; the colour output is unused. Cutout materials (Three.js
// alphaTest) discard the same pixels as in the main pass, so their shadows
// have the same holes.
in highp vec2 var_texcoord0;

out vec4 out_fragColor;

uniform sampler2D tex0;

uniform fs_uniforms
{
    mediump vec4 tex_params;     // x = albedo map on, y = repeats per meter
    mediump vec4 tex_params2;    // y = alpha test (0 = off)
};

void main()
{
    if (tex_params2.y > 0.0 && tex_params.x > 0.5)
    {
        if (texture(tex0, var_texcoord0 * max(tex_params.y, 1e-4)).a < tex_params2.y) discard;
    }
    out_fragColor = vec4(1.0);
}
