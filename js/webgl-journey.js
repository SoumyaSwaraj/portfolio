/* ─── 5-Chapter WebGL Background Transformation ─── */
const initWebGLBackground = () => {
    if (typeof THREE === 'undefined') return null;
    const canvas = document.getElementById('webgl-canvas');
    if (!canvas) return null;

    const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: "high-performance" });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.5;

    const ENTIRE_SCENE = 0;
    const BLOOM_SCENE = 1;
    renderer.autoClear = false;

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x070a09, 0.001);

    const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 3000);
    camera.position.set(0, 0, 5); 
    const getHeroCameraZ = () => window.innerWidth < 768 ? 220 : 120;
    const cameraTarget = new THREE.Vector3(0, 0, 0);

    // --- Post-Processing Pipeline ---
    let composer, bloomPass, finalComposer, fluidPass;
    let bloomLayer, darkMaterial, bloomComposer;

    if (typeof THREE.EffectComposer !== 'undefined') {
        const renderScene = new THREE.RenderPass(scene, camera);
        
        bloomPass = new THREE.UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 1.5, 0.6, 0.7);
        bloomPass.threshold = 0.1;
        bloomPass.strength = 1.2;
        bloomPass.radius = 0.8;

        bloomLayer = new THREE.Layers();
        bloomLayer.set(BLOOM_SCENE);

        darkMaterial = new THREE.MeshBasicMaterial({ color: 'black' });
        const materials = {};

        const FluidDistortionShader = {
            uniforms: {
                "tDiffuse": { value: null },
                "uTime": { value: 0.0 },
                "uMouse": { value: new THREE.Vector2(0.5, 0.5) },
                "uVelocity": { value: new THREE.Vector2(0.0, 0.0) },
                "uResolution": { value: new THREE.Vector2(window.innerWidth, window.innerHeight) },
                "uAspect": { value: window.innerWidth / window.innerHeight }
            },
            vertexShader: `
                varying vec2 vUv;
                void main() {
                    vUv = uv;
                    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
                }
            `,
            fragmentShader: `
                uniform sampler2D tDiffuse;
                uniform float uTime;
                uniform vec2 uMouse;
                uniform vec2 uVelocity;
                uniform float uAspect;
                varying vec2 vUv;

                void main() {
                    vec2 uv = vUv;
                    vec2 aspectUv = vec2(uv.x * uAspect, uv.y);
                    vec2 aspectMouse = vec2(uMouse.x * uAspect, uMouse.y);
                    
                    float dist = distance(aspectUv, aspectMouse);
                    float speed = clamp(length(uVelocity) * 12.0, 0.0, 1.2);
                    
                    float ripple = sin(dist * 25.0 - uTime * 10.0) * exp(-dist * 5.0) * speed * 0.025;
                    
                    vec2 dir = normalize(aspectUv - aspectMouse);
                    vec2 offset = dir * ripple;
                    
                    float r = texture2D(tDiffuse, uv + offset * 1.5).r;
                    float g = texture2D(tDiffuse, uv + offset).g;
                    float b = texture2D(tDiffuse, uv - offset * 1.5).b;
                    
                    gl_FragColor = vec4(r, g, b, 1.0);
                }
            `
        };

        bloomComposer = new THREE.EffectComposer(renderer);
        bloomComposer.renderToScreen = false;
        bloomComposer.addPass(renderScene);
        bloomComposer.addPass(bloomPass);

        const finalPass = new THREE.ShaderPass(
            new THREE.ShaderMaterial({
                uniforms: {
                    baseTexture: { value: null },
                    bloomTexture: { value: bloomComposer.renderTarget2.texture }
                },
                vertexShader: `
                    varying vec2 vUv;
                    void main() {
                        vUv = uv;
                        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
                    }
                `,
                fragmentShader: `
                    uniform sampler2D baseTexture;
                    uniform sampler2D bloomTexture;
                    varying vec2 vUv;
                    void main() {
                        gl_FragColor = (texture2D(baseTexture, vUv) + vec4(1.0) * texture2D(bloomTexture, vUv));
                    }
                `,
                defines: {}
            }), 'baseTexture'
        );
        finalPass.needsSwap = true;

        finalComposer = new THREE.EffectComposer(renderer);
        finalComposer.addPass(renderScene);
        finalComposer.addPass(finalPass);

        const vignettePass = new THREE.ShaderPass({
            uniforms: {
                "tDiffuse": { value: null },
                "offset": { value: 1.2 },
                "darkness": { value: 1.5 }
            },
            vertexShader: `
                varying vec2 vUv;
                void main() {
                    vUv = uv;
                    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
                }
            `,
            fragmentShader: `
                uniform sampler2D tDiffuse;
                uniform float offset;
                uniform float darkness;
                varying vec2 vUv;
                void main() {
                    vec4 texel = texture2D(tDiffuse, vUv);
                    vec2 uv = (vUv - vec2(0.5)) * vec2(offset);
                    gl_FragColor = vec4(mix(texel.rgb, vec3(0.0), dot(uv, uv) * darkness), texel.a);
                }
            `
        });
        finalComposer.addPass(vignettePass);
        
        const isMobileOrTouch = window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 768;
        if (typeof THREE.ShaderPass !== 'undefined' && !isMobileOrTouch) {
            fluidPass = new THREE.ShaderPass(FluidDistortionShader);
            finalComposer.addPass(fluidPass);
        }
        
        composer = finalComposer;
    }

    // --- Advanced Lighting ---
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.2);
    scene.add(ambientLight);
    const mainLight = new THREE.DirectionalLight(0xc9a86b, 2.0);
    mainLight.position.set(100, 150, 100);
    scene.add(mainLight);
    const fillLight = new THREE.DirectionalLight(0x2d5a4b, 1.5);
    fillLight.position.set(-100, -50, -100);
    scene.add(fillLight);

    // ==========================================
    // =         CHAPTER 0: POST-HERO           =
    // ==========================================
    const heroGroup = new THREE.Group();
    scene.add(heroGroup);

    const torusGeo = new THREE.TorusKnotGeometry(35, 10, 300, 64);
    const torusMat = new THREE.MeshPhysicalMaterial({
        color: 0xc9a86b, emissive: 0x050402, wireframe: true, transparent: true, opacity: 0.7,
        metalness: 0.6, roughness: 0.3, clearcoat: 0.5, clearcoatRoughness: 0.2
    });
    const centralTorus = new THREE.Mesh(torusGeo, torusMat);
    centralTorus.layers.enable(BLOOM_SCENE);
    heroGroup.add(centralTorus);

    const coreMat = new THREE.MeshPhysicalMaterial({
        color: 0x070a09, emissive: 0x111a15, metalness: 1.0, roughness: 0.5, transparent: true, opacity: 0.8
    });
    const coreTorus = new THREE.Mesh(torusGeo, coreMat);
    coreTorus.scale.set(0.98, 0.98, 0.98);
    centralTorus.add(coreTorus);

    const glassMaterial = new THREE.MeshPhysicalMaterial({
        color: 0xffffff, metalness: 0.2, roughness: 0.1, transmission: 1.0, ior: 1.6, transparent: true, opacity: 0.6, emissive: 0x0a1510
    });
    const shardsGroup = new THREE.Group();
    heroGroup.add(shardsGroup);
    for (let i = 0; i < 40; i++) {
        const geoType = Math.random();
        let geo;
        if (geoType > 0.66) geo = new THREE.IcosahedronGeometry(Math.random() * 15 + 5, 0);
        else if (geoType > 0.33) geo = new THREE.OctahedronGeometry(Math.random() * 15 + 5, 0);
        else geo = new THREE.TetrahedronGeometry(Math.random() * 15 + 5, 0);
        const mesh = new THREE.Mesh(geo, glassMaterial);
        const radius = 100 + Math.random() * 300;
        const u = Math.random(); const v = Math.random();
        const theta = 2 * Math.PI * u; const phi = Math.acos(2 * v - 1);
        mesh.position.set(radius * Math.sin(phi) * Math.cos(theta), radius * Math.sin(phi) * Math.sin(theta), radius * Math.cos(phi));
        mesh.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI);
        mesh.userData = { rx: (Math.random() - 0.5) * 0.015, ry: (Math.random() - 0.5) * 0.015, rz: (Math.random() - 0.5) * 0.015 };
        shardsGroup.add(mesh);
    }

    // ==========================================
    // =    UNIFIED PROGRAMMABLE MATTER         =
    // ==========================================
    const particleCount = window.innerWidth < 768 ? 60000 : 150000;
    const matterGeo = new THREE.BufferGeometry();
    
    const pos0 = new Float32Array(particleCount * 3);
    const pos1 = new Float32Array(particleCount * 3);
    const pos2 = new Float32Array(particleCount * 3);
    const pos3 = new Float32Array(particleCount * 3);
    const pos4 = new Float32Array(particleCount * 3);
    const randoms = new Float32Array(particleCount * 3);

    const randomSpherePoint = (radius) => {
        const u = Math.random();
        const v = Math.random();
        const theta = 2 * Math.PI * u;
        const phi = Math.acos(2 * v - 1);
        return {
            x: radius * Math.sin(phi) * Math.cos(theta),
            y: radius * Math.sin(phi) * Math.sin(theta),
            z: radius * Math.cos(phi)
        };
    };

    const tkPos = torusGeo.attributes.position.array;
    const tkCount = torusGeo.attributes.position.count;

    for (let i = 0; i < particleCount; i++) {
        const idx = i * 3;
        randoms[idx] = Math.random();
        randoms[idx+1] = Math.random();
        randoms[idx+2] = Math.random();

        // STATE 0: Neural Torus (Aligned with Hero)
        const tIdx = Math.floor(Math.random() * tkCount) * 3;
        pos0[idx] = tkPos[tIdx] + (Math.random() - 0.5) * 5;
        pos0[idx+1] = tkPos[tIdx+1] + (Math.random() - 0.5) * 5;
        pos0[idx+2] = tkPos[tIdx+2] + (Math.random() - 0.5) * 5;

        // STATE 1: Matrix Grid
        const gridSize = 10;
        pos1[idx] = Math.floor((Math.random() - 0.5) * 200 / gridSize) * gridSize + (Math.random()-0.5)*1.5;
        pos1[idx+1] = Math.floor((Math.random() - 0.5) * 100 / gridSize) * gridSize + (Math.random()-0.5)*1.5;
        pos1[idx+2] = Math.floor((Math.random() - 0.5) * 150 / gridSize) * gridSize + (Math.random()-0.5)*1.5;

        // STATE 2: Ascending Wave
        const wx = (Math.random() - 0.5) * 300;
        const wz = (Math.random() - 0.5) * 300;
        pos2[idx] = wx;
        pos2[idx+1] = Math.sin(wx * 0.02) * 30 + Math.cos(wz * 0.02) * 30 + (Math.random()-0.5)*10 - 30;
        pos2[idx+2] = wz;

        // STATE 3: Neural Sphere Core
        const sp = randomSpherePoint(30 + Math.random() * 20);
        pos3[idx] = sp.x;
        pos3[idx+1] = sp.y;
        pos3[idx+2] = sp.z;

        // STATE 4: Cosmic Nebula
        const np = randomSpherePoint(100 + Math.random() * 400);
        pos4[idx] = np.x;
        pos4[idx+1] = np.y * 0.2 + (Math.random()-0.5)*20; // flattened
        pos4[idx+2] = np.z;
    }

    matterGeo.setAttribute('position', new THREE.BufferAttribute(pos0, 3));
    matterGeo.setAttribute('aPos1', new THREE.BufferAttribute(pos1, 3));
    matterGeo.setAttribute('aPos2', new THREE.BufferAttribute(pos2, 3));
    matterGeo.setAttribute('aPos3', new THREE.BufferAttribute(pos3, 3));
    matterGeo.setAttribute('aPos4', new THREE.BufferAttribute(pos4, 3));
    matterGeo.setAttribute('aRandom', new THREE.BufferAttribute(randoms, 3));

    // WebGL Shader magic for seamless transitions with Curl Noise
    const matterMat = new THREE.ShaderMaterial({
        uniforms: {
            uProgress: { value: 0.0 }, // 0 to 4
            uTime: { value: 0.0 }
        },
        vertexShader: `
            attribute vec3 aPos1;
            attribute vec3 aPos2;
            attribute vec3 aPos3;
            attribute vec3 aPos4;
            attribute vec3 aRandom;
            
            uniform float uProgress;
            uniform float uTime;
            
            varying float vState;
            varying vec3 vColor;
            
            // Simplex 3D Noise 
            vec4 permute(vec4 x){return mod(((x*34.0)+1.0)*x, 289.0);}
            vec4 taylorInvSqrt(vec4 r){return 1.79284291400159 - 0.85373472095314 * r;}
            float snoise(vec3 v){ 
                const vec2  C = vec2(1.0/6.0, 1.0/3.0) ;
                const vec4  D = vec4(0.0, 0.5, 1.0, 2.0);
                vec3 i  = floor(v + dot(v, C.yyy) );
                vec3 x0 = v - i + dot(i, C.xxx) ;
                vec3 g = step(x0.yzx, x0.xyz);
                vec3 l = 1.0 - g;
                vec3 i1 = min( g.xyz, l.zxy );
                vec3 i2 = max( g.xyz, l.zxy );
                vec3 x1 = x0 - i1 + 1.0 * C.xxx;
                vec3 x2 = x0 - i2 + 2.0 * C.xxx;
                vec3 x3 = x0 - 1.0 + 3.0 * C.xxx;
                i = mod(i, 289.0 ); 
                vec4 p = permute( permute( permute( 
                            i.z + vec4(0.0, i1.z, i2.z, 1.0 ))
                        + i.y + vec4(0.0, i1.y, i2.y, 1.0 )) 
                        + i.x + vec4(0.0, i1.x, i2.x, 1.0 ));
                float n_ = 1.0/7.0;
                vec3  ns = n_ * D.wyz - D.xzx;
                vec4 j = p - 49.0 * floor(p * ns.z *ns.z);
                vec4 x_ = floor(j * ns.z);
                vec4 y_ = floor(j - 7.0 * x_ );
                vec4 x = x_ *ns.x + ns.yyyy;
                vec4 y = y_ *ns.x + ns.yyyy;
                vec4 h = 1.0 - abs(x) - abs(y);
                vec4 b0 = vec4( x.xy, y.xy );
                vec4 b1 = vec4( x.zw, y.zw );
                vec4 s0 = floor(b0)*2.0 + 1.0;
                vec4 s1 = floor(b1)*2.0 + 1.0;
                vec4 sh = -step(h, vec4(0.0));
                vec4 a0 = b0.xzyw + s0.xzyw*sh.xxyy ;
                vec4 a1 = b1.xzyw + s1.xzyw*sh.zzww ;
                vec3 p0 = vec3(a0.xy,h.x);
                vec3 p1 = vec3(a0.zw,h.y);
                vec3 p2 = vec3(a1.xy,h.z);
                vec3 p3 = vec3(a1.zw,h.w);
                vec4 norm = taylorInvSqrt(vec4(dot(p0,p0), dot(p1,p1), dot(p2, p2), dot(p3,p3)));
                p0 *= norm.x;
                p1 *= norm.y;
                p2 *= norm.z;
                p3 *= norm.w;
                vec4 m = max(0.6 - vec4(dot(x0,x0), dot(x1,x1), dot(x2,x2), dot(x3,x3)), 0.0);
                m = m * m;
                return 42.0 * dot( m*m, vec4( dot(p0,x0), dot(p1,x1), dot(p2,x2), dot(p3,x3) ) );
            }
            
            vec3 curlNoise(vec3 p) {
                float e = 0.1;
                vec3 dx = vec3(e   , 0.0 , 0.0);
                vec3 dy = vec3(0.0 , e   , 0.0);
                vec3 dz = vec3(0.0 , 0.0 , e  );

                vec3 p_x0 = vec3(snoise(p - dx), snoise(p - dx + vec3(12.3)), snoise(p - dx + vec3(23.4)));
                vec3 p_x1 = vec3(snoise(p + dx), snoise(p + dx + vec3(12.3)), snoise(p + dx + vec3(23.4)));
                vec3 p_y0 = vec3(snoise(p - dy), snoise(p - dy + vec3(12.3)), snoise(p - dy + vec3(23.4)));
                vec3 p_y1 = vec3(snoise(p + dy), snoise(p + dy + vec3(12.3)), snoise(p + dy + vec3(23.4)));
                vec3 p_z0 = vec3(snoise(p - dz), snoise(p - dz + vec3(12.3)), snoise(p - dz + vec3(23.4)));
                vec3 p_z1 = vec3(snoise(p + dz), snoise(p + dz + vec3(12.3)), snoise(p + dz + vec3(23.4)));

                float x = p_y1.z - p_y0.z - p_z1.y + p_z0.y;
                float y = p_z1.x - p_z0.x - p_x1.z + p_x0.z;
                float z = p_x1.y - p_x0.y - p_y1.x + p_y0.x;
                return normalize(vec3(x, y, z) / (2.0 * e));
            }

            void main() {
                vState = uProgress;
                
                // Interpolation logic
                vec3 currentPos = position; // aPos0
                if (uProgress > 0.0 && uProgress <= 1.0) currentPos = mix(position, aPos1, smoothstep(0.0, 1.0, uProgress));
                else if (uProgress > 1.0 && uProgress <= 2.0) currentPos = mix(aPos1, aPos2, smoothstep(0.0, 1.0, uProgress - 1.0));
                else if (uProgress > 2.0 && uProgress <= 3.0) currentPos = mix(aPos2, aPos3, smoothstep(0.0, 1.0, uProgress - 2.0));
                else if (uProgress > 3.0) currentPos = mix(aPos3, aPos4, smoothstep(0.0, 1.0, clamp(uProgress - 3.0, 0.0, 1.0)));

                // Curl Noise Turbulence (peaks during transitions)
                float fractPhase = fract(uProgress);
                float turbulence = 1.0 - abs(fractPhase - 0.5) * 2.0; // 0 at integers, 1 at 0.5
                vec3 noiseScale = currentPos * 0.02 + uTime * 0.1;
                vec3 curl = curlNoise(noiseScale) * 15.0 * turbulence * aRandom.x;
                currentPos += curl;
                
                // Idle floating based on state
                currentPos.y += sin(uTime * (1.0 + aRandom.y) + aRandom.z * 6.28) * 2.0;

                // Color interpolation
                vec3 c0 = vec3(0.78, 0.65, 0.41); // Hero Gold
                vec3 c1 = vec3(0.5, 0.6, 0.6);    // Grid Matrix (Silver/Cyan hint)
                vec3 c2 = vec3(0.2, 0.8, 0.4);    // Growth Wave (Green)
                vec3 c3 = vec3(0.9, 0.8, 0.9);    // Core (Pearl/Purple)
                vec3 c4 = vec3(0.9, 0.6, 0.3);    // Nebula (Warm Amber)
                
                if (uProgress <= 1.0) vColor = mix(c0, c1, uProgress);
                else if (uProgress <= 2.0) vColor = mix(c1, c2, uProgress - 1.0);
                else if (uProgress <= 3.0) vColor = mix(c2, c3, uProgress - 2.0);
                else vColor = mix(c3, c4, clamp(uProgress - 3.0, 0.0, 1.0));

                // Dynamic Particle Size Based on State
                float baseSize = 1.5 + aRandom.x * 2.0;
                
                // 1. Grid (uProgress ~ 1.0): Tiny, sharp, technical dots
                if (uProgress > 0.5 && uProgress < 1.5) {
                    float gridFactor = clamp(1.0 - abs(uProgress - 1.0) * 2.0, 0.0, 1.0);
                    baseSize = mix(baseSize, 0.8 + aRandom.x * 0.5, gridFactor);
                }
                
                // 3. Core (uProgress ~ 3.0): Massive, dense data orbs
                if (uProgress > 2.5 && uProgress < 3.5) {
                    float coreFactor = clamp(1.0 - abs(uProgress - 3.0) * 2.0, 0.0, 1.0);
                    baseSize = mix(baseSize, 4.0 + aRandom.x * 5.0, coreFactor);
                }

                vec4 mvPosition = modelViewMatrix * vec4(currentPos, 1.0);
                gl_PointSize = baseSize * (300.0 / -mvPosition.z);
                gl_Position = projectionMatrix * mvPosition;
            }
        `,
        fragmentShader: `
            uniform float uProgress;
            varying vec3 vColor;
            
            void main() {
                float dist = length(gl_PointCoord - vec2(0.5));
                if (dist > 0.5) discard;
                
                float power = 1.5; // Default soft glow
                
                // Grid: Sharp, crisp dots
                if (uProgress > 0.5 && uProgress <= 1.5) {
                    float gridFactor = clamp(1.0 - abs(uProgress - 1.0) * 2.0, 0.0, 1.0);
                    power = mix(1.5, 0.4, gridFactor);
                } 
                // Core: Dense, solid liquid centers
                else if (uProgress > 2.5 && uProgress <= 3.5) {
                    float coreFactor = clamp(1.0 - abs(uProgress - 3.0) * 2.0, 0.0, 1.0);
                    power = mix(1.5, 3.5, coreFactor);
                }
                
                float intensity = pow(1.0 - (dist * 2.0), power);
                
                // Fade in quickly during the first 50% of the first transition
                float globalOpacity = clamp(uProgress * 10.0, 0.0, 1.0);
                
                gl_FragColor = vec4(vColor * intensity * 2.0, intensity * globalOpacity);
            }
        `,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false
    });

    const matterSystem = new THREE.Points(matterGeo, matterMat);
    matterSystem.layers.enable(BLOOM_SCENE);
    scene.add(matterSystem);

    // ==========================================
    // =           STATE EXPOSURE               =
    // ==========================================
    const state = {
        cameraZ: 5,
        cameraY: 0,
        cameraX: 0
    };

    // ==========================================
    // =       GSAP SCROLLTRIGGER SETUP         =
    // ==========================================
    
    // Master timeline to drive the single uProgress uniform
    const masterTl = gsap.timeline({
        scrollTrigger: {
            trigger: "#smooth-content",
            start: "top top",
            end: "bottom bottom",
            scrub: 1.5
        }
    });

    // 1. Torus Knot holds through Philosophy, Pillars, Marquee, and Record
    ScrollTrigger.create({
        trigger: '#philosophy',
        endTrigger: '#record',
        start: 'top 80%',
        end: 'bottom 20%',
        onUpdate: (self) => {
            // Drift slightly (0.0 to 0.1)
            const targetProgress = self.progress * 0.1;
            gsap.to(matterMat.uniforms.uProgress, { value: targetProgress, duration: 0.1, overwrite: "auto" });
            
            // Fade out Hero solid meshes quickly at the top
            const fade = Math.min(self.progress * 5.0, 1.0);
            torusMat.opacity = 0.7 * (1.0 - fade);
            coreMat.opacity = 0.8 * (1.0 - fade);
            shardsGroup.children.forEach(shard => {
                shard.material.opacity = 0.6 * (1.0 - fade);
            });
        }
    });

    // 2. The Major Shift: Torus -> Grid (1.0) -> Wave (2.0)
    ScrollTrigger.create({
        trigger: '#projects',
        start: 'top 80%',
        end: 'bottom 20%',
        onUpdate: (self) => {
            const targetProgress = 0.1 + self.progress * 1.9;
            gsap.to(matterMat.uniforms.uProgress, { value: targetProgress, duration: 0.1, overwrite: "auto" });
        }
    });

    // 3. The Climax: Wave -> Core (3.0) -> Nebula (4.0)
    ScrollTrigger.create({
        trigger: '#about',
        start: 'top 80%',
        end: 'bottom bottom',
        onUpdate: (self) => {
            const targetProgress = 2.0 + self.progress * 2.0;
            gsap.to(matterMat.uniforms.uProgress, { value: targetProgress, duration: 0.1, overwrite: "auto" });
        }
    });

    // Auto-rotations for continuous feel
    masterTl.to(centralTorus.rotation, { x: Math.PI * 3, y: Math.PI * 2, duration: 10 }, 0)
            .to(matterSystem.rotation, { y: Math.PI * 2, duration: 10 }, 0);

    // ==========================================
    // =           RENDER LOOP                  =
    // ==========================================
    let mouseX = 0, mouseY = 0, targetX = 0, targetY = 0;
    let normMouseX = 0.5, normMouseY = 0.5;
    let lastNormMouseX = 0.5, lastNormMouseY = 0.5;
    let velocityX = 0, velocityY = 0;
    const windowHalfX = window.innerWidth / 2;
    const windowHalfY = window.innerHeight / 2;

    document.addEventListener('mousemove', (event) => {
        mouseX = (event.clientX - windowHalfX) * 0.001;
        mouseY = (event.clientY - windowHalfY) * 0.001;
        normMouseX = event.clientX / window.innerWidth;
        normMouseY = 1.0 - (event.clientY / window.innerHeight);
    });

    const onResize = () => {
        camera.aspect = window.innerWidth / window.innerHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(window.innerWidth, window.innerHeight);
        if (composer) composer.setSize(window.innerWidth, window.innerHeight);
        if (bloomComposer) bloomComposer.setSize(window.innerWidth, window.innerHeight);
        if (fluidPass) {
            fluidPass.uniforms.uResolution.value.set(window.innerWidth, window.innerHeight);
            fluidPass.uniforms.uAspect.value = window.innerWidth / window.innerHeight;
        }
    };
    window.addEventListener('resize', onResize);

    const clock = new THREE.Clock();

    const renderLoop = () => {
        requestAnimationFrame(renderLoop);
        // The light hero sheet covers this world until it starts to lift
        // (js/hero-blueprint.js) — skip rendering what can't be seen.
        if (window.__bgHold) return;
        const time = clock.getElapsedTime();

        // Parallax Lerping
        targetX += (mouseX - targetX) * 0.05;
        targetY += (mouseY - targetY) * 0.05;
        scene.rotation.y = targetX * 0.5;
        scene.rotation.x = targetY * 0.5;

        // Auto rotations
        centralTorus.rotation.z += 0.002;
        shardsGroup.children.forEach(shard => {
            shard.rotation.x += shard.userData.rx;
            shard.rotation.y += shard.userData.ry;
            shard.rotation.z += shard.userData.rz;
        });
        
        matterMat.uniforms.uTime.value = time;

        camera.position.z = state.cameraZ + Math.sin(time * 0.4) * 120;
        camera.lookAt(cameraTarget);

        // Update fluid pass uniforms
        velocityX = (normMouseX - lastNormMouseX) * 0.7 + velocityX * 0.85;
        velocityY = (normMouseY - lastNormMouseY) * 0.7 + velocityY * 0.85;
        lastNormMouseX = normMouseX;
        lastNormMouseY = normMouseY;

        if (fluidPass) {
            fluidPass.uniforms.uTime.value = time;
            fluidPass.uniforms.uMouse.value.x += (normMouseX - fluidPass.uniforms.uMouse.value.x) * 0.15;
            fluidPass.uniforms.uMouse.value.y += (normMouseY - fluidPass.uniforms.uMouse.value.y) * 0.15;
            fluidPass.uniforms.uVelocity.value.set(velocityX, velocityY);
        }

        // Selective Bloom Rendering
        scene.traverse(obj => {
            if (obj.isMesh || obj.isPoints || obj.isLineSegments) {
                if (obj.layers.test(bloomLayer) === false) {
                    obj.userData.previousMaterial = obj.material;
                    obj.material = darkMaterial;
                }
            }
        });
        bloomComposer.render();
        scene.traverse(obj => {
            if (obj.userData.previousMaterial) {
                obj.material = obj.userData.previousMaterial;
                delete obj.userData.previousMaterial;
            }
        });
        
        finalComposer.render();
    };
    renderLoop();

    return {
        state: state,
        getHeroCameraZ: getHeroCameraZ,
        updateColors: () => {}
    };
};

window.WebGLJourney = { initWebGLBackground };
