# NAUT — A Living Weather Atlas

An interactive living weather atlas combining a real-time globe and explorable 3D place capsules powered by real weather and geo data.

## Version
1.2 SS

## About
NAUT renders a living planet — a rotating globe driven by live solar positioning and weather, alongside explorable "place capsules" that recreate real locations in 3D with procedural terrain, vegetation, atmosphere, and precipitation.

## Tech Stack
- React 18 + TypeScript
- Vite
- Three.js / react-three-fiber / drei
- Tailwind CSS
- TopoJSON world-atlas

## Getting Started

```bash
npm install
npm run dev
```

Build for production:

```bash
npm run build
npm run preview
```

## Features
- Realistic globe with live lighting and atmosphere
- Procedural terrain & PBR textures
- Real-time weather and solar ephemeris
- OSM walkable world explorer
- Ambient audio engine
- Real-time ISS (USOS, NORAD 25544) live tracking (`wheretheiss.at` SGP4 + TLE propagation), 1:1 metric zero-G interior with 7-window Cupola & hull collision, and 2-hatch Quest Joint Airlock EVA spacewalk (`[E]`)
- Place capsules: Bruny Island, Lauterbrunnen, Shirakawa-go, Taos, Cazin (powered by VISIONS)

## License
Private project.
