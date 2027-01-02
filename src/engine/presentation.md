# Presentation sequences

The [client simulation](network/replica.md) advances gameplay on the same deadlines as the host. At paint time, [effect callbacks](network/presentation.md) build local particles from start times, initial arguments and the latest state. They can draw a spell without applying its damage again.

Dialogs, discovery markers and interaction prompts use the current character's view. The server decides shared consequences, including changes to shop stock and forging results.
