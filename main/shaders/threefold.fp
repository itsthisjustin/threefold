#version 140
// highp: GGX's peak (1 / (pi a^2), up to ~8e4 at the minimum roughness) and
// its small terms (a^4 ~ 4e-6) are outside mediump's range
precision highp float;
// threefold PBR-lite fragment program.
// Cook-Torrance GGX specular + Lambertian diffuse, one directional light +
// up to 4 point lights, hemisphere ambient + environment specular, emissive,
// fog, ACES tone mapping. Inputs (constants, vertex colors, textures) are sRGB;
// shading is linear. var_position / var_normal are WORLD space.
//
// Material parameters arrive as fragment constants set per-mesh via go.set()
// by the threefold runtime adapter (base_color, roughness, metallic, emissive,
// tint applied through var_color).

in highp vec4 var_position;
in mediump vec3 var_normal;
in highp vec2 var_texcoord0;
in highp vec2 var_texcoord1;
in mediump vec4 var_color;
in mediump float var_ao;
in highp vec4 var_light_pos;

out vec4 out_fragColor;

#ifdef THREEFOLD_INSTANCED
// Defold supplies these once per pass. A time-of-day change therefore
// doesn't need new material overrides on every copy.
#define light_dir instance_light_dir
#define light_color instance_light_color
#define ambient instance_ambient
#define fog_color instance_fog_color
#endif

uniform fs_uniforms
{
    mediump vec4 base_color;     // rgb + alpha
    mediump vec4 emissive;       // rgb, w unused
    mediump vec4 light_dir;      // world-space direction TO the light (normalized), w = intensity
    mediump vec4 light_color;    // rgb, w unused
    mediump vec4 ambient;        // rgb, w = intensity
    mediump vec4 params;         // x=roughness, y=metallic, z=fog_density, w=fog on
    mediump vec4 fog_color;      // rgb, w unused
    mediump vec4 camera_pos;     // world-space camera position, w = linear exposure minus one
    // Point and spot lights live in the light_data texture (any number; see
    // packages/compiler/lightgrid.mjs): a world-space grid of cells, each
    // listing the lights that reach it. Set by the render script.
    highp vec4 light_grid_min;   // xyz grid origin, w = cell size (meters)
    highp vec4 light_grid_dims;  // xyz cells per axis
    highp vec4 light_layout;     // x = first cell texel, y = first index texel,
                                 // z = texture width, w = light count (0 = none)
    highp vec4 spot_pos;         // flashlight: xyz position, w = range (0 = off)
    mediump vec4 spot_dir;       // xyz direction the beam points, w = cos(outer angle)
    mediump vec4 spot_color;     // rgb (sRGB), w = intensity (candela)
    mediump vec4 spot_params;    // x = cos(inner angle), y = shadow, z = soft source radius (m), w = diffuse bounce
    mediump vec4 tex_params;     // x = albedo map on (0/1), y = repeats per meter
                                 // (1 / texture_scale), z = normal map strength
                                 // (0 = off), w = ORM map on (0/1)
    mediump vec4 tex_params2;    // x = emissive map on (0/1), y = alpha test
                                 // (Three.js alphaTest; 0 = off), z = thin diffuse transmission, w = wetness
    mediump vec4 tex_params3;    // x = light map intensity (0 = none), y = its UV set (0/1),
                                 // z = environment intensity (0 = none), w = environment rotation about Y
    highp vec4 water_field;      // XZ centre, width in metres (zero disables), height range
    highp vec4 normal_flow;      // xy = normal UV offset, z = detail frequency, w = detail strength
    highp vec4 probe_layout;     // light probes (probe_data): x = grid count, y = global
                                 // LightProbe coefficients present (0/1), z = texture width
    highp mat4 beam_matrix;
    highp mat4 local_matrix;
    highp vec4 local_shadow;
    highp vec4 shadow_params;    // x = shadows on (0/1), y = shadow texel size
                                 // (1 / resolution), z = depth bias, w = filter
                                 // radius in texels
};

uniform sampler2D tex0;  // albedo (sRGB)
uniform sampler2D tex1;  // normal map, tangent space, OpenGL convention (+Y up); RG used
uniform sampler2D tex2;  // ORM: R = ambient occlusion, G = roughness, B = metallic
uniform sampler2D tex3;  // emissive map (sRGB), multiplies the emissive colour
uniform sampler2D tex4;  // light map (sRGB): baked irradiance, Three.js lightMap
uniform sampler2D tex5;  // environment atlas (packages/scene/maps.mjs): equirect radiance
                         // prefiltered at roughness 0, 0.2 .. 1, then irradiance; RGBM
