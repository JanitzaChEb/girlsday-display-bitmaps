# AGENTS.md

## Project Goal
Build a **mobile-friendly web app** for **student interns** to prepare **SSD1306 animations** for a **plant sensor** display.

The app should help interns import simple line-drawing images, crop them, convert them into monochrome SSD1306-compatible frames, preview animations, and generate code in the same style as the provided example file.

A **mockup** and an **example code file** already exist in this folder. Use them as reference for:
- layout and interaction details from the mockup
- variable names, naming conventions, file structure, and code style from the example code

If anything in this file conflicts with the mockup or example code, prefer:
1. **example code conventions** for generated code structure and naming
2. **mockup** for visual/UI decisions
3. this document for feature scope and product behavior

---

## Target Users
The primary users are **student interns** with limited embedded/UI experience.

The app must therefore be:
- simple to understand
- forgiving in the workflow
- usable on **mobile devices**
- optimized for quick experimentation
- explicit in labels and actions

Avoid overly technical UX. Keep terms beginner-friendly where possible, while still generating clean developer-oriented output.

---

## Core Product Requirements

### 1) Emotion-based animation workflow
There is a **fixed array of emotions**.
Each emotion must have **at least one frame**.

Examples of emotions might be things like:
- happy
- thirsty
- sleepy
- alert
- sad

Do **not** make emotions user-configurable unless the existing files clearly already do that.
The emotion list should be defined in code as a fixed source of truth.

Each emotion contains:
- an identifier/key
- a display label
- one or more frames

Students should be able to manage frames for each emotion independently.

---

### 2) Upload + crop flow
Users should be able to upload **photos/images of simple line drawings**.

After selecting an image:
- open a **popup/modal crop editor**
- allow the user to crop the relevant drawing region
- confirm or cancel the crop

The crop flow should be easy to use on mobile:
- large touch targets
- visible confirm/cancel buttons
- responsive modal layout
- image constrained to viewport without breaking usability

After crop confirmation, the app should automatically process the image.

---

### 3) Automatic image conversion pipeline
After cropping, the image must automatically be transformed into an SSD1306-suitable frame.

Processing rules:
- resize the cropped image to a **maximum resolution of 128x64**
- preserve aspect ratio
- fit the drawing cleanly into the SSD1306 canvas
- convert to **monochrome bitmap**
- apply a **threshold/bitmap modifier** so the final image is readable on a 1-bit OLED

Implementation details are up to Codex, but the output should be visually appropriate for an SSD1306 display.

Recommended behavior:
- use a white/black preview matching the OLED look
- allow the threshold/bitmap result to be deterministic and consistent
- prefer clear edges over grayscale detail
- simple line drawings should remain legible after conversion

Optional but welcome if easy to implement:
- threshold slider
- invert toggle
- fit/fill toggle

However, these are secondary. The baseline requirement is automatic processing after crop.

---

### 4) Main page behavior
On the main page, for the selected emotion, show:
- previews/thumbnails of the processed cropped images (frames)
- an **X button** on each preview to delete that frame

If the current emotion has **at least one frame**, also display:
- a **GIF-style preview** (looping animation preview in the browser)

The preview should help interns quickly validate the animation sequence.

Recommended animation preview behavior:
- loop continuously
- modest default frame rate
- clearly visible on mobile
- reflect frame order accurately

Also include:
- a button to **preview the generated code**
- a **text input** for the student to write their name

The name should be included in the generated/exported result in a sensible way, for example as metadata, comment header, or email content.

---

### 5) Generated code preview
The app must generate code based on the processed frames.

Use the provided **example code file** as the canonical reference for:
- variable names
- array names
- struct layout
- formatting style
- code organization
- comments/header style if present

The generated code preview should:
- be readable on desktop and mobile
- be copyable
- use the same naming style as the example file
- reflect the fixed emotion structure
- include all currently defined frames

If there are no valid frames across required emotions, clearly show what is missing.

Do not invent a completely different output format if the example code implies a specific one.

---

### 6) Save behavior
There should be a **Save** button.

When pressed, the app should send an email to a **fixed email address** that will be provided later.

Implement this so the destination address is stored in configuration, not hardcoded deep in UI logic.

