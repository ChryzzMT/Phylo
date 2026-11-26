# Astro Starter Kit: Minimal

```sh
npm create astro@latest -- --template minimal
```

> 🧑‍🚀 **Seasoned astronaut?** Delete this file. Have fun!

## 🚀 Project Structure

Inside of your Astro project, you'll see the following folders and files:

```text
/
├── public/
├── src/
│   └── pages/
│       └── index.astro
└── package.json
```

Astro looks for `.astro` or `.md` files in the `src/pages/` directory. Each page is exposed as a route based on its file name.

There's nothing special about `src/components/`, but that's where we like to put any Astro/React/Vue/Svelte/Preact components.

Any static assets, like images, can be placed in the `public/` directory.

## 🧞 Commands

All commands are run from the root of the project, from a terminal:

| Command                   | Action                                           |
| :------------------------ | :----------------------------------------------- |
| `npm install`             | Installs dependencies                            |
| `npm run dev`             | Starts local dev server at `localhost:4321`      |
| `npm run build`           | Build your production site to `./dist/`          |
| `npm run preview`         | Preview your build locally, before deploying     |
| `npm run astro ...`       | Run CLI commands like `astro add`, `astro check` |
| `npm run astro -- --help` | Get help using the Astro CLI                     |

## Simuladores

With the dev server running, open a laboratory page and scroll to the simulator. Each one prints its JSON parameters in the browser console. Distances in the 3D scene are meters (1 unit = 1 m).

| Route | Data | What moves |
| :---- | :--- | :--------- |
| `/laboratories/mruv` | `public/data/mruv.json` | Cart along the rail, `x = x0 + v0*t + 0.5*a*t*t` |
| `/laboratories/statics` | `public/data/statics.json` | Three pulleys, the center ring, and the force arrows |
| `/laboratories/pendulum` | `public/data/pendulum.json` | Rigid arm and yellow bob, `θ'' = -(g/L)*sin(θ)` |

### MRUV model

To rebuild the rail GLB from the original binary STL (millimeters):

```sh
python3 scripts/convert-riel-stl.py ruta/Riel_y_carrito_v2.stl public/models/riel-y-carrito.glb
```

The script needs Python packages `trimesh`, `numpy`, `scipy`, and `fast-simplification`. It welds the STL, keeps the cart as its own mesh, decimates the dense bodies, and writes the model in meters.

### Force table

`public/models/mesa-fuerzas.glb` is prepared from the supplied SketchUp export (`mesa-fuerzas.glb`, written by THREE.GLTFExporter). The script scales the protractor to a 0.45 m diameter, puts the feet on y = 0, centers the disc, and turns the printed 0° mark onto +X. Nodes:

* `mesa` — disc, legs (static)
* `anillo` — center ring
* `polea-1`, `polea-2`, `polea-3` — pulley, hanger, and cord, parked at 0° so the page can set `rotation.y` from the slider

```sh
python3 scripts/prepare-mesa-fuerzas.py ruta/mesa-fuerzas.glb public/models/mesa-fuerzas.glb
```

Requires Python package `numpy`.

### Pendulum

The stand (base, post, black arc, arm, yellow sphere) is built in `src/scripts/pendulum-simulator.js`. No GLB is loaded.

The Sketchfab model “CONSERVACIÓN DE LA ENERGÍA” by jesusExebio (CC-BY-4.0, https://sketchfab.com/3d-models/conservacion-de-la-energia-44e9454ee7244d95a7650e27ad1e4db4) is a ramp with a free ball, not this stand, so it is not part of the site and the page does not carry that credit.

## 👀 Want to learn more?

Feel free to check [our documentation](https://docs.astro.build) or jump into our [Discord server](https://astro.build/chat).