uniform highp sampler2D light_data;  // RGBA32F light texture, read with texelFetch

const int MAX_PER_CELL = 128;   // packages/compiler/lightgrid.mjs

highp vec4 light_texel(int i)
{
    int w = int(light_layout.z);
    return texelFetch(light_data, ivec2(i - (i / w) * w, i / w), 0);
}
uniform highp sampler2D beam_map;
uniform highp sampler2D local_map;
uniform highp sampler2D shadow_map;  // sun depth (bound by the render script)

// --- light probes (THREE.LightProbe, LightProbeGrid), packages/compiler/lighting.mjs
uniform highp sampler2D probe_data;  // RGBA32F, read with texelFetch
const int MAX_PROBE_GRIDS = 16;

highp vec3 probe_texel(int i)
{
    int w = int(probe_layout.z);
    return texelFetch(probe_data, ivec2(i - (i / w) * w, i / w), 0).xyz;
}

// Three.js shGetIrradianceAt: irradiance from nine coefficients starting at texel `at`
highp vec3 probe_sh(int at, highp float wgt[9])
{
    highp vec3 r = vec3(0.0);
    for (int k = 0; k < 9; k++) r += probe_texel(at + k) * wgt[k];
    return r;
}

// Irradiance from the global LightProbes plus the grid containing p (the last one,
// as WebGLRenderer), trilinear between its probes like Three.js's 3D texture.
highp vec3 probe_irradiance(highp vec3 p, highp vec3 n)
{
    highp float wgt[9];
    wgt[0] = 0.886227;
    wgt[1] = 2.0 * 0.511664 * n.y; wgt[2] = 2.0 * 0.511664 * n.z; wgt[3] = 2.0 * 0.511664 * n.x;
    wgt[4] = 2.0 * 0.429043 * n.x * n.y; wgt[5] = 2.0 * 0.429043 * n.y * n.z;
    wgt[6] = 0.743125 * n.z * n.z - 0.247708;
    wgt[7] = 2.0 * 0.429043 * n.x * n.z; wgt[8] = 0.429043 * (n.x * n.x - n.y * n.y);
    highp vec3 irr = probe_layout.y > 0.5 ? probe_sh(0, wgt) : vec3(0.0);
    int grids = int(probe_layout.x);
    int found = -1;
    for (int g = 0; g < MAX_PROBE_GRIDS; g++)
    {
        if (g >= grids) break;
        highp vec3 mn = probe_texel(9 + g * 3), mx = probe_texel(10 + g * 3), res = probe_texel(11 + g * 3);
        highp vec3 sp = (mx - mn) / res;
        highp vec3 s = p + n * sp * 0.5;
        highp vec3 m = sp * 0.01;
        if (all(greaterThanEqual(s, mn - m)) && all(lessThanEqual(s, mx + m))) found = g;
    }
    if (found >= 0)
    {
        highp vec3 mn = probe_texel(9 + found * 3), mx = probe_texel(10 + found * 3), res = probe_texel(11 + found * 3);
        int base = int(texelFetch(probe_data, ivec2(9 + found * 3, 0), 0).w + 0.5);
        highp vec3 sp = (mx - mn) / res;
        highp vec3 f = clamp((p + n * sp * 0.5 - mn) / sp - 0.5, vec3(0.0), res - 1.0);
        highp vec3 i0 = floor(f);
        highp vec3 t = f - i0;  // fractional distance between probe centres on each axis
        ivec3 r = ivec3(res + 0.5);
        highp vec3 gi = vec3(0.0);
        for (int c = 0; c < 8; c++)
        {
            ivec3 d = ivec3(c & 1, (c >> 1) & 1, (c >> 2) & 1);
            highp vec3 dw = mix(1.0 - t, t, vec3(d));
            highp float w = dw.x * dw.y * dw.z;
            if (w <= 0.0) continue;
            ivec3 q = min(ivec3(i0) + d, r - 1);
            gi += w * probe_sh(base + 9 * (q.x + r.x * (q.y + r.y * q.z)), wgt);
        }
        irr += max(gi, vec3(0.0));
    }
    return irr;
}

