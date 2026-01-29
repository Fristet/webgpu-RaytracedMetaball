// WebGPU Renderer - Multi-Pass Implementation
import vertexShader from './shaders/vertex.js';
import fragmentShader from './shaders/fragment.js';
import postProcessShader from './shaders/postProcess.js';
import { HDRILoader } from './hdriLoader.js';

export class WebGPURenderer {
    constructor(canvas) {
        this.canvas = canvas;
        this.device = null;
        this.context = null;
        
        // Render Targets & Pipelines
        this.renderTargetTexture = null;
        this.renderTargetView = null;
        this.scenePipeline = null;
        this.postProcessPipeline = null;
        
        // Resources
        this.uniformBuffer = null;
        this.sceneBindGroup = null;
        this.postProcessBindGroup = null;
        this.hdriLoader = null;
        this.hdriTexture = null;
        this.hdriSampler = null;
        this.sampler = null; // For post processing
        
        this.lastParticleBuffer = null;
    }
    
    async init() {
        // Get adapter and device
        const adapter = await navigator.gpu.requestAdapter();
        if (!adapter) {
            throw new Error('No appropriate GPUAdapter found.');
        }
        
        this.device = await adapter.requestDevice();
        
        // Add error handlers
        this.device.addEventListener('uncapturederror', (event) => {
            console.error('WebGPU uncaptured error:', event.error);
        });
        
        this.device.lost.then((info) => {
            console.error('WebGPU device lost:', info.message, info.reason);
        });
        
        console.log('WebGPU device acquired:', this.device);
        
        // Configure canvas context
        this.context = this.canvas.getContext('webgpu');
        const canvasFormat = navigator.gpu.getPreferredCanvasFormat();
        
        this.context.configure({
            device: this.device,
            format: canvasFormat,
            alphaMode: 'opaque'
        });
        
        // Common linear sampler for post processing
        this.sampler = this.device.createSampler({
            magFilter: 'linear',
            minFilter: 'linear',
        });
        
        // Load HDRI
        console.log('Loading HDRI...');
        this.hdriLoader = new HDRILoader(this.device);
        this.hdriLoader.createFallbackTexture();
        this.hdriTexture = this.hdriLoader.getTexture();
        this.hdriSampler = this.hdriLoader.getSampler();
        
        const loaded = await this.hdriLoader.load(`${import.meta.env.BASE_URL}hdri/metro_noord.webp`);
        if (loaded) {
            this.hdriTexture = this.hdriLoader.getTexture();
            console.log('HDRI loaded successfully');
        } else {
            console.log('Using fallback gradient');
        }
        
        // Create uniform buffer for render params
        this.uniformBuffer = this.device.createBuffer({
            size: 128, // time(4) + resolution(8) + camera(16) + mouse(16) + particleCount(4) + padding
            usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
        });
        
        // Create shader modules
        const vertexShaderModule = this.device.createShaderModule({
            code: vertexShader,
            label: 'Vertex Shader'
        });
        
        const fragmentShaderModule = this.device.createShaderModule({
            code: fragmentShader,
            label: 'Fragment Shader'
        });
        
        const postProcessShaderModule = this.device.createShaderModule({
            code: postProcessShader,
            label: 'Post Process Shader'
        });
        
        // Check for compilation errors
        await vertexShaderModule.getCompilationInfo().then(info => {
            if (info.messages.length > 0) {
                console.warn('Vertex Shader Compilation:', info.messages);
            }
        });
        
        await fragmentShaderModule.getCompilationInfo().then(info => {
            if (info.messages.length > 0) {
                console.error('Fragment Shader Compilation Errors:');
                info.messages.forEach(msg => {
                    console.error(`  Line ${msg.lineNum}: ${msg.message}`);
                });
            }
        });
        
        await postProcessShaderModule.getCompilationInfo().then(info => {
            if (info.messages.length > 0) {
                console.warn('Post Process Shader Compilation:', info.messages);
            }
        });
        
        // 1. Scene Pipeline (Renders to Float16 Texture)
        this.scenePipeline = this.device.createRenderPipeline({
            layout: 'auto',
            vertex: {
                module: vertexShaderModule,
                entryPoint: 'main'
            },
            fragment: {
                module: fragmentShaderModule,
                entryPoint: 'main',
                targets: [{
                    format: 'rgba16float' // HDR Format
                }]
            },
            primitive: { topology: 'triangle-list' }
        });
        
        // 2. Post Process Pipeline (Renders to Screen)
        this.postProcessPipeline = this.device.createRenderPipeline({
            layout: 'auto',
            vertex: {
                module: vertexShaderModule, // Reuse fullscreen quad vertex shader
                entryPoint: 'main'
            },
            fragment: {
                module: postProcessShaderModule,
                entryPoint: 'main',
                targets: [{
                    format: canvasFormat, // Output to screen
                    blend: {
                        color: {
                            srcFactor: 'src-alpha',
                            dstFactor: 'one-minus-src-alpha'
                        },
                        alpha: {
                            srcFactor: 'src-alpha',
                            dstFactor: 'one-minus-src-alpha'
                        }
                    }
                }]
            },
            primitive: { topology: 'triangle-list' }
        });
        
        this.resize();
    }
    
