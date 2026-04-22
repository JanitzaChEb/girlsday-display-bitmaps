# Girls' Day Animations Generator

Small browser-based tool for preparing 128x64 SSD1306/OLED animation frames from hand-drawn images.

The app lets students:

- upload drawings for different emotions
- crop the relevant area
- tune bitmap conversion with a threshold slider
- preview the generated OLED frames
- copy Arduino-compatible animation code
- open an email draft with the generated export

The interface text is currently in German.

## Project Structure

- [index.html](/home/christiana/Documents/fi/girls-day-animationsgenerator/index.html)
- [styles.css](/home/christiana/Documents/fi/girls-day-animationsgenerator/styles.css)
- [app.js](/home/christiana/Documents/fi/girls-day-animationsgenerator/app.js)

This is a plain frontend app with no build step and no external dependencies.

## Run Locally

Open `index.html` in a modern browser.

If you prefer serving it over HTTP locally, for example:

```bash
python3 -m http.server
```

Then open `http://localhost:8000`.

## How It Works

The tool expects at least one frame for each of these emotions:

- `traurig`
- `neutral`
- `zufrieden`
- `lachen`
- `schlaeft`

Workflow:

1. Enter the student's name.
2. Add one or more images per emotion.
3. Crop the drawing and adjust threshold/inversion.
4. Review the OLED preview.
5. Open the generated code or use the save action to prepare an email draft.

Each processed frame is normalized to `128x64` and converted into a monochrome byte array suitable for Arduino-style bitmap data.

## Export Behavior

`Generierten Code anzeigen` opens a modal with generated C++ code including:

- `PROGMEM` bitmap arrays for each frame
- animation frame lists per emotion
- `Animation` structs with per-emotion delays
- `animationFuerEmotion(Emotion e)` switch logic

If an emotion has no frames yet, the generator still outputs a fallback empty bitmap for that emotion.

`Speichern` does not write a file. It opens the default mail client through a `mailto:` link and inserts:

- student name
- frame counts per emotion
- completeness status
- generated code

The destination email is currently configured in [app.js](/home/christiana/Documents/fi/girls-day-animationsgenerator/app.js) as a placeholder:

```js
destinationEmail: "smartplant-animations@example.com"
```

## Persistence

App state is stored in the browser via `localStorage`, including:

- student name
- selected emotion
- processed frames and previews

Stored state uses the key:

```txt
smartplant-animation-generator-state-v1
```

## Notes

- Clipboard copy depends on browser support for `navigator.clipboard`.
- The save/export flow depends on a configured local mail client.
- There is currently no backend, file upload service, or automatic file export.