// Poisson disk, 16 taps, unit radius
const vec2 POISSON[16] = vec2[](
    vec2(-0.94201624, -0.39906216), vec2(0.94558609, -0.76890725),
    vec2(-0.09418410, -0.92938870), vec2(0.34495938, 0.29387760),
    vec2(-0.91588581, 0.45771432), vec2(-0.81544232, -0.87912464),
    vec2(-0.38277543, 0.27676845), vec2(0.97484398, 0.75648379),
    vec2(0.44323325, -0.97511554), vec2(0.53742981, -0.47373420),
    vec2(-0.26496911, -0.41893023), vec2(0.79197514, 0.19090188),
    vec2(-0.24188840, 0.99706507), vec2(-0.81409955, 0.91437590),
    vec2(0.19984126, 0.78641367), vec2(0.14383161, -0.14100790));

// Fraction of sunlight reaching this fragment (1 = fully lit).
float sun_visibility(vec3 geo_n, vec3 l_dir)
{
    if (shadow_params.x < 0.5) return 1.0;
    vec3 p = var_light_pos.xyz / var_light_pos.w * 0.5 + 0.5;
    if (p.x <= 0.0 || p.x >= 1.0 || p.y <= 0.0 || p.y >= 1.0 || p.z >= 1.0) return 1.0;
    // slope-scaled bias: larger where the surface is steep to the light
    float ndl = clamp(dot(geo_n, l_dir), 0.05, 1.0);
    float bias = shadow_params.z * (1.0 + 2.0 * sqrt(1.0 - ndl * ndl) / ndl);
    bias = min(bias, shadow_params.z * 6.0);
    // rotate the disk per pixel to turn banding into fine noise
    float a = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) * 6.2831853;
    mat2 rot = mat2(cos(a), sin(a), -sin(a), cos(a));
    float radius = shadow_params.y * shadow_params.w;
    float lit = 0.0;
    for (int i = 0; i < 16; i++)
    {
        float depth = texture(shadow_map, p.xy + rot * POISSON[i] * radius).r;
        lit += (p.z - bias <= depth) ? 1.0 : 0.0;
    }
    return lit / 16.0;
}

// Perspective depth bias decreases with range. Keep UVs in GL clip
// convention, matching the sun pass and its Metal depth remapping.
float projected_visibility(vec4 clip, vec3 n, vec3 to_p, sampler2D depths, float radius) {
    if (clip.w <= 0.045) return 1.0;
    vec3 p = clip.xyz / clip.w * 0.5 + 0.5;
    float bias = (0.00007 + 0.00028*(1.0-clamp(dot(n,-to_p),0.0,1.0))) / clip.w;
    float visibility = 0.0;
    for (int i=0; i<12; i++) {
        float d = texture(depths, p.xy + POISSON[i]*radius).r;
        visibility += (p.z - bias <= d) ? 1.0 : 0.0;
    }
    return visibility / 12.0;
}

// Reuse the beam's current shadow map as a small set of diffuse emitters.
// The first two rows of the clip matrix are the scaled right and up axes.
// Depth is positive distance along the beam (see preview.render_script).
float beamDepth(vec2 uv) {
    float d = texture(beam_map, uv).r;
    return .045 * spot_pos.w / (spot_pos.w * (1.0-d) + .045*d);
}
float beamBounce(vec3 world, vec3 n) {
    vec4 clip = beam_matrix * vec4(world, 1.);
    if (clip.w < -.6 || clip.w > spot_pos.w) return 0.;
    vec2 receiver = .5 + .5 * clip.xy / max(.045, clip.w);
    if (clip.w > .045 && all(lessThan(abs(receiver-.5),vec2(.5))) &&
        beamDepth(receiver) + .05 < clip.w) return 0.;
    float tan2 = 1. / max(.001, spot_dir.w * spot_dir.w) - 1.;
    float sum = 0.;
    for (int i=0; i<5; ++i) {
        vec2 tap = i==0 ? vec2(0.) : (i==1 ? vec2(.31,0.) : (i==2 ? vec2(-.31,0.) :
                   (i==3 ? vec2(0.,.31) : vec2(0.,-.31))));
        float z = beamDepth(.5 + .5*tap);
        if (z >= spot_pos.w-.01 || abs(z-clip.w)>2.6) continue;
        vec3 lateral = vec3(dot(beam_matrix[0].xy,tap), dot(beam_matrix[1].xy,tap),
                            dot(beam_matrix[2].xy,tap)) * tan2;
        vec3 hit = spot_pos.xyz + z*(spot_dir.xyz+lateral);
        vec3 delta = hit - .09*spot_dir.xyz - world;
        float d2 = dot(delta,delta);
        if (d2 > 6.76) continue;
        // Reject a wall between the lit patch and receiver when visible to the beam.
        vec2 mid = .5 + .5*(clip.xy + tap*z)/max(.09,clip.w+z);
        if (all(lessThan(abs(mid-.5),vec2(.5))) && beamDepth(mid)+.08 < .5*(clip.w+z)) continue;
        float facing = max(dot(n,delta),0.) * inversesqrt(d2+.04);
        float falloff = 1.-smoothstep(.15,6.76,d2);
        float patch = min(1.,z*z*tan2)/(z*z+spot_params.z*spot_params.z+.01);
        sum += facing * falloff * patch * (1.-smoothstep(.6,1.,z/spot_pos.w)) / (.64+d2);
    }
    return sum*.2;
}

