# Terminal browser renderer

`BrowserPreview` displays the native terminal cell grid as text in the game's DOS font. Adjacent cells with the same foreground and background share one span; rows use normal newlines. The font's private control glyphs are restored after native Unicode projection. This keeps selection and copying ordinary text without a DOM element or SVG for each cell.

The clock, screen projection and keyboard handler are shared with the terminal client. During play, the solo preview redraws when the simulation commits a change. A network preview redraws on each animation frame to show local motion between updates.

The default preview lets its parent control focus and visibility. Pausing releases movement and stops the solo simulation. Multiplayer keeps drawing the shared world behind the pause screen. `interactiveSession` enables the native pause menu, save actions and browser deactivation handling through the shared world context. Recognized game keys prevent browser scrolling; browser shortcuts remain available. Clicking a quick slot sends its number through the native input handler. Browser movement remains held until its keyup event; the native terminal's inferred 100 ms release is disabled. Losing focus, pausing and unmounting still release movement immediately.

`sceneOnly` projects the world without HUD or pause chrome for compact renderer comparisons. It reuses the same clock, text runs and native sprite projection.
