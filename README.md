# MINI OZ render demos

This repository contains five separate visual versions of the MINI OZ world. The gallery is the site homepage, so it can be hosted as a static site (for example, GitHub Pages) and each **Open demo** button launches the runnable app page.

| Demo | Look | Folder |
|---|---|---|
| 1. Sunlit Canopy | forest gold, soft pastel rays, drifting motes | `OZ_demo_01_sunlit_canopy` |
| 2. Celestial Drift | blue twilight, violet nebula haze, cool shafts | `OZ_demo_02_celestial_drift` |
| 3. Opal Mist | pearl lavender fog, pink and lilac glow | `OZ_demo_03_opal_mist` |
| 4. Aurora Lagoon | aquamarine atmosphere, mint and cyan rays | `OZ_demo_04_aurora_lagoon` |
| 5. Golden Hour | peach sunset haze, amber shafts, glowing dust | `OZ_demo_05_golden_hour` |

The original project at `C:\Users\0103r\Desktop\OZ_space` has not been changed. These demo copies use its browser-safe Supabase publishable key from `config.js`; no service-role or secret key is included.

## Run locally

From this folder, run `python -m http.server 5173`, then open `http://localhost:5173/`. The app uses browser ES modules, so it needs an HTTP server instead of opening its HTML with `file://`.

## Host as a static site

Host the repository root as a static site. `index.html` is the gallery homepage and the five demo folders are linked from it.
