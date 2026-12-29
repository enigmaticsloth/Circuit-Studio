# Circuit Studio

**Our goal is to make it easy for anyone to build and test circuits.**

Draw a circuit on a virtual breadboard, run an Arduino sketch, and see what changes when you adjust the code or wiring. You can try your first idea offline, without a physical board, an account, or a separate Arduino installation.

**[Download Circuit Studio 1.1.1](https://github.com/enigmaticsloth/Circuit-Studio/releases/tag/v1.1.1)** · [Mac app (Apple silicon, macOS 12+)][mac-zip] · [Browser version (Windows, Linux, Mac)][web-zip]

[mac-zip]: https://github.com/enigmaticsloth/Circuit-Studio/releases/download/v1.1.1/Circuit-Studio-macOS-arm64.zip
[web-zip]: https://github.com/enigmaticsloth/Circuit-Studio/releases/download/v1.1.1/Circuit-Studio-Web.zip

[![Circuit Studio demo showing the Blink circuit, an Arduino sketch change, and automatic PCB routing](docs/demo.webp)](Circuit%20Studio%20Demo.mp4)

[Watch the 38-second demo in 1080p](Circuit%20Studio%20Demo.mp4) · [Download the source code](https://github.com/enigmaticsloth/Circuit-Studio/archive/refs/heads/main.zip)

## Open Circuit Studio

- **Mac app** — On an Apple silicon Mac running macOS 12 or later, unzip the [Mac download][mac-zip] and open `Circuit Studio.app`. The app is ad hoc signed and has not been notarized by Apple. If macOS blocks it, use the browser version.
- **Desktop browser** — Extract the [web ZIP][web-zip] and open `circuit-studio/index.html`. Keep the folder together so the browser can load the scripts and styles.

If you downloaded the source code, open [circuit-studio/index.html](circuit-studio/index.html) locally or [build the Mac app](#build-the-macos-app).

## Make an LED blink

1. Open Circuit Studio using either [download](#open-circuit-studio).
2. Select **Open Blink example** on the blank canvas. The example connects an Arduino Uno to a red LED through a 220 Ω resistor.
3. Click **Run**. At 1× speed, the red LED and the Uno’s yellow **L** light turn on for half a second and off for half a second.
4. Click **Stop** and open **Code & Run**. Change **both** `delay(500)` calls to `delay(250)`. Click **Run** again. The LEDs now blink twice as fast.
5. Click **Stop**, then **Save**. Name your project `FastBlink.cstudio` so you can reopen it and keep experimenting.

To explore the same circuit as a printed circuit board, use **Open** to load [Blink.cstudio](circuit-studio/examples/Blink.cstudio). Choose **Schematic / PCB → PCB Layout** to see how three copper tracks connect the parts.

## Build your own circuit

| To do this | Try this |
| --- | --- |
| Place a component | Search **Parts** and drag a part onto the canvas. Place its pins over breadboard holes. |
| Connect two pins | Click one pin, then the other. Hover over a pin to highlight everything connected to it. |
| Adjust a wire | Drag the wire to bend it, or choose **Tidy Wires** to route around parts. |
| Change a value | Select a part and edit **Properties**. You can enter values such as `4k7` or `100nF`. |
| Move around | Scroll to pan. Hold ⌘ or Ctrl while scrolling to zoom. Shift-drag to select several parts. |
| Rotate or remove a part | Select it and press **R** or **Delete**. |
| Test a sketch | Choose an example in **Code & Run** or use **Import .ino**. Watch **Serial Monitor** for messages from your sketch. |

The simulator supports the Uno, Mega 2560, and Nano V3. Try the LCD, keypad, pressure sensor, or motor examples with the corresponding parts. During a run, you can change supported sensor inputs in **Properties**. Turn off **Auto power** to check the supply wiring for the pressure sensor and motor driver.

Circuit Studio simulates a subset of Arduino C/C++, including digital and analog I/O, PWM, timing, and serial communication. Interrupts, EEPROM, SPI, and cycle-accurate timing are outside its scope. Review imported sketches before running them and verify the design on hardware.

## Save, recover, and share

A **`.cstudio`** file keeps the wiring, component settings, sketch, and any saved PCB layout together. Use **Save As** to keep a second version. Older Circuit Studio JSON projects open in the editor and save to a new `.cstudio` file.

Each launch starts with a blank canvas. If a draft is available, choose **Recover Draft** to restore it. The Mac app stores drafts in `~/Library/Application Support/Circuit Studio/`. The browser uses local storage. If your browser saves by downloading a file, check that the download finished before closing the tab.

| Workflow | Supported formats |
| --- | --- |
| Import and export | Arduino sketches, Wokwi diagrams and projects, Fritzing sketches, and single-sheet EasyEDA Standard schematics |
| Continue in KiCad 9 | Export a project, schematic, or netlist. A project can include your saved PCB layout. |
| Share a picture | Export SVG or PNG, or choose **Capture View** to show the current simulation. |
| Prepare a board | Export Gerber layers and an Excellon drill file after layout checks pass. |

Keep the original `.cstudio` file when converting designs. Other tools may omit parts, code, or placement. The PCB editor supports through-hole parts and bottom-layer routing. Check footprints, drill sizes, and clearances before ordering a board. See the [file formats and PCB guide](circuit-studio/FORMATS.md) for conversion limits and routing instructions.

## Development

The web app uses HTML, CSS, and JavaScript. Open [index.html](circuit-studio/index.html) directly to try changes. The macOS app uses Swift and WKWebView and bundles its own copy of the web files.

Run the commands below from the folder containing this README.

### Build the macOS app

Install Xcode or the Xcode Command Line Tools, then run the build script.

```sh
bash circuit-studio/app/build-macos.sh
```

The script builds for the current Mac’s architecture, creates the icons, signs the bundle locally, and verifies it before replacing `Circuit Studio.app`.

### Run the tests

The tests use Node.js and jsdom. These dependencies are only needed for development.

```sh
npm install --prefix circuit-studio/tests --no-save --no-package-lock jsdom@26.1.0
node --test circuit-studio/tests/*.cjs
```

Integration tests that need KiCad or Fritzing skip when the corresponding local tools are unavailable. Set `KICAD_CLI` to use a different KiCad CLI executable.

## License

Circuit Studio is licensed under the [GNU Affero General Public License v3.0](LICENSE).

The bundled pako 2.1.0 library handles offline ZIP compression and extraction. Its [MIT and zlib notices](circuit-studio/js/vendor/pako.LICENSE.txt) are included with the library.
