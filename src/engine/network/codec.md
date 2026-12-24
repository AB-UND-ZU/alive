# Wire state codec

`encodeWireState` preserves shared objects, cycles, undefined, and special numbers in JSON. Repeated component field lists and long runs of consecutive cells use a compact representation. `decodeWireState` validates the graph and reconstructs the same references before a view is installed. This is the multiplayer snapshot format, not a save format. Use matching server and client builds.
