const DISPLAY_WIDTH = 128;
const DISPLAY_HEIGHT = 64;
const STORAGE_KEY = "smartplant-animation-generator-state-v1";
const MAIL_CONFIG = {
  destinationEmail: "smartplant-animations@example.com",
  subjectPrefix: "SmartPlant Animation Export",
};

const EMOTIONS = [
  { key: "sad", label: "traurig", enumName: "TRAURIG", animDelay: 250 },
  { key: "neutral", label: "neutral", enumName: "NEUTRAL", animDelay: 250 },
  { key: "happy", label: "zufrieden", enumName: "GLUECKLICH", animDelay: 200 },
  { key: "laugh", label: "lachen", enumName: "LACHT", animDelay: 150 },
  { key: "sleep", label: "schlaeft", enumName: "SCHLAEFT", animDelay: 250 },
];

const state = {
  studentName: "",
  selectedEmotionKey: EMOTIONS[0].key,
  framesByEmotion: Object.fromEntries(EMOTIONS.map((emotion) => [emotion.key, []])),
};

const elements = {
  sections: document.querySelector("#emotion-sections"),
  studentName: document.querySelector("#student-name"),
  fileInput: document.querySelector("#file-input"),
  cropModal: document.querySelector("#crop-modal"),
  cropCanvas: document.querySelector("#crop-canvas"),
  cropCloseButton: document.querySelector("#crop-close-button"),
  cropCancelButton: document.querySelector("#crop-cancel-button"),
  cropConfirmButton: document.querySelector("#crop-confirm-button"),
  cropReplaceInput: document.querySelector("#crop-replace-input"),
  thresholdSlider: document.querySelector("#threshold-slider"),
  thresholdValue: document.querySelector("#threshold-value"),
  invertCheckbox: document.querySelector("#invert-checkbox"),
  bitmapPreview: document.querySelector("#bitmap-preview"),
  codeModal: document.querySelector("#code-modal"),
  showCodeButton: document.querySelector("#show-code-button"),
  codeCloseButton: document.querySelector("#code-close-button"),
  codeDoneButton: document.querySelector("#code-done-button"),
  codeOutput: document.querySelector("#code-output"),
  codeWarning: document.querySelector("#code-warning"),
  copyCodeButton: document.querySelector("#copy-code-button"),
  animationPreview: document.querySelector("#animation-preview"),
  previewLabel: document.querySelector("#preview-label"),
  frameCount: document.querySelector("#frame-count"),
  validationState: document.querySelector("#validation-state"),
  requirementList: document.querySelector("#requirement-list"),
  saveButton: document.querySelector("#save-button"),
  saveStatus: document.querySelector("#save-status"),
};

const previewContext = elements.animationPreview.getContext("2d");
previewContext.imageSmoothingEnabled = false;
const bitmapPreviewContext = elements.bitmapPreview.getContext("2d");
bitmapPreviewContext.imageSmoothingEnabled = false;

const DEFAULT_THRESHOLD = 185;
const DEFAULT_INVERT = true;
const EMPTY_BITMAP_BYTES = new Array((DISPLAY_WIDTH * DISPLAY_HEIGHT) / 8).fill(0);

const cropState = {
  activeEmotionKey: null,
  image: null,
  imageName: "",
  rect: null,
  threshold: DEFAULT_THRESHOLD,
  invert: DEFAULT_INVERT,
  scale: 1,
  offsetX: 0,
  offsetY: 0,
  dragMode: null,
  dragHandle: null,
  pointerStart: null,
  rectStart: null,
};

let previewTimer = null;
let previewIndex = 0;

async function boot() {
  hydrateState();
  await migrateStoredFramesToDisplayFormat();
  bindEvents();
  render();
}

