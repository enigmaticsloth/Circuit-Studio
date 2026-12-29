# Project files and PCB workflow

## What to save

Use **Save** or ⌘S to keep your complete design in a `.cstudio` file. Use **Save As** to make a separate copy. The Mac app registers only its own extension. You can still open older Circuit Studio JSON files and save a new project without overwriting the original.

The file contains UTF-8 JSON with an application identifier (`circuit-studio`) and a version number.

- **Version 1** stores part types, properties, coordinates, rotations, wire endpoints, colors, bends, routing details, solder bridges, and the sketch.
- **Version 2** adds a PCB layout with board dimensions, component placement, rotation, and bottom tracks. Each track stores two pin IDs, a width, and optional bends in millimeters. The version changes when a layout is saved so older apps can reject a file they cannot preserve.

Draft recovery, undo history, and appearance preferences are separate. Opening an invalid or unknown version leaves the active project intact.

## Exchange formats

Choose **Import** to select an external file. Review the conversion summary before replacing your current design. Importing a design creates an unsaved project. Importing just an Arduino sketch replaces the code and keeps the circuit. Imported code runs only when you start simulation.

| Format | Import | Export and limits |
| --- | --- | --- |
| [Arduino](https://docs.arduino.cc/arduino-cli/sketch-specification/) | One `.ino` sketch | **Arduino Sketch** writes the editor contents to `sketch.ino`. Other source files and libraries are separate |
| [Wokwi](https://docs.wokwi.com/diagram-format) | Select `diagram.json`, optionally together with one `.ino`, or open a ZIP with those files | Export the diagram alone or a ZIP with the sketch. Supported parts include Uno, Mega, Nano, breadboards, resistors, LEDs, I²C displays, and the membrane keypad. Curves are simplified and some modules have no equivalent |
| [Fritzing](https://github.com/fritzing/fritzing-app/wiki/2.2-Sketch-file-format) | Read recognized parts, breadboard connections, and an available Arduino sketch from `.fzz` | Export `.fzz` with explicit pin connections and the sketch. Some parts include custom graphics and symbols. The PCB layout and simulation models stay in Circuit Studio |
| [EasyEDA Standard](https://docs.easyeda.com/en/DocumentFormat/EasyEDA-Format-Standard/) | Import a single schematic sheet from JSON. Parts are rearranged using pin connectivity. Check polarity and skipped symbols | Export a single editable schematic sheet with net labels. The file excludes board footprints, physical breadboard placement, and code. EasyEDA Pro and PCB files are unsupported |
| [KiCad 9](https://docs.kicad.org/9.0/en/kicad/kicad.html) | Export only | Choose **KiCad Project** and unzip the archive before opening `circuit.kicad_pro`. It includes a schematic and symbol library. A saved PCB layout adds a board file and matching footprint library. Standalone `.kicad_sch` and `.net` files are also available |
| Fabrication | Export only | Five Gerber layers and an Excellon drill file are available after basic layout checks pass |

Review conversion warnings before continuing. ZIP and FZZ files are limited to 1,024 entries and 48 MB each for packed and unpacked data. Keep a native project for further edits.

## From breadboard to PCB

1. Open a design and choose **Schematic / PCB → PCB Layout**. The editor derives nets from wires, pin contacts, and breadboard rails. The breadboard itself is omitted. The two sides of a resistor remain separate.
2. Set board dimensions and track width in millimeters. In **Place**, drag parts and press R to rotate. A white ring identifies the first pad. Select a component to inspect its pins and nets.
3. If a module has no verified footprint, review each pin before choosing **Use external header**. This substitutes a single row of 2.54 mm pins for connecting the module externally. It may differ from the module's own hole pattern. Check mechanical fit, socket height, mounting holes, and orientation against the actual parts.
4. In **Route**, click a pad, add bends by clicking empty space, then select a second pad on the same net. Esc cancels. Delete removes the last bend. To remove a finished track, select it in **Place** and press Delete.
5. **Auto-route** keeps existing copper and attempts up to 256 missing connections per run. If a connection remains unrouted, adjust placement or track width and try again, or route it manually. Moving a part updates the endpoints while preserving the existing bends.
6. After editing the source circuit, check for tracks that have lost their original connections. Remove invalid tracks and reroute as needed. Select **Done** to keep the layout, then save your project. To continue in another editor, export a **KiCad Project**.
7. **Export Gerbers** checks connection completeness, pad and track clearance, board edges, invalid endpoints, and simplified footprint overlap. This version supports a rectangular two-layer board, plated through holes, round pads, and bottom-layer routing. Minimum clearance is 0.2 mm and the copper-to-edge gap is 0.5 mm. Vias, copper pours, silkscreen, paste stencils, and surface-mount footprints are outside this editor's scope.

Before fabrication, inspect both copper layers, mask openings, dimensions, hole positions, and drill sizes in a viewer. Verify current capacity, components, and the manufacturer's rules separately. Basic geometry checks cannot establish electrical performance or production readiness.

## Validation

KiCad 9.0.2 CLI tests cover schematic readability, netlist mapping, ERC, DRC, schematic parity, Gerber geometry, and drill alignment. Symbols use passive pins. A standalone schematic may show a library warning without its project library.

Fritzing 1.0.3 tests cover example imports, pin identifiers, and rotated endpoints. The exported Blink project was also opened in Fritzing. Projects containing unsupported custom parts may import only partially.

Wokwi and EasyEDA were tested locally with sample files and connectivity comparisons. The generated files have not been uploaded to those services or sent for manufacturing.