const vec3 F0_DIELECTRIC = vec3(0.04);

// --- environment (Three.js envMap / scene.environment), maps.mjs ENV_* -------
const float ENV_LEVELS = 6.0;   // radiance levels: roughness 0, 0.2, ..., 1
const float ENV_ROWS = 8.0;     // atlas rows (levels, irradiance, spare)
const float ENV_RANGE = 8.0;    // RGBM range

vec3 env_level(vec3 d, float level)
{
    // three.js's equirectUv, turned by the environment rotation about Y
    float c = cos(tex_params3.w), s = sin(tex_params3.w);
    d = vec3(c * d.x + s * d.z, d.y, -s * d.x + c * d.z);
    float u = atan(d.z, d.x) * 0.15915494 + 0.5;
    float v = asin(clamp(d.y, -1.0, 1.0)) * 0.31830989 + 0.5;
    v = clamp(v, 0.5 / 128.0, 1.0 - 0.5 / 128.0);
    // level k is image rows [k, k + 1) / ENV_ROWS from the top; texture v = 1 is the top
    vec4 t = texture(tex5, vec2(u, 1.0 - (level + 1.0 - v) / ENV_ROWS));
    return t.rgb * t.a * ENV_RANGE;
}

vec3 env_radiance(vec3 r, float roughness)
{
    float l = clamp(roughness, 0.0, 1.0) * (ENV_LEVELS - 1.0);
    float l0 = floor(l);
    return mix(env_level(r, l0), env_level(r, min(l0 + 1.0, ENV_LEVELS - 1.0)), l - l0);
}

// Karis's analytic fit of the split-sum DFG term (three.js DFGApprox)
vec2 dfg_approx(float ndv, float roughness)
{
    const vec4 c0 = vec4(-1.0, -0.0275, -0.572, 0.022);
    const vec4 c1 = vec4(1.0, 0.0425, 1.04, -0.04);
    vec4 r = roughness * c0 + c1;
    float a004 = min(r.x * r.x, exp2(-9.28 * ndv)) * r.x + r.y;
    return vec2(-1.04, 1.04) * a004 + r.zw;
}

vec3 to_linear(vec3 c)
{
    return pow(max(c, vec3(0.0)), vec3(2.2));
}

// Tangent frame from screen-space derivatives (no per-vertex tangents needed).
mat3 cotangent_frame(vec3 n, vec3 p, vec2 uv)
{
    vec3 dp1 = dFdx(p);
    vec3 dp2 = dFdy(p);
    vec2 duv1 = dFdx(uv);
    vec2 duv2 = dFdy(uv);
    vec3 dp2perp = cross(dp2, n);
    vec3 dp1perp = cross(n, dp1);
    vec3 t = dp2perp * duv1.x + dp1perp * duv2.x;
    vec3 b = dp2perp * duv1.y + dp1perp * duv2.y;
    float invmax = inversesqrt(max(max(dot(t, t), dot(b, b)), 1e-20));
    return mat3(t * invmax, b * invmax, n);
}

float distribution_ggx(vec3 n, vec3 h, float roughness)
{
    float a = roughness * roughness;
    float a2 = a * a;
    float d = dot(n, h) * dot(n, h) * (a2 - 1.0) + 1.0;
    return a2 / (3.14159265 * d * d + 1e-7);
}

// Height-correlated Smith visibility, V = G / (4 n.l n.v) (as in Three.js).
// Computing V directly avoids dividing by n.l * n.v, which reaches zero where
// a normal-mapped normal turns edge-on to the viewer: with 1e-7 as the guard
// (zero at mediump) that division produced white and black single pixels
// along steep normal-map detail. Dot products are saturated; eps is mediump-safe.
float visibility_smith(float ndv, float ndl, float roughness)
{
    float a2 = roughness * roughness * roughness * roughness;
    float gv = ndl * sqrt(a2 + (1.0 - a2) * ndv * ndv);
    float gl = ndv * sqrt(a2 + (1.0 - a2) * ndl * ndl);
    return 0.5 / max(gv + gl, 1e-4);
}

