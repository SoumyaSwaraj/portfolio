document.addEventListener('DOMContentLoaded', () => {
    /* ─── Magnetic Physics for New CTA & Links ─── */
    document.querySelectorAll('.magnetic-cta').forEach(btn => {
        const xTo = gsap.quickTo(btn, "x", {duration: 1.2, ease: "elastic.out(1, 0.3)"});
        const yTo = gsap.quickTo(btn, "y", {duration: 1.2, ease: "elastic.out(1, 0.3)"});
        
        const text = btn.querySelector('.bmc-text');
        let textXTo, textYTo;
        if (text) {
            textXTo = gsap.quickTo(text, "x", {duration: 1, ease: "elastic.out(1, 0.3)"});
            textYTo = gsap.quickTo(text, "y", {duration: 1, ease: "elastic.out(1, 0.3)"});
        }

        btn.addEventListener("mousemove", (e) => {
            const rect = btn.getBoundingClientRect();
            const relX = e.clientX - rect.left;
            const relY = e.clientY - rect.top;
            
            // Allow larger movement for the massive circle
            const strength = btn.classList.contains('btn-massive-circle') ? 0.5 : 0.4;
            const x = (relX - rect.width / 2) * strength;
            const y = (relY - rect.height / 2) * strength;
            
            xTo(x);
            yTo(y);

            if (textXTo && textYTo) {
                textXTo(x * 0.4);
                textYTo(y * 0.4);
            }
        });

        btn.addEventListener("mouseleave", () => {
            xTo(0);
            yTo(0);
            if (textXTo && textYTo) {
                textXTo(0);
                textYTo(0);
            }
        });
    });

    /* ─── Elegant Footer Reveal ─── */
    const footerTimeline = gsap.timeline({
        scrollTrigger: {
            trigger: '.footer',
            start: 'top 80%',
            toggleActions: 'play none none reverse'
        }
    });

    footerTimeline.from('.ft-left .mft-line', {
        yPercent: 100,
        opacity: 0,
        duration: 1.2,
        stagger: 0.1,
        ease: 'power4.out'
    })
    .from('.ft-right .footer-pitch, .ft-right .btn-premium-solid', {
        y: 30,
        opacity: 0,
        duration: 0.8,
        stagger: 0.1,
        ease: 'power3.out'
    }, "-=0.8")
    .from('.glass-col', {
        y: 40,
        opacity: 0,
        duration: 1,
        stagger: 0.1,
        ease: 'power2.out'
    }, "-=0.6");

    /* ─── High-End Fluid WebGL Footer ─── */
    const initFooterWebGL = () => {
        if (typeof THREE === 'undefined') return;
        const canvas = document.getElementById('footer-webgl-canvas');
        if (!canvas) return;

        const footerEl = document.querySelector('.footer');
        let width = footerEl.clientWidth;
        let height = footerEl.clientHeight;

        const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
        renderer.setSize(width, height);
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

        const scene = new THREE.Scene();
        // Camera looking slightly down
        const camera = new THREE.PerspectiveCamera(45, width / height, 1, 1000);
        camera.position.set(0, 50, 150);
        camera.lookAt(0, 0, 0);

        // Fluid Particle Plane
        const SEPARATION = 8, AMOUNTX = 70, AMOUNTY = 40;
        const numParticles = AMOUNTX * AMOUNTY;
        
        const positions = new Float32Array(numParticles * 3);
        const scales = new Float32Array(numParticles);

        let i = 0, j = 0;
        for ( let ix = 0; ix < AMOUNTX; ix ++ ) {
            for ( let iy = 0; iy < AMOUNTY; iy ++ ) {
                positions[ i ] = ix * SEPARATION - ( ( AMOUNTX * SEPARATION ) / 2 ); // x
                positions[ i + 1 ] = 0; // y
                positions[ i + 2 ] = iy * SEPARATION - ( ( AMOUNTY * SEPARATION ) / 2 ); // z
                scales[ j ] = 1;
                i += 3;
                j ++;
            }
        }

        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute( 'position', new THREE.BufferAttribute( positions, 3 ) );
        geometry.setAttribute( 'scale', new THREE.BufferAttribute( scales, 1 ) );

        const material = new THREE.ShaderMaterial({
            uniforms: {
                color: { value: new THREE.Color(0xc9a86b) }
            },
            vertexShader: `
                attribute float scale;
                varying vec2 vUv;
                void main() {
                    vUv = uv;
                    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
                    gl_PointSize = scale * (200.0 / -mvPosition.z);
                    gl_Position = projectionMatrix * mvPosition;
                }
            `,
            fragmentShader: `
                uniform vec3 color;
                void main() {
                    float dist = length(gl_PointCoord - vec2(0.5));
                    if (dist > 0.5) discard;
                    float intensity = 1.0 - (dist * 2.0);
                    gl_FragColor = vec4(color * intensity, intensity * 0.8);
                }
            `,
            transparent: true,
            blending: THREE.AdditiveBlending,
            depthWrite: false
        });

        const particles = new THREE.Points( geometry, material );
        // Tilt the plane slightly
        particles.rotation.x = 0.2;
        scene.add( particles );

        let mouseX = 0, mouseY = 0;
        let targetX = 0, targetY = 0;
        const windowHalfX = window.innerWidth / 2;
        
        document.addEventListener('mousemove', (event) => {
            mouseX = event.clientX - windowHalfX;
            mouseY = event.clientY;
        });

        const onWindowResize = () => {
            width = footerEl.clientWidth;
            height = footerEl.clientHeight;
            camera.aspect = width / height;
            camera.updateProjectionMatrix();
            renderer.setSize(width, height);
        };
        window.addEventListener('resize', onWindowResize);

        let count = 0;
        let animationId;
        
        const render = () => {
            targetX = mouseX * 0.05;
            targetY = mouseY * 0.05;
            
            // Camera gentle swing based on mouse
            camera.position.x += (targetX - camera.position.x) * 0.02;
            camera.position.y += (-targetY - camera.position.y + 70) * 0.02;
            camera.lookAt(scene.position);

            const positions = particles.geometry.attributes.position.array;
            const scales = particles.geometry.attributes.scale.array;

            let i = 0, j = 0;
            for ( let ix = 0; ix < AMOUNTX; ix ++ ) {
                for ( let iy = 0; iy < AMOUNTY; iy ++ ) {
                    // Fluid wave motion
                    positions[ i + 1 ] = ( Math.sin( ( ix + count ) * 0.3 ) * 15 ) +
                                         ( Math.sin( ( iy + count ) * 0.5 ) * 15 );
                    
                    // Ripple effect from mouse interaction (simplified distance approximation)
                    const dx = positions[i] - targetX * 10;
                    const dz = positions[i+2] - (-targetY * 5);
                    const dist = Math.sqrt(dx*dx + dz*dz);
                    if(dist < 100) {
                        positions[i+1] -= (100 - dist) * 0.2; // Push down where mouse is
                    }

                    scales[ j ] = ( Math.sin( ( ix + count ) * 0.3 ) + 1 ) * 2 +
                                  ( Math.sin( ( iy + count ) * 0.5 ) + 1 ) * 2;
                    i += 3;
                    j ++;
                }
            }

            particles.geometry.attributes.position.needsUpdate = true;
            particles.geometry.attributes.scale.needsUpdate = true;

            renderer.render( scene, camera );
            count += 0.05;
        };

        const animate = () => {
            animationId = requestAnimationFrame(animate);
            render();
        };

        // Manage render loop with IntersectionObserver
        const observer = new IntersectionObserver((entries) => {
            if(entries[0].isIntersecting) {
                if(!animationId) animate();
            } else {
                if(animationId) {
                    cancelAnimationFrame(animationId);
                    animationId = null;
                }
            }
        });
        observer.observe(footerEl);
    };

    initFooterWebGL();
});
