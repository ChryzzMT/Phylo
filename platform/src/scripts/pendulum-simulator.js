/**
 * Simulador del péndulo rígido (conservación de la energía).
 *
 * Three.js dibuja la escena en un canvas WebGL (el equivalente 3D de un
 * canvas 2D). El aparato —base, poste y arco— es geometría propia, no un
 * archivo externo: 1 unidad = 1 metro. Dos THREE.Group separan lo quieto
 * de lo móvil: `hardware-estatico` guarda el soporte y `movil-dinamico`
 * guarda el brazo y la esfera. En cada cuadro, Euler semi-implícito integra
 * θ″ = −(g/L) sen θ con pasos fijos, y de ahí salen Ep y Ec.
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const STEP = 1 / 240;
const THETA_MIN = 5;
const THETA_MAX = 75;
const LENGTH_MIN = 0.3;
const LENGTH_MAX = 1.2;

export function mountPendulumSimulator(root) {
	if (!root) return;

	const canvas = root.querySelector('#pendulum-canvas');
	const viewport = root.querySelector('#pendulum-viewport');
	const status = root.querySelector('#pendulum-status');
	const releaseButton = root.querySelector('#pendulum-release');
	const pauseButton = root.querySelector('#pendulum-pause');
	const resetButton = root.querySelector('#pendulum-reset');
	const thetaInput = root.querySelector('#pendulum-theta');
	const lengthInput = root.querySelector('#pendulum-length');
	const thetaValue = root.querySelector('#pendulum-theta-value');
	const lengthValue = root.querySelector('#pendulum-length-value');
	const massOutput = root.querySelector('#pendulum-mass');
	const gOutput = root.querySelector('#pendulum-g');
	const angleOutput = root.querySelector('#pendulum-angle');
	const omegaOutput = root.querySelector('#pendulum-omega');
	const potentialOutput = root.querySelector('#pendulum-ep');
	const kineticOutput = root.querySelector('#pendulum-ec');
	const totalOutput = root.querySelector('#pendulum-et');
	const potentialBar = root.querySelector('#pendulum-ep-bar');
	const kineticBar = root.querySelector('#pendulum-ec-bar');
	const totalBar = root.querySelector('#pendulum-et-bar');

	const scene = new THREE.Scene();
	scene.background = new THREE.Color(0xe7eef4);

	const camera = new THREE.PerspectiveCamera(35, 1, 0.01, 30);
	camera.position.set(0.15, 0.7, 2.1);

	const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
	renderer.outputColorSpace = THREE.SRGBColorSpace;
	renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

	const controls = new OrbitControls(camera, canvas);
	controls.enableDamping = true;
	controls.dampingFactor = 0.08;
	controls.maxDistance = 6;
	controls.minDistance = 0.3;
	controls.maxPolarAngle = Math.PI * 0.49;
	controls.target.set(0, 0.6, 0);

	scene.add(new THREE.AmbientLight(0xffffff, 0.8));
	scene.add(new THREE.HemisphereLight(0xf7fbfe, 0xb7c3ce, 0.55));
	const sun = new THREE.DirectionalLight(0xffffff, 1.45);
	sun.position.set(1.4, 2.6, 1.8);
	scene.add(sun);

	const grid = new THREE.GridHelper(2.4, 24, 0xb7c3ce, 0xd5dee6);
	grid.position.y = -0.001;
	scene.add(grid);

	const hardwareGroup = new THREE.Group();
	hardwareGroup.name = 'hardware-estatico';
	const dynamicGroup = new THREE.Group();
	dynamicGroup.name = 'movil-dinamico';
	scene.add(hardwareGroup);
	scene.add(dynamicGroup);

	const defaults = { L: 0.8, m: 0.05, theta0: 40, g: 9.81 };
	const state = {
		ready: false,
		playing: false,
		armed: true,
		userFramed: false,
		L: defaults.L,
		m: defaults.m,
		g: defaults.g,
		theta0: THREE.MathUtils.degToRad(defaults.theta0),
		theta: THREE.MathUtils.degToRad(defaults.theta0),
		omega: 0,
		pivotY: 1,
		energyScale: 1,
		accumulator: 0,
	};

	const clock = new THREE.Clock();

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
		if (element.textContent !== text) element.textContent = text;
	}

	function setBar(element, fraction) {
		const width = `${Math.max(0, Math.min(1, fraction)) * 100}%`;
		if (element.style.width !== width) element.style.width = width;
	}

	function updateSliderLabels() {
		thetaValue.textContent = format(thetaInput.value, 0);
		lengthValue.textContent = format(lengthInput.value, 2);
	}

	function updateButtons() {
		releaseButton.disabled = !state.ready || state.playing;
		pauseButton.disabled = !state.ready || !state.playing;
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
		camera.position.set(state.L * 0.35, state.pivotY * 0.72, state.L * 2.15 + 0.45);
		controls.target.set(0, state.pivotY - state.L * 0.42, 0);
		controls.update();
	}

	function disposeObject(object) {
		object.traverse((child) => {
			if (child.geometry) child.geometry.dispose();
			if (child.material) {
				const materials = Array.isArray(child.material) ? child.material : [child.material];
				materials.forEach((material) => material.dispose());
			}
		});
	}

	function clearGroup(group) {
		while (group.children.length > 0) {
			const child = group.children[0];
			group.remove(child);
			disposeObject(child);
		}
	}

	function buildRig() {
		clearGroup(hardwareGroup);
		clearGroup(dynamicGroup);

		const length = state.L;
		const ballRadius = 0.03;
		const baseTop = 0.07;
		state.pivotY = baseTop + length + ballRadius + 0.01;

		const metal = (color, roughness, metalness) =>
			new THREE.MeshStandardMaterial({ color, roughness, metalness });

		const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.025, 0.34), metal(0x1c2834, 0.72, 0.18));
		plinth.position.y = 0.0125;
		plinth.name = 'base';
		hardwareGroup.add(plinth);

		const deck = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.045, 0.24), metal(0x243140, 0.62, 0.22));
		deck.position.y = 0.025 + 0.0225;
		deck.name = 'plataforma';
		hardwareGroup.add(deck);

		const postHeight = state.pivotY - baseTop;
		const post = new THREE.Mesh(
			new THREE.CylinderGeometry(0.013, 0.016, postHeight, 24),
			metal(0x3e4c59, 0.42, 0.45),
		);
		post.position.y = baseTop + postHeight / 2;
		post.name = 'poste';
		hardwareGroup.add(post);

		const arcAngle = THREE.MathUtils.degToRad(200);
		const arc = new THREE.Mesh(
			new THREE.TorusGeometry(length, 0.008, 12, 100, arcAngle),
			metal(0x15191e, 0.38, 0.55),
		);
		arc.position.set(0, state.pivotY, -0.055);
		arc.rotation.z = -Math.PI / 2 - arcAngle / 2;
		arc.name = 'arco';
		hardwareGroup.add(arc);

		const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.014, 0.07), metal(0x15191e, 0.4, 0.5));
		bracket.position.set(0, state.pivotY, -0.028);
		bracket.name = 'soporte-arco';
		hardwareGroup.add(bracket);

		const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.05, 24), metal(0xd9e2ec, 0.32, 0.65));
		hub.rotation.x = Math.PI / 2;
		hub.position.set(0, state.pivotY, 0);
		hub.name = 'eje';
		hardwareGroup.add(hub);

		const plumbGeometry = new THREE.BufferGeometry().setFromPoints([
			new THREE.Vector3(0, state.pivotY, 0.03),
			new THREE.Vector3(0, state.pivotY - length - ballRadius, 0.03),
		]);
		const plumb = new THREE.Line(
			plumbGeometry,
			new THREE.LineDashedMaterial({ color: 0x829ab1, dashSize: 0.03, gapSize: 0.018 }),
		);
		plumb.computeLineDistances();
		plumb.name = 'vertical';
		hardwareGroup.add(plumb);

		dynamicGroup.position.set(0, state.pivotY, 0);
		dynamicGroup.rotation.z = state.theta;

		const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0055, length, 16), metal(0x52606d, 0.4, 0.4));
		arm.position.y = -length / 2;
		arm.name = 'brazo';
		dynamicGroup.add(arm);

		const ball = new THREE.Mesh(
			new THREE.SphereGeometry(ballRadius, 32, 24),
			metal(0xf5c518, 0.32, 0.08),
		);
		ball.position.y = -length;
		ball.name = 'esfera';
		dynamicGroup.add(ball);
	}

	function energies() {
		const height = state.L * (1 - Math.cos(state.theta));
		const potential = state.m * state.g * height;
		const speed = state.L * state.omega;
		const kinetic = 0.5 * state.m * speed * speed;
		return { potential, kinetic, total: potential + kinetic };
	}

	function updateEnergyScale() {
		const release = state.m * state.g * state.L * (1 - Math.cos(state.theta0));
		state.energyScale = Math.max(release, 1e-6);
	}

	function updateReadouts() {
		const { potential, kinetic, total } = energies();
		const scale = state.energyScale;
		setText(angleOutput, `${format(THREE.MathUtils.radToDeg(state.theta), 1)}°`);
		setText(omegaOutput, `${format(state.omega, 2)} rad/s`);
		setText(potentialOutput, `${format(potential, 3)} J`);
		setText(kineticOutput, `${format(kinetic, 3)} J`);
		setText(totalOutput, `${format(total, 3)} J`);
		setBar(potentialBar, potential / scale);
		setBar(kineticBar, kinetic / scale);
		setBar(totalBar, total / scale);
	}

	function previewFromSliders() {
		const length = clamp(readSlider(lengthInput, state.L), LENGTH_MIN, LENGTH_MAX);
		const degrees = clamp(readSlider(thetaInput, THREE.MathUtils.radToDeg(state.theta0)), THETA_MIN, THETA_MAX);
		state.theta0 = THREE.MathUtils.degToRad(degrees);
		state.theta = state.theta0;
		state.omega = 0;
		state.accumulator = 0;
		if (Math.abs(length - state.L) > 1e-6) {
			state.L = length;
			buildRig();
			if (!state.userFramed) frameCamera();
		} else {
			dynamicGroup.rotation.z = state.theta;
		}
		updateEnergyScale();
	}

	function integrate(frameDt) {
		state.accumulator += Math.min(frameDt, 0.05);
		let steps = 0;
		while (state.accumulator >= STEP && steps < 24) {
			const alpha = -(state.g / state.L) * Math.sin(state.theta);
			state.omega += alpha * STEP;
			state.theta += state.omega * STEP;
			state.accumulator -= STEP;
			steps += 1;
		}
		dynamicGroup.rotation.z = state.theta;
	}

	releaseButton.addEventListener('click', () => {
		if (!state.ready || state.playing) return;
		if (state.armed) previewFromSliders();
		state.armed = false;
		state.playing = true;
		setStatus('En movimiento.');
		updateButtons();
	});

	pauseButton.addEventListener('click', () => {
		if (!state.playing) return;
		state.playing = false;
		setStatus('En pausa.');
		updateButtons();
	});

	resetButton.addEventListener('click', () => {
		if (!state.ready) return;
		state.playing = false;
		state.armed = true;
		state.omega = 0;
		state.accumulator = 0;
		previewFromSliders();
		updateReadouts();
		console.log('PHYLO Péndulo — parámetros activos:', {
			L: state.L,
			m: state.m,
			theta0: THREE.MathUtils.radToDeg(state.theta0),
			g: state.g,
		});
		setStatus('Reiniciado. Pulsa Soltar.');
		updateButtons();
	});

	thetaInput.addEventListener('input', updateSliderLabels);
	lengthInput.addEventListener('input', updateSliderLabels);
	controls.addEventListener('start', () => {
		state.userFramed = true;
	});

	const resizeObserver = new ResizeObserver(resize);
	resizeObserver.observe(viewport);
	resize();
	updateSliderLabels();
	updateButtons();

	function animate() {
		requestAnimationFrame(animate);
		const delta = clock.getDelta();
		if (state.ready) {
			if (state.armed && !state.playing) previewFromSliders();
			if (state.playing) integrate(delta);
			else dynamicGroup.rotation.z = state.theta;
			updateReadouts();
		}
		controls.update();
		renderer.render(scene, camera);
	}

	requestAnimationFrame(animate);
	loadConfig();

	async function loadConfig() {
		try {
			const response = await fetch('/data/pendulum.json');
			if (!response.ok) throw new Error(`No se pudo leer pendulum.json (${response.status})`);
			const config = await response.json();
			console.log('PHYLO Péndulo — parámetros cargados desde /data/pendulum.json');
			console.log(config);

			defaults.L = clamp(finite(config.L, 0.8), LENGTH_MIN, LENGTH_MAX);
			defaults.m = finite(config.m, 0.05);
			defaults.g = finite(config.g, 9.81);
			defaults.theta0 = clamp(finite(config.theta0, 40), THETA_MIN, THETA_MAX);
			state.L = defaults.L;
			state.m = defaults.m;
			state.g = defaults.g;
			state.theta0 = THREE.MathUtils.degToRad(defaults.theta0);
			state.theta = state.theta0;
			lengthInput.value = defaults.L.toFixed(2);
			thetaInput.value = String(Math.round(defaults.theta0));
			updateSliderLabels();
			massOutput.textContent = `${format(state.m, 3)} kg`;
			gOutput.textContent = `${format(state.g, 2)} m/s²`;

			buildRig();
			updateEnergyScale();
			frameCamera();
			state.ready = true;
			state.armed = true;
			updateReadouts();
			setStatus('Listo. Pulsa Soltar.');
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
