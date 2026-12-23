import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Toolpath } from './types';
import { number } from './calculator';

export function Viewer({ positions, toolpath }: { positions?: Float32Array; toolpath?: Toolpath }) {
  const container = useRef<HTMLDivElement>(null);
  const travelObject = useRef<THREE.LineSegments | null>(null);
  const clippingPlane = useRef<THREE.Plane | null>(null);
  const centerZ = useRef(0);
  const [error, setError] = useState('');
  const [layer, setLayer] = useState(toolpath?.layers.length ?? 0);
  const [showTravel, setShowTravel] = useState(!(toolpath?.extrusion?.length));
  const hasGeometry = Boolean(positions?.length || toolpath?.extrusion?.length || toolpath?.travel?.length);
  useEffect(() => {
    setLayer(toolpath?.layers.length ?? 0);
    setShowTravel(!(toolpath?.extrusion?.length));
  }, [toolpath]);
  useEffect(() => {
    setError('');
    if (!hasGeometry || !container.current) return;
    const host = container.current;
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); }
    catch { setError('Vista 3D no disponible: tu navegador no pudo iniciar WebGL. El análisis sigue disponible.'); return; }
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.localClippingEnabled = true;
    host.appendChild(renderer.domElement);
    renderer.domElement.setAttribute('aria-label', toolpath
      ? 'Trayectorias 3D del G-code. Arrastra para rotar y usa la rueda para acercar.'
      : 'Vista del modelo 3D. Arrastra para rotar y usa la rueda para acercar.');
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, 1, 0.01, 10000);
    const geometries: THREE.BufferGeometry[] = [], materials: THREE.Material[] = [];
    const group = new THREE.Group();
    scene.add(group);
    const makeGeometry = (points: Float32Array) => {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(points, 3));
      geometry.computeBoundingBox();
      geometries.push(geometry);
      return geometry;
    };
    let box: THREE.Box3;
    if (positions?.length) {
      const geometry = makeGeometry(positions);
      geometry.computeVertexNormals();
      const material = new THREE.MeshStandardMaterial({ color: '#d9f879', roughness: 0.48, metalness: 0.15, side: THREE.DoubleSide });
      materials.push(material); group.add(new THREE.Mesh(geometry, material));
      box = geometry.boundingBox!;
    } else if (toolpath?.extrusion?.length || toolpath?.travel?.length) {
      const plane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 1e10);
      clippingPlane.current = plane;
      const extrusion = toolpath.extrusion ?? new Float32Array(0);
      const travelPts = toolpath.travel ?? new Float32Array(0);
      let printGeometry: THREE.BufferGeometry | undefined;
      let travelGeometry: THREE.BufferGeometry | undefined;
      if (extrusion.length >= 6) {
        printGeometry = makeGeometry(extrusion);
        const printMaterial = new THREE.LineBasicMaterial({ color: '#d9f879', clippingPlanes: [plane] });
        materials.push(printMaterial);
        group.add(new THREE.LineSegments(printGeometry, printMaterial));
      }
      if (travelPts.length >= 6) {
        travelGeometry = makeGeometry(travelPts);
        const travelMaterial = new THREE.LineBasicMaterial({ color: '#6eb9e6', transparent: true, opacity: .45, clippingPlanes: [plane] });
        materials.push(travelMaterial);
        const travel = new THREE.LineSegments(travelGeometry, travelMaterial);
        group.add(travel);
        travelObject.current = travel;
      }
      const boundsFrom = printGeometry ?? travelGeometry;
      if (!boundsFrom?.boundingBox) return;
      box = boundsFrom.boundingBox;
    } else return;
    const center = box.getCenter(new THREE.Vector3());
    centerZ.current = center.z;
    group.rotation.x = -Math.PI / 2;
    group.position.set(-center.x, -center.z, center.y);
    scene.add(new THREE.AmbientLight('#ffffff', 2));
    const light = new THREE.DirectionalLight('#ffffff', 3); light.position.set(3, 5, 4); scene.add(light);
    const radius = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 0.1);
    camera.near = radius / 1000; camera.far = radius * 100; camera.updateProjectionMatrix();
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true; controls.minDistance = radius * 0.3; controls.maxDistance = radius * 12;
    const resize = () => {
      const width = host.clientWidth, height = host.clientHeight;
      renderer.setSize(width, height);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };
    resize();
    camera.position.set(radius * 2.4, radius * 1.7, radius * 2.4 / Math.min(camera.aspect, 1));
    controls.update();
    const observer = new ResizeObserver(resize); observer.observe(host);
    renderer.setAnimationLoop(() => { controls.update(); renderer.render(scene, camera); });
    return () => {
      observer.disconnect(); renderer.setAnimationLoop(null); controls.dispose();
      geometries.forEach(geometry => geometry.dispose()); materials.forEach(material => material.dispose());
      renderer.dispose(); renderer.domElement.remove(); clippingPlane.current = null; travelObject.current = null;
    };
  }, [positions, toolpath, hasGeometry]);
  useEffect(() => {
    if (travelObject.current) travelObject.current.visible = showTravel;
    if (clippingPlane.current) {
      const height = toolpath?.layers[layer - 1];
      clippingPlane.current.constant = height === undefined ? 1e10 : height - centerZ.current + .001;
    }
  }, [layer, showTravel, toolpath]);
  return <div className="preview">
    <div className="viewer" ref={container}>
    {(!hasGeometry || error) && <div className="viewer-placeholder"><span aria-hidden="true">⬡</span>
      <p>{error || (toolpath ? 'No hay trayectorias representables en este archivo.' : 'Previsualización del archivo')}</p>
      <small>{hasGeometry ? '' : 'STL / 3MF: geometría · G-code: trayectorias de impresión'}</small>
    </div>}
    {hasGeometry && !error && <small className="viewer-hint">Arrastra para rotar · Rueda para zoom</small>}
    </div>
    {toolpath && <div className="toolpath-controls">
      <div className="toolpath-legend"><span><i className="print-color" />Extrusión</span>
        <label><input type="checkbox" checked={showTravel} onChange={event => setShowTravel(event.target.checked)} /><i className="travel-color" />Mostrar desplazamientos</label>
      </div>
      {toolpath.layers.length > 0 && <label className="layer-selector">
        <span>Hasta capa {layer} de {toolpath.layers.length}<strong>Z = {number(toolpath.layers[layer - 1], 3)} mm</strong></span>
        <input type="range" min="1" max={toolpath.layers.length} step="1" value={layer} onChange={event => setLayer(Number(event.target.value))} aria-label="Capa visible" />
      </label>}
      <small>Trayectorias interpretadas, sin simular el firmware ni ejecutar instrucciones.{toolpath.sampled ? ' Vista muestreada para limitar memoria.' : ''}</small>
    </div>}
  </div>;
}
