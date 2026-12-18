# Structure Media

The Wood House uses Earth Town’s wave function collapse rules with a fixed door and an empty perimeter. The Desert Fort and Igloo use the island’s building generators.

The native assignBuilding helper finds the connected facade and door. worldRows renders the exterior and passes the native inside flag to getSegments for the corresponding interior sprites. The snapshots are cached for the page lifetime. Portal and Lever specimens use their actual createCell factories; neither has an ATTACKABLE component.
