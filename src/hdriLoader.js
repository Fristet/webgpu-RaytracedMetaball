// HDRI Loader for WebGPU
// Loads equirectangular HDR images and creates GPU textures

export class HDRILoader {
    constructor(device) {
        this.device = device;
        this.texture = null;
        this.sampler = null;
    }
    
    async load(url) {
        try {
            // Check file extension
            const ext = url.toLowerCase().split('.').pop();
            
            if (ext === 'hdr') {
                // Load HDR file
                return await this.loadHDR(url);
            } else {
                // Load regular image (PNG, JPG, etc)
                return await this.loadImage(url);
            }
        } catch (error) {
            console.error('Failed to load image:', error);
            return false;
        }
    }
    
    async loadHDR(url) {
        const response = await fetch(url);
        if (!response.ok) {
            throw new Error(`Failed to fetch: ${response.status}`);
        }
        
        const buffer = await response.arrayBuffer();
        
        // Parse RGBE format
        const { width, height, data } = this.parseRGBE(buffer);
        
        console.log(`Loaded HDRI: ${width}x${height}`);
        
        // Create texture without mipmaps
        const newTexture = this.device.createTexture({
            size: { width, height },
            format: 'rgba16float',
            usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.STORAGE_BINDING
        });
        
        // Upload data
        this.device.queue.writeTexture(
            { texture: newTexture },
            data,
            { bytesPerRow: width * 8 },
            { width, height }
        );
        
        // Apply blur using compute shader
        const blurredTexture = this.applyBlur(newTexture, width, height);
        
        // Replace texture
        this.texture = blurredTexture;
        
        console.log('HDR texture created successfully');
        return true;
    }
    
    async loadImage(url) {
        return new Promise((resolve, reject) => {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            
            img.onload = () => {
                try {
                    // Create canvas to get image data
                    const canvas = document.createElement('canvas');
                    canvas.width = img.width;
                    canvas.height = img.height;
                    const ctx = canvas.getContext('2d');
                    ctx.drawImage(img, 0, 0);
                    
                    const imageData = ctx.getImageData(0, 0, img.width, img.height);
                    
                    console.log(`Loaded image: ${img.width}x${img.height}`);
                    
                    // Create texture without mipmaps
                    const newTexture = this.device.createTexture({
                        size: { width: img.width, height: img.height },
                        format: 'rgba8unorm',
                        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.STORAGE_BINDING
                    });
                    
                    // Upload data
                    this.device.queue.writeTexture(
                        { texture: newTexture },
                        imageData.data,
                        { bytesPerRow: img.width * 4 },
                        { width: img.width, height: img.height }
                    );
                    
                    // Apply blur using compute shader
                    const blurredTexture = this.applyBlur(newTexture, img.width, img.height);
                    
                    // Replace texture
                    this.texture = blurredTexture;
                    
                    console.log('Image texture created successfully');
                    resolve(true);
                } catch (error) {
                    reject(error);
                }
            };
            
            img.onerror = () => {
                reject(new Error('Failed to load image'));
            };
            
            img.src = url;
        });
    }
    