function generateFrameId() {
  if (window.crypto?.randomUUID) {
    return window.crypto.randomUUID();
  }

  return `frame-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function bindEvents() {
  elements.studentName.addEventListener("input", (event) => {
    state.studentName = event.target.value;
    persistState();
    render();
  });

  elements.fileInput.addEventListener("change", async (event) => {
    const file = event.target.files?.[0];
    if (!file || !cropState.activeEmotionKey) {
      return;
    }

    await openCropperForFile(file, cropState.activeEmotionKey);
    event.target.value = "";
  });

  elements.cropReplaceInput.addEventListener("change", async (event) => {
    const file = event.target.files?.[0];
    if (!file || !cropState.activeEmotionKey) {
      return;
    }

    await openCropperForFile(file, cropState.activeEmotionKey);
    event.target.value = "";
  });

  elements.thresholdSlider.addEventListener("input", (event) => {
    cropState.threshold = Number(event.target.value);
    updateThresholdLabel();
    renderCropper();
  });

  elements.invertCheckbox.addEventListener("change", (event) => {
    cropState.invert = event.target.checked;
    updateInvertCheckbox();
    renderCropper();
  });

  elements.cropCloseButton.addEventListener("click", closeCropModal);
  elements.cropCancelButton.addEventListener("click", closeCropModal);
  elements.cropConfirmButton.addEventListener("click", confirmCrop);

  elements.showCodeButton.addEventListener("click", openCodeModal);
  elements.codeCloseButton.addEventListener("click", closeCodeModal);
  elements.codeDoneButton.addEventListener("click", closeCodeModal);
  elements.copyCodeButton.addEventListener("click", copyGeneratedCode);
  elements.saveButton.addEventListener("click", handleSave);

  elements.cropModal.addEventListener("click", (event) => {
    if (event.target === elements.cropModal) {
      closeCropModal();
    }
  });

  elements.codeModal.addEventListener("click", (event) => {
    if (event.target === elements.codeModal) {
      closeCodeModal();
    }
  });

  elements.cropCanvas.addEventListener("pointerdown", handleCropPointerDown);
  elements.cropCanvas.addEventListener("pointermove", handleCropPointerMove);
  elements.cropCanvas.addEventListener("pointerup", endCropPointer);
  elements.cropCanvas.addEventListener("pointercancel", endCropPointer);
  elements.cropCanvas.addEventListener("pointerleave", handleCropPointerLeave);
  window.addEventListener("resize", renderCropper);
}

function hydrateState() {
  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (!raw) {
    return;
  }

  try {
    const saved = JSON.parse(raw);
    if (typeof saved.studentName === "string") {
      state.studentName = saved.studentName;
    }
    if (typeof saved.selectedEmotionKey === "string" && state.framesByEmotion[saved.selectedEmotionKey]) {
      state.selectedEmotionKey = saved.selectedEmotionKey;
    }

    for (const emotion of EMOTIONS) {
      const frames = saved.framesByEmotion?.[emotion.key];
      if (!Array.isArray(frames)) {
        continue;
      }

      state.framesByEmotion[emotion.key] = frames.filter(isStoredFrameShape);
    }
  } catch (error) {
    console.error("Could not restore saved state.", error);
  }
}

async function migrateStoredFramesToDisplayFormat() {
  let hasChanges = false;

  for (const emotion of EMOTIONS) {
    const migratedFrames = [];

    for (const frame of state.framesByEmotion[emotion.key]) {
      try {
        const bitmapBytes = await rebuildBitmapBytesFromPreview(frame.previewDataUrl);
        const previewCanvas = decodeDisplayBitmapBytesToCanvas(bitmapBytes);
        migratedFrames.push({
          ...frame,
          previewDataUrl: previewCanvas.toDataURL("image/png"),
          bitmapBytes,
        });
        hasChanges = true;
      } catch (error) {
        console.error("Could not migrate stored frame.", error);
        migratedFrames.push(frame);
      }
    }

    state.framesByEmotion[emotion.key] = migratedFrames;
  }

  if (hasChanges) {
    persistState();
  }
}

function isStoredFrameShape(frame) {
  return (
    frame &&
    typeof frame.id === "string" &&
    typeof frame.previewDataUrl === "string" &&
    typeof frame.rawDataUrl === "string" &&
    Array.isArray(frame.bitmapBytes) &&
    typeof frame.width === "number" &&
    typeof frame.height === "number"
  );
}

function persistState() {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function loadImage(source) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Image could not be loaded."));
    image.src = source;
  });
}

async function rebuildBitmapBytesFromPreview(previewDataUrl) {
  const image = await loadImage(previewDataUrl);
  const canvas = document.createElement("canvas");
  canvas.width = DISPLAY_WIDTH;
  canvas.height = DISPLAY_HEIGHT;
  const context = canvas.getContext("2d");
  context.imageSmoothingEnabled = false;
  context.clearRect(0, 0, DISPLAY_WIDTH, DISPLAY_HEIGHT);
  context.drawImage(image, 0, 0, DISPLAY_WIDTH, DISPLAY_HEIGHT);
  return encodeCanvasToDisplayBitmapBytes(context);
}

function render() {
  elements.studentName.value = state.studentName;
  renderEmotionSections();
  renderPreviewPanel();
  renderRequirementList();
}

function renderEmotionSections() {
  elements.sections.innerHTML = "";

  for (const emotion of EMOTIONS) {
    const frames = state.framesByEmotion[emotion.key];
    const card = document.createElement("section");
    card.className = `emotion-card${emotion.key === state.selectedEmotionKey ? " active" : ""}`;

    const titleRow = document.createElement("div");
    titleRow.className = "emotion-title-row";

    const titleWrap = document.createElement("div");
    const title = document.createElement("h3");
    title.textContent = emotion.label;
    const subtitle = document.createElement("div");
    subtitle.className = "emotion-subtitle";
    subtitle.textContent = `${frames.length} Frame${frames.length === 1 ? "" : "s"}`;
    titleWrap.append(title, subtitle);

    const selectButton = document.createElement("button");
    selectButton.className = "button button-secondary";
    selectButton.type = "button";
    selectButton.textContent = emotion.key === state.selectedEmotionKey ? "Aktiv" : "Ansehen";
    selectButton.addEventListener("click", () => {
      state.selectedEmotionKey = emotion.key;
      persistState();
      render();
    });

    titleRow.append(titleWrap, selectButton);

    const strip = document.createElement("div");
    strip.className = "frame-strip";

    frames.forEach((frame, index) => {
      const tile = document.createElement("button");
      tile.className = `frame-tile${emotion.key === state.selectedEmotionKey && index === previewIndex ? " active" : ""}`;
      tile.type = "button";
      tile.addEventListener("click", () => {
        state.selectedEmotionKey = emotion.key;
        previewIndex = index;
        persistState();
        render();
      });

      const canvas = document.createElement("canvas");
      canvas.width = DISPLAY_WIDTH;
      canvas.height = DISPLAY_HEIGHT;
      drawPreviewImageToCanvas(frame.previewDataUrl, canvas.getContext("2d"));

      const frameIndex = document.createElement("span");
      frameIndex.className = "frame-index";
      frameIndex.textContent = String(index + 1);

      const deleteButton = document.createElement("button");
      deleteButton.className = "delete-frame";
      deleteButton.type = "button";
      deleteButton.textContent = "x";
      deleteButton.addEventListener("click", (event) => {
        event.stopPropagation();
        deleteFrame(emotion.key, frame.id);
      });

      tile.append(canvas, frameIndex, deleteButton);
      strip.append(tile);
    });

    const addButton = document.createElement("button");
    addButton.className = "add-tile";
    addButton.type = "button";
    addButton.setAttribute("aria-label", `${emotion.label} Bild hinzufuegen`);
    addButton.textContent = "+";
    addButton.addEventListener("click", () => {
      cropState.activeEmotionKey = emotion.key;
      elements.fileInput.click();
    });
    strip.append(addButton);

    card.append(titleRow, strip);
    elements.sections.append(card);
  }
}

function drawPreviewImageToCanvas(dataUrl, context) {
  const image = new Image();
  image.onload = () => {
    context.imageSmoothingEnabled = false;
    context.clearRect(0, 0, DISPLAY_WIDTH, DISPLAY_HEIGHT);
    context.drawImage(image, 0, 0, DISPLAY_WIDTH, DISPLAY_HEIGHT);
  };
  image.src = dataUrl;
}

function renderPreviewPanel() {
  const selectedEmotion = EMOTIONS.find((emotion) => emotion.key === state.selectedEmotionKey);
  const frames = state.framesByEmotion[selectedEmotion.key];

  elements.previewLabel.textContent = selectedEmotion.label;
  elements.frameCount.textContent = String(frames.length);
  elements.validationState.textContent = frames.length > 0 ? "OK" : "Fehlt";

  if (previewTimer) {
    window.clearInterval(previewTimer);
    previewTimer = null;
  }

  if (frames.length === 0) {
    previewContext.fillStyle = "#020302";
    previewContext.fillRect(0, 0, DISPLAY_WIDTH, DISPLAY_HEIGHT);
    previewContext.fillStyle = "#f4f8f2";
    previewContext.font = "10px sans-serif";
    previewContext.fillText("Noch kein Frame", 20, 34);
    return;
  }

  previewIndex = previewIndex % frames.length;
  paintPreviewFrame(frames[previewIndex]);

  if (frames.length > 1) {
    previewTimer = window.setInterval(() => {
      const currentFrames = state.framesByEmotion[state.selectedEmotionKey];
      if (currentFrames.length === 0) {
        return;
      }

      previewIndex = (previewIndex + 1) % currentFrames.length;
      paintPreviewFrame(currentFrames[previewIndex]);
      updateActiveFrameTile();
    }, selectedEmotion.animDelay);
  }
}

function updateActiveFrameTile() {
  for (const tile of elements.sections.querySelectorAll(".frame-tile")) {
    tile.classList.remove("active");
  }

  const selectedEmotion = state.selectedEmotionKey;
  const emotionIndex = EMOTIONS.findIndex((emotion) => emotion.key === selectedEmotion);
  const card = elements.sections.children[emotionIndex];
  const activeTile = card?.querySelectorAll(".frame-tile")[previewIndex];
  if (activeTile) {
    activeTile.classList.add("active");
  }
}

function paintPreviewFrame(frame) {
  const image = new Image();
  image.onload = () => {
    previewContext.imageSmoothingEnabled = false;
    previewContext.fillStyle = "#020302";
    previewContext.fillRect(0, 0, DISPLAY_WIDTH, DISPLAY_HEIGHT);
    previewContext.drawImage(image, 0, 0, DISPLAY_WIDTH, DISPLAY_HEIGHT);
  };
  image.src = frame.previewDataUrl;
}

function renderRequirementList() {
  elements.requirementList.innerHTML = "";
  const missing = getMissingEmotionLabels();

  for (const emotion of EMOTIONS) {
    const item = document.createElement("li");
    const ok = state.framesByEmotion[emotion.key].length > 0;
    item.textContent = `${emotion.label}: ${ok ? "mindestens ein Frame" : "noch leer"}`;
    if (ok) {
      item.classList.add("ok");
    }
    elements.requirementList.append(item);
  }

  elements.showCodeButton.disabled = false;
  elements.saveButton.disabled = false;
  if (missing.length === 0) {
    setSaveStatus("Alle Emotionen sind vollstaendig.", "success");
  } else if (!elements.saveStatus.textContent || elements.saveStatus.dataset.kind === "auto") {
    setSaveStatus(`Es fehlen noch: ${missing.join(", ")}.`, "error", true);
  }
}

function getMissingEmotionLabels() {
  return EMOTIONS.filter((emotion) => state.framesByEmotion[emotion.key].length === 0).map((emotion) => emotion.label);
}

function deleteFrame(emotionKey, frameId) {
  state.framesByEmotion[emotionKey] = state.framesByEmotion[emotionKey].filter((frame) => frame.id !== frameId);
  if (state.selectedEmotionKey === emotionKey) {
    previewIndex = 0;
  }
  persistState();
  render();
}

async function openCropperForFile(file, emotionKey) {
  const image = await readFileAsImage(file);
  cropState.activeEmotionKey = emotionKey;
  cropState.image = image;
  cropState.imageName = file.name;
  cropState.rect = getInitialCropRect(image.width, image.height);
  cropState.threshold = DEFAULT_THRESHOLD;
  cropState.invert = DEFAULT_INVERT;
  elements.thresholdSlider.value = String(DEFAULT_THRESHOLD);
  updateThresholdLabel();
  updateInvertCheckbox();
  elements.cropModal.classList.remove("hidden");
  renderCropper();
}

function readFileAsImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = reject;
      image.src = reader.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function getInitialCropRect(width, height) {
  const cropWidth = Math.max(width * 0.42, Math.min(width, height) * 0.35);
  const cropHeight = cropWidth;
  return {
    x: (width - cropWidth) / 2,
    y: (height - cropHeight) / 2,
    width: cropWidth,
    height: cropHeight,
  };
}

function renderCropper() {
  if (!cropState.image || elements.cropModal.classList.contains("hidden")) {
    return;
  }

  const canvas = elements.cropCanvas;
  const image = cropState.image;
  const maxCssWidth = Math.min(window.innerWidth - 72, 720);
  const maxCssHeight = Math.min(window.innerHeight * 0.66, 720);
  const scale = Math.min(maxCssWidth / image.width, maxCssHeight / image.height, 1);
  const width = Math.round(image.width * scale);
  const height = Math.round(image.height * scale);

  canvas.width = width;
  canvas.height = height;
  cropState.scale = scale;
  cropState.offsetX = 0;
  cropState.offsetY = 0;

  const context = canvas.getContext("2d");
  context.clearRect(0, 0, width, height);
  context.drawImage(image, 0, 0, width, height);

  const rect = cropState.rect;
  const x = rect.x * scale;
  const y = rect.y * scale;
  const rectWidth = rect.width * scale;
  const rectHeight = rect.height * scale;

  context.fillStyle = "rgba(0, 0, 0, 0.38)";
  context.fillRect(0, 0, width, height);
  context.save();
  context.beginPath();
  context.rect(x, y, rectWidth, rectHeight);
  context.clip();
  context.drawImage(
    image,
    rect.x,
    rect.y,
    rect.width,
    rect.height,
    x,
    y,
    rectWidth,
    rectHeight
  );
  context.restore();

  context.strokeStyle = "#ff3b2f";
  context.lineWidth = 2;
  context.strokeRect(x, y, rectWidth, rectHeight);

  for (const handle of getCropHandles(rect)) {
    const px = handle.x * scale;
    const py = handle.y * scale;
    context.fillStyle = "#ffffff";
    context.strokeStyle = "#ff3b2f";
    context.lineWidth = 2;
    context.beginPath();
    context.arc(px, py, 8, 0, Math.PI * 2);
    context.fill();
    context.stroke();
  }

  renderBitmapPreview();
}

function getCropHandles(rect) {
  return [
    { name: "nw", x: rect.x, y: rect.y },
    { name: "ne", x: rect.x + rect.width, y: rect.y },
    { name: "sw", x: rect.x, y: rect.y + rect.height },
    { name: "se", x: rect.x + rect.width, y: rect.y + rect.height },
  ];
}

function getCanvasPoint(event) {
  const bounds = elements.cropCanvas.getBoundingClientRect();
  return {
    x: ((event.clientX - bounds.left) * elements.cropCanvas.width) / bounds.width,
    y: ((event.clientY - bounds.top) * elements.cropCanvas.height) / bounds.height,
  };
}

function handleCropPointerDown(event) {
  if (!cropState.rect) {
    return;
  }

  event.preventDefault();

  const point = getCanvasPoint(event);
  const hitHandle = getCropHandleAtPoint(point);

  cropState.pointerStart = point;
  cropState.rectStart = { ...cropState.rect };

  if (hitHandle) {
    cropState.dragMode = "resize";
    cropState.dragHandle = hitHandle.name;
  } else if (pointInsideRect(point, cropState.rect, cropState.scale)) {
    cropState.dragMode = "move";
    cropState.dragHandle = null;
  } else {
    cropState.dragMode = null;
    cropState.dragHandle = null;
    return;
  }

  elements.cropCanvas.setPointerCapture(event.pointerId);
  updateCropCursor(point);
}

function pointInsideRect(point, rect, scale) {
  const x = rect.x * scale;
  const y = rect.y * scale;
  const width = rect.width * scale;
  const height = rect.height * scale;
  return point.x >= x && point.x <= x + width && point.y >= y && point.y <= y + height;
}

function handleCropPointerMove(event) {
  const point = getCanvasPoint(event);

  if (!cropState.dragMode || !cropState.pointerStart || !cropState.rectStart) {
    updateCropCursor(point);
    return;
  }

  event.preventDefault();

  const deltaX = (point.x - cropState.pointerStart.x) / cropState.scale;
  const deltaY = (point.y - cropState.pointerStart.y) / cropState.scale;
  const image = cropState.image;
  const start = cropState.rectStart;
  const minSize = 12;

  if (cropState.dragMode === "move") {
    cropState.rect = clampRectToImage(
      {
        x: start.x + deltaX,
        y: start.y + deltaY,
        width: start.width,
        height: start.height,
      },
      image.width,
      image.height
    );
  } else if (cropState.dragMode === "resize") {
    let next = { ...start };
    if (cropState.dragHandle.includes("n")) {
      next.y = start.y + deltaY;
      next.height = start.height - deltaY;
    }
    if (cropState.dragHandle.includes("s")) {
      next.height = start.height + deltaY;
    }
    if (cropState.dragHandle.includes("w")) {
      next.x = start.x + deltaX;
      next.width = start.width - deltaX;
    }
    if (cropState.dragHandle.includes("e")) {
      next.width = start.width + deltaX;
    }

    next.width = Math.max(minSize, next.width);
    next.height = Math.max(minSize, next.height);
    cropState.rect = clampRectToImage(next, image.width, image.height);
  }

  renderCropper();
  updateCropCursor(point);
}

function clampRectToImage(rect, imageWidth, imageHeight) {
  const next = { ...rect };
  next.x = Math.max(0, Math.min(next.x, imageWidth - next.width));
  next.y = Math.max(0, Math.min(next.y, imageHeight - next.height));
  next.width = Math.min(next.width, imageWidth - next.x);
  next.height = Math.min(next.height, imageHeight - next.y);
  return next;
}

function endCropPointer(event) {
  if (elements.cropCanvas.hasPointerCapture(event.pointerId)) {
    elements.cropCanvas.releasePointerCapture(event.pointerId);
  }
  cropState.dragMode = null;
  cropState.dragHandle = null;
  cropState.pointerStart = null;
  cropState.rectStart = null;
  updateCropCursor();
}

function handleCropPointerLeave() {
  if (cropState.dragMode) {
    return;
  }
  elements.cropCanvas.style.cursor = "default";
}

function closeCropModal() {
  elements.cropModal.classList.add("hidden");
  cropState.activeEmotionKey = null;
  cropState.image = null;
  cropState.imageName = "";
  cropState.rect = null;
  cropState.threshold = DEFAULT_THRESHOLD;
  cropState.invert = DEFAULT_INVERT;
  updateInvertCheckbox();
  clearBitmapPreview();
}

async function confirmCrop() {
  if (!cropState.image || !cropState.rect || !cropState.activeEmotionKey) {
    return;
  }

  const frame = processCropToFrame(cropState.image, cropState.rect, cropState.threshold, cropState.invert);
  state.framesByEmotion[cropState.activeEmotionKey].push(frame);
  state.selectedEmotionKey = cropState.activeEmotionKey;
  previewIndex = Math.max(0, state.framesByEmotion[cropState.activeEmotionKey].length - 1);
  persistState();
  closeCropModal();
  render();
}

function processCropToFrame(image, rect, threshold = DEFAULT_THRESHOLD, invert = DEFAULT_INVERT) {
  const processed = buildProcessedFrameData(image, rect, threshold, invert);
  return {
    id: generateFrameId(),
    previewDataUrl: processed.previewDataUrl,
    rawDataUrl: processed.rawDataUrl,
    bitmapBytes: processed.bitmapBytes,
    width: DISPLAY_WIDTH,
    height: DISPLAY_HEIGHT,
    threshold,
    invert,
  };
}

function buildProcessedFrameData(image, rect, threshold = DEFAULT_THRESHOLD, invert = DEFAULT_INVERT) {
  const sourceRect = normalizeCropRect(rect, image.width, image.height);
  const cropCanvas = document.createElement("canvas");
  cropCanvas.width = sourceRect.width;
  cropCanvas.height = sourceRect.height;
  const cropContext = cropCanvas.getContext("2d", { willReadFrequently: true });
  cropContext.imageSmoothingEnabled = true;
  cropContext.drawImage(
    image,
    sourceRect.x,
    sourceRect.y,
    sourceRect.width,
    sourceRect.height,
    0,
    0,
    cropCanvas.width,
    cropCanvas.height
  );

  const normalizedCanvas = document.createElement("canvas");
  normalizedCanvas.width = DISPLAY_WIDTH;
  normalizedCanvas.height = DISPLAY_HEIGHT;
  const normalizedContext = normalizedCanvas.getContext("2d", { willReadFrequently: true });
  normalizedContext.imageSmoothingEnabled = true;

  normalizedContext.fillStyle = "#ffffff";
  normalizedContext.fillRect(0, 0, DISPLAY_WIDTH, DISPLAY_HEIGHT);

  const padding = 4;
  const scale = Math.min(
    (DISPLAY_WIDTH - padding * 2) / cropCanvas.width,
    (DISPLAY_HEIGHT - padding * 2) / cropCanvas.height
  );
  const targetWidth = Math.max(1, Math.round(cropCanvas.width * scale));
  const targetHeight = Math.max(1, Math.round(cropCanvas.height * scale));
  const targetX = Math.round((DISPLAY_WIDTH - targetWidth) / 2);
  const targetY = Math.round((DISPLAY_HEIGHT - targetHeight) / 2);

  normalizedContext.drawImage(
    cropCanvas,
    0,
    0,
    cropCanvas.width,
    cropCanvas.height,
    targetX,
    targetY,
    targetWidth,
    targetHeight
  );

  const imageData = normalizedContext.getImageData(0, 0, DISPLAY_WIDTH, DISPLAY_HEIGHT);
  for (let index = 0; index < imageData.data.length; index += 4) {
    const red = imageData.data[index];
    const green = imageData.data[index + 1];
    const blue = imageData.data[index + 2];
    const grayscale = 0.299 * red + 0.587 * green + 0.114 * blue;
    const isDarkPixel = grayscale < threshold;
    let value = isDarkPixel ? 0 : 255;
    if (invert) {
      value = value === 0 ? 255 : 0;
    }
    imageData.data[index] = value;
    imageData.data[index + 1] = value;
    imageData.data[index + 2] = value;
    imageData.data[index + 3] = 255;
  }
  normalizedContext.putImageData(imageData, 0, 0);

  const bitmapBytes = encodeCanvasToDisplayBitmapBytes(normalizedContext);
  const previewCanvas = decodeDisplayBitmapBytesToCanvas(bitmapBytes);
  return {
    previewDataUrl: previewCanvas.toDataURL("image/png"),
    rawDataUrl: cropCanvas.toDataURL("image/png"),
    bitmapBytes,
  };
}

function renderBitmapPreview() {
  if (!cropState.image || !cropState.rect) {
    clearBitmapPreview();
    return;
  }

  const processed = buildProcessedFrameData(
    cropState.image,
    cropState.rect,
    cropState.threshold,
    cropState.invert
  );
  drawPreviewImageToCanvas(processed.previewDataUrl, bitmapPreviewContext);
}

function clearBitmapPreview() {
  bitmapPreviewContext.fillStyle = "#020302";
  bitmapPreviewContext.fillRect(0, 0, DISPLAY_WIDTH, DISPLAY_HEIGHT);
}

function updateThresholdLabel() {
  elements.thresholdValue.textContent = String(cropState.threshold);
}

function updateInvertCheckbox() {
  elements.invertCheckbox.checked = cropState.invert;
}

function normalizeCropRect(rect, imageWidth, imageHeight) {
  const left = Math.max(0, Math.min(Math.round(rect.x), imageWidth - 1));
  const top = Math.max(0, Math.min(Math.round(rect.y), imageHeight - 1));
  const right = Math.max(left + 1, Math.min(Math.round(rect.x + rect.width), imageWidth));
  const bottom = Math.max(top + 1, Math.min(Math.round(rect.y + rect.height), imageHeight));

  return {
    x: left,
    y: top,
    width: right - left,
    height: bottom - top,
  };
}

function getCropHandleAtPoint(point) {
  if (!cropState.rect) {
    return null;
  }

  const scale = cropState.scale;
  return getCropHandles(cropState.rect).find((handle) => {
    return Math.hypot(point.x - handle.x * scale, point.y - handle.y * scale) < 20;
  });
}

function updateCropCursor(point) {
  if (cropState.dragMode === "resize") {
    elements.cropCanvas.style.cursor = getCursorForHandle(cropState.dragHandle);
    return;
  }

  if (cropState.dragMode === "move") {
    elements.cropCanvas.style.cursor = "grabbing";
    return;
  }

  if (!point || !cropState.rect) {
    elements.cropCanvas.style.cursor = "default";
    return;
  }

  const hitHandle = getCropHandleAtPoint(point);
  if (hitHandle) {
    elements.cropCanvas.style.cursor = getCursorForHandle(hitHandle.name);
    return;
  }

  elements.cropCanvas.style.cursor = pointInsideRect(point, cropState.rect, cropState.scale)
    ? "grab"
    : "default";
}

function getCursorForHandle(handleName) {
  return handleName === "nw" || handleName === "se" ? "nwse-resize" : "nesw-resize";
}

function encodeCanvasToDisplayBitmapBytes(context) {
  const { data } = context.getImageData(0, 0, DISPLAY_WIDTH, DISPLAY_HEIGHT);
  const bytes = [];

  for (let y = 0; y < DISPLAY_HEIGHT; y += 1) {
    for (let xByte = 0; xByte < DISPLAY_WIDTH / 8; xByte += 1) {
      let byte = 0;

      for (let bit = 0; bit < 8; bit += 1) {
        const x = xByte * 8 + bit;
        const offset = (y * DISPLAY_WIDTH + x) * 4;
        const isBlack = data[offset] === 0;
        if (isBlack) {
          byte |= 0x80 >> bit;
        }
      }

      bytes.push(byte);
    }
  }

  return bytes;
}

function decodeDisplayBitmapBytesToCanvas(bytes) {
  const canvas = document.createElement("canvas");
  canvas.width = DISPLAY_WIDTH;
  canvas.height = DISPLAY_HEIGHT;
  const context = canvas.getContext("2d");
  const imageData = context.createImageData(DISPLAY_WIDTH, DISPLAY_HEIGHT);

  for (let y = 0; y < DISPLAY_HEIGHT; y += 1) {
    for (let xByte = 0; xByte < DISPLAY_WIDTH / 8; xByte += 1) {
      const byte = bytes[y * (DISPLAY_WIDTH / 8) + xByte] ?? 0;

      for (let bit = 0; bit < 8; bit += 1) {
        const x = xByte * 8 + bit;
        const isWhitePixel = (byte & (0x80 >> bit)) !== 0;
        const value = isWhitePixel ? 255 : 0;
        const offset = (y * DISPLAY_WIDTH + x) * 4;
        imageData.data[offset] = value;
        imageData.data[offset + 1] = value;
        imageData.data[offset + 2] = value;
        imageData.data[offset + 3] = 255;
      }
    }
  }

  context.putImageData(imageData, 0, 0);
  return canvas;
}

function openCodeModal() {
  const missing = getMissingEmotionLabels();
  const generatedCode = buildGeneratedCode();
  elements.codeOutput.textContent = generatedCode;

  if (missing.length > 0) {
    elements.codeWarning.classList.remove("hidden");
    elements.codeWarning.textContent = `Es fehlen noch Frames fuer: ${missing.join(", ")}. Der Code wird trotzdem mit leeren Animationen angezeigt.`;
  } else {
    elements.codeWarning.classList.add("hidden");
    elements.codeWarning.textContent = "";
  }

  elements.codeModal.classList.remove("hidden");
}

function closeCodeModal() {
  elements.codeModal.classList.add("hidden");
}

async function copyGeneratedCode() {
  try {
    await navigator.clipboard.writeText(buildGeneratedCode());
    elements.copyCodeButton.textContent = "Kopiert";
    window.setTimeout(() => {
      elements.copyCodeButton.textContent = "In Zwischenablage kopieren";
    }, 1600);
  } catch (error) {
    elements.copyCodeButton.textContent = "Kopieren fehlgeschlagen";
    window.setTimeout(() => {
      elements.copyCodeButton.textContent = "In Zwischenablage kopieren";
    }, 1600);
  }
}

function buildGeneratedCode() {
  const lines = [
    "#include <Arduino.h>",
    '#include "SmartPlant.h"',
    '#include "SmartPlantAnimations.h"',
    "",
  ];

  const student = state.studentName.trim() || "Unbekannt";
  lines.push(`// Erstellt von: ${student}`);
  lines.push(`// Exportiert am: ${new Date().toISOString()}`);
  lines.push("");
  lines.push(...buildExampleLoadingScreenLines());

  for (const emotion of EMOTIONS) {
    const frames = state.framesByEmotion[emotion.key];
    if (frames.length === 0) {
      lines.push(...buildEmptyBitmapLines(emotion.key));
      continue;
    }

    frames.forEach((frame, index) => {
      lines.push(`static const uint8_t PROGMEM bmp_${emotion.key}_${index}[] = {`);
      lines.push(...formatBitmapBytes(frame.bitmapBytes));
      lines.push("};");
      lines.push("");
    });
  }

  for (const emotion of EMOTIONS) {
    const frames = state.framesByEmotion[emotion.key];
    const frameNames =
      frames.length === 0
        ? [`bmp_${emotion.key}_0`]
        : frames.map((_, index) => `bmp_${emotion.key}_${index}`);
    lines.push(`static const uint8_t *const frames_${emotion.key}[] = {${frameNames.join(", ")}};`);
  }

  lines.push("");

  for (const emotion of EMOTIONS) {
    const frames = state.framesByEmotion[emotion.key];
    const frameCount = Math.max(1, frames.length);
    lines.push(
      `static const Animation anim_${emotion.key} = {frames_${emotion.key}, ${frameCount}, ${emotion.animDelay}, ${DISPLAY_WIDTH}, ${DISPLAY_HEIGHT}};`
    );
  }

  lines.push("");
  lines.push("const Animation *animationFuerEmotion(Emotion e)");
  lines.push("{");
  lines.push("  switch (e)");
  lines.push("  {");

  for (const emotion of EMOTIONS) {
    if (emotion.enumName === "NEUTRAL") {
      continue;
    }
    lines.push(`  case ${emotion.enumName}:`);
    lines.push(`    return &anim_${emotion.key};`);
  }

  const neutral = EMOTIONS.find((emotion) => emotion.enumName === "NEUTRAL");
  lines.push(`  case ${neutral.enumName}:`);
  lines.push("  default:");
  lines.push(`    return &anim_${neutral.key};`);
  lines.push("  }");
  lines.push("}");
  lines.push("");
  lines.push("// #######################################################################################################");

  return lines.join("\n");
}

