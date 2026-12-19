/* eslint-disable react-hooks/rules-of-hooks */
/* eslint-disable react/no-unknown-property */
import { Suspense } from "react";
import { Canvas, useLoader } from "@react-three/fiber";
import { OrbitControls, Html, Center } from "@react-three/drei";
import { STLLoader, OBJLoader, ThreeMFLoader, GLTFLoader } from "three-stdlib";

type Props = { url: string; className?: string };

function ModelContent({ url }: { url: string }) {
  const ext = url.split(".").pop()?.toLowerCase() || "";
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

export function Model3DViewer({ url, className }: Props) {
  return (
    <div className={className || "w-full h-[400px] rounded-2xl overflow-hidden bg-dark/5 touch-none"}>
      <Canvas camera={{ position: [0, 0, 5], fov: 45 }}>
        <ambientLight intensity={0.6} />
        <directionalLight position={[10, 10, 5]} intensity={1.2} />
        <Suspense fallback={<Html center><p style={{ color: "#fff" }}>Загрузка 3D-модели…</p></Html>}>
          <Center>
            <ModelContent url={url} />
          </Center>
        </Suspense>
        <OrbitControls enablePan enableZoom enableRotate makeDefault />
      </Canvas>
    </div>
  );
}