    applyBlur(srcTexture, width, height) {
        const format = srcTexture.format;
        const blurRadius = 10; // Blur radius in pixels
        
        // Create separable blur shader (simpler, no tile artifacts)
        const blurShader = this.device.createShaderModule({
            code: `
                struct VertexOutput {
                    @builtin(position) position: vec4<f32>,
                    @location(0) uv: vec2<f32>
                };
                
                @vertex
                fn vertexMain(@builtin(vertex_index) vertexIndex: u32) -> VertexOutput {
                    var output: VertexOutput;
                    let pos = array<vec2<f32>, 3>(
                        vec2<f32>(-1.0, -3.0),
                        vec2<f32>(-1.0, 1.0),
                        vec2<f32>(3.0, 1.0)
                    );
                    let uv = array<vec2<f32>, 3>(
                        vec2<f32>(0.0, 2.0),
                        vec2<f32>(0.0, 0.0),
                        vec2<f32>(2.0, 0.0)
                    );
                    output.position = vec4<f32>(pos[vertexIndex], 0.0, 1.0);
                    output.uv = uv[vertexIndex];
                    return output;
                }
                
                @group(0) @binding(0) var inputTexture: texture_2d<f32>;
                @group(0) @binding(1) var inputSampler: sampler;
                
                struct BlurParams {
                    direction: vec2<f32>,
                    radius: f32,
                    _padding: f32
                };
                @group(0) @binding(2) var<uniform> params: BlurParams;
                
                @fragment
                fn fragmentMain(input: VertexOutput) -> @location(0) vec4<f32> {
                    let texSize = textureDimensions(inputTexture, 0);
                    let texelSize = 1.0 / vec2<f32>(texSize);
                    
                    var color = vec3<f32>(0.0);
                    var totalWeight = 0.0;
                    
                    // Gaussian-like blur
                    for (var i = -i32(params.radius); i <= i32(params.radius); i++) {
                        let offset = f32(i) * params.direction * texelSize;
                        let sampleUV = input.uv + offset;
                        
                        // Gaussian weight
                        let x = f32(i) / params.radius;
                        let weight = exp(-x * x * 3.0);
                        
                        color += textureSampleLevel(inputTexture, inputSampler, sampleUV, 0.0).rgb * weight;
                        totalWeight += weight;
                    }
                    
                    return vec4<f32>(color / totalWeight, 1.0);
                }
            `
        });
        
        // Create pipeline
        const pipeline = this.device.createRenderPipeline({
            layout: 'auto',
            vertex: {
                module: blurShader,
                entryPoint: 'vertexMain'
            },
            fragment: {
                module: blurShader,
                entryPoint: 'fragmentMain',
                targets: [{ format: format }]
            }
        });
        
        // Create sampler with repeat mode
        const sampler = this.device.createSampler({
            magFilter: 'linear',
            minFilter: 'linear',
            addressModeU: 'repeat',
            addressModeV: 'clamp-to-edge'
        });
        
        // Create intermediate texture
        const tempTexture = this.device.createTexture({
            size: { width, height },
            format: format,
            usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING
        });
        
        // Create output texture
        const outputTexture = this.device.createTexture({
            size: { width, height },
            format: format,
            usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING
        });
        
        // Create params buffers
        const horizontalParams = this.device.createBuffer({
            size: 16,
            usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
        });
        this.device.queue.writeBuffer(horizontalParams, 0, new Float32Array([1.0, 0.0, blurRadius, 0.0]));
        
        const verticalParams = this.device.createBuffer({
            size: 16,
            usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
        });
        this.device.queue.writeBuffer(verticalParams, 0, new Float32Array([0.0, 1.0, blurRadius, 0.0]));
        
        // Create bind groups
        const bindGroupHorizontal = this.device.createBindGroup({
            layout: pipeline.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: srcTexture.createView() },
                { binding: 1, resource: sampler },
                { binding: 2, resource: { buffer: horizontalParams } }
            ]
        });
        
        const bindGroupVertical = this.device.createBindGroup({
            layout: pipeline.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: tempTexture.createView() },
                { binding: 1, resource: sampler },
                { binding: 2, resource: { buffer: verticalParams } }
            ]
        });
        
        // Execute blur passes
        const commandEncoder = this.device.createCommandEncoder();
        
        // Horizontal pass
        {
            const renderPass = commandEncoder.beginRenderPass({
                colorAttachments: [{
                    view: tempTexture.createView(),
                    loadOp: 'clear',
                    storeOp: 'store',
                    clearValue: { r: 0, g: 0, b: 0, a: 1 }
                }]
            });
            renderPass.setPipeline(pipeline);
            renderPass.setBindGroup(0, bindGroupHorizontal);
            renderPass.draw(3);
            renderPass.end();
        }
        
        // Vertical pass
        {
            const renderPass = commandEncoder.beginRenderPass({
                colorAttachments: [{
                    view: outputTexture.createView(),
                    loadOp: 'clear',
                    storeOp: 'store',
                    clearValue: { r: 0, g: 0, b: 0, a: 1 }
                }]
            });
            renderPass.setPipeline(pipeline);
            renderPass.setBindGroup(0, bindGroupVertical);
            renderPass.draw(3);
            renderPass.end();
        }
        
        this.device.queue.submit([commandEncoder.finish()]);
        
        return outputTexture;
    }
    
    createFallbackTexture() {
        const width = 512;
        const height = 256;
        
        // Create simple gradient
        const data = new Float32Array(width * height * 4);
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                const idx = (y * width + x) * 4;
                const u = x / width;
                const v = y / height;
                
                // Sky gradient
                const skyColor = [0.5 + v * 0.3, 0.6 + v * 0.3, 0.8 + v * 0.2];
                
                data[idx + 0] = skyColor[0];
                data[idx + 1] = skyColor[1];
                data[idx + 2] = skyColor[2];
                data[idx + 3] = 1.0;
            }
        }
        
        this.texture = this.device.createTexture({
            size: { width, height },
            format: 'rgba16float',
            usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST
        });
        
        this.device.queue.writeTexture(
            { texture: this.texture },
            data,
            { bytesPerRow: width * 8 },
            { width, height }
        );
        
        this.sampler = this.device.createSampler({
            magFilter: 'linear',
            minFilter: 'linear',
            addressModeU: 'repeat',
            addressModeV: 'clamp-to-edge'
        });
        
        console.log('Fallback texture created');
    }
    
    parseRGBE(buffer) {
        const data = new Uint8Array(buffer);
        let offset = 0;
        let width = 0, height = 0;
        
        // Skip to resolution line - read until we find -Y or +Y
        while (offset < data.length - 1) {
            // Check if this line starts with -Y or +Y
            if ((data[offset] === 0x2D && data[offset + 1] === 0x59) || // -Y
                (data[offset] === 0x2B && data[offset + 1] === 0x59)) { // +Y
                // Found resolution line, parse it
                let line = '';
                while (offset < data.length && data[offset] !== 0x0A) {
                    line += String.fromCharCode(data[offset++]);
                }
                offset++; // Skip newline
                
                // Parse resolution
                let match = line.match(/-Y\s+(\d+)\s+\+X\s+(\d+)/);
                if (match) {
                    height = parseInt(match[1]);
                    width = parseInt(match[2]);
                } else {
                    match = line.match(/\+Y\s+(\d+)\s+\+X\s+(\d+)/);
                    if (match) {
                        height = parseInt(match[1]);
                        width = parseInt(match[2]);
                    }
                }
                
                if (width && height) {
                    console.log(`HDRI resolution: ${width}x${height}, data offset: ${offset}`);
                    break;
                }
            }
            offset++;
        }
        
        if (!width || !height) {
            console.error('Could not parse resolution from HDRI');
            throw new Error('Invalid RGBE format - could not find resolution');
        }
        
        // Decode RGBE data
        const floatData = new Float32Array(width * height * 4);
        let floatOffset = 0;
        
        for (let y = 0; y < height; y++) {
            // Check for RLE (new scanline format)
            if (offset + 3 < data.length && 
                data[offset] === 2 && data[offset + 1] === 2 && 
                data[offset + 2] < 128) {
                // Skip RLE header
                offset += 4;
                
                // RLE scanline
                const scanline = new Uint8Array(width * 4);
                
                for (let channel = 0; channel < 4; channel++) {
                    let x = 0;
                    while (x < width) {
                        let count = data[offset++];
                        if (count > 128) {
                            // Run
                            count -= 128;
                            const value = data[offset++];
                            for (let i = 0; i < count; i++) {
                                scanline[x * 4 + channel] = value;
                                x++;
                            }
                        } else {
                            // Dump
                            for (let i = 0; i < count; i++) {
                                scanline[x * 4 + channel] = data[offset++];
                                x++;
                            }
                        }
                    }
                }
                
                // Convert RGBE to float
                for (let x = 0; x < width; x++) {
                    const r = scanline[x * 4 + 0];
                    const g = scanline[x * 4 + 1];
                    const b = scanline[x * 4 + 2];
                    const e = scanline[x * 4 + 3];
                    
                    if (e === 0) {
                        floatData[floatOffset++] = 0.0;
                        floatData[floatOffset++] = 0.0;
                        floatData[floatOffset++] = 0.0;
                        floatData[floatOffset++] = 1.0;
                    } else {
                        const scale = Math.pow(2, e - (128 + 8));
                        floatData[floatOffset++] = r * scale;
                        floatData[floatOffset++] = g * scale;
                        floatData[floatOffset++] = b * scale;
                        floatData[floatOffset++] = 1.0;
                    }
                }
            } else {
                // Non-RLE scanline
                for (let x = 0; x < width; x++) {
                    const r = data[offset++];
                    const g = data[offset++];
                    const b = data[offset++];
                    const e = data[offset++];
                    
                    if (e === 0) {
                        floatData[floatOffset++] = 0.0;
                        floatData[floatOffset++] = 0.0;
                        floatData[floatOffset++] = 0.0;
                        floatData[floatOffset++] = 1.0;
                    } else {
                        const scale = Math.pow(2, e - (128 + 8));
                        floatData[floatOffset++] = r * scale;
                        floatData[floatOffset++] = g * scale;
                        floatData[floatOffset++] = b * scale;
                        floatData[floatOffset++] = 1.0;
                    }
                }
            }
        }
        
        return { width, height, data: floatData };
    }
    
    getTexture() {
        return this.texture;
    }
    
    getSampler() {
        return this.sampler;
    }
}
