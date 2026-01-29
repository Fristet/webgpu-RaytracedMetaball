// WebGPU Raytraced Metaballs - Main Application
import { WebGPURenderer } from './renderer.js';
import { ParticleSystem } from './physics.js';

class MetaballDemo {
    constructor() {
        this.canvas = document.getElementById('canvas');
        this.renderer = null;
        this.particleSystem = null;
        this.lastTime = performance.now();
        this.fps = 0;
        this.frameCount = 0;
        this.fpsUpdateTime = 0;
        
        // Debug mode: 0=normal, 1=particle heatmap, 2=step heatmap
        this.debugMode = 0;
        
        // Chromatic Aberration Strength
        this.chromaticAberrationStrength = 2.0;
        
        // Metaball Opacity
        this.metaballOpacity = 0.85;
        
        // Mouse state
        this.mouse = {
            x: 0,
            y: 0,
            z: 0,
            pressed: false,
            power: 1.0
        };
        
        // Camera state
        this.camera = {
            theta: 0,  // azimuth angle
            phi: Math.PI / 2,  // polar angle
            radius: 15,
            rotating: false,
            lastX: 0,
            lastY: 0
        };
    }
    
    async init() {
        try {
            // Check WebGPU support
            if (!navigator.gpu) {
                throw new Error('WebGPU is not supported in this browser. Please use Chrome/Edge 113+ or Safari 17+');
            }
            
            // Initialize renderer
            this.renderer = new WebGPURenderer(this.canvas);
            await this.renderer.init();
            
            // Initialize particle system
            this.particleSystem = new ParticleSystem(this.renderer.device, 64); // Start with 64 particles
            await this.particleSystem.init();
            
            // Setup event listeners
            this.setupEventListeners();
            this.setupUIControls();
            
            // Update info
            document.getElementById('particles').textContent = this.particleSystem.particleCount;
            
            // Start render loop
            this.render();
            
        } catch (error) {
            this.showError(error.message);
            console.error(error);
        }
    }
    
    setupEventListeners() {
        // Resize handler
        window.addEventListener('resize', () => {
            this.renderer.resize();
        });
        
        // Mouse move
        this.canvas.addEventListener('mousemove', (e) => {
            const rect = this.canvas.getBoundingClientRect();
            
            // Camera rotation with Ctrl+Drag
            if (this.camera.rotating && e.ctrlKey) {
                const deltaX = e.clientX - this.camera.lastX;
                const deltaY = e.clientY - this.camera.lastY;
                
                this.camera.theta -= deltaX * 0.01;
                this.camera.phi = Math.max(0.1, Math.min(Math.PI - 0.1, this.camera.phi - deltaY * 0.01));
                
                this.camera.lastX = e.clientX;
                this.camera.lastY = e.clientY;
            } else {
                // 카메라 회전을 정확히 고려한 화면 좌표 변환
                const mouseX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
                const mouseY = ((e.clientY - rect.top) / rect.height) * 2 - 1; // Y축 정상
                
                // 화면 비율에 맞춰 스케일 조정
                const aspectRatio = rect.width / rect.height;
                const baseScale = 6.0; // 기본 움직임 범위
                
                // 카메라 벡터를 사용한 정확한 좌표 변환
                const vectors = this.getCameraVectors();
                
                // 좌우 움직임만 phi 각도로 보정 (상하는 일정하게 유지)
                const phiScale = 1.0 / Math.max(0.3, Math.sin(this.camera.phi));
                
                // 화면 좌표를 카메라 로컬 좌표로 변환 (좌우만 스케일 보정 적용)
                const localX = mouseX * baseScale * aspectRatio * phiScale;
                const localY = mouseY * baseScale; // 상하는 기본 스케일만 사용
                
                // 카메라 오른쪽 벡터와 위쪽 벡터를 사용해 월드 좌표로 변환
                this.mouse.x = vectors.right.x * localX + vectors.up.x * localY;
                this.mouse.y = vectors.right.y * localX + vectors.up.y * localY;
                this.mouse.z = vectors.right.z * localX + vectors.up.z * localY;
            }
        });
        
        // Mouse down/up
        this.canvas.addEventListener('mousedown', (e) => {
            e.preventDefault();
            if (e.ctrlKey) {
                this.camera.rotating = true;
                this.camera.lastX = e.clientX;
                this.camera.lastY = e.clientY;
                this.canvas.style.cursor = 'grabbing';
            } else {
                this.mouse.pressed = true;
                this.mouse.power = 1.5;
                this.canvas.style.cursor = 'grab';
            }
        });
        
        this.canvas.addEventListener('mouseup', () => {
            this.camera.rotating = false;
            this.mouse.pressed = false;
            this.mouse.power = 1.0;
            this.canvas.style.cursor = 'crosshair';
        });
        
        // Document-level mouse up to handle cases where mouse is released outside canvas
        document.addEventListener('mouseup', () => {
            this.camera.rotating = false;
            this.mouse.pressed = false;
            this.mouse.power = 1.0;
            this.canvas.style.cursor = 'crosshair';
        });
        
        // Prevent context menu
        this.canvas.addEventListener('contextmenu', (e) => {
            e.preventDefault();
        });
        
        // Touch support
        this.canvas.addEventListener('touchstart', (e) => {
            e.preventDefault();
            this.mouse.pressed = true;
            this.mouse.power = 1.5;
            this.updateTouchPosition(e.touches[0]);
        });
        
        this.canvas.addEventListener('touchmove', (e) => {
            e.preventDefault();
            this.updateTouchPosition(e.touches[0]);
        });
        
        this.canvas.addEventListener('touchend', () => {
            this.mouse.pressed = false;
            this.mouse.power = 1.0;
        });
        
        // Mouse wheel for camera zoom
        this.canvas.addEventListener('wheel', (e) => {
            e.preventDefault();
            const zoomSpeed = 0.05;
            this.camera.radius += e.deltaY * zoomSpeed;
            this.camera.radius = Math.max(5, Math.min(15, this.camera.radius)); // 5 ~ 30 범위
        });        
        // Keyboard events
        window.addEventListener('keydown', (e) => {
            if (e.key === 'r' || e.key === 'R') {
                // 파티클 리셋
                this.particleSystem.reset();
                
            } else if (e.key === 'f' || e.key === 'F') {
                // 파티클 폭발
                this.particleSystem.explode();
            } else if (e.key === '1') {
                // 일반 렌더링 모드
                this.debugMode = 0;
                document.getElementById('debugMode').textContent = 'Normal';
            } else if (e.key === '2') {
                // 파티클 히트맵
                this.debugMode = 1;
                document.getElementById('debugMode').textContent = 'Particle Heatmap';
            } else if (e.key === '3') {
                // 스텝 히트맵
                this.debugMode = 2;
                document.getElementById('debugMode').textContent = 'Step Heatmap';
            } else if (e.key === '4') {
                // 사선 분할 뷰
                this.debugMode = 3;
                document.getElementById('debugMode').textContent = 'Diagonal Split [Normal/Steps]';
            }
        });    }
    
