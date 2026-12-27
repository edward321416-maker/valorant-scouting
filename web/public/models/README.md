# Models of the maps

We made these pictures for this project after the maps of VALORANT, in Blender. The paths and walls follow Riot's
minimaps, the floor heights Riot's public list of map areas (both from valorant-api.com), the buildings Riot's public
overview pictures. No GRID data, no game files and no logos were used.

The maps belong to Riot Games, so these pictures are not covered by this repository's MIT licence. Use them only for
non-commercial fan projects under Riot's ["Legal Jibber Jabber" policy](https://www.riotgames.com/en/legal).

| File | What it is |
|---|---|
| `<map>.webp` | the model, 2000 x 1400 px, for the screen of one habit |
| `areas.json` | the named areas of all thirteen maps: the names, a place to write each, and a grid of 256 x 256 cells that says which area every place belongs to |

`web/src/path/models.json` belongs to the pictures and is written together with them: the camera, the island's place on
the picture, the middle of each plant zone, and the height of the free floor that can be seen. `web/src/path/models.ts`
says how to read it. `web/tests/model-corners.json` holds 20 corners of each map as they were measured on the picture;
`npm test` checks that the page's own sum finds them.

`areas.json` is written by `pipeline/build_map_areas.py` from Riot's minimaps and the middles and borders in
`pipeline/map_areas.json`. The names are Riot's. `runs` holds the grid row by row as pairs: the index of a name, and how
many cells it goes on. `metres` is the width of the whole minimap.
