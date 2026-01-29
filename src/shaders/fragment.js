export default `// Fragment Shader - SDF Raymarching
struct Particle {
    position: vec3<f32>,
    radius: f32,
    velocity: vec3<f32>,
    mass: f32,
}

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
    metaballOpacity: f32,
}

@group(0) @binding(0) var<uniform> uniforms: Uniforms;
@group(0) @binding(1) var<storage, read> particles: array<Particle>;
@group(0) @binding(2) var hdriTexture: texture_2d<f32>;
@group(0) @binding(3) var hdriSampler: sampler;

// Sample HDRI using direction
fn sampleHDRI(dir: vec3<f32>) -> vec3<f32> {
    let d = normalize(dir);
    let u = 0.5 + atan2(d.z, d.x) / (2.0 * 3.14159265359);
    let v = 0.5 + asin(d.y) / 3.14159265359; // Flipped vertically
    return textureSampleLevel(hdriTexture, hdriSampler, vec2<f32>(u, v), 0.0).rgb;
}

// Smooth minimum function (polynomial version by Inigo Quilez)
fn smin(a: f32, b: f32, k: f32) -> f32 {
    let h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
    return mix(b, a, h) - k * h * (1.0 - h);
}

// SDF for sphere
fn sdSphere(p: vec3<f32>, center: vec3<f32>, radius: f32) -> f32 {
    return length(p - center) - radius;
}

struct MapResult {
    distance: f32,
    processedCount: u32,
}

// Map function with advanced culling - combines all metaballs
fn map(p: vec3<f32>) -> MapResult {
    var d = 10000.0;
    let k = 0.2; // Blend factor (더 개별적인 파티클 표현)
    let count = u32(uniforms.particleCount);
    
    // 현재 레이 방향과 카메라 위치
    let rayDir = normalize(p - uniforms.cameraPos);
    let cameraPos = uniforms.cameraPos;
    
    // 2단계 컬링: 거리 + 시야각 기반
    let cullDistance = 20.0; // 거리 컬링
    var processedCount = 0u;
    
    for (var i = 0u; i < count; i++) {
        let particle = particles[i];
        let toParticle = particle.position - cameraPos;
        let centerDist = length(p - particle.position);
        
        // 1단계: 거리 기반 컬링
        if (centerDist > cullDistance) {
            continue;
        }
        
        // 2단계: 시야각 기반 컬링 (성능 향상)
        let particleDir = normalize(toParticle);
        let dotProduct = dot(rayDir, particleDir);
        
        // 파티클이 현재 레이 방향에서 너무 벗어나면 무시
        if (dotProduct < 0.1) {
            continue;
        }
        
        let dist = sdSphere(p, particle.position, particle.radius);
        d = smin(d, dist, k);
        
        processedCount++;
        
        // 최대 96개 파티클까지만 처리 (타일 컬링 효과 시뮬레이션)
        if (processedCount >= 96u) {
            break;
        }
    }
    
    return MapResult(d, processedCount);
}

// Calculate normal using gradient
fn calcNormal(p: vec3<f32>) -> vec3<f32> {
    let e = 0.001;
    return normalize(vec3<f32>(
        map(p + vec3<f32>(e, 0.0, 0.0)).distance - map(p - vec3<f32>(e, 0.0, 0.0)).distance,
        map(p + vec3<f32>(0.0, e, 0.0)).distance - map(p - vec3<f32>(0.0, e, 0.0)).distance,
        map(p + vec3<f32>(0.0, 0.0, e)).distance - map(p - vec3<f32>(0.0, 0.0, e)).distance
    ));
}

struct RaymarchResult {
    distance: f32,
    steps: u32,
    maxParticlesInStep: u32,
}

// Raymarching with debug info
fn raymarch(ro: vec3<f32>, rd: vec3<f32>) -> RaymarchResult {
    var t = 0.0;
    let maxSteps = 64;
    var maxParticlesInStep = 0u;
    
    for (var i = 0; i < maxSteps; i++) {
        let p = ro + rd * t;
        let mapResult = map(p);
        let d = mapResult.distance;
        
        // 이 스텍에서 처리된 최대 파티클 수 기록
        maxParticlesInStep = max(maxParticlesInStep, mapResult.processedCount);
        
        if (d < 0.002) {
            return RaymarchResult(t, u32(i + 1), maxParticlesInStep);
        }
        
        if (t > 50.0) {
            break;
        }
        
        t += d * 0.95;
    }
    
    return RaymarchResult(-1.0, u32(maxSteps), maxParticlesInStep);
}

// 히트맵 색상 생성: 0.0(파랑) -> 0.5(초록) -> 1.0(빨강)
fn getHeatmapColor(t: f32) -> vec3<f32> {
    let t_clamped = clamp(t, 0.0, 1.0);
    let blue = vec3<f32>(0.0, 0.4, 1.0);
    let green = vec3<f32>(0.0, 1.0, 0.0);
    let yellow = vec3<f32>(1.0, 1.0, 0.0);
    let red = vec3<f32>(1.0, 0.0, 0.0);
    
    if (t_clamped < 0.33) {
        return mix(blue, green, t_clamped * 3.0);
    } else if (t_clamped < 0.66) {
        return mix(green, yellow, (t_clamped - 0.33) * 3.0);
    } else {
        return mix(yellow, red, (t_clamped - 0.66) * 3.0);
    }
}

// PBR - Cook-Torrance BRDF Implementation

// GGX/Trowbridge-Reitz Normal Distribution Function
fn distributionGGX(N: vec3<f32>, H: vec3<f32>, roughness: f32) -> f32 {
    let a = roughness * roughness;
    let a2 = a * a;
    let NdotH = max(dot(N, H), 0.0);
    let NdotH2 = NdotH * NdotH;
    
    let num = a2;
    var denom = NdotH2 * (a2 - 1.0) + 1.0;
    denom = 3.14159265359 * denom * denom;
    
    return num / denom;
}

// Smith's method for Geometry function
fn geometrySchlickGGX(NdotV: f32, roughness: f32) -> f32 {
    let r = roughness + 1.0;
    let k = (r * r) / 8.0;
    
    let num = NdotV;
    let denom = NdotV * (1.0 - k) + k;
    
    return num / denom;
}

fn geometrySmith(N: vec3<f32>, V: vec3<f32>, L: vec3<f32>, roughness: f32) -> f32 {
    let NdotV = max(dot(N, V), 0.0);
    let NdotL = max(dot(N, L), 0.0);
    let ggx2 = geometrySchlickGGX(NdotV, roughness);
    let ggx1 = geometrySchlickGGX(NdotL, roughness);
    
    return ggx1 * ggx2;
}

// Fresnel-Schlick approximation with IOR-based F0
fn fresnelSchlickWithIOR(cosTheta: f32, ior: f32) -> f32 {
    // Calculate F0 from IOR for dielectric materials
    let F0 = pow((1.0 - ior) / (1.0 + ior), 2.0);
    let cosTheta_clamped = clamp(cosTheta, 0.0, 1.0);
    return F0 + (1.0 - F0) * pow(1.0 - cosTheta_clamped, 5.0);
}

// Cook-Torrance BRDF
fn cookTorranceBRDF(N: vec3<f32>, V: vec3<f32>, L: vec3<f32>, roughness: f32, metallic: f32, ior: f32) -> vec3<f32> {
    let H = normalize(V + L);
    
    // Calculate dot products
    let NdotV = max(dot(N, V), 0.0);
    let NdotL = max(dot(N, L), 0.0);
    let HdotV = max(dot(H, V), 0.0);
    
    // Distribution term (D)
    let D = distributionGGX(N, H, roughness);
    
    // Geometry term (G)
    let G = geometrySmith(N, V, L, roughness);
    
    // Fresnel term (F)
    let F = fresnelSchlickWithIOR(HdotV, ior);
    
    // Cook-Torrance BRDF
    let numerator = D * G * F;
    let denominator = max(4.0 * NdotV * NdotL, 0.001); // Prevent division by zero
    
    let specular = min(numerator / denominator, 16.0); // Clamp specular to prevent overbrightness
    
    // For dielectric materials (metallic = 0), we have both specular and diffuse
    let kS = F;  // Specular reflection coefficient
    let kD = 1.0 - kS;  // Diffuse reflection coefficient
    
    // Lambertian diffuse BRDF
    let diffuse = kD * (1.0 - metallic) / 3.14159265359;
    
    return vec3<f32>(diffuse) + vec3<f32>(specular);
}

// Refract ray using Snell's law
fn refract_ray(incident: vec3<f32>, normal: vec3<f32>, eta: f32) -> vec3<f32> {
    let cos_i = -dot(normal, incident);
    let sin_t2 = eta * eta * (1.0 - cos_i * cos_i);
    
    if (sin_t2 > 1.0) {
        // Total internal reflection
        return reflect(incident, normal);
    }
    
    let cos_t = sqrt(1.0 - sin_t2);
    return eta * incident + (eta * cos_i - cos_t) * normal;
}

// Enhanced refraction tracing for PBR
fn traceRefraction(p: vec3<f32>, rd: vec3<f32>, n: vec3<f32>) -> vec3<f32> {
    // Water IOR ~1.33
    let ior = 1.33;
    
    // Refract into the metaball
    let refractDir = refract_ray(rd, n, 1.0 / ior);
    
    // March inside to find exit point (최적화: step count 감소)
    var t = 0.01; // Start slightly inside
    var insidePos = p + refractDir * t;
    
    for (var i = 0; i < 24; i++) { // 50 -> 24로 감소
        let mapResult = map(insidePos);
        let d = mapResult.distance;
        
        if (d > 0.001) {
            // Exited the metaball
            let exitNormal = -calcNormal(insidePos); // Normal points inward when inside
            
            // Refract out of the metaball
            let refractOutDir = refract_ray(refractDir, exitNormal, ior);
            
            // Sample environment along refracted ray
            return sampleHDRI(refractOutDir);
        }
        
        if (t > 10.0) { // 20 -> 10으로 감소
            break;
        }
        
        t += max(abs(d), 0.02); // 0.01 -> 0.02 (더 크게 이동)
        insidePos = p + refractDir * t;
    }
    
    // Fallback - sample along initial refracted direction
    return sampleHDRI(refractDir);
}

// PBR-based water droplet shading
fn pbrShade(p: vec3<f32>, n: vec3<f32>, rd: vec3<f32>) -> vec3<f32> {
    // Material properties for water droplets
    let roughness = 0.02;  // Very smooth surface
    let metallic = 1.0;    // Non-metallic (water) - CRITICAL FIX
    let ior = 1.33;        // Water's index of refraction
    let baseColor = vec3<f32>(0.95, 0.98, 1.0);  // Subtle blue tint
    
    // View direction
    let V = -rd;
    
    // Primary light direction (sun/environment light)
    let L = normalize(vec3<f32>(8.0, 10.0, 6.0) - p);
    
    // Calculate Cook-Torrance BRDF response
    let brdf = cookTorranceBRDF(n, V, L, roughness, metallic, ior);
    
    // Safe dot products
    let NdotV = clamp(dot(n, V), 0.001, 1.0);
    let NdotL = clamp(dot(n, L), 0.0, 1.0);
    
    // Fresnel calculation
    let fresnel = clamp(fresnelSchlickWithIOR(NdotV, ior), 0.0, 1.0);
    
    // Environment reflection and refraction
    let reflectDir = reflect(rd, n);
    let environmentColor = sampleHDRI(reflectDir);
    let refractionColor = traceRefraction(p, rd, n);
    
    // Subtle caustic effect - safe implementation
    let causticStrength = pow(clamp(abs(dot(n, V)), 0.1, 1.0), 0.6) * 0.15;
    let distanceAttenuation = 1.0 / (1.0 + length(p) * 0.1); // Fade with distance
    let caustics = refractionColor * causticStrength * distanceAttenuation;
    
    // Additional caustic variation based on surface curvature
    let curvature = length(n - calcNormal(p + n * 0.01));
    let curvatureCaustic = smoothstep(0.0, 0.5, curvature) * 0.08;
    
    // Conservative mixing
    var finalColor = vec3<f32>(0.0);
    
    // Direct lighting with BRDF (reduced intensity)
    if (NdotL > 0.0) {
        let lightColor = vec3<f32>(0.6, 0.6, 0.55);  // Much softer light
        let brdfContribution = clamp(brdf * lightColor * NdotL * baseColor, vec3<f32>(0.0), vec3<f32>(0.8));
        finalColor += brdfContribution;
    }
    
    // Environment mixing
    finalColor += mix(refractionColor * 0.7, environmentColor * 0.6, fresnel);
    
    // Add subtle caustic effects - safe integration
    let causticContribution = (caustics + vec3<f32>(curvatureCaustic)) * (1.0 - fresnel) * 0.8;
    finalColor += clamp(causticContribution, vec3<f32>(0.0), vec3<f32>(0.3)); // Strict caustic limit
    
    // Very subtle rim lighting
    let rim = pow(1.0 - NdotV, 3.0) * 0.1;
    finalColor += baseColor * rim;
    
    // Conservative final clamping
    finalColor = clamp(finalColor, vec3<f32>(0.0), vec3<f32>(1.5));
    
    return finalColor;
}

@fragment
fn main(@builtin(position) fragCoord: vec4<f32>) -> @location(0) vec4<f32> {
    // Normalized coordinates
    let resolution = vec2<f32>(uniforms.resolutionX, uniforms.resolutionY);
    let uv = (fragCoord.xy - resolution * 0.5) / (resolution.y * 0.5);
    
    // Camera setup
    let ro = uniforms.cameraPos;
    let lookAt = vec3<f32>(0.0, 0.0, 0.0);
    let forward = normalize(lookAt - ro);
    let right = normalize(cross(forward, vec3<f32>(0.0, 1.0, 0.0)));
    let up = cross(right, forward);
    
    // Ray direction
    let rd = normalize(forward + uv.x * right + uv.y * up);
    
    // Raymarch with debug info
    let result = raymarch(ro, rd);
    let t = result.distance;
    
    // DEBUG MODES
    let debugMode = u32(uniforms.debugMode);
    
    if (debugMode == 1u) {
        // Mode 1: 타일 히트맵 - 각 픽셀에서 처리된 파티클 수 시각화
        let heat = f32(result.maxParticlesInStep) / 96.0; // 최대 96개 파티클 기준
        let heatColor = getHeatmapColor(heat);
        return vec4<f32>(heatColor, 1.0);
    } else if (debugMode == 2u) {
        // Mode 2: 레이마칭 스텝 히트맵 - 각 픽셀에서 사용된 스텝 수 시각화
        let heat = f32(result.steps) / 64.0; // 최대 64스텝 기준
        let heatColor = getHeatmapColor(heat);
        return vec4<f32>(heatColor, 1.0);
    } else if (debugMode == 3u) {
        // Mode 3: 사선 분할 뷰 (대각선 기준으로 분할)
        // 좌상단 → 우하단 대각선으로 분할
        let normalizedCoord = fragCoord.xy / resolution;
        let isDiagonalUpper = normalizedCoord.x + normalizedCoord.y < 1.0;
        
        if (isDiagonalUpper) {
            // 상단: 스텝 히트맵
            let heat = f32(result.steps) / 64.0;
            let heatColor = getHeatmapColor(heat);
            return vec4<f32>(heatColor, 1.0);
        } else {
            // 하단: 일반 렌더링 (아래에서 계산)
        }
    }
    
    // 정상 렌더링 모드 (Mode 0 또는 Mode 3의 하단 영역)
    var finalColor = vec3<f32>(0.0);
    var alpha = 1.0;
    
    if (t > 0.0) {
        let p = ro + rd * t;
        let n = calcNormal(p);
        finalColor = pbrShade(p, n, rd);
        
        // 사용자 설정 투명도 적용
        alpha = uniforms.metaballOpacity;
        
        // Ambient occlusion
        let ao = 1.0 - (f32(100) / 100.0) * 0.2;
        finalColor *= ao;
    } else {
        // HDRI 배경
        finalColor = sampleHDRI(rd);
        alpha = 1.0;
    }
    
    // Mode 3에서 분할선 표시 (옵션)
    if (debugMode == 3u) {
        let normalizedCoord = fragCoord.xy / resolution;
        let distToDiagonal = abs(normalizedCoord.x + normalizedCoord.y - 1.0);
        if (distToDiagonal < 0.002) {
            // 분할선을 흰색으로 표시
            finalColor = vec3<f32>(1.0);
        }
    }
    
    // RETURN LINEAR HDR COLOR - NO TONEMAPPING/GAMMA HERE
    return vec4<f32>(finalColor, alpha);
}
`;