function buildEmptyBitmapLines(emotionKey) {
  return [
    `static const uint8_t PROGMEM bmp_${emotionKey}_0[] = {`,
    ...formatBitmapBytes(EMPTY_BITMAP_BYTES),
    "};",
    "",
  ];
}

function buildExampleLoadingScreenLines() {
  return [
    "const unsigned char epd_bitmap_loading_screen[] PROGMEM = {",
    "    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,",
    "    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,",
    "    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,",
    "    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,",
    "    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,",
    "    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,",
    "    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x03, 0x80, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,",
    "    0x00, 0x00, 0x00, 0x0e, 0x00, 0x07, 0xc0, 0x03, 0xbf, 0xfe, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,",
    "    0x00, 0x03, 0xf0, 0x1f, 0x00, 0x03, 0xc0, 0x03, 0x3e, 0x1f, 0x80, 0x00, 0x00, 0x00, 0x00, 0x00,",
    "    0x00, 0x0f, 0xf8, 0x1f, 0x00, 0x00, 0xc0, 0x12, 0x3e, 0x03, 0xc0, 0x00, 0x00, 0x00, 0x00, 0x00,",
    "    0x00, 0x3c, 0x1c, 0x1e, 0x00, 0x00, 0xc0, 0x90, 0x3e, 0x01, 0xe0, 0x00, 0x00, 0x00, 0x00, 0x00,",
    "    0x00, 0x70, 0x06, 0x00, 0x00, 0x00, 0xc0, 0x90, 0x3e, 0x00, 0xf0, 0x3f, 0x00, 0x20, 0x00, 0x00,",
    "    0x00, 0x60, 0x06, 0x00, 0x00, 0x00, 0xc0, 0x10, 0x3e, 0x00, 0xf8, 0x7f, 0x87, 0xe0, 0x78, 0x00,",
    "    0x00, 0xc0, 0x00, 0x00, 0x06, 0x30, 0xc1, 0x22, 0x3e, 0x00, 0x78, 0xdb, 0xc7, 0xe0, 0x78, 0x00,",
    "    0x01, 0xc0, 0x00, 0x12, 0x1e, 0xe0, 0xc1, 0x0a, 0x3e, 0x00, 0x7d, 0xfa, 0xc3, 0xc0, 0x78, 0x00,",
    "    0x01, 0x80, 0x00, 0x1e, 0x1f, 0xc0, 0xc2, 0xf4, 0x3e, 0x00, 0x7f, 0xe2, 0xe3, 0xc0, 0xf0, 0x00,",
    "    0x01, 0x80, 0x00, 0x3e, 0x1f, 0x00, 0xc1, 0xc0, 0x3e, 0x00, 0x7f, 0x82, 0xe3, 0xc0, 0xf0, 0x00,",
    "    0x01, 0x00, 0x00, 0x3c, 0x1e, 0x00, 0xc1, 0x80, 0x3e, 0x00, 0x7f, 0x3a, 0xe3, 0xc0, 0xf0, 0x00,",
    "    0x03, 0x07, 0xff, 0x3c, 0x1e, 0x00, 0xc3, 0x00, 0x3e, 0x00, 0x7e, 0xba, 0xe7, 0xc0, 0xf0, 0x00,",
    "    0x03, 0x07, 0xfe, 0x3c, 0x1e, 0x00, 0xc3, 0x80, 0x3e, 0x00, 0x7e, 0xba, 0xa7, 0x81, 0xf0, 0x00,",
    "    0x01, 0x80, 0x06, 0x3c, 0x1e, 0x00, 0xe1, 0xe0, 0x3e, 0x00, 0x7e, 0xba, 0xa7, 0x81, 0xe0, 0x00,",
    "    0x01, 0x80, 0x0c, 0x3c, 0x1e, 0x00, 0xc0, 0xe0, 0x3e, 0x00, 0x7b, 0x42, 0xe7, 0x81, 0xe0, 0x00,",
    "    0x01, 0xc0, 0x1c, 0x3c, 0x1e, 0x00, 0xe2, 0x70, 0x3e, 0x00, 0xf9, 0xfe, 0xe7, 0x81, 0xe0, 0x00,",
    "    0x00, 0xe0, 0x38, 0x3c, 0x1e, 0x00, 0x66, 0x30, 0x3e, 0x00, 0xf0, 0x3f, 0xef, 0x83, 0xe0, 0x00,",
    "    0x00, 0x70, 0xf0, 0x3c, 0x1e, 0x00, 0x63, 0xf8, 0x3e, 0x01, 0xf0, 0x03, 0x0f, 0x87, 0xe0, 0x00,",
    "    0x00, 0x3f, 0xe0, 0x3c, 0x1e, 0x03, 0xfb, 0xf8, 0x3e, 0x07, 0xc0, 0x00, 0x07, 0xff, 0xe0, 0x00,",
    "    0x00, 0x1f, 0x00, 0x78, 0x3f, 0x03, 0xf8, 0xe0, 0x3f, 0xff, 0x80, 0x00, 0x07, 0xff, 0xe0, 0x00,",
    "    0x00, 0x00, 0x00, 0x60, 0x3f, 0x80, 0x00, 0x00, 0x3f, 0xf8, 0x00, 0x00, 0x03, 0xf3, 0xe0, 0x00,",
    "    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x04, 0x03, 0xc0, 0x00,",
    "    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x1e, 0x03, 0xc0, 0x00,",
    "    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x3d, 0x07, 0xc0, 0x00,",
    "    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x3e, 0x1f, 0x80, 0x00,",
    "    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x1f, 0xff, 0x00, 0x00,",
    "    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x0f, 0xfc, 0x00, 0x00,",
    "    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,",
    "    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,",
    "    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,",
    "    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,",
    "    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,",
    "    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,",
    "    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,",
    "    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,",
    "    0x00, 0x00, 0x00, 0x00, 0x38, 0x00, 0x00, 0x00, 0x70, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,",
    "    0x00, 0x00, 0x00, 0x00, 0x70, 0x00, 0x00, 0x00, 0xf0, 0xc0, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,",
    "    0x00, 0x00, 0x00, 0x00, 0x70, 0x00, 0x00, 0x00, 0x03, 0x80, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,",
    "    0x00, 0x00, 0x00, 0x00, 0x70, 0x7e, 0x1c, 0xf0, 0xe7, 0xf9, 0xfe, 0x0f, 0x80, 0x00, 0x00, 0x00,",
    "    0x00, 0x00, 0x00, 0x00, 0x71, 0xff, 0x1f, 0xf8, 0xe7, 0xf9, 0xfe, 0x3f, 0xe0, 0x00, 0x00, 0x00,",
    "    0x00, 0x00, 0x00, 0x00, 0x71, 0xc7, 0x1e, 0x78, 0xe3, 0x80, 0x1e, 0x70, 0xe0, 0x00, 0x00, 0x00,",
    "    0x00, 0x00, 0x00, 0x00, 0xf0, 0x37, 0x1c, 0x38, 0xe3, 0x80, 0x38, 0x00, 0xe0, 0x00, 0x00, 0x00,",
    "    0x00, 0x00, 0x00, 0x38, 0xe3, 0xff, 0x1c, 0x79, 0xe7, 0x80, 0x70, 0x7f, 0xe0, 0x00, 0x00, 0x00,",
    "    0x00, 0x00, 0x00, 0x38, 0xe3, 0x87, 0x1c, 0x71, 0xc7, 0x01, 0xe0, 0xf1, 0xc0, 0x00, 0x00, 0x00,",
    "    0x00, 0x00, 0x00, 0x3f, 0xe7, 0x8f, 0x38, 0x71, 0xc7, 0x3b, 0xc0, 0xe1, 0xc0, 0x00, 0x00, 0x00,",
    "    0x00, 0x00, 0x00, 0x3f, 0xc3, 0xfe, 0x38, 0x71, 0xc7, 0xf3, 0xfc, 0xff, 0xc0, 0x00, 0x00, 0x00,",
    "    0x00, 0x00, 0x00, 0x0f, 0x01, 0xce, 0x38, 0x71, 0xc3, 0xc3, 0xfc, 0x79, 0xc0, 0x00, 0x00, 0x00,",
    "    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,",
    "    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,",
    "    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,",
    "    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,",
    "    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,",
    "    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,",
    "    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,",
    "    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,",
    "    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,",
    "    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00};",
    "",
  ];
}