    resize() {
        const width = this.canvas.clientWidth;
        const height = this.canvas.clientHeight;
        const dpr = window.devicePixelRatio || 1;
        
        this.canvas.width = Math.floor(width * dpr);
        this.canvas.height = Math.floor(height * dpr);
        
        // Recreate Render Target
        if (this.renderTargetTexture) this.renderTargetTexture.destroy();
        
        this.renderTargetTexture = this.device.createTexture({
            size: [this.canvas.width, this.canvas.height],
            format: 'rgba16float',
            usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING
        });
        
        this.renderTargetView = this.renderTargetTexture.createView();
        
        // Recreate Post Process Bind Group (depends on renderTargetView)
        this.createPostProcessBindGroup();
    }
    
    createPostProcessBindGroup() {
        if (!this.postProcessPipeline) return;
        
        this.postProcessBindGroup = this.device.createBindGroup({
            layout: this.postProcessPipeline.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: this.renderTargetView },
                { binding: 1, resource: this.sampler },
                { binding: 2, resource: { buffer: this.uniformBuffer } }
            ]
        });
    }
    
    render(time, particleBuffer, particleCount, mouse, cameraPos, debugMode = 0, chromaticAberrationStrength = 0.8, metaballOpacity = 0.85) {
        // Update uniforms
        const uniformData = new Float32Array(32);
        uniformData[0] = time;
        uniformData[1] = parseFloat(this.canvas.width);
        uniformData[2] = parseFloat(this.canvas.height);
        uniformData[4] = cameraPos.x;
        uniformData[5] = cameraPos.y;
        uniformData[6] = cameraPos.z;
        uniformData[8] = mouse.x * 5;
        uniformData[9] = mouse.y * 5;
        uniformData[10] = mouse.z;
        uniformData[11] = mouse.power;
        uniformData[12] = particleCount;
        uniformData[13] = debugMode;
        uniformData[14] = chromaticAberrationStrength;
        uniformData[15] = metaballOpacity;
        
        this.device.queue.writeBuffer(this.uniformBuffer, 0, uniformData);
        
        // Create Scene Bind Group (if needed)
        if (!this.sceneBindGroup || this.lastParticleBuffer !== particleBuffer) {
            this.sceneBindGroup = this.device.createBindGroup({
                layout: this.scenePipeline.getBindGroupLayout(0),
                entries: [
                    { binding: 0, resource: { buffer: this.uniformBuffer } },
                    { binding: 1, resource: { buffer: particleBuffer } },
                    { binding: 2, resource: this.hdriTexture.createView() },
                    { binding: 3, resource: this.hdriSampler }
                ]
            });
            this.lastParticleBuffer = particleBuffer;
        }
        
        const commandEncoder = this.device.createCommandEncoder();
        
        // Pass 1: Render Scene to Float16 Texture
        const scenePass = commandEncoder.beginRenderPass({
            colorAttachments: [{
                view: this.renderTargetView,
                clearValue: { r: 0.0, g: 0.0, b: 0.0, a: 1.0 },
                loadOp: 'clear',
                storeOp: 'store'
            }]
        });
        scenePass.setPipeline(this.scenePipeline);
        scenePass.setBindGroup(0, this.sceneBindGroup);
        scenePass.draw(3);
        scenePass.end();
        
        // Pass 2: Post Process to Screen
        const textureView = this.context.getCurrentTexture().createView();
        const postPass = commandEncoder.beginRenderPass({
            colorAttachments: [{
                view: textureView,
                clearValue: { r: 0.0, g: 0.0, b: 0.0, a: 1.0 }, // Doesn't matter, we overwrite
                loadOp: 'clear',
                storeOp: 'store'
            }]
        });
        postPass.setPipeline(this.postProcessPipeline);
        postPass.setBindGroup(0, this.postProcessBindGroup);
        postPass.draw(3);
        postPass.end();
        
        this.device.queue.submit([commandEncoder.finish()]);
    }
}
