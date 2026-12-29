# Models of the maps

> Retired from the site (plan 2026-12-28): the pages draw every map from the flat minimap and do not load these files.
> They are kept, not deleted; the owner decides later whether to remove them.

We made these pictures for this project after the maps of VALORANT, in Blender. The paths and walls follow Riot's
minimaps, the floor heights Riot's public list of map areas (both from valorant-api.com); buildings, materials and plants
are our own and only follow the look of Riot's public pictures. No GRID data, no game files, no parts of pictures and no
logos were used. Roofs over the paths are left out and walls are cut 1.5 m above the floor beside them, so that every
path can be seen.

The maps belong to Riot Games, so these pictures are not covered by this repository's MIT licence. Use them only for
non-commercial fan projects under Riot's ["Legal Jibber Jabber" policy](https://www.riotgames.com/en/legal).

| File | What it is |
|---|---|
| `<map>.webp` | the whole model, 2000 x 1400 px |
| `close/<map>.webp` | the same picture, 4096 x 2867 px, for the close-up of a habit |
| `close/<map>.json` | the floor of every map and, where there is a picture, what stands on it |
| `areas.json` | the named areas of all thirteen maps: the names, a place to write each, and a grid of 256 x 256 cells that says which area every place belongs to |

`web/src/path/models.json` belongs to the pictures and is written together with them: the camera, the island's place on
the picture, the middle of each plant zone, and the height of the free floor that can be seen. `web/src/path/models.ts`
says how to read it. `web/tests/model-corners.json` holds up to 20 corners of each map as they were measured on the
picture: a small ball was put on each corner in Blender and looked for on the picture. `npm test` checks that the page's
own sum finds them.

`close/<map>.json` is read by `web/src/path/close.ts`: `camera` (as in `models.json`), `low` and `floor` (the height of the
floor in 256 x 256 cells, also behind a wall), `boxes` (the outline and the height of everything one can stand on),
`letters` (the site letters painted on the floor) and `names` (where the name of each area stands on the whole map, in the
order of `areas.json`). A map without a picture for the close-up has only `low` and `floor`: there the page shows Riot's
minimap enlarged. Corrode and Icebox still have the older picture of the whole map and none for the close-up.

`areas.json` is written by `pipeline/build_map_areas.py` from Riot's minimaps and the middles and borders in
`pipeline/map_areas.json`. The names are Riot's. `runs` holds the grid row by row as pairs: the index of a name, and how
many cells it goes on. `metres` is the width of the whole minimap.
