// Morph targets (Three.js morphAttributes + morphTargetInfluences), shared by
// threefold_morph.vp, threefold_skinned.vp and their shadow programs.
// Needs, declared by the including program: the vertex stream `morph_vertex`
// (the vertex's index in the source geometry), the sampler `morph_data`, and
// the constants morph_info (x = targets, y = source vertices, z = texture
// width, w = 1 when normal deltas follow), morph_scale (x = position range,
// y = normal range), morph_weights[16] (64 weights, set by threefold.runtime.morph).
//
// morph_data (a PNG written by the compiler) holds every delta as 16-bit
// fixed point in [-range, range]: two texels per vector (RG = x, BA = y; RG = z),
// position deltas of vertex v for target t at texel 2 (v * targets + t), normal
// deltas after all of them.

vec3 morph_fetch(int texel)
{
    int w = int(morph_info.z + 0.5);
    vec4 a = floor(texelFetch(morph_data, ivec2(texel - (texel / w) * w, texel / w), 0) * 255.0 + 0.5);
    int t1 = texel + 1;
    vec4 b = floor(texelFetch(morph_data, ivec2(t1 - (t1 / w) * w, t1 / w), 0) * 255.0 + 0.5);
    return vec3(a.x * 256.0 + a.y, a.z * 256.0 + a.w, b.x * 256.0 + b.y) / 65535.0 * 2.0 - 1.0;
}

// Three.js's blend: base + sum of weight x delta (morphTargetsRelative deltas)
void apply_morph(inout vec3 p, inout vec3 n)
{
    int targets = int(morph_info.x + 0.5);
    if (targets == 0) return;
    int v = int(morph_vertex + 0.5);
    int normals_at = int(morph_info.y + 0.5) * targets * 2;
    for (int t = 0; t < 64; t++)
    {
        if (t >= targets) break;
        float w = morph_weights[t / 4][t - (t / 4) * 4];
        if (w == 0.0) continue;
        int at = (v * targets + t) * 2;
        p += w * morph_fetch(at) * morph_scale.x;
        if (morph_info.w > 0.5) n += w * morph_fetch(normals_at + at) * morph_scale.y;
    }
}
