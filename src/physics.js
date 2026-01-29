// Physics Simulation using Compute Shader
import physicsShader from './shaders/physics.js';

export class ParticleSystem {
    constructor(device, particleCount = 64) {
        this.device = device;
        this.particleCount = particleCount;
        this.particleBuffer = null;
        this.uniformBuffer = null;
        this.computePipeline = null;
        this.bindGroup = null;
        this.centerForce = 3.0; // Default center force
        this.elapsedTime = 0; // Track elapsed time for animation
    }
    
    async init() {
        // Create particle buffer (ping-pong not needed for simple version)
        const particleArray = new Float32Array(this.particleCount * 8); // pos(3) + vel(3) + radius(1) + mass(1)
        
        // Initialize particles with random positions
        for (let i = 0; i < this.particleCount; i++) {
            const offset = i * 8;
            // Position (vec3)
            particleArray[offset + 0] = (Math.random() - 0.5) * 10;
            particleArray[offset + 1] = (Math.random() - 0.5) * 10;
            particleArray[offset + 2] = (Math.random() - 0.5) * 10;
            // Radius (f32) - 랜덤 크기 (작은 사이즈부터 큰 사이즈까지)
            particleArray[offset + 3] = 0.3 + Math.random() * 0.8;
            // Velocity (vec3)
            particleArray[offset + 4] = 0;
            particleArray[offset + 5] = 0;
            particleArray[offset + 6] = 0;
            // Mass (f32)
            particleArray[offset + 7] = 0.8 + Math.random() * 0.4;
        }
        
        this.particleBuffer = this.device.createBuffer({
            size: particleArray.byteLength,
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
            mappedAtCreation: true
        });
        new Float32Array(this.particleBuffer.getMappedRange()).set(particleArray);
        this.particleBuffer.unmap();
        
        // Create uniform buffer for params
        this.uniformBuffer = this.device.createBuffer({
            size: 64, // deltaTime(4) + mousePos(12) + mousePower(4) + particleCount(4) + padding
            usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
        });
        
        // Create compute pipeline
        const computeShaderModule = this.device.createShaderModule({
            code: physicsShader,
            label: 'Physics Compute Shader'
        });
        
        // Check for compilation errors
        await computeShaderModule.getCompilationInfo().then(info => {
            if (info.messages.length > 0) {
                console.warn('Physics Shader Compilation:', info.messages);
            }
        });
        
        this.computePipeline = this.device.createComputePipeline({
            layout: 'auto',
            compute: {
                module: computeShaderModule,
                entryPoint: 'main'
            }
        });
        
        // Create bind group
        this.bindGroup = this.device.createBindGroup({
            layout: this.computePipeline.getBindGroupLayout(0),
            entries: [
                {
                    binding: 0,
                    resource: { buffer: this.particleBuffer }
                },
                {
                    binding: 1,
                    resource: { buffer: this.uniformBuffer }
                }
            ]
        });
    }
    
    update(deltaTime, mouse) {
        // Accumulate time
        this.elapsedTime += deltaTime;
        
        // Update uniform buffer
        const uniformData = new Float32Array(16); // 64 bytes
        uniformData[0] = deltaTime;
        uniformData[1] = mouse.x * 5; // Scale to world space
        uniformData[2] = mouse.y * 5;
        uniformData[3] = mouse.z;
        uniformData[4] = mouse.power;
        uniformData[5] = this.particleCount;
        uniformData[6] = this.elapsedTime; // time for animation
        uniformData[7] = 0; // padding
        
        this.device.queue.writeBuffer(this.uniformBuffer, 0, uniformData);
        
        // Run compute shader
        const commandEncoder = this.device.createCommandEncoder();
        const passEncoder = commandEncoder.beginComputePass();
        
        passEncoder.setPipeline(this.computePipeline);
        passEncoder.setBindGroup(0, this.bindGroup);
        
        const workgroupCount = Math.ceil(this.particleCount / 64);
        passEncoder.dispatchWorkgroups(workgroupCount);
        
        passEncoder.end();
        this.device.queue.submit([commandEncoder.finish()]);
    }
    