    updateTouchPosition(touch) {
        const rect = this.canvas.getBoundingClientRect();
        const mouseX = ((touch.clientX - rect.left) / rect.width) * 2 - 1;
        const mouseY = ((touch.clientY - rect.top) / rect.height) * 2 - 1; // Y축 정상
        
        // 화면 비율에 맞춰 스케일 조정
        const aspectRatio = rect.width / rect.height;
        const baseScale = 6.0;
        
        // 카메라 벡터를 사용한 정확한 좌표 변환
        const vectors = this.getCameraVectors();
        
        // 좌우 움직임만 phi 각도로 보정 (상하는 일정하게 유지)
        const phiScale = 1.0 / Math.max(0.3, Math.sin(this.camera.phi));
        
        // 화면 좌표를 카메라 로컬 좌표로 변환 (좌우만 스케일 보정 적용)
        const localX = mouseX * baseScale * aspectRatio * phiScale;
        const localY = mouseY * baseScale; // 상하는 기본 스케일만 사용
        
        // 카메라 오른쪽 벡터와 위쪽 벡터를 사용해 월드 좌표로 변환
        this.mouse.x = vectors.right.x * localX + vectors.up.x * localY;
        this.mouse.y = vectors.right.y * localX + vectors.up.y * localY;
        this.mouse.z = vectors.right.z * localX + vectors.up.z * localY;
    }
    
    getCameraPosition() {
        // Spherical to Cartesian coordinates
        const x = this.camera.radius * Math.sin(this.camera.phi) * Math.cos(this.camera.theta);
        const y = this.camera.radius * Math.cos(this.camera.phi);
        const z = this.camera.radius * Math.sin(this.camera.phi) * Math.sin(this.camera.theta);
        return { x, y, z };
    }
    