vec3 fresnel_schlick(vec3 f0, float vdh)
{
    return f0 + (1.0 - f0) * pow(clamp(1.0 - vdh, 0.0, 1.0), 5.0);
}

vec3 shade_point(vec3 n, vec3 v, vec3 p, vec3 albedo, float roughness, float metallic,
                 vec3 light_pos, float radius, vec4 light)
{
    vec3 to_light = light_pos - p;
    float dist = length(to_light);
    if (radius > 0.0 && dist > radius) return vec3(0.0);
    vec3 l = to_light / max(dist, 1e-5);
    // Three.js / glTF punctual light: intensity (candela) / d^2, smooth window
    // at the range. Unused slots have intensity 0 and contribute nothing.
    if (light.w <= 0.0) return vec3(0.0);
    float attenuation = light.w / max(dist * dist, 0.01);
    if (radius > 0.0)
    {
        float q = dist / radius;
        float w = clamp(1.0 - q * q * q * q, 0.0, 1.0);
        attenuation *= w * w;
    }
    vec3 light_col = to_linear(light.rgb);

    vec3 h = normalize(v + l);
    float ndl = max(dot(n, l), 0.0);
    if (ndl <= 0.0) return vec3(0.0);

    float d = distribution_ggx(n, h, roughness);
    float vis = visibility_smith(clamp(dot(n, v), 0.0, 1.0), ndl, roughness);
    vec3 f0 = mix(F0_DIELECTRIC, albedo, metallic);
    vec3 f = fresnel_schlick(f0, max(dot(h, v), 0.0));

    vec3 specular = d * vis * f;
    vec3 diffuse = albedo * (1.0 - f) * (1.0 - metallic) / 3.14159265;

    return (diffuse + specular) * light_col * ndl * attenuation;
}

// The optional water map encodes horizontal clearance, obstacle top and
// tint. Trace only local obstructions, leaving open rays to the sky probe.
vec3 water_sample(vec2 point)
{
    vec2 st = (point - water_field.xy) / water_field.z + 0.5;
    if (any(greaterThan(abs(st - 0.5), vec2(0.5)))) return vec3(4.0, 0.0, 0.0);
    vec3 field = textureLod(tex0, st, 0.0).rgb;
    return field * vec3(4.0, water_field.w, 1.0);
}

vec3 water_reflection(vec3 sky, vec3 ray, float clearance)
{
    float travel = max(0.035, clearance * 0.9);
    for (int i = 0; i < 14; ++i)
    {
        vec3 p = var_position.xyz + ray * travel;
        if (travel > 22.0 || p.y > water_field.w) break;
        vec3 obstacle = water_sample(p.xz);
        if (obstacle.x < 0.045)
        {
            float cover = smoothstep(-0.07, 0.07, obstacle.y - p.y);
            vec3 tint = mix(vec3(0.057, 0.076, 0.086), vec3(0.19, 0.096, 0.043), obstacle.z);
            return mix(sky, tint, cover * (1.0 - smoothstep(14.0, 22.0, travel)));
        }
        travel += obstacle.x * 0.95;
    }
    return sky;
}

