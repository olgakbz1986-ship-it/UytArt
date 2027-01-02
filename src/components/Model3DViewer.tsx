/* eslint-disable react-hooks/rules-of-hooks */
/* eslint-disable react/no-unknown-property */
import { Suspense, useRef, useState } from "react";
import { Canvas, useLoader } from "@react-three/fiber";
import { OrbitControls, Html, Center, ContactShadows } from "@react-three/drei";
import { STLLoader, OBJLoader, ThreeMFLoader, GLTFLoader } from "three-stdlib";

type Props = { url: string; className?: string; filename?: string };

function ModelContent({ url, filename }: { url: string; filename?: string }) {
  const ext = (filename || url).split(".").pop()?.toLowerCase() || "";
  if (ext === "stl") {
    const geometry = useLoader(STLLoader, url);
    return <mesh geometry={geometry}><meshStandardMaterial color="#d98e32" /></mesh>;
  }
  if (ext === "obj") {
    const obj = useLoader(OBJLoader, url);
    return <primitive object={obj} />;
  }
  if (ext === "3mf") {
    const obj = useLoader(ThreeMFLoader, url);
    return <primitive object={obj} />;
  }
    if (ext === "glb" || ext === "gltf") {
      const gltf = useLoader(GLTFLoader, url);
      return <primitive object={gltf.scene} />;
    }
  return (
    <Html center>
      <p style={{ color: "#fff", fontSize: 14 }}>Формат {ext} не поддерживается</p>
    </Html>
  );
}

export function Model3DViewer({ url, className, filename }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [autoRotate, setAutoRotate] = useState(true);
  const ext = ((filename || url).split(".").pop() || "").toLowerCase();
  const toggleFullscreen = () => {
    const el = wrapRef.current;
    if (!el) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else void el.requestFullscreen?.();
  };
  return (
    <div ref={wrapRef} className={`relative touch-none overflow-hidden ${className || "w-full h-[400px] rounded-2xl"}`}
      style={{ background: "radial-gradient(120% 90% at 50% 0%, #2a352f 0%, var(--color-dark) 55%, #101613 100%)" }}>
      <Canvas camera={{ position: [0, 0, 5], fov: 45 }}>
        <hemisphereLight intensity={0.5} groundColor="#1a2420" />
        <ambientLight intensity={0.5} />
        <directionalLight position={[6, 8, 5]} intensity={1.3} />
        <directionalLight position={[-6, 4, -6]} intensity={0.5} color="#ffe9c9" />
        <Suspense fallback={<Html center><p style={{ color: "#fff" }}>Загрузка 3D-модели…</p></Html>}>
          <Center>
            <ModelContent url={url} filename={filename} />
          </Center>
          <ContactShadows position={[0, -1.4, 0]} opacity={0.45} scale={12} blur={2.6} far={4} />
        </Suspense>
        <OrbitControls enablePan enableZoom enableRotate makeDefault autoRotate={autoRotate} autoRotateSpeed={1.1} />
      </Canvas>
      <div className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-black/50 text-cream text-[10px] font-bold uppercase tracking-wide pointer-events-none">{ext || "3D"}</div>
      <div className="absolute top-2 right-2 flex gap-1">
        <button type="button" aria-label="Авто-вращение" onClick={() => setAutoRotate((v) => !v)}
          className={`w-8 h-8 rounded-full flex items-center justify-center text-[13px] cursor-pointer ${autoRotate ? "bg-accent text-ink" : "bg-black/50 text-cream"}`}>⟳</button>
        <button type="button" aria-label="Полный экран" onClick={toggleFullscreen}
          className="w-8 h-8 rounded-full bg-black/50 text-cream flex items-center justify-center text-[13px] cursor-pointer">⛶</button>
      </div>
      <p className="absolute bottom-2 left-2 right-2 text-center text-[10px] text-cream/70 pointer-events-none">ЛКМ — вращение · колесо — зум · ПКМ — панорама</p>
    </div>
  );
}
