# Checkpoint comparison

The server replay test takes a full snapshot with `host.save()` and independently captures the same world through the [save journal](../engine/journal.md). The full snapshot copies terrain and component data so the host can keep playing. The test serializes the journal pages, restores the [save graph](../engine/saveGraph.md) and compares the results after a clean save and again after an incremental save. It checks that the reader rejects a missing parent or a repeated segment.

The test then runs the next hundred inputs on the original host and both restored hosts. [Command replay](replay.md) reports the first difference. Journal tests also check shared records, cycles, infinite values, entity order and edits during a save.
