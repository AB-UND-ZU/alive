# Music mixer

The [Music page](content/music.md) auditions Alive’s soundtrack. Each FLAC is rendered from the [game score](../game/music/player.md) and contains one layer with its associated overtones and stereo echoes. The scene backing frame auditions the five location and encounter tracks. The terrain frame includes the three building piano cues. Drums are grouped with terrain or mobs. Boss health and the hero's heartbeat have separate frames.

All loops last 22.4 seconds. Layers join at the current audio clock modulo that duration. The page fetches enabled layers after Play, uses the browser's HTTP cache for the versioned files, and keeps decoded samples while the page is open. Stop, hiding the tab and navigation release the playback context. Leaving the page also releases the decoded samples.