function formatBitmapBytes(bytes) {
  const rows = [];
  for (let index = 0; index < bytes.length; index += 16) {
    const slice = bytes.slice(index, index + 16);
    const rendered = slice.map((value) => `0x${value.toString(16).padStart(2, "0")}`).join(", ");
    rows.push(`    ${rendered},`);
  }

  const lastRow = rows[rows.length - 1];
  if (lastRow) {
    rows[rows.length - 1] = lastRow.replace(/,$/, "");
  }
  return rows;
}

async function handleSave() {
  const generatedCode = buildGeneratedCode();
  const summary = EMOTIONS.map((emotion) => `${emotion.label}: ${state.framesByEmotion[emotion.key].length}`).join("\n");
  const missing = getMissingEmotionLabels();

  elements.saveButton.disabled = true;
  setSaveStatus("E-Mail wird vorbereitet ...", "success");

  try {
    const subject = `${MAIL_CONFIG.subjectPrefix} - ${state.studentName.trim() || "Ohne Name"}`;
    const body = [
      `Name: ${state.studentName.trim() || "Ohne Name"}`,
      "",
      "Frame-Uebersicht:",
      summary,
      "",
      missing.length === 0
        ? "Alle benoetigten Emotionen sind vorhanden."
        : `Es fehlen noch Frames fuer: ${missing.join(", ")}.`,
      "",
      "Generierter Code:",
      generatedCode,
    ].join("\n");

    const mailtoUrl = `mailto:${encodeURIComponent(MAIL_CONFIG.destinationEmail)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    window.location.href = mailtoUrl;
    setSaveStatus(`E-Mail Entwurf fuer ${MAIL_CONFIG.destinationEmail} wurde geoeffnet.`, "success");
  } catch (error) {
    console.error(error);
    setSaveStatus("E-Mail konnte nicht vorbereitet werden.", "error");
  } finally {
    window.setTimeout(() => {
      elements.saveButton.disabled = false;
    }, 400);
  }
}

function setSaveStatus(message, kind, isAuto = false) {
  elements.saveStatus.textContent = message;
  elements.saveStatus.className = `status-message ${kind}`;
  elements.saveStatus.dataset.kind = isAuto ? "auto" : kind;
}

boot();
