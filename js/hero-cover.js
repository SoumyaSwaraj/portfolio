/* ✦✦✦ AWWWARDS-Level Interactive HUD Cover Nodes (Generative WebGL) ✦✦✦ */
const initInteractiveCover = () => {
    if (typeof THREE === 'undefined') return;
    const section = document.getElementById('hero-cover-section');
    const canvas = document.getElementById('hero-cover-canvas');
    if (!section || !canvas) return;

    // 1. Renderer, Scene, and Camera Setup
    const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: "high-performance" });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 100);
    camera.position.z = 25;

    const particleGroup = new THREE.Group();
    scene.add(particleGroup);

    // 2. Nodes Data Setup
    const nodeCount = window.innerWidth < 768 ? 75 : 160;
    const nodes = [];
    const maxDistance = 5.8;
    
    const pointsGeo = new THREE.BufferGeometry();
    const positions = new Float32Array(nodeCount * 3);
    const colors = new Float32Array(nodeCount * 3);
    
    const colorGold = new THREE.Color(0xc9a86b);
    const colorGreen = new THREE.Color(0x2d5a4b);

    for (let i = 0; i < nodeCount; i++) {
        // Distribute nodes randomly inside a 3D volume
        const x = (Math.random() - 0.5) * 36;
        const y = (Math.random() - 0.5) * 22;
        const z = (Math.random() - 0.5) * 18;

        positions[i * 3] = x;
        positions[i * 3 + 1] = y;
        positions[i * 3 + 2] = z;

        // Custom gradient colors: blend from gold to theme green
        const mixedColor = colorGold.clone().lerp(colorGreen, Math.random() * 0.7);
        colors[i * 3] = mixedColor.r;
        colors[i * 3 + 1] = mixedColor.g;
        colors[i * 3 + 2] = mixedColor.b;

        nodes.push({
            x: x, y: y, z: z,
            ox: x, oy: y, oz: z, // Original coordinates to snap back to
            vx: (Math.random() - 0.5) * 0.012,
            vy: (Math.random() - 0.5) * 0.012,
            vz: (Math.random() - 0.5) * 0.012
        });
    }

    pointsGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    pointsGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    // Nodes material (small elegant glowing dots)
    const pointsMat = new THREE.PointsMaterial({
        size: 0.16,
        vertexColors: true,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending
    });

    const pointSystem = new THREE.Points(pointsGeo, pointsMat);
    particleGroup.add(pointSystem);

    // Initial Line connection mesh
    const lineMaterial = new THREE.LineBasicMaterial({
        color: 0xc9a86b,
        transparent: true,
        opacity: 0.14,
        blending: THREE.AdditiveBlending
    });
    
    let lineSegments = new THREE.LineSegments(new THREE.BufferGeometry(), lineMaterial);
    particleGroup.add(lineSegments);

    // 3. Mouse Movement Coordinate & Parallax Handler
    let mouseX = 0, mouseY = 0;
    let targetMouseX = 0, targetMouseY = 0;
    const coordXEl = document.getElementById('coord-x');
    const coordYEl = document.getElementById('coord-y');

    section.addEventListener('mousemove', (e) => {
        const rect = section.getBoundingClientRect();
        const normX = (e.clientX - rect.left) / rect.width * 2 - 1;
        const normY = -((e.clientY - rect.top) / rect.height * 2 - 1);
        
        // Map normalized coordinates to 3D movement bounds
        targetMouseX = normX * 14;
        targetMouseY = normY * 8;

        if (coordXEl) coordXEl.innerText = normX.toFixed(4);
        if (coordYEl) coordYEl.innerText = normY.toFixed(4);
    });

    section.addEventListener('mouseleave', () => {
        targetMouseX = 0;
        targetMouseY = 0;
    });

    // 4. Click Warp Force Pulse (Interactive portal connection)
    let impulseActive = false;
    let impulseStrength = 0;
    const impulseCenter = new THREE.Vector3(0, 0, 0);

    const triggerBadge = document.getElementById('trigger-particle-pulse');
    if (triggerBadge) {
        triggerBadge.addEventListener('click', () => {
            impulseActive = true;
            impulseStrength = 4.0;
            impulseCenter.set(mouseX, mouseY, 0);
            
            // Subtle click scale and flash transition on badge
            gsap.fromTo(triggerBadge, 
                { scale: 0.95, borderColor: '#6ACB8F', backgroundColor: 'rgba(106, 203, 143, 0.1)' }, 
                { scale: 1, borderColor: 'rgba(201, 168, 107, 0.3)', backgroundColor: 'rgba(201, 168, 107, 0.04)', duration: 0.5, ease: "power2.out" }
            );
        });
    }

    // 4.5. Premium Typography Entry & HUD Boot Sequence
    const hudTl = gsap.timeline({
        scrollTrigger: {
            trigger: section,
            start: "top 75%",
            toggleActions: "play none none reverse"
        }
    });

    // Prepare Masked Cubic Type Reveal
    document.querySelectorAll('.hcc-title .line').forEach(line => {
        const text = line.innerHTML;
        line.innerHTML = `<span class="cubic-inner" style="display: block; transform-origin: 50% 100%; will-change: transform;">${text}</span>`;
        line.style.overflow = 'hidden';
        line.style.display = 'block';
        line.style.perspective = '1000px';
    });

    // 4.5a. Typography Entry
    hudTl.fromTo('.cover-eyebrow', 
        { opacity: 0, letterSpacing: '0.6em', filter: 'blur(8px)' },
        { opacity: 0.9, letterSpacing: '0.25em', filter: 'blur(0px)', duration: 1.4, ease: "power3.out" }
    )
    .fromTo('.hcc-title .cubic-inner',
        { yPercent: 100, rotateX: -90, opacity: 0 },
        { yPercent: 0, rotateX: 0, opacity: 1, duration: 1.2, stagger: 0.15, ease: "power4.out" },
        "-=1"
    )
    .fromTo('.cover-desc',
        { y: 30, opacity: 0, filter: 'blur(4px)' },
        { y: 0, opacity: 1, filter: 'blur(0px)', duration: 1.2, ease: "power3.out" },
        "-=1"
    )
    .fromTo('.interactive-portal-badge',
        { scale: 0.5, opacity: 0, y: 20 },
        { scale: 1, opacity: 1, y: 0, duration: 1, ease: "back.out(1.5)" },
        "-=0.8"
    );

    // 4.5b. HUD Boot Sequence
    const panels = document.querySelectorAll('.hud-panel');
    hudTl.fromTo(panels,
        { 
            clipPath: 'polygon(0% 50%, 100% 50%, 100% 50%, 0% 50%)',
            opacity: 0,
            scale: 0.95
        },
        { 
            clipPath: 'polygon(0% 0%, 100% 0%, 100% 100%, 0% 100%)',
            opacity: 1,
            scale: 1,
            duration: 1.2, 
            stagger: 0.15, 
            ease: "expo.inOut" 
        },
        "-=1.4"
    );

    // System initializing flicker effect inside panels
    panels.forEach((panel, i) => {
        const contents = panel.querySelectorAll(':not(.pulse-dot)');
        gsap.fromTo(contents,
            { opacity: 0 },
            {
                opacity: 1,
                duration: 0.05,
                stagger: { amount: 0.4, from: "random" },
                ease: "steps(1)", // Digital snap on
                delay: 0.6 + (i * 0.15),
                scrollTrigger: {
                    trigger: section,
                    start: "top 75%",
                    toggleActions: "play none none reverse"
                }
            }
        );
    });

    // 5. Scroll-Driven 3D Rotations and Zoom via GSAP
    gsap.to(particleGroup.rotation, {
        scrollTrigger: {
            trigger: section,
            start: "top bottom",
            end: "bottom top",
            scrub: 1.2
        },
        y: Math.PI * 0.8,
        x: Math.PI * 0.2,
        ease: "none"
    });

    gsap.to(camera.position, {
        scrollTrigger: {
            trigger: section,
            start: "top center",
            end: "bottom top",
            scrub: 1.5
        },
        z: 15, // Zoom in closer as we scroll through
        ease: "power2.inOut"
    });

    // 6. Live Telemetry Data Tickers
    const cpuEl = document.getElementById('telemetry-cpu');
    const latencyEl = document.getElementById('telemetry-latency');
    setInterval(() => {
        if (cpuEl) cpuEl.innerText = (11.5 + Math.random() * 15.0).toFixed(1) + '%';
        if (latencyEl) latencyEl.innerText = Math.floor(19 + Math.random() * 10) + 'ms';
    }, 1000);

    const logStreamEl = document.getElementById('hud-log-stream');
    const sampleLogs = [
        "[OK] Connection pool allocated.",
        "[METRIC] Latency: 22ms // Load: stable",
        "[INFO] Syncing with us-east-1 shards...",
        "[OK] Data pipeline active (0% loss)",
        "[INFO] Autoscaling instances: 45 nodes",
        "[OK] Kinesis streams synchronized",
        "[INFO] Self-healing health check: OK",
        "[METRIC] Core temperature normal",
        "[OK] Settlement nodes active."
    ];
    let logIndex = 0;
    setInterval(() => {
        if (logStreamEl) {
            const nextLog = document.createElement('div');
            nextLog.innerText = sampleLogs[logIndex];
            logStreamEl.appendChild(nextLog);
            logIndex = (logIndex + 1) % sampleLogs.length;

            while (logStreamEl.children.length > 5) {
                logStreamEl.removeChild(logStreamEl.firstChild);
            }
            logStreamEl.scrollTop = logStreamEl.scrollHeight;
        }
    }, 1500);

    // 7. Render Loop
    const animate = () => {
        requestAnimationFrame(animate);

        // Smooth mouse tracking interpolation
        mouseX += (targetMouseX - mouseX) * 0.05;
        mouseY += (targetMouseY - mouseY) * 0.05;

        const posAttr = pointsGeo.getAttribute('position');
        const posArray = posAttr.array;
        
        const lineCoords = [];

        // Dynamic node positioning update
        for (let i = 0; i < nodeCount; i++) {
            const node = nodes[i];
            
            // Baseline Brownian floating
            node.x += node.vx;
            node.y += node.vy;
            node.z += node.vz;

            // Constrain nodes inside bounding box with gentle bouncing vectors
            const limitW = 19, limitH = 12, limitD = 10;
            if (Math.abs(node.x) > limitW) { node.vx *= -1; node.x = Math.sign(node.x) * limitW; }
            if (Math.abs(node.y) > limitH) { node.vy *= -1; node.y = Math.sign(node.y) * limitH; }
            if (Math.abs(node.z) > limitD) { node.vz *= -1; node.z = Math.sign(node.z) * limitD; }

            // Gravitational warping to cursor
            const dx = mouseX - node.x;
            const dy = mouseY - node.y;
            const distMouse = Math.sqrt(dx * dx + dy * dy);
            
            if (distMouse < 5.5) {
                const pull = (5.5 - distMouse) * 0.0035;
                node.x += dx * pull;
                node.y += dy * pull;
            }

            // Click Impulse warp calculation
            if (impulseActive && impulseStrength > 0.02) {
                const idx = node.x - impulseCenter.x;
                const idy = node.y - impulseCenter.y;
                const idz = node.z - impulseCenter.z;
                const idist = Math.sqrt(idx * idx + idy * idy + idz * idz);
                
                if (idist > 0.1) {
                    const force = (impulseStrength / (idist * idist + 1.0)) * 0.18;
                    node.x += (idx / idist) * force;
                    node.y += (idy / idist) * force;
                    node.z += (idz / idist) * force;
                }
            }

            // Bring nodes back toward baseline when no impulse acts
            if (!impulseActive || impulseStrength < 0.2) {
                node.vx += (node.ox - node.x) * 0.00002;
                node.vy += (node.oy - node.y) * 0.00002;
                node.vz += (node.oz - node.z) * 0.00002;
            }

            posArray[i * 3] = node.x;
            posArray[i * 3 + 1] = node.y;
            posArray[i * 3 + 2] = node.z;

            // Node line pairs computation
            for (let j = i + 1; j < nodeCount; j++) {
                const other = nodes[j];
                const ldx = node.x - other.x;
                const ldy = node.y - other.y;
                const ldz = node.z - other.z;
                const dist = Math.sqrt(ldx * ldx + ldy * ldy + ldz * ldz);
                
                if (dist < maxDistance) {
                    lineCoords.push(node.x, node.y, node.z);
                    lineCoords.push(other.x, other.y, other.z);
                }
            }
        }

        posAttr.needsUpdate = true;

        // Impulse strength decay curve
        if (impulseActive) {
            impulseStrength *= 0.94;
            if (impulseStrength < 0.02) {
                impulseActive = false;
            }
        }

        // Dispose old line segments geometry to prevent memory leaks, replace with new frame coordinates
        const lineGeo = new THREE.BufferGeometry();
        lineGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(lineCoords), 3));
        lineSegments.geometry.dispose();
        lineSegments.geometry = lineGeo;

        // Ambient idle rotation of grid
        particleGroup.rotation.y += 0.0006;
        particleGroup.rotation.x += 0.0002;

        renderer.render(scene, camera);
    };

    animate();

    // 8. Canvas resize handler
    const handleResize = () => {
        camera.aspect = window.innerWidth / window.innerHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(window.innerWidth, window.innerHeight);
    };
    window.addEventListener('resize', handleResize);
};

