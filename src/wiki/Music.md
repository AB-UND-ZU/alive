# Music mixer

The [Music page](../../wiki/music.md) auditions Copper Tracks. Each FLAC is rendered from the [game score](../game/music/player.md) and contains one layer with its associated overtones and stereo echoes. Labels describe the in-game triggers, with drums grouped with terrain or mobs and separate frames for boss health and the hero's heartbeat.

All loops last 22.4 seconds. Layers join at the current audio clock modulo that duration. The page loads only enabled layers after Play and releases the playback context on Stop, hidden tabs and navigation.
