# Sounds

Lists the game's native sound preset methods from `soundPresets`. Each button resumes the shared audio context during the press and calls `play` with its default options. The game reuses synthesized samples in the current session. Leaving or hiding the page silences them.

Each sound row uses an existing game sprite and links its label to the related item, entity or feature. Direct projectiles use their native particle templates rather than invented inventory items.
