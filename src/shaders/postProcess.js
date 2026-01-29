export default `
// Post Processing Shader - Chromatic Aberration & Tone Mapping

struct Uniforms {
    time: f32,
    resolutionX: f32,
    resolutionY: f32,
    padding1: f32,
    cameraPos: vec3<f32>,
    padding2: f32,
    mousePos: vec3<f32>,
    mousePower: f32,
    particleCount: f32,
    debugMode: f32,
    chromaticAberrationStrength: f32,
    padding3: f32,
}

@group(0) @binding(0) var inputTexture: texture_2d<f32>;
@group(0) @binding(1) var inputSampler: sampler;
@group(0) @binding(2) var<uniform> uniforms: Uniforms;

fn aces_tone_mapping(color: vec3<f32>) -> vec3<f32> {
    const a = 2.51;
    const b = 0.03;
    const c = 2.43;
    const d = 0.59;
    const e = 0.14;
    return clamp((color * (a * color + b)) / (color * (c * color + d) + e), vec3<f32>(0.0), vec3<f32>(1.0));
}

@fragment
fn main(@builtin(position) fragCoord: vec4<f32>) -> @location(0) vec4<f32> {
    let resolution = vec2<f32>(uniforms.resolutionX, uniforms.resolutionY);
    let uv = fragCoord.xy / resolution;
    
    // Scale strength for better UI control
    let strength = uniforms.chromaticAberrationStrength * 0.01;
    
    // Radial distortion direction
    let center = vec2<f32>(0.5, 0.5);
    let toCenter = center - uv;
    let dist = length(toCenter);
    let dir = normalize(toCenter);
    
    // Aberration increases towards edges
    let aberrationAmount = strength * dist;
    
    // Sample channels with offsets - TRUE SPATIAL CHROMATIC ABERRATION
    let r = textureSample(inputTexture, inputSampler, uv - dir * aberrationAmount).r;
    let g = textureSample(inputTexture, inputSampler, uv).g;
    let b = textureSample(inputTexture, inputSampler, uv + dir * aberrationAmount).b;
    
    var color = vec3<f32>(r, g, b);
    
    // Tone Mapping (ACES)
    color = aces_tone_mapping(color);
    
    // Gamma Correction
    color = pow(color, vec3<f32>(1.0 / 2.2));
    
    return vec4<f32>(color, 1.0);
}
`;