    getParticleBuffer() {
        return this.particleBuffer;
    }
    
    setCenterForce(force) {
        this.centerForce = force;
    }
    
    reset() {
        // 파티클을 랜덤 위치로 재초기화
        const particleArray = new Float32Array(this.particleCount * 8);
        
        for (let i = 0; i < this.particleCount; i++) {
            const offset = i * 8;
            // Position (vec3) - 랜덤 위치
            particleArray[offset + 0] = (Math.random() - 0.5) * 10;
            particleArray[offset + 1] = (Math.random() - 0.5) * 10;
            particleArray[offset + 2] = (Math.random() - 0.5) * 10;
            // Radius (f32) - 랜덤 크기
            particleArray[offset + 3] = 0.3 + Math.random() * 0.8;
            // Velocity (vec3) - 속도 초기화
            particleArray[offset + 4] = 0;
            particleArray[offset + 5] = 0;
            particleArray[offset + 6] = 0;
            // Mass (f32)
            particleArray[offset + 7] = 0.8 + Math.random() * 0.4;
        }
        
        // 버퍼에 새 데이터 쓰기
        this.device.queue.writeBuffer(this.particleBuffer, 0, particleArray);
        
        // 시간 리셋
        this.elapsedTime = 0;
        
        console.log('Simulation reset');
    }
    
    explode() {
        // 현재 파티클 위치에서 바깥쪽으로 적당히 터지게
        const readBuffer = this.device.createBuffer({
            size: this.particleBuffer.size,
            usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ
        });
        
        // 현재 파티클 데이터를 읽어오기
        const commandEncoder = this.device.createCommandEncoder();
        commandEncoder.copyBufferToBuffer(this.particleBuffer, 0, readBuffer, 0, this.particleBuffer.size);
        this.device.queue.submit([commandEncoder.finish()]);
        
        // 비동기로 데이터 읽기
        readBuffer.mapAsync(GPUMapMode.READ).then(() => {
            const currentData = new Float32Array(readBuffer.getMappedRange());
            const newData = new Float32Array(currentData.length);
            
            for (let i = 0; i < this.particleCount; i++) {
                const offset = i * 8;
                
                // 현재 위치 유지
                const px = currentData[offset + 0];
                const py = currentData[offset + 1];
                const pz = currentData[offset + 2];
                
                newData[offset + 0] = px; // Position x
                newData[offset + 1] = py; // Position y  
                newData[offset + 2] = pz; // Position z
                newData[offset + 3] = currentData[offset + 3]; // Radius 유지
                
                // 중심에서 바깥쪽 방향으로 폭발
                let dirX = px;
                let dirY = py; 
                let dirZ = pz;
                const dirLength = Math.sqrt(dirX*dirX + dirY*dirY + dirZ*dirZ);
                
                // 중심에 너무 가까우면 랜덤 방향
                if (dirLength < 0.1) {
                    const theta = Math.random() * Math.PI * 2;
                    const phi = Math.random() * Math.PI;
                    dirX = Math.sin(phi) * Math.cos(theta);
                    dirY = Math.sin(phi) * Math.sin(theta);
                    dirZ = Math.cos(phi);
                } else {
                    // 정규화
                    dirX /= dirLength;
                    dirY /= dirLength;
                    dirZ /= dirLength;
                }
                
                // 적당한 폭발 속도 (30~34)
                const explosionStrength = 30.0 + Math.random() * 10.0;
                
                newData[offset + 4] = dirX * explosionStrength; // vx
                newData[offset + 5] = dirY * explosionStrength; // vy
                newData[offset + 6] = dirZ * explosionStrength; // vz
                newData[offset + 7] = currentData[offset + 7]; // Mass 유지
            }
            
            // 새 데이터를 버퍼에 쓰기
            this.device.queue.writeBuffer(this.particleBuffer, 0, newData);
            readBuffer.unmap();
            
            console.log('Particles exploded outward!');
        });
    }
}
