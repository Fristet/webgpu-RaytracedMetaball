export default `// Physics Compute Shader
struct Particle {
    position: vec3<f32>,
    radius: f32,
    velocity: vec3<f32>,
    mass: f32,
}

struct Params {
    deltaTime: f32,
    mouseX: f32,
    mouseY: f32,
    mouseZ: f32,
    mousePower: f32,
    particleCount: f32,
    time: f32,
    padding: f32,
}

@group(0) @binding(0) var<storage, read_write> particles: array<Particle>;
@group(0) @binding(1) var<uniform> params: Params;

// Simple pseudo-random function
fn random(seed: f32) -> f32 {
    return fract(sin(seed * 12.9898) * 43758.5453);
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
    let index = global_id.x;
    if (index >= u32(params.particleCount)) {
        return;
    }
    
    var p = particles[index];
    
    // Force accumulation
    var force = vec3<f32>(0.0);
    
    // 1. Center attraction - 중심으로 끌어당김 (약하게)
    let centerDir = vec3<f32>(0.0) - p.position;
    let centerDist = length(centerDir);
    
    // 용수철 복원력 (매우 약하게)
    let springForce = 10.0;
    force += centerDir * springForce;
    
    // 2. Mouse interaction (마우스로 끌어당김 - 거리에 따라 차등적으로)
    let mousePos = vec3<f32>(params.mouseX, params.mouseY, params.mouseZ);
    let mouseDir = mousePos - p.position; // 마우스 방향으로 끌어당김
    let dist = length(mouseDir);
    
    if (params.mousePower > 1.0) {
        // 클릭&드래그 시 커서를 잘 따라오도록
        let pullRadius = 12.0; // 넓은 범위에서 끌어당김
        let influence = 1.0 - clamp(dist / pullRadius, 0.0, 1.0);
        let pullStrength = 200.0 * params.mousePower * influence; // 선형 감소로 부드럽게
        
        if (dist > 0.01 && influence > 0.0) {
            force += normalize(mouseDir) * pullStrength;
        }
    }
    
    // 3. Small random noise for organic movement
    let noiseX = random(f32(index) * 0.1 + params.time * 0.001);
    let noiseY = random(f32(index) * 0.2 + params.time * 0.002);
    let noiseZ = random(f32(index) * 0.3 + params.time * 0.003);
    force += vec3<f32>(noiseX - 0.5, noiseY - 0.5, noiseZ - 0.5) * 0.5;
    
    // Physics integration (Symplectic Euler)
    let acceleration = force / p.mass;
    p.velocity += acceleration * params.deltaTime;
    
    // Damping (난류처럼 부드럽게)
    p.velocity *= 0.94; // 적당한 감쇠로 개별 입자 움직임 허용
    
    // Update position
    p.position += p.velocity * params.deltaTime;
    
    // Boundary collision (중간 크기 경계)
    let boundarySize = 10.0; // 적당한 범위로 제한
    
    if (abs(p.position.x) > boundarySize) {
        p.position.x = sign(p.position.x) * boundarySize;
        p.velocity.x *= -0.5;
    }
    if (abs(p.position.y) > boundarySize) {
        p.position.y = sign(p.position.y) * boundarySize;
        p.velocity.y *= -0.5;
    }
    if (abs(p.position.z) > boundarySize) {
        p.position.z = sign(p.position.z) * boundarySize;
        p.velocity.z *= -0.5;
    }
    
    // Write back
    particles[index] = p;
}
`;
