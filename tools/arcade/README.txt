ThreeFold Arcade
================

Five playable games built with ThreeFold and Defold. All the game files,
fonts and artwork are included. The launcher lists controls for each game.

Play locally
------------

Extract the folder. Open a terminal in the directory with this README and
index.html. If Python 3 is available, start a local server with

    python3 -m http.server 8000 --bind 127.0.0.1

On Windows you can use

    py -3 -m http.server 8000 --bind 127.0.0.1

Open http://127.0.0.1:8000/ in a WebGL 2 browser. Stop the server with Ctrl+C.
You can also use a local static web server that serves .wasm as application/wasm.
The HTML5 builds need HTTP to load the game data.

Pick a game
-----------

Bellwether     Read the work order, restore the radio and file the report.
Orchard Line   Dig out the tracks and deliver apples from the orchard.
Pixel Vale     Fight your way across the broken bridge and open the seal.
After Hours    Link flips, grinds and manuals in a 90-second rooftop run.
Last Stop      Hold off two waves and resupply between them.

Use All games to return to the menu. Press Escape to leave full screen.
Open Controller guide under any game for the button layout. Use a controller
with the browser's standard mapping and press a button to connect.
After Hours, Pixel Vale and Last Stop pause if the controller disconnects or the window
loses focus during play. Tap the icon or press P or Start to pause.
Tap the center prompt or press P or Start to resume.
Orchard Line and After Hours save progress locally. Return with the same
browser and address to resume. F restarts either game. After Hours keeps
your best score. Use H to hide the score and controls while you record.

Credits
-------

ThreeFold by SoFriendly. See credits/ThreeFold.txt for the SDK license.
Game runtime by the Defold Foundation. See https://defold.com/
Geist fonts by The Geist Project Authors. See fonts/OFL.txt.
See credits/ for the original artwork, synthesized sounds and ElevenLabs effects.
