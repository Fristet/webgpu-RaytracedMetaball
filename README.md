# WebGPU Raytraced Metaballs

Interactive metaball demo using WebGPU with advanced multi-pass rendering pipeline, PBR shading, and post-processing effects. Features comprehensive debug visualization tools and modern glassmorphism UI design.

## Features

### Advanced Rendering Pipeline
- **Multi-Pass HDR Rendering**: Scene Pass → HDR Texture → Post-Processing Pass → Screen
- **Cook-Torrance BRDF PBR**: Physically-based rendering with metallic/roughness workflow
- **True Spatial Chromatic Aberration**: Lens-like color dispersion with wavelength separation
- **ACES Tone Mapping**: Professional HDR to SDR color mapping
- **Caustic Lighting Effects**: Surface curvature-based light caustics with distance attenuation
- **HDRI Environment Mapping**: Realistic IBL (Image-Based Lighting)
- **SDF Raymarching**: Real-time raytracing with smooth minimum blending

### GPU Physics & Simulation  
- **WebGPU Compute Shaders**: High-performance particle physics simulation
- **Advanced Particle Dynamics**: Velocity, mass, center attraction, and damping
- **Boundary Collision Detection**: Soft boundary response with realistic physics
- **Interactive Forces**: Mouse/touch-based particle manipulation

### Debug & Analysis Tools
- **4 Advanced Visualization Modes**:
  - **Normal (1)**: Full PBR rendering with caustics and chromatic aberration
  - **Particle Heatmap (2)**: GPU performance analysis showing particle processing load per pixel
  - **Raymarch Step Heatmap (3)**: Step count visualization for rendering optimization  
  - **Diagonal Split (4)**: Side-by-side comparison (Normal/Step analysis)
- **Real-time Performance Metrics**: FPS counter and GPU load visualization
- **Color-coded Heatmaps**: Blue (efficient) → Green → Yellow → Red (bottleneck)

### Interactive Controls
- **Intuitive Mouse/Touch**: Direct particle manipulation with cursor position
- **Professional Camera System**: Phi-angle corrected orbital camera controls
- **Dynamic Particle Scaling**: Real-time adjustment (16-1024 particles)
- **Center Force Control**: Gravitational strength tuning (0.5-10.0)
- **Keyboard Shortcuts**: Instant mode switching and particle effects

## Getting Started

### Requirements
WebGPU support is required. Compatible browsers:
- Chrome/Edge 113+ (Stable)
- Safari 17+ (macOS) 
- Firefox Nightly (Enable `dom.webgpu.enabled`)

### Local Development
```bash
# Clone the repository
git clone https://github.com/fristet/webgpu-RaytracedMetaball.git
cd webgpu-RaytracedMetaball

# Install dependencies
npm install

# Start development server
npm run dev

# Build for production
npm run build
```

