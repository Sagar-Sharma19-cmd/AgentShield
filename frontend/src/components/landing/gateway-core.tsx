"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { GATES } from "@/lib/landing/welcome";
import type { DecisionType } from "@/types/api";

/**
 * "Gateway Core": seven glowing rings (the gates) stacked along the request axis, with bloom, slowly turning
 * and tilting toward the pointer. Instanced particles (requests, simulated) stream in from the left:
 * - ALLOW passes every ring, turns green after Decision and exits right;
 * - REVIEW turns amber at the ring that held it, orbits it for about 2 s, then passes;
 * - DENY stops at its ring (Identity to Risk: Trajectory never denies), bursts into red sparks and the ring
 *   flashes red.
 * Plain three.js (already a dependency) with its bundled UnrealBloomPass. The render loop runs only while the
 * canvas is on screen and the tab is visible. Loaded lazily by gateway-hero.tsx, which owns the fallbacks.
 */

const RING_COUNT = GATES.length;
const RING_SPACING = 0.62;
const RING_RADIUS = 1.55;
const RING_X = Array.from({ length: RING_COUNT }, (_, index) => (index - (RING_COUNT - 1) / 2) * RING_SPACING);
const START_X = -8;
const END_X = 8;
const MAX_PARTICLES = 420;
const MAX_SPARKS = 360;
const SPAWN_PER_SECOND = 26;
const ORBIT_SECONDS = 2;

const VIOLET = new THREE.Color("#0071E3");
const TRAVEL = new THREE.Color("#BFDBFF");
const GREEN = new THREE.Color("#34D17A");
const AMBER = new THREE.Color("#FFB224");
const RED = new THREE.Color("#FF4545");

type Phase = "travel" | "orbit" | "stopped" | "free";

interface Particle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  speed: number;
  decision: DecisionType;
  ring: number;
  phase: Phase;
  timer: number;
  angle: number;
  radius: number;
  scale: number;
  passed: number;
  color: THREE.Color;
}

interface Spark {
  active: boolean;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  life: number;
}

function pickOutcome(): { decision: DecisionType; ring: number } {
  const roll = Math.random();
  if (roll < 0.6) return { decision: "ALLOW", ring: RING_COUNT - 1 };
  if (roll < 0.8) return { decision: "REVIEW", ring: 3 + Math.floor(Math.random() * 3) }; // Policy, Risk, Trajectory
  return { decision: "DENY", ring: Math.floor(Math.random() * 5) }; // Identity to Risk
}

export interface GatewayCoreProps {
  onOutcome: (decision: DecisionType) => void;
  onUnavailable: () => void;
  /** Optional scroll progress, 0..1 (a motion value), read every frame: adds rotation and dollies the camera in. */
  scroll?: { get(): number };
}

