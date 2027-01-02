# Region restore

A client owns one live ECS. A confirmed view contains plain records. [Write tracking](../changes.md) identifies which components changed during local simulation. Each pending input keeps a checkpoint of those changes, the input state and the clock.

Correction restores the affected records in place. It rebuilds occupancy and turn cursors and advances pending input before updating motion. Existing entities keep their identity. Only the final pose reaches the renderer.