void main()
{
    // Albedo: base_color * vertex color * albedo texture (when tex_params.x > 0.5).
    // The texture modulates the tint, so materials can share near-white albedo maps.
    // Colors are authored in sRGB (material presets, vertex tints, albedo
    // textures); lighting is computed in linear space.
    // UVs are in meters; tex_params.y = texture repeats per meter
    vec2 uv = var_texcoord0 * max(tex_params.y, 1e-4);
    vec3 albedo = to_linear(base_color.rgb) * to_linear(var_color.rgb);
    float alpha = base_color.a * var_color.a;
    bool water = water_field.z > 0.0 && tex_params.x > 0.5;
    float clearance = 4.0;
    if (water)
    {
        clearance = water_sample(var_position.xz).x;
        // Occlusion at the waterline and absorption along the viewing path.
        float path = max(var_position.y, 0.0) / max(0.35, normalize(camera_pos.xyz - var_position.xyz).y);
        albedo *= mix(vec3(0.29, 0.48, 0.57), vec3(1.0), exp(-path * vec3(1.7, 0.92, 0.7)));
    }
    else if (tex_params.x > 0.5)
    {
        // the map's alpha carries Three.js's map alpha x alphaMap (packed at export)
        vec4 a = texture(tex0, uv);
        albedo *= to_linear(a.rgb);
        alpha *= a.a;
    }
    if (alpha < tex_params2.y) discard;
    float roughness = params.x;
    float metallic = params.y;
    float occlusion = 1.0;
    if (tex_params.w > 0.5)
    {
        vec3 orm = texture(tex2, uv).rgb;
        occlusion = orm.r;
        roughness = orm.g;
        metallic = orm.b;
    }
    // Surface darkening under a water film. Retain the microstructure of
    // the substrate and soften the response toward the sides of the curb.
    if (tex_params2.w > 0.0)
    {
        float wet = tex_params2.w * mix(0.22, 1.0, smoothstep(0.35, 0.93, var_normal.y));
        float pool = smoothstep(0.0, 1.0, 1.33 - roughness);
        albedo *= mix(1.0, 0.59, wet);
        roughness = mix(roughness, mix(0.40, 0.115, pool), wet);
    }
    // baked local AO darkens ambient and environment light only (as the ORM AO does)
    occlusion *= var_ao;
    if (water) occlusion *= mix(0.28, 1.0, smoothstep(0.0, 0.38, clearance));
    roughness = clamp(roughness, 0.045, 1.0);
    metallic = clamp(metallic, 0.0, 1.0);

    vec3 n = normalize(var_normal);
    vec3 v = normalize(camera_pos.xyz - var_position.xyz);
    // two-sided lighting: flip normal for back faces
    if (dot(n, v) < 0.0) n = -n;
    if (tex_params.z < 0.0)
    {
        // Three.js's bump mapping (bumpmap_pars_fragment): the height's change per
        // screen pixel times bumpScale tilts the normal (tex_params.z = -bumpScale)
        float bump_scale = -tex_params.z;
        vec2 dstdx = dFdx(uv), dstdy = dFdy(uv);
        float hll = bump_scale * texture(tex1, uv).r;
        vec2 dhdxy = vec2(bump_scale * texture(tex1, uv + dstdx).r - hll, bump_scale * texture(tex1, uv + dstdy).r - hll);
        vec3 sx = normalize(dFdx(var_position.xyz)), sy = normalize(dFdy(var_position.xyz));
        vec3 r1 = cross(sy, n), r2 = cross(n, sx);
        float det = dot(sx, r1);
        n = normalize(abs(det) * n - sign(det) * (dhdxy.x * r1 + dhdxy.y * r2));
    }
    else if (tex_params.z > 0.0)
    {
        // X and Y only; Z is reconstructed (Godot-style exports leave B empty)
        vec2 nxy = texture(tex1, uv + normal_flow.xy).xy * 2.0 - 1.0;
        if (normal_flow.w > 0.0)
        {
            // Cross the first current with finer ripples. Integer combinations
            // of offsets keep both samples continuous when the caller wraps at 1.
            vec2 drift = vec2(normal_flow.x - normal_flow.y, normal_flow.y + normal_flow.x);
            vec2 detail = texture(tex1, uv * normal_flow.z + drift).xy * 2.0 - 1.0;
            nxy += detail * normal_flow.w;
        }
        if (water)
        {
            vec2 fine = texture(tex1, uv * 6.7 - normal_flow.yx).xy * 2.0 - 1.0;
            nxy += fine * 0.29;
            float edge = 1.0 - smoothstep(0.0, 0.6, clearance);
            vec2 gradient = vec2(dFdx(clearance), dFdy(clearance));
            vec2 dx = dFdx(var_position.xz), dy = dFdy(var_position.xz);
            float det = dx.x * dy.y - dx.y * dy.x;
            if (abs(det) > 1e-10)
            {
                vec2 slope = (gradient.x * dy.yx - gradient.y * dx.yx) / det;
                nxy += clamp(slope, -1.0, 1.0) * edge * 0.044 *
                       sin(39.0 * clearance - normal_flow.x * 201.06193);
            }
            float variance = dot(dFdx(nxy), dFdx(nxy)) + dot(dFdy(nxy), dFdy(nxy));
            roughness = sqrt(roughness * roughness + min(0.045, variance * 0.75));
        }
        nxy *= tex_params.z;
        vec3 tn = vec3(nxy, sqrt(max(1.0 - dot(nxy, nxy), 0.0001)));
        n = normalize(cotangent_frame(n, var_position.xyz, uv) * tn);
    }


    // Directional light
    vec3 l_dir = normalize(light_dir.xyz);
    vec3 h = normalize(v + l_dir);
    float ndl = max(dot(n, l_dir), 0.0);
    vec3 color = vec3(0.0);
    float through = tex_params2.z * max(dot(-n, l_dir), 0.0);
    float sun = ndl + through > 0.0 ? sun_visibility(normalize(var_normal), l_dir) : 0.0;

    // Backlighting on thin, two-sided sheets. Keep transmission in the
    // directional shadow test so overlapping crowns still shade each other.
    if (through > 0.0 && sun > 0.0)
        color += albedo * (1.0 - metallic) * to_linear(light_color.rgb) *
                 (light_dir.w * through * sun / 3.14159265);

    if (ndl > 0.0 && sun > 0.0)
    {
        float d = distribution_ggx(n, h, roughness);
        float vis = visibility_smith(clamp(dot(n, v), 0.0, 1.0), ndl, roughness);
        vec3 f0 = mix(F0_DIELECTRIC, albedo, metallic);
        vec3 f = fresnel_schlick(f0, max(dot(h, v), 0.0));
        vec3 specular = d * vis * f;
        vec3 diffuse = albedo * (1.0 - f) * (1.0 - metallic) / 3.14159265;
        color += (diffuse + specular) * to_linear(light_color.rgb) * light_dir.w * ndl * sun;
    }

    // Point and spot lights: the lights listed for this pixel's grid cell
    if (light_layout.w > 0.5)
    {
        ivec3 dims = ivec3(light_grid_dims.xyz);
        ivec3 c = clamp(ivec3(floor((var_position.xyz - light_grid_min.xyz) / light_grid_min.w)), ivec3(0), dims - 1);
        vec4 cell = light_texel(int(light_layout.x) + c.x + dims.x * (c.y + dims.y * c.z));
        // static lights (x, y), then the moving lights listed this frame (z, w)
        int offset = int(cell.x + 0.5), count = int(cell.y + 0.5), index_base = int(light_layout.y);
        int moving_offset = int(cell.z + 0.5), total = count + int(cell.w + 0.5);
        for (int k = 0; k < MAX_PER_CELL; k++)
        {
            if (k >= total) break;
            int j = k < count ? offset + k : moving_offset + (k - count);
            vec4 packed = light_texel(index_base + j / 4);
            int m = j - (j / 4) * 4;
            int li = int((m == 0 ? packed.x : m == 1 ? packed.y : m == 2 ? packed.z : packed.w) + 0.5) * 4;
            vec4 pos = light_texel(li), col = light_texel(li + 1), spot = light_texel(li + 2);
            float cone = 1.0;
            if (spot.w > -1.5)
            {
                float cd = dot(normalize(var_position.xyz - pos.xyz), spot.xyz);
                cone = smoothstep(spot.w, light_texel(li + 3).x, cd);
                if (cone <= 0.0) continue;
                if (int(local_shadow.x + 0.5) == li / 4 + 1) {
                    vec3 gn = normalize(var_normal);
                    cone *= projected_visibility(local_matrix * vec4(var_position.xyz + gn * 0.002, 1.0),
                                                 gn, normalize(var_position.xyz - pos.xyz), local_map, 1.4/512.0);
                }
            }
            color += cone * shade_point(n, v, var_position.xyz, albedo, roughness, metallic, pos.xyz, pos.w, col);
        }
    }

    // Flashlight (spot): a point light with a cone
    if (spot_pos.w > 0.0)
    {
        vec3 to_p = normalize(var_position.xyz - spot_pos.xyz);
        if (spot_params.y > .5 && spot_params.w > 0.) {
            color += albedo * (1.-metallic) * occlusion * to_linear(spot_color.rgb)
                   * (spot_color.w * spot_params.w * beamBounce(var_position.xyz,n) / 3.141593);
        }
        float cd = dot(to_p, normalize(spot_dir.xyz));
        float cone = smoothstep(spot_dir.w, spot_params.x, cd);
        if (cone > 0.0)
        {
            // Effective source radius limits the near-field peak on close
            // reading surfaces without affecting the shadow frustum.
            if (spot_params.z > 0.0) {
                vec3 delta = var_position.xyz - spot_pos.xyz;
                float d2 = dot(delta, delta);
                cone *= d2 / max(0.0001, d2 + spot_params.z * spot_params.z);
            }
            if (spot_params.y >= 0.5) {
                vec3 gn = normalize(var_normal);
                cone *= projected_visibility(beam_matrix * vec4(var_position.xyz + gn * 0.002, 1.0),
                                             gn, to_p, beam_map, 1.8/1024.0);
            }
            color += cone * shade_point(n, v, var_position.xyz, albedo, roughness, metallic,
                                        spot_pos.xyz, spot_pos.w, spot_color);
        }
    }

    // Ambient: hemisphere light (sky above, darker ground bounce below) for
    // diffuse, and the same hemisphere as a blurry environment for specular,
    // so metals reflect something instead of rendering flat grey.
    vec3 sky = to_linear(ambient.rgb);
    vec3 ground = sky * vec3(0.32, 0.30, 0.28);
    float ndv = max(dot(n, v), 0.0);
    vec3 hemi = mix(ground, sky, n.y * 0.5 + 0.5);
    color += albedo * (1.0 - metallic) * hemi * ambient.w * occlusion;
    vec3 r = reflect(-v, n);
    vec3 f0_env = mix(F0_DIELECTRIC, albedo, metallic);
    if (tex_params3.z > 0.0)
    {
        // image-based lighting as Three.js's MeshStandardMaterial (split sum):
        // specular = radiance(r, roughness) x (F0 x A + B), diffuse = irradiance x
        // albedo (1 - metallic) (1 - specular energy); occlusion applies to both
        // with Three.js's multiple-scattering compensation (computeMultiscattering)
        vec2 fab = dfg_approx(ndv, roughness);
        vec3 fss_ess = f0_env * fab.x + fab.y;
        float ems = 1.0 - (fab.x + fab.y);
        vec3 favg = f0_env + (1.0 - f0_env) * 0.047619;
        vec3 fms = fss_ess * favg / (1.0 - ems * favg);
        vec3 multi = fms * ems;
        vec3 irr = env_level(n, ENV_LEVELS);   // irradiance / pi
        vec3 total = fss_ess + multi;
        vec3 radiance = env_radiance(r, roughness);
        if (water) radiance = water_reflection(radiance, normalize(vec3(r.x, abs(r.y), r.z)), clearance);
        color += (radiance * fss_ess + multi * irr) * tex_params3.z * occlusion;
        color += irr * albedo * (1.0 - metallic) * (1.0 - max(max(total.r, total.g), total.b)) * tex_params3.z * occlusion;
    }
    else
    {
        vec3 env = mix(ground, sky, smoothstep(-0.3, 0.5, r.y));
        vec3 f_env = f0_env + (max(vec3(1.0 - roughness), f0_env) - f0_env) * pow(1.0 - ndv, 5.0);
        color += env * f_env * ambient.w * (1.0 - 0.7 * roughness) * 1.6 * occlusion;
    }
    // light probes: indirect diffuse irradiance, as Three.js's RE_IndirectDiffuse_Physical
    // (Lambert, less the energy the specular lobe takes, x ambient occlusion)
    if (probe_layout.x + probe_layout.y > 0.0)
    {
        vec2 pab = dfg_approx(ndv, roughness);
        vec3 pss = f0_env * pab.x + pab.y;
        float pms = 1.0 - (pab.x + pab.y);
        vec3 pavg = f0_env + (1.0 - f0_env) * 0.047619;
        vec3 pmulti = pss * pavg / (1.0 - pms * pavg) * pms;
        vec3 pirr = probe_irradiance(var_position.xyz, n);
        color += pirr * albedo * (1.0 - metallic) * 0.31830989 * (1.0 - pss - pmulti) * occlusion;
    }
    // light map: baked irradiance, indirect diffuse (albedo / pi), as Three.js
    if (tex_params3.x > 0.0)
    {
        vec2 luv = tex_params3.y > 0.5 ? var_texcoord1 : uv;
        color += albedo * (1.0 - metallic) * to_linear(texture(tex4, luv).rgb) * tex_params3.x * 0.31830989 * occlusion;
    }

    // Emissive
    vec3 emit = to_linear(emissive.rgb);
    if (tex_params2.x > 0.5) emit *= to_linear(texture(tex3, uv).rgb);
    color += emit;

    // Fog (exponential squared, based on view distance)
#ifdef THREEFOLD_INSTANCED
    float fog_density = fog_color.w;
#else
    float fog_density = params.w > 0.5 ? params.z : 0.0;
#endif
    if (fog_density > 0.0)
    {
        float dist = length(camera_pos.xyz - var_position.xyz);
        float fog_amount = 1.0 - exp(-fog_density * fog_density * dist * dist);
        fog_amount = clamp(fog_amount, 0.0, 1.0);
        color = mix(color, to_linear(fog_color.rgb), fog_amount);
    }

    // ACES filmic tone mapping (Narkowicz fit), then linear -> sRGB
    color *= 1.0 + camera_pos.w;
    color = clamp((color * (2.51 * color + 0.03)) / (color * (2.43 * color + 0.59) + 0.14), 0.0, 1.0);
    color = pow(color, vec3(1.0 / 2.2));

    out_fragColor = vec4(color, alpha);
}
