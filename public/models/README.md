# Models and animation

All assets in this folder are released under **CC0 1.0 (public domain)**, except `ual_motifect.glb` (see below).

- `ual_male.glb`, `ual_female.glb`, `ual_anims2.glb`: mannequins and animation clips from the
  **Universal Animation Library** and **Universal Animation Library 2** by Quaternius
  (https://quaternius.com). They were trimmed to the clips the game uses and meshopt-compressed.
  Licence: `LICENSE-Quaternius-UAL.txt`.
- `ual_motifect.glb`: combat and martial-arts clips (names prefixed `M_`) from the **Motifect Combat** and **Motifect Martial Arts** motion packs by Motifect (https://motifect.io), free for personal and commercial use; retargeted onto the UAL skeleton, trimmed and compressed (the raw files are not redistributed).
- `props/*.glb`: a selection from **City Props 1 (free)** by Coding Creature
  (https://www.codingcreature.com), meshopt-compressed. Licence: `props/LICENSE.txt`.
- `city/megakit.glb`: buildings, street pieces and rooftop props from the **Downtown City MegaKit (free)** by Quaternius
  (https://quaternius.com), CC0. Simplified, textures resized, meshopt-compressed. Licence: `city/LICENSE.txt`.

The game recolours the mannequins per fighter and attaches its own original armour and accessories.
- `chars/*_head.glb`: head parts (faces, eyes, hair, horns) extracted from Quaternius's *Fantasy Races* and *Bestiary* kits (Quaternius Asset License, see `chars/LICENSE.txt`), grafted onto the fighters' bodies and recoloured; not redistributed as an asset pack.
- `kit/*.glb`: bodies (`hero_m`/`hero_f`), hairstyles (`hair_*`) and outfit sets (`ranger_*`, `peasant_*`) from **Universal Base Characters** and **Modular Character Outfits – Fantasy** by Quaternius (https://quaternius.com), CC0. Textures resized to WebP, roughness maps dropped, meshopt-compressed by `tools/kit-assets.cjs`. Used by the eight designed fighters (`NEW_LOOKS` in `src/looks.ts`): meshes bind onto the fighter's UAL bones by name; outfit pieces are picked per fighter and recoloured. Licence: `kit/LICENSE.txt`.
- `golem.glb`: Basalt's body — "Golem Rock" by Oscar Creativo (free character model; credit the author). Converted from FBX: the 14 UDIM tiles packed into one atlas (colour/normal 2048, emissive 1024, WebP), meshes merged onto one skeleton, simplified to 24k triangles, meshopt-compressed. Animated at runtime by retargeting from the UAL mannequin.
- Fighter voice lines (`public/voices/`): synthesised with Piper TTS and processed per fighter; each voice model and its licence is listed in `public/voices/LICENSE.txt` (all allow commercial use; attributions in the in-game Credits, `src/credits.ts`).
