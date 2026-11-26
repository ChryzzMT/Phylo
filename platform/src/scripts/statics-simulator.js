/**
 * Simulador de estática: mesa de fuerzas.
 *
 * Three.js dibuja la escena en un canvas WebGL (el equivalente 3D de un
 * canvas 2D). Dos THREE.Group separan el hardware quieto del móvil:
 * `hardware-estatico` guarda la mesa y `movil-dinamico` guarda las tres
 * poleas (con su cuerda y su portapesas), el anillo central y las flechas.
 * En cada cuadro se recalcula F = m·g, las componentes, la resultante y
 * la equilibrante, y se gira cada polea hasta el ángulo de su fuerza.
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const FORCE_SCALE = 0.04;
const ARROW_Y = [0.012, 0.012, 0.012, 0.02, 0.028];
const COLORS = [0xe07a3d, 0x2b6cb0, 0x2f855a, 0xc53030, 0x6b46c1];

export function mountStaticsSimulator(root) {
	if (!root) return;

	const canvas = root.querySelector('#statics-canvas');
	const viewport = root.querySelector('#statics-viewport');
	const status = root.querySelector('#statics-status');
	const playButton = root.querySelector('#statics-play');
	const pauseButton = root.querySelector('#statics-pause');
	const resetButton = root.querySelector('#statics-reset');
	const equilibrium = root.querySelector('#statics-equilibrium');
	const massInputs = [0, 1, 2].map((index) => root.querySelector(`#statics-m-${index}`));
	const angleInputs = [0, 1, 2].map((index) => root.querySelector(`#statics-a-${index}`));
	const massValues = [0, 1, 2].map((index) => root.querySelector(`#statics-m-${index}-value`));
	const angleValues = [0, 1, 2].map((index) => root.querySelector(`#statics-a-${index}-value`));
	const gOutput = root.querySelector('#statics-g');
	const cells = {
		f: [0, 1, 2].map((index) => root.querySelector(`#statics-f${index}-f`)),
		x: [0, 1, 2].map((index) => root.querySelector(`#statics-f${index}-x`)),
		y: [0, 1, 2].map((index) => root.querySelector(`#statics-f${index}-y`)),
		sumX: root.querySelector('#statics-sum-x'),
		sumY: root.querySelector('#statics-sum-y'),
		rF: root.querySelector('#statics-r-f'),
		rX: root.querySelector('#statics-r-x'),
		rY: root.querySelector('#statics-r-y'),
		rA: root.querySelector('#statics-r-a'),
		eF: root.querySelector('#statics-e-f'),
		eX: root.querySelector('#statics-e-x'),
		eY: root.querySelector('#statics-e-y'),
		eA: root.querySelector('#statics-e-a'),
	};

	const scene = new THREE.Scene();
	scene.background = new THREE.Color(0xe7eef4);

	const camera = new THREE.PerspectiveCamera(35, 1, 0.01, 20);
	camera.position.set(0.35, 0.55, 0.7);

	const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
	renderer.outputColorSpace = THREE.SRGBColorSpace;
	renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

	const controls = new OrbitControls(camera, canvas);
	controls.enableDamping = true;
	controls.dampingFactor = 0.08;
	controls.maxDistance = 3;
	controls.minDistance = 0.15;
	controls.maxPolarAngle = Math.PI * 0.49;
	controls.target.set(0, 0.2, 0);

	scene.add(new THREE.AmbientLight(0xffffff, 0.85));
	scene.add(new THREE.HemisphereLight(0xf7fbfe, 0xb7c3ce, 0.65));
	const sun = new THREE.DirectionalLight(0xffffff, 1.5);
	sun.position.set(1.2, 2.2, 0.8);
	scene.add(sun);

	const grid = new THREE.GridHelper(1.4, 14, 0xb7c3ce, 0xd5dee6);
	grid.position.y = -0.001;
	scene.add(grid);

	const hardwareGroup = new THREE.Group();
	hardwareGroup.name = 'hardware-estatico';
	const dynamicGroup = new THREE.Group();
	dynamicGroup.name = 'movil-dinamico';
	scene.add(hardwareGroup);
	scene.add(dynamicGroup);

	const arrows = COLORS.map((color) => {
		const arrow = new THREE.ArrowHelper(
			new THREE.Vector3(1, 0, 0),
			new THREE.Vector3(0, 0.3, 0),
			0.1,
			color,
			0.028,
			0.014,
		);
		arrow.visible = false;
		dynamicGroup.add(arrow);
		return arrow;
	});

	const direction = new THREE.Vector3();
	const origin = new THREE.Vector3();

	const defaults = {
		g: 9.81,
		threshold: 0.02,
		masses: [150, 150, 150],
		angles: [0, 120, 240],
	};
	const state = {
		ready: false,
		live: true,
		g: defaults.g,
		threshold: defaults.threshold,
		tableY: 0.32,
		masses: [...defaults.masses],
		angles: [...defaults.angles],
	};
	const pulleys = [null, null, null];
	let ring = null;

	function setStatus(message) {
		status.textContent = message;
	}

	function format(value, digits) {
		return Number(value).toFixed(digits);
	}

	function readSlider(input, fallback) {
		const value = Number(input.value);
		return Number.isFinite(value) ? value : fallback;
	}

	function setText(element, text) {
		if (element && element.textContent !== text) element.textContent = text;
	}

	function wrapDegrees(value) {
		return ((value % 360) + 360) % 360;
	}

	function updateSliderLabels() {
		massInputs.forEach((input, index) => {
			massValues[index].textContent = format(input.value, 0);
		});
		angleInputs.forEach((input, index) => {
			angleValues[index].textContent = format(input.value, 0);
		});
	}

	function updateButtons() {
		playButton.disabled = !state.ready || state.live;
		pauseButton.disabled = !state.ready || !state.live;
		resetButton.disabled = !state.ready;
	}

	function resize() {
		const width = viewport.clientWidth;
		const height = viewport.clientHeight;
		if (width === 0 || height === 0) return;
		renderer.setSize(width, height, false);
		camera.aspect = width / height;
		camera.updateProjectionMatrix();
	}

	function frameCamera() {
		const box = new THREE.Box3().setFromObject(hardwareGroup);
		box.expandByObject(dynamicGroup);
		const center = box.getCenter(new THREE.Vector3());
		const size = box.getSize(new THREE.Vector3());
		const span = Math.max(size.x, size.y, size.z, 0.45);
		camera.position.set(center.x + span * 0.35, center.y + span * 0.82, center.z + span * 1.2);
		controls.target.set(0, state.tableY * 0.72, 0);
		controls.update();
	}

	function placeArrow(arrow, angleDeg, magnitude, height) {
		if (!(magnitude > 0.02)) {
			arrow.visible = false;
			return;
		}
		const radians = THREE.MathUtils.degToRad(angleDeg);
		direction.set(Math.cos(radians), 0, -Math.sin(radians));
		const length = magnitude * FORCE_SCALE;
		origin.copy(direction).multiplyScalar(0.03);
		origin.y = height;
		arrow.position.copy(origin);
		arrow.setDirection(direction);
		const head = Math.min(0.03, Math.max(0.012, length * 0.28));
		arrow.setLength(Math.max(length, head * 1.4), head, head * 0.55);
		arrow.visible = true;
	}

	function updatePhysics() {
		if (!state.ready) return;
		if (state.live) {
			state.masses = massInputs.map((input, index) => readSlider(input, state.masses[index]));
			state.angles = angleInputs.map((input, index) => readSlider(input, state.angles[index]));
		}

		let sumX = 0;
		let sumY = 0;
		const forces = state.masses.map((mass, index) => {
			const newtons = (mass / 1000) * state.g;
			const radians = THREE.MathUtils.degToRad(state.angles[index]);
			const fx = newtons * Math.cos(radians);
			const fy = newtons * Math.sin(radians);
			sumX += fx;
			sumY += fy;
			return { newtons, fx, fy };
		});

		const resultant = Math.hypot(sumX, sumY);
		const balanced = resultant < state.threshold;
		const resultAngle = balanced ? null : wrapDegrees(THREE.MathUtils.radToDeg(Math.atan2(sumY, sumX)));

		forces.forEach((force, index) => {
			setText(cells.f[index], format(force.newtons, 3));
			setText(cells.x[index], format(force.fx, 3));
			setText(cells.y[index], format(force.fy, 3));
			if (pulleys[index]) {
				pulleys[index].rotation.y = THREE.MathUtils.degToRad(state.angles[index]);
			}
			placeArrow(arrows[index], state.angles[index], force.newtons, state.tableY + ARROW_Y[index]);
		});

		setText(cells.sumX, format(sumX, 3));
		setText(cells.sumY, format(sumY, 3));
		setText(cells.rF, format(resultant, 3));
		setText(cells.rX, format(sumX, 3));
		setText(cells.rY, format(sumY, 3));
		setText(cells.eF, format(resultant, 3));
		setText(cells.eX, format(-sumX, 3));
		setText(cells.eY, format(-sumY, 3));
		setText(cells.rA, resultAngle === null ? '—' : `${format(resultAngle, 1)}°`);
		setText(cells.eA, resultAngle === null ? '—' : `${format(wrapDegrees(resultAngle + 180), 1)}°`);

		if (ring) {
			if (balanced) {
				ring.position.x = 0;
				ring.position.z = 0;
			} else {
				const shift = Math.min(0.012, resultant * 0.006);
				const radians = Math.atan2(sumY, sumX);
				ring.position.x = Math.cos(radians) * shift;
				ring.position.z = -Math.sin(radians) * shift;
			}
		}

		if (resultAngle === null) {
			arrows[3].visible = false;
			arrows[4].visible = false;
		} else {
			placeArrow(arrows[3], resultAngle, resultant, state.tableY + ARROW_Y[3]);
			placeArrow(arrows[4], resultAngle + 180, resultant, state.tableY + ARROW_Y[4]);
		}

		const label = balanced ? 'En equilibrio' : 'No está en equilibrio';
		setText(equilibrium, label);
		equilibrium.classList.toggle('statics-equilibrium--yes', balanced);
		equilibrium.classList.toggle('statics-equilibrium--no', !balanced);
	}

	function applyDefaults(logChange) {
		state.g = defaults.g;
		state.threshold = defaults.threshold;
		state.masses = [...defaults.masses];
		state.angles = [...defaults.angles];
		massInputs.forEach((input, index) => {
			input.value = String(defaults.masses[index]);
		});
		angleInputs.forEach((input, index) => {
			input.value = String(defaults.angles[index]);
		});
		updateSliderLabels();
		if (logChange) {
			console.log('PHYLO Estática — parámetros activos:', {
				g: state.g,
				equilibriumThreshold: state.threshold,
				forces: state.masses.map((mass, index) => ({
					mass,
					angle: state.angles[index],
				})),
			});
		}
	}

	playButton.addEventListener('click', () => {
		if (!state.ready || state.live) return;
		state.live = true;
		setStatus('Los deslizadores vuelven a mover la mesa.');
		updateButtons();
	});

	pauseButton.addEventListener('click', () => {
		if (!state.live) return;
		state.live = false;
		setStatus('En pausa. La tabla conserva los últimos valores.');
		updateButtons();
	});

	resetButton.addEventListener('click', () => {
		if (!state.ready) return;
		state.live = true;
		applyDefaults(true);
		updatePhysics();
		setStatus('Reiniciado.');
		updateButtons();
	});

	massInputs.forEach((input) => input.addEventListener('input', updateSliderLabels));
	angleInputs.forEach((input) => input.addEventListener('input', updateSliderLabels));

	const resizeObserver = new ResizeObserver(resize);
	resizeObserver.observe(viewport);
	resize();
	updateSliderLabels();
	updateButtons();

	function animate() {
		requestAnimationFrame(animate);
		updatePhysics();
		controls.update();
		renderer.render(scene, camera);
	}

	requestAnimationFrame(animate);
	loadModel();

	async function loadModel() {
		try {
			const response = await fetch('/data/statics.json');
			if (!response.ok) throw new Error(`No se pudo leer statics.json (${response.status})`);
			const config = await response.json();
			console.log('PHYLO Estática — parámetros cargados desde /data/statics.json');
			console.log(config);

			const forces = Array.isArray(config.forces) ? config.forces : [];
			if (forces.length < 3) throw new Error('statics.json necesita tres fuerzas.');
			defaults.g = finite(config.g, 9.81);
			defaults.threshold = finite(config.equilibriumThreshold, 0.02);
			defaults.masses = [0, 1, 2].map((index) => clamp(finite(forces[index].mass, 150), 0, 500));
			defaults.angles = [0, 1, 2].map((index) => clamp(finite(forces[index].angle, index * 120), 0, 360));
			applyDefaults(false);
			gOutput.textContent = `${format(defaults.g, 2)} m/s²`;

			const gltf = await new GLTFLoader().loadAsync(config.model || '/models/mesa-fuerzas.glb');
			const table = gltf.scene.getObjectByName('mesa');
			ring = gltf.scene.getObjectByName('anillo');
			if (!table || !ring) throw new Error('El modelo no trae los nodos mesa y anillo.');
			hardwareGroup.add(table);
			dynamicGroup.add(ring);
			[0, 1, 2].forEach((index) => {
				const pulley = gltf.scene.getObjectByName(`polea-${index + 1}`);
				if (!pulley) throw new Error(`El modelo no trae polea-${index + 1}.`);
				dynamicGroup.add(pulley);
				pulleys[index] = pulley;
			});

			const tableBox = new THREE.Box3().setFromObject(table);
			state.tableY = tableBox.max.y + 0.008;
			state.ready = true;
			state.live = true;
			updatePhysics();
			frameCamera();
			setStatus('Listo. Mueve las masas y los ángulos.');
			updateButtons();
		} catch (error) {
			console.error(error);
			setStatus('No se pudo cargar el simulador.');
		}
	}
}

function finite(value, fallback) {
	const number = Number(value);
	return Number.isFinite(number) ? number : fallback;
}

function clamp(value, min, max) {
	return Math.min(max, Math.max(min, value));
}