    getCameraVectors() {
        const cameraPos = this.getCameraPosition();
        const lookAt = { x: 0, y: 0, z: 0 };
        
        // Forward vector (normalized)
        const fx = lookAt.x - cameraPos.x;
        const fy = lookAt.y - cameraPos.y;
        const fz = lookAt.z - cameraPos.z;
        const flen = Math.sqrt(fx*fx + fy*fy + fz*fz);
        const forward = { x: fx/flen, y: fy/flen, z: fz/flen };
        
        // Right vector = cross(forward, world_up)
        const worldUp = { x: 0, y: 1, z: 0 };
        const rx = forward.y * worldUp.z - forward.z * worldUp.y;
        const ry = forward.z * worldUp.x - forward.x * worldUp.z;
        const rz = forward.x * worldUp.y - forward.y * worldUp.x;
        const rlen = Math.sqrt(rx*rx + ry*ry + rz*rz);
        const right = { x: rx/rlen, y: ry/rlen, z: rz/rlen };
        
        // Up vector = cross(right, forward)
        const ux = right.y * forward.z - right.z * forward.y;
        const uy = right.z * forward.x - right.x * forward.z;
        const uz = right.x * forward.y - right.y * forward.x;
        
        return {
            forward: forward,
            right: right,
            up: { x: ux, y: uy, z: uz }
        };
    }
    
    setupUIControls() {
        // Particle count slider
        const particleCountSlider = document.getElementById('particleCountSlider');
        const particleCountValue = document.getElementById('particleCountValue');
        
        particleCountSlider.addEventListener('input', async (e) => {
            const count = parseInt(e.target.value);
            particleCountValue.textContent = count;
        });
        
        particleCountSlider.addEventListener('change', async (e) => {
            const count = parseInt(e.target.value);
            await this.changeParticleCount(count);
        });
        
        // Center force slider
        const centerForceSlider = document.getElementById('centerForceSlider');
        const centerForceValue = document.getElementById('centerForceValue');
        
        centerForceSlider.addEventListener('input', (e) => {
            const force = parseFloat(e.target.value);
            centerForceValue.textContent = force.toFixed(1);
            this.particleSystem.setCenterForce(force);
        });
        
        // Preset buttons
        document.getElementById('preset32').addEventListener('click', async () => {
            particleCountSlider.value = 32;
            particleCountValue.textContent = '32';
            await this.changeParticleCount(32);
        });
        
        document.getElementById('preset64').addEventListener('click', async () => {
            particleCountSlider.value = 64;
            particleCountValue.textContent = '64';
            await this.changeParticleCount(64);
        });
        
        document.getElementById('preset128').addEventListener('click', async () => {
            particleCountSlider.value = 128;
            particleCountValue.textContent = '128';
            await this.changeParticleCount(128);
        });
        
        document.getElementById('preset256').addEventListener('click', async () => {
            particleCountSlider.value = 256;
            particleCountValue.textContent = '256';
            await this.changeParticleCount(256);
        });

        document.getElementById('preset512').addEventListener('click', async () => {
            particleCountSlider.value = 512;
            particleCountValue.textContent = '512';
            await this.changeParticleCount(512);
        });

        document.getElementById('preset1024').addEventListener('click', async () => {
            particleCountSlider.value = 1024;
            particleCountValue.textContent = '1024';
            await this.changeParticleCount(1024);
        });
    }
    
    async changeParticleCount(count) {
        
        // Recreate particle system
        const oldParticleSystem = this.particleSystem;
        this.particleSystem = new ParticleSystem(this.renderer.device, count);
        await this.particleSystem.init();
        
        // Update display
        document.getElementById('particles').textContent = count;
    }
    
    render() {
        const currentTime = performance.now();
        const deltaTime = Math.min((currentTime - this.lastTime) / 1000, 0.1); // Cap at 100ms
        this.lastTime = currentTime;
        
        // Update FPS
        this.frameCount++;
        if (currentTime - this.fpsUpdateTime > 1000) {
            this.fps = this.frameCount;
            this.frameCount = 0;
            this.fpsUpdateTime = currentTime;
            document.getElementById('fps').textContent = this.fps;
        }
        
        // Update physics
        this.particleSystem.update(deltaTime, this.mouse);
        
        // Render
        const cameraPos = this.getCameraPosition();
        this.renderer.render(
            currentTime / 1000,
            this.particleSystem.getParticleBuffer(),
            this.particleSystem.particleCount,
            this.mouse,
            cameraPos,
            this.debugMode,
            this.chromaticAberrationStrength,
            this.metaballOpacity
        );
        
        requestAnimationFrame(() => this.render());
    }
    
    showError(message) {
        const errorDiv = document.getElementById('error');
        errorDiv.textContent = message;
        errorDiv.style.display = 'block';
    }
}

// Start the application
const demo = new MetaballDemo();
demo.init();