The save/email action should include enough information to be useful, ideally:
- student name
- generated code
- possibly a compact summary of emotions and frame counts

If attaching generated files is practical, that is acceptable. If not, include the generated code in the email body or as a text payload handled by the chosen backend/service.

Important:
- do not block implementation on the email address not being present yet
- define a clear placeholder config value
- keep the save flow easy for interns

Also provide:
- success feedback
- error feedback
- disabled/loading state during submission

---

## Technology Guidance
Technology choice is up to Codex, but the result must be a **web app** and must be **usable on mobile devices**.

Preferred characteristics:
- responsive layout
- touch-friendly interactions
- client-side image processing where possible
- maintainable code structure
- straightforward local development

A modern frontend stack is acceptable. Examples include React-based solutions, but the exact choice is open.

Recommended architecture:
- frontend web UI for upload/crop/preview/code generation
- lightweight backend or serverless function for email sending if needed

If a fully client-side solution is chosen for most features, that is fine, but email sending may require a backend/service to avoid exposing secrets.

---

## UX Expectations
The UI should feel simple and task-oriented.

Suggested sections:
1. student name
2. emotion selector
3. upload/add frame
4. frame thumbnails with delete actions
5. animation preview
6. generated code preview
7. save/send action

Design priorities:
- mobile-first responsive layout
- clear labels
- minimal clutter
- obvious next action
- accessible button sizes
- fast feedback after upload/crop/delete

Avoid complex dashboard-style UI.

---

## Data Model Expectations
Use a simple internal model.

Suggested shape:
- `studentName`
- `emotions[]`
  - `id`
  - `label`
  - `frames[]`
    - original file metadata if needed
    - cropped image data
    - processed monochrome bitmap data
    - preview URL/data
    - generated byte array / code fragment if useful

Keep frame ordering explicit and stable.

Deleting a frame should immediately update:
- thumbnails
- animation preview
- generated code preview

---

## Image Processing Expectations
The generated SSD1306-compatible output should be implementation-ready, not just visual.

Expected processing stages:
1. load uploaded image
2. crop in modal
3. resize to fit within 128x64
4. render to canvas
5. apply grayscale + threshold to 1-bit output
6. produce preview image
7. produce bitmap/code data matching the example file format

Focus on correctness and legibility rather than fancy filters.

---

## Code Generation Expectations
Generated output should mirror the example code’s structure as closely as practical.

This may include:
- `const` arrays / `PROGMEM` style definitions
- emotion frame arrays
- frame count metadata
- animation mapping tables
- comments or metadata header with student name

Use the example file for exact conventions.
Do not rename concepts arbitrarily if the example already establishes a pattern.

---

## Validation Rules
At minimum, validate:
- student name is present before save
- each required emotion has at least one frame before final save/export
- uploaded files are image types
- crop result is valid

Show friendly validation messages.

---

## Error Handling
Handle these gracefully:
- unsupported file type
- crop canceled
- image processing failure
- email sending failure
- empty required emotion

The app should never silently fail.

---

## Non-Goals
Unless the existing files strongly suggest otherwise, do **not** spend time on:
- user accounts/authentication
- cloud project management features
- multi-user collaboration
- custom emotion creation
- advanced art tools
- full image editor features beyond crop and automatic conversion

This tool is for quick preparation of SSD1306 animation assets.

---

## Implementation Notes for Codex
When generating the app:
- inspect the mockup and align layout/flow with it
- inspect the example code and mirror its naming and structure in generated output
- keep the app small, practical, and easy for interns
- optimize for mobile usability
- choose libraries pragmatically if they reduce complexity, especially for image cropping
- keep secrets/config separate from UI code

If any detail is ambiguous, prefer the simplest implementation that satisfies:
- intern usability
- mobile compatibility
- SSD1306-ready output
- consistency with the provided example code

---

## Deliverable Summary
Build a mobile-friendly web app where student interns can:
- enter their name
- choose from a fixed list of emotions
- upload line-drawing images for frames
- crop images in a modal
- automatically convert them to 128x64 max monochrome SSD1306 bitmaps
- preview frame thumbnails and delete them with an X button
- see a looping animation preview when frames exist
- preview the generated code in the style of the provided example file
- save/send the result by email to a fixed configured address

The final implementation should be straightforward, robust, and easy for non-expert users.