### Live Demo
[Try it now](https://fristet.github.io/webgpu-RaytracedMetaball/)

## Technology Stack

- **WebGPU**: Modern GPU API with multi-pass rendering support
- **WGSL**: WebGPU Shading Language for compute and fragment shaders
- **HDR Pipeline**: rgba16float textures for high dynamic range rendering
- **PBR Materials**: Cook-Torrance BRDF with GGX distribution
- **Post-Processing**: Chromatic aberration, tone mapping, gamma correction
- **Vite**: Lightning-fast development server and optimized builds
- **Vanilla JavaScript**: Clean, dependency-free implementation

## Controls

### Mouse & Touch
- **Click & Drag**: Move metaballs intuitively with cursor position
- **Ctrl+Drag**: Rotate camera around the scene (phi-angle corrected)
- **Mouse Wheel**: Zoom in/out
- **Touch**: Full touch support for mobile devices

### Keyboard Shortcuts
- **1**: Normal rendering mode (Full PBR + Chromatic Aberration + Caustics)
- **2**: Particle Heatmap (GPU load visualization)
- **3**: Step Heatmap (raymarch optimization analysis)
- **4**: Diagonal Split view (normal vs. step comparison)
- **F**: Explode particles with force
- **R**: Reset particles to initial state

### UI Controls
- **Particle Count Slider**: Adjust from 16 to 1024 particles
- **Center Force Slider**: Control gravitational strength (0.5-10.0)
- **Preset Buttons**: Quick particle count settings (32, 64, 128, 256, 512, 1024)
- **Chromatic Aberration**: Programmatically controlled (see `main.js` line 18)

## Technical Implementation

### Multi-Pass Rendering Pipeline
- **Scene Pass**: SDF raymarching → HDR texture (rgba16float)
- **Post-Process Pass**: HDR texture → Chromatic Aberration + ACES Tone Mapping → Screen
- **Spatial Color Separation**: True lens-like chromatic aberration with UV coordinate displacement
- **Professional Color Grading**: ACES tone mapping for cinema-quality color reproduction

### Advanced PBR Shading
- **Cook-Torrance BRDF**: Microfacet-based physically accurate lighting
- **GGX Distribution**: Industry-standard normal distribution function
- **Smith Geometry Function**: Height-correlated masking/shadowing
- **Fresnel-Schlick**: Accurate reflection calculations with IOR support
- **Caustic Effects**: Surface curvature-based light focusing with distance attenuation

### GPU Physics Simulation
- **Compute Shader Physics**: Particle system with velocity, mass, and forces
- **Advanced Force Systems**: Center attraction, mouse interaction, boundary collision
- **Performance Optimization**: Efficient memory layout and compute workgroup sizing
- **Real-time Updates**: 60 FPS physics simulation with smooth interpolation

### Professional Debug System
- **4-Mode Visualization**: Comprehensive rendering analysis tools
- **GPU Performance Heatmaps**: Real-time workload distribution visualization
- **Raymarch Optimization**: Step count analysis for performance tuning
- **Color-coded Performance**: Intuitive blue-to-red performance mapping
- **Diagonal Comparison**: Side-by-side analysis for A/B testing

### Rendering Optimizations
- **SDF Raymarching**: Distance field-based efficient ray traversal
- **Smooth Minimum Blending**: Polynomial-based organic metaball fusion
- **Early Ray Termination**: Performance optimization with distance-based culling
- **Tile Culling**: Spatial partitioning to reduce unnecessary particle evaluations
- **HDRI Environment Mapping**: Realistic IBL with spherical coordinate mapping

## Architecture

```
Multi-Pass WebGPU Pipeline:

CPU (JavaScript):
  Input Handling → Camera Controls → UI Updates → Uniform Buffer Management

GPU Pipeline:
  Pass 1: Physics Compute Shader
    ├─> Particle position updates with velocity integration  
    ├─> Force application (center, mouse, damping, collision)
    └─> Boundary collision detection and response
  
  Pass 2: Scene Rendering (Fragment Shader → HDR Texture)
    ├─> Camera ray generation with aspect ratio correction
    ├─> SDF raymarching with metaball distance evaluation
    ├─> Cook-Torrance BRDF lighting calculation
    ├─> HDRI environment sampling and reflection
    ├─> Caustic effect computation with curvature detection
    └─> HDR color output (no tone mapping/gamma)

  Pass 3: Post-Processing (HDR Texture → Screen)
    ├─> Spatial chromatic aberration (R/G/B channel displacement)
    ├─> ACES tone mapping (HDR → SDR conversion)
    ├─> Gamma correction (linear → sRGB)
    └─> Final color output

Debug Visualization System:
  ├─> Real-time performance counters (particle processing load)
  ├─> Raymarch step counting and efficiency analysis
  ├─> Heatmap color mapping (blue→green→yellow→red intensity)
  ├─> Diagonal split rendering for comparison analysis
  └─> GPU profiling with visual feedback
```

## Use Cases

- **Advanced WebGPU Learning**: Master multi-pass rendering, compute shaders, and PBR
- **GPU Performance Analysis**: Visualize bottlenecks with professional debugging tools
- **Graphics Programming Portfolio**: Showcase modern rendering techniques and optimizations
- **Interactive Demos**: Demonstrate cutting-edge web graphics capabilities
- **Research Platform**: Experiment with SDF techniques, post-processing, and rendering innovations
- **Educational Tool**: Teach advanced graphics concepts with visual debugging
- **Benchmark Tool**: Test WebGPU performance across different devices and configurations

## Performance Features

### GPU Optimization Techniques
- **Multi-Pass HDR Pipeline**: Separate rendering and post-processing for maximum quality
- **Efficient Memory Layout**: Optimized buffer structures for GPU cache efficiency
- **Compute Shader Physics**: Parallel particle processing with workgroup optimization
- **Distance Field Culling**: Early ray termination and spatial optimization
- **Professional Tone Mapping**: ACES workflow for consistent color reproduction

### Real-time Analysis Tools
- **Performance Heatmaps**: Visual GPU workload distribution analysis
- **Bottleneck Identification**: Instant identification of rendering hotspots
- **Step Count Analysis**: Per-pixel raymarch efficiency monitoring
- **Tile-based Metrics**: Spatial performance analysis for targeted optimization
- **Dynamic Quality Scaling**: Adaptive performance based on particle count

### Modern Graphics Features
- **HDR Rendering Pipeline**: High dynamic range with professional color grading
- **True Chromatic Aberration**: Lens-accurate spatial color dispersion
- **Physically-Based Materials**: Cook-Torrance BRDF with realistic material properties
- **Caustic Light Effects**: Surface curvature-based light focusing simulation
- **Advanced Post-Processing**: Professional-grade image enhancement pipeline

## Customization Options

### Rendering Parameters
- **Chromatic Aberration Strength**: Adjust in `src/main.js` line 18 (default: 2.0)
- **Caustic Intensity**: Modify brightness and falloff in fragment shader
- **Material Properties**: Tweak roughness, metallic, and IOR values
- **HDRI Environment**: Replace `src/hdri/metro_noord.webp` with custom environments
- **Debug Visualization**: Customize heatmap colors and thresholds

### Performance Tuning
- **Ray Steps**: Adjust `maxSteps` in fragment shader for quality/performance balance
- **Particle Limits**: Modify particle count ranges for different hardware targets
- **Compute Workgroups**: Optimize compute shader thread group sizes
- **Culling Distance**: Tune spatial culling parameters for different scene sizes

## Contributing

Contributions are welcome! This project is great for:
- Learning WebGPU and modern graphics programming
- Experimenting with SDF techniques
- Improving performance optimization

## License

MIT License - see [LICENSE](LICENSE) for details

## Credits

- **SDF Techniques**: Inspired by [Inigo Quilez](https://iquilezles.org/)'s distance field methods
- **Metaball Algorithms**: Based on classic computer graphics research  
- **WebGPU Implementation**: Modern GPU programming practices