export default function GatewayCore({ onOutcome, onUnavailable, scroll }: GatewayCoreProps) {
  const scrollRef = useRef(scroll);
  useEffect(() => {
    scrollRef.current = scroll;
  }, [scroll]);
  const hostRef = useRef<HTMLDivElement>(null);
  const labelRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const outcomeRef = useRef(onOutcome);
  const unavailableRef = useRef(onUnavailable);
  useEffect(() => {
    outcomeRef.current = onOutcome;
    unavailableRef.current = onUnavailable;
  }, [onOutcome, onUnavailable]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    } catch {
      unavailableRef.current();
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    renderer.domElement.style.display = "block";
    renderer.domElement.setAttribute("aria-hidden", "true");
    host.prepend(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#000000");
    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
    const core = new THREE.Group();
    scene.add(core);

    // Rings: axis along x, so requests fly through them.
    const ringGeometry = new THREE.TorusGeometry(RING_RADIUS, 0.03, 12, 160);
    const rings = RING_X.map((x, index) => {
      const material = new THREE.MeshBasicMaterial({ color: VIOLET.clone(), transparent: true, opacity: 0.95, toneMapped: false });
      const mesh = new THREE.Mesh(ringGeometry, material);
      mesh.position.x = x;
      mesh.rotation.y = Math.PI / 2;
      mesh.scale.setScalar(1 - Math.abs(index - (RING_COUNT - 1) / 2) * 0.035);
      core.add(mesh);
      return { mesh, material, pulse: 0, flash: 0, flashColor: RED.clone() };
    });

    // A faint axis of light through the rings.
    const axis = new THREE.Mesh(
      new THREE.CylinderGeometry(0.008, 0.008, END_X - START_X, 8),
      new THREE.MeshBasicMaterial({ color: new THREE.Color("#2F8CFF"), transparent: true, opacity: 0.3, toneMapped: false }),
    );
    axis.rotation.z = Math.PI / 2;
    core.add(axis);

    // Background dust for depth.
    const dustPositions = new Float32Array(260 * 3);
    for (let index = 0; index < 260; index += 1) {
      dustPositions[index * 3] = (Math.random() - 0.5) * 22;
      dustPositions[index * 3 + 1] = (Math.random() - 0.5) * 10;
      dustPositions[index * 3 + 2] = -3 - Math.random() * 8;
    }
    const dustGeometry = new THREE.BufferGeometry();
    dustGeometry.setAttribute("position", new THREE.BufferAttribute(dustPositions, 3));
    const dust = new THREE.Points(
      dustGeometry,
      new THREE.PointsMaterial({ color: new THREE.Color("#ECE8E1"), size: 0.025, transparent: true, opacity: 0.35 }),
    );
    scene.add(dust);

    // Requests.
    const particleGeometry = new THREE.SphereGeometry(0.05, 10, 10);
    const particleMaterial = new THREE.MeshBasicMaterial({ toneMapped: false });
    const particleMesh = new THREE.InstancedMesh(particleGeometry, particleMaterial, MAX_PARTICLES);
    particleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    particleMesh.frustumCulled = false;
    core.add(particleMesh);
    const particles: Particle[] = Array.from({ length: MAX_PARTICLES }, () => ({
      active: false,
      x: 0,
      y: 0,
      z: 0,
      speed: 0,
      decision: "ALLOW" as DecisionType,
      ring: 0,
      phase: "travel" as Phase,
      timer: 0,
      angle: 0,
      radius: 0,
      scale: 1,
      passed: -1,
      color: TRAVEL.clone(),
    }));

    // Sparks.
    const sparkGeometry = new THREE.SphereGeometry(0.022, 6, 6);
    const sparkMaterial = new THREE.MeshBasicMaterial({ color: RED.clone().multiplyScalar(1.6), toneMapped: false });
    const sparkMesh = new THREE.InstancedMesh(sparkGeometry, sparkMaterial, MAX_SPARKS);
    sparkMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    sparkMesh.frustumCulled = false;
    core.add(sparkMesh);
    const sparks: Spark[] = Array.from({ length: MAX_SPARKS }, () => ({
      active: false,
      position: new THREE.Vector3(),
      velocity: new THREE.Vector3(),
      life: 0,
    }));

    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.9, 0.5, 0.1);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());

    let baseZ = 10.5;
    const resize = () => {
      const width = host.clientWidth;
      const height = host.clientHeight;
      if (width === 0 || height === 0) return;
      renderer.setSize(width, height, false);
      renderer.domElement.style.width = `${width}px`;
      renderer.domElement.style.height = `${height}px`;
      composer.setSize(width, height);
      bloom.resolution.set(width, height);
      camera.aspect = width / height;
      baseZ = width / height < 1 ? 15 : width / height < 1.6 ? 13 : 10.5;
      camera.position.set(0, 0.9, baseZ);
      camera.lookAt(0, 0, 0);
      camera.updateProjectionMatrix();
    };
    resize();
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(host);

    const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
    const finePointer = window.matchMedia("(pointer: fine)").matches;
    const onPointer = (event: PointerEvent) => {
      const box = host.getBoundingClientRect();
      pointer.tx = ((event.clientX - box.left) / box.width - 0.5) * 2;
      pointer.ty = ((event.clientY - box.top) / box.height - 0.5) * 2;
    };
    if (finePointer) window.addEventListener("pointermove", onPointer, { passive: true });

    const matrix = new THREE.Matrix4();
    const quaternion = new THREE.Quaternion();
    const position = new THREE.Vector3();
    const scaleVector = new THREE.Vector3();
    const labelAnchor = new THREE.Vector3();
    const flashTarget = new THREE.Color();

    function spawn() {
      const particle = particles.find((candidate) => !candidate.active);
      if (!particle) return;
      const outcome = pickOutcome();
      const angle = Math.random() * Math.PI * 2;
      const radius = Math.sqrt(Math.random()) * 0.95;
      Object.assign(particle, {
        active: true,
        x: START_X - Math.random() * 1.5,
        y: Math.sin(angle) * radius,
        z: Math.cos(angle) * radius,
        speed: 2.1 + Math.random() * 1.1,
        decision: outcome.decision,
        ring: outcome.ring,
        phase: "travel",
        timer: 0,
        angle,
        radius,
        scale: 1,
        passed: -1,
      });
      particle.color.copy(TRAVEL);
    }

    function burst(x: number, y: number, z: number) {
      let made = 0;
      for (const spark of sparks) {
        if (made >= 12) break;
        if (spark.active) continue;
        spark.active = true;
        spark.life = 0.55 + Math.random() * 0.35;
        spark.position.set(x, y, z);
        spark.velocity.set(-0.4 - Math.random() * 1.2, (Math.random() - 0.5) * 3.2, (Math.random() - 0.5) * 3.2);
        made += 1;
      }
    }

    let spawnDebt = 0;
    let elapsed = 0;
    let frame = 0;
    let running = false;
    let last = 0;

    function step(now: number) {
      const delta = Math.min(0.1, (now - last) / 1000 || 0);
      last = now;
      elapsed += delta;

      pointer.x += (pointer.tx - pointer.x) * 0.05;
      pointer.y += (pointer.ty - pointer.y) * 0.05;
      const progress = scrollRef.current?.get() ?? 0;
      camera.position.z = baseZ * (1 - 0.32 * progress);
      core.rotation.y = -0.55 + Math.sin(elapsed * 0.18) * 0.18 + pointer.x * 0.3 + progress * 1.1;
      core.rotation.x = 0.12 + Math.sin(elapsed * 0.13) * 0.05 + pointer.y * 0.16;
      core.rotation.z = Math.sin(elapsed * 0.1) * 0.03;

      spawnDebt += delta * SPAWN_PER_SECOND;
      while (spawnDebt >= 1) {
        spawn();
        spawnDebt -= 1;
      }

      for (let index = 0; index < MAX_PARTICLES; index += 1) {
        const particle = particles[index];
        if (!particle.active) {
          matrix.makeScale(0, 0, 0);
          particleMesh.setMatrixAt(index, matrix);
          continue;
        }
        if (particle.phase === "travel" || particle.phase === "free") {
          particle.x += particle.speed * delta;
          // Crossing a ring makes it pulse.
          for (let ring = particle.passed + 1; ring < RING_COUNT && RING_X[ring] <= particle.x; ring += 1) {
            particle.passed = ring;
            rings[ring].pulse = Math.min(1, rings[ring].pulse + 0.12);
            if (particle.phase !== "travel") continue;
            if (particle.decision === "DENY" && ring === particle.ring) {
              particle.phase = "stopped";
              particle.x = RING_X[ring];
              particle.timer = 0;
              particle.color.copy(RED);
              rings[ring].flash = 1;
              rings[ring].flashColor.copy(RED);
              burst(particle.x, particle.y, particle.z);
              outcomeRef.current("DENY");
              break;
            }
            if (particle.decision === "REVIEW" && ring === particle.ring) {
              particle.phase = "orbit";
              particle.x = RING_X[ring];
              particle.timer = 0;
              particle.color.copy(AMBER);
              rings[ring].flash = Math.max(rings[ring].flash, 0.7);
              rings[ring].flashColor.copy(AMBER);
              outcomeRef.current("REVIEW");
              break;
            }
            if (ring === RING_COUNT - 1) {
              particle.phase = "free";
              particle.color.copy(GREEN);
              if (particle.decision === "ALLOW") outcomeRef.current("ALLOW");
            }
          }
          if (particle.x > END_X) particle.active = false;
        } else if (particle.phase === "orbit") {
          particle.timer += delta;
          particle.angle += delta * 3.4;
          particle.radius += (RING_RADIUS * 0.82 - particle.radius) * Math.min(1, delta * 4);
          particle.y = Math.sin(particle.angle) * particle.radius;
          particle.z = Math.cos(particle.angle) * particle.radius;
          rings[particle.ring].flash = Math.max(rings[particle.ring].flash, 0.55);
          rings[particle.ring].flashColor.copy(AMBER);
          if (particle.timer >= ORBIT_SECONDS) {
            // Approved: back toward the axis and on through the remaining gates.
            particle.phase = "free";
            particle.color.copy(GREEN);
            particle.radius *= 0.4;
            particle.y = Math.sin(particle.angle) * particle.radius;
            particle.z = Math.cos(particle.angle) * particle.radius;
            particle.passed = particle.ring;
          }
        } else if (particle.phase === "stopped") {
          particle.timer += delta;
          particle.scale = Math.max(0, 1 - particle.timer / 0.45);
          if (particle.timer > 0.45) particle.active = false;
        }

        const pulse = particle.phase === "stopped" ? 1.6 : particle.phase === "orbit" ? 1.35 : 1;
        position.set(particle.x, particle.y, particle.z);
        scaleVector.setScalar(particle.scale * pulse);
        matrix.compose(position, quaternion, scaleVector);
        particleMesh.setMatrixAt(index, matrix);
        particleMesh.setColorAt(index, particle.color);
      }
      particleMesh.instanceMatrix.needsUpdate = true;
      if (particleMesh.instanceColor) particleMesh.instanceColor.needsUpdate = true;

      for (let index = 0; index < MAX_SPARKS; index += 1) {
        const spark = sparks[index];
        if (!spark.active) {
          matrix.makeScale(0, 0, 0);
          sparkMesh.setMatrixAt(index, matrix);
          continue;
        }
        spark.life -= delta;
        if (spark.life <= 0) spark.active = false;
        spark.velocity.multiplyScalar(1 - delta * 2.2);
        spark.position.addScaledVector(spark.velocity, delta);
        scaleVector.setScalar(Math.max(0, spark.life) * 1.6);
        matrix.compose(spark.position, quaternion, scaleVector);
        sparkMesh.setMatrixAt(index, matrix);
      }
      sparkMesh.instanceMatrix.needsUpdate = true;

      rings.forEach((ring, index) => {
        ring.pulse = Math.max(0, ring.pulse - delta * 1.6);
        ring.flash = Math.max(0, ring.flash - delta * 1.4);
        ring.material.color.copy(VIOLET).multiplyScalar(1.1 + ring.pulse * 1.4 + Math.sin(elapsed * 1.5 + index) * 0.08);
        if (ring.flash > 0) ring.material.color.lerp(flashTarget.copy(ring.flashColor).multiplyScalar(1.8), Math.min(1, ring.flash));
      });

      // Float the HTML gate labels above each ring.
      const width = host!.clientWidth;
      const height = host!.clientHeight;
      core.updateMatrixWorld();
      rings.forEach((ring, index) => {
        const label = labelRefs.current[index];
        if (!label) return;
        // Even gates label above their ring, odd gates below, so neighbours never overlap at an angle.
        const above = index % 2 === 0;
        labelAnchor.set(RING_X[index], above ? RING_RADIUS + 0.3 : -(RING_RADIUS + 0.3), 0);
        core.localToWorld(labelAnchor);
        labelAnchor.project(camera);
        const x = (labelAnchor.x * 0.5 + 0.5) * width;
        const y = (-labelAnchor.y * 0.5 + 0.5) * height;
        label.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, ${above ? "-100%" : "0%"})`;
        label.dataset.hot = ring.flash > 0.25 ? (ring.flashColor.equals(RED) ? "deny" : "review") : ring.pulse > 0.35 ? "pass" : "";
      });

      composer.render(delta);
      if (running) frame = requestAnimationFrame(step);
    }

    function start() {
      if (running) return;
      running = true;
      last = performance.now();
      frame = requestAnimationFrame(step);
    }
    function stop() {
      running = false;
      cancelAnimationFrame(frame);
    }

    let onScreen = false;
    const sync = () => (onScreen && document.visibilityState === "visible" ? start() : stop());
    const intersection = new IntersectionObserver(([entry]) => {
      onScreen = entry.isIntersecting;
      sync();
    });
    intersection.observe(host);
    document.addEventListener("visibilitychange", sync);

    return () => {
      stop();
      intersection.disconnect();
      resizeObserver.disconnect();
      document.removeEventListener("visibilitychange", sync);
      window.removeEventListener("pointermove", onPointer);
      composer.dispose();
      ringGeometry.dispose();
      rings.forEach((ring) => ring.material.dispose());
      axis.geometry.dispose();
      (axis.material as THREE.Material).dispose();
      dustGeometry.dispose();
      (dust.material as THREE.Material).dispose();
      particleGeometry.dispose();
      particleMaterial.dispose();
      sparkGeometry.dispose();
      sparkMaterial.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);

  return (
    <div ref={hostRef} className="absolute inset-0">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        {GATES.map((gate, index) => (
          <span
            key={gate}
            ref={(element) => {
              labelRefs.current[index] = element;
            }}
            className="absolute top-0 left-0 font-mono text-[0.5625rem] max-sm:hidden tracking-[0.16em] whitespace-nowrap text-white/55 uppercase transition-colors duration-200 will-change-transform data-[hot=deny]:text-danger-text data-[hot=pass]:text-white data-[hot=review]:text-warning-text sm:text-[0.625rem]"
          >
            {gate}
          </span>
        ))}
      </div>
    </div>
  );
}
