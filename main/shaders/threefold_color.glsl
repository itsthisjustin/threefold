// The compiler chooses one transform for all built-in surface shaders.
// Three.js r187, tonemapping_pars_fragment and colorspace_pars_fragment
// (MIT, Three.js authors). The ACES matrices are column-major.
#ifndef THREEFOLD_LEGACY_COLOR
vec3 to_linear(vec3 c)
{
    c = max(c, vec3(0.0));
    return mix(pow((c + 0.055) / 1.055, vec3(2.4)), c / 12.92,
               vec3(lessThanEqual(c, vec3(0.04045))));
}

vec3 display_color(vec3 color)
{
    const mat3 to_ap1 = mat3(
        0.59719, 0.07600, 0.02840,
        0.35458, 0.90834, 0.13383,
        0.04823, 0.01566, 0.83777);
    const mat3 from_ap1 = mat3(
         1.60475, -0.10208, -0.00327,
        -0.53108,  1.10813, -0.07276,
        -0.07367, -0.00605,  1.07602);
    vec3 v = to_ap1 * (color / 0.6);
    vec3 a = v * (v + 0.0245786) - 0.000090537;
    vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
    vec3 c = clamp(from_ap1 * (a / b), 0.0, 1.0);
    return mix(pow(c, vec3(0.41666)) * 1.055 - 0.055, c * 12.92,
               vec3(lessThanEqual(c, vec3(0.0031308))));
}
#else
// Original Narkowicz fit and gamma for A/B comparisons.
vec3 to_linear(vec3 c)
{
    return pow(max(c, vec3(0.0)), vec3(2.2));
}

vec3 display_color(vec3 color)
{
    color = clamp((color * (2.51 * color + 0.03)) / (color * (2.43 * color + 0.59) + 0.14), 0.0, 1.0);
    return pow(color, vec3(1.0 / 2.2));
}
#endif
