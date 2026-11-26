# PHYLO

**PHYLO (Physics Learning Openware)** is an open-source educational platform that promotes hands-on science education through accessible laboratory experiences, open hardware, educational resources, and interactive web applications.

The project aims to make practical experimentation more accessible by providing reproducible laboratories built with locally available materials and openly shared documentation.

---

# Overview

PHYLO combines software, hardware, documentation, and educational content into a single platform where teachers and students can discover, build, and use practical laboratory experiences.

The platform is designed to grow over time, supporting additional laboratories, educational resources, and interactive applications while maintaining a simple and consistent user experience.

---

# Objectives

* Promote practical science education.
* Provide affordable and reproducible laboratory experiences.
* Share hardware, software, and educational resources openly.
* Encourage collaboration between educators, students, and developers.
* Build a scalable platform capable of supporting future educational projects.

---

# Repository Structure

```text
PHILO/

├── platform/          # Astro web platform
├── apps/              # Laboratory applications
├── firmware/          # Arduino and embedded software
├── hardware/          # CAD models, STL files and hardware resources
├── assets/            # Shared media resources
├── documentation/     # Product and technical documentation
├── thesis/            # Thesis-related documents
├── README.md
└── AGENTS.md
```

---

# Technologies

Current technologies used by the project include:

* Astro
* HTML5
* CSS3
* JavaScript (ES6+)
* Markdown
* Git
* GitHub

For additional technical decisions, see:

`documentation/technical/TechStack.md`

---

# Current Status

PHYLO is currently under active development.

The first release focuses on building the core platform and publishing the initial laboratory resources, including:

* Laboratory documentation
* Teacher manuals
* Student manuals
* Hardware files
* Firmware
* Interactive laboratory applications

---

# Getting Started

The web platform lives in `platform/` and is built with Astro.

```sh
cd platform
npm install
npm run dev
```

Open a laboratory and scroll to its simulator:

* [MRUV](http://localhost:4321/laboratories/mruv) — Reproducir, Pausar, and Reiniciar. Parameters load from `platform/public/data/mruv.json`.
* [Statics](http://localhost:4321/laboratories/statics) — three forces on the force table. Masses and angles load from `platform/public/data/statics.json`.
* [Pendulum](http://localhost:4321/laboratories/pendulum) — Soltar, Pausar, and Reiniciar. `L`, `m`, `theta0`, and `g` load from `platform/public/data/pendulum.json`.

Each page prints the loaded JSON in the browser console. Scene scale is 1 unit = 1 meter.

The force-table model is prepared with `platform/scripts/prepare-mesa-fuerzas.py` (see `platform/README.md`). The pendulum stand is built in the page with Three.js; it does not use an external mesh.

---

# Documentation

Project documentation is organized into two categories:

## Product Documentation

Defines the vision, objectives, and design philosophy of PHYLO.

```
documentation/product/
```

## Technical Documentation

Defines the technologies, development standards, and technical decisions used throughout the project.

```
documentation/technical/
```

---

# Contributing

Contributions are welcome.

Before implementing significant changes, contributors should review the project documentation and follow the development guidelines defined in `AGENTS.md`.

---

# License

The project license will be defined before the first public release.
