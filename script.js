const canvas = document.getElementById("editorCanvas");
const ctx = canvas.getContext("2d");
const photoInput = document.getElementById("photoInput");
const emptyState = document.getElementById("emptyState");
const zoomInput = document.getElementById("zoom");
const zoomValue = document.getElementById("zoomValue");
const downloadButton = document.getElementById("download");
const statusText = document.getElementById("status");
const reloadPhotoButton = document.getElementById("reloadPhoto");

// Hai lop khung do nguoi dung cung cap, cung kich thuoc 1920 x 1920.
const SIZE = 1920;
const CIRCLE = { x: 960, y: 960, radius: 772 };

// Canvas xem trước nhỏ hơn để điện thoại vẽ nhanh; ảnh tải về vẫn là 1920px.
const screenPixels = Math.round(
  Math.min(screen.width, screen.height) * (window.devicePixelRatio || 1),
);
const PREVIEW = Math.min(1080, Math.max(720, screenPixels));
canvas.width = PREVIEW;
canvas.height = PREVIEW;
// Mặc định cho phép vuốt dọc để cuộn trang (xem xử lý "touchstart" bên dưới).
canvas.style.touchAction = "pan-y";
// Không dùng thuộc tính hidden: một số trình duyệt điện thoại không mở được
// hộp chọn tệp của input bị ẩn hoàn toàn.
photoInput.hidden = false;
photoInput.tabIndex = -1;
photoInput.style.cssText =
  "position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0;";

let photo = null;
let background = null;
let overlay = null;
let previewBackground = null;
let previewOverlay = null;
let zoom = 1;
let rotation = 0;
let offsetX = 0;
let offsetY = 0;
let drag = null;
const pointers = new Map();

let previewPhoto = null;
let rafId = null;

function scheduleDraw() {
  if (rafId !== null) return;
  rafId = requestAnimationFrame(() => {
    rafId = null;
    draw();
  });
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (window.location.protocol !== "file:") {
      img.crossOrigin = "anonymous";
    }
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Không tải được ảnh: ${src}`));
    img.src = src;
  });
}

Promise.all([
  loadImage("assets/background.webp"),
  loadImage("assets/overlay.webp"),
])
  .then(([back, front]) => {
    background = back;
    overlay = front;
    // Thu nhỏ sẵn hai lớp khung, không phải co giãn lại ở mỗi khung hình.
    previewBackground = downscale(back, PREVIEW);
    previewOverlay = downscale(front, PREVIEW);
    draw();
  })
  .catch((err) => {
    console.error(err);
    statusText.textContent =
      "Không tải được hai lớp khung trong thư mục assets.";
  });

// Tạo bản sao thu nhỏ, cạnh dài nhất không quá maxSide.
function downscale(img, maxSide) {
  const ratio = Math.min(1, maxSide / Math.max(img.width, img.height));
  const copy = document.createElement("canvas");
  copy.width = Math.max(1, Math.round(img.width * ratio));
  copy.height = Math.max(1, Math.round(img.height * ratio));
  copy.getContext("2d").drawImage(img, 0, 0, copy.width, copy.height);
  return copy;
}

// Vẽ toàn bộ khung theo tọa độ 1920, lên canvas có kích thước bất kỳ.
function render(target, size, back, image, front) {
  target.setTransform(size / SIZE, 0, 0, size / SIZE, 0, 0);
  target.clearRect(0, 0, SIZE, SIZE);
  if (back) target.drawImage(back, 0, 0, SIZE, SIZE);

  // Anh nguoi dung chi hien thi ben trong vung tron.
  if (image) {
    target.save();
    target.beginPath();
    target.arc(CIRCLE.x, CIRCLE.y, CIRCLE.radius, 0, Math.PI * 2);
    target.clip();

    const baseScale = Math.max(
      (CIRCLE.radius * 2) / image.width,
      (CIRCLE.radius * 2) / image.height,
    );
    const scale = baseScale * zoom;
    target.translate(CIRCLE.x + offsetX, CIRCLE.y + offsetY);
    target.rotate((rotation * Math.PI) / 180);
    target.drawImage(
      image,
      (-image.width * scale) / 2,
      (-image.height * scale) / 2,
      image.width * scale,
      image.height * scale,
    );
    target.restore();
  }

  // Lop trang tri phia truoc luon nam tren anh.
  if (front) target.drawImage(front, 0, 0, SIZE, SIZE);
}

function draw() {
  render(ctx, PREVIEW, previewBackground, previewPhoto, previewOverlay);
}

function setEditorEnabled(enabled) {
  zoomInput.disabled = !enabled;
  document.getElementById("rotateLeft").disabled = !enabled;
  document.getElementById("rotateRight").disabled = !enabled;
  document.getElementById("reset").disabled = !enabled;
  downloadButton.disabled = !enabled;
  if (reloadPhotoButton) reloadPhotoButton.disabled = !enabled;
}

if (reloadPhotoButton) {
  reloadPhotoButton.addEventListener("click", () => {
    photoInput.value = "";
    photoInput.click();
  });
}

photoInput.addEventListener("change", (event) => {
  const file = event.target.files && event.target.files[0];
  if (!file) return;
  // Một số điện thoại không trả về loại tệp, khi đó cứ thử đọc ảnh.
  if (file.type && !file.type.startsWith("image/")) {
    statusText.textContent = "Vui lòng chọn một tệp hình ảnh hợp lệ.";
    return;
  }
  statusText.textContent = "Đang mở ảnh...";
  const url = URL.createObjectURL(file);
  const img = new Image();
  let triedReader = false;
  img.onload = () => {
    photo = img;
    previewPhoto = downscale(img, 1600);

    zoom = 1;
    rotation = 0;
    offsetX = 0;
    offsetY = 0;
    drag = null;
    pointers.clear();
    zoomInput.value = 100;
    zoomValue.textContent = "100%";
    emptyState.classList.add("hidden");
    setEditorEnabled(true);
    statusText.textContent =
      "Đã tải ảnh mới. Kéo ảnh để căn chỉnh trong hình tròn.";
    draw();
    URL.revokeObjectURL(url);
    photoInput.value = ""; // cho phép chọn lại đúng ảnh vừa rồi
  };
  img.onerror = () => {
    URL.revokeObjectURL(url);
    // Dự phòng cho trình duyệt trong ứng dụng không đọc được blob URL.
    if (!triedReader) {
      triedReader = true;
      const reader = new FileReader();
      reader.onload = () => {
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
      return;
    }
    photoInput.value = "";
    statusText.textContent =
      "Không thể đọc ảnh này. Hãy thử ảnh JPG hoặc PNG.";
  };
  img.src = url;
});

function clearPhoto() {
  photo = null;
  previewPhoto = null;
  drag = null;
  zoom = 1;
  rotation = 0;
  offsetX = 0;
  offsetY = 0;
  photoInput.value = "";
  zoomInput.value = 100;
  zoomValue.textContent = "100%";
  emptyState.classList.remove("hidden");
  setEditorEnabled(false);
  statusText.textContent = "Đã xóa ảnh. Hãy chọn ảnh mới.";
  draw();
}

zoomInput.addEventListener("input", () => {
  zoom = Number(zoomInput.value) / 100;
  zoomValue.textContent = `${zoomInput.value}%`;
  scheduleDraw();
});
document.getElementById("rotateLeft").addEventListener("click", () => {
  rotation -= 90;
  draw();
});
document.getElementById("rotateRight").addEventListener("click", () => {
  rotation += 90;
  draw();
});
document.getElementById("reset").addEventListener("click", () => {
  zoom = 1;
  rotation = 0;
  offsetX = 0;
  offsetY = 0;
  zoomInput.value = 100;
  zoomValue.textContent = "100%";
  draw();
});

// Đổi tọa độ màn hình sang tọa độ 1920 của khung.
function toCanvasPoint(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: ((event.clientX - rect.left) * SIZE) / rect.width,
    y: ((event.clientY - rect.top) * SIZE) / rect.height,
  };
}

// Tâm và khoảng cách của một hoặc hai ngón tay.
function measure() {
  const [a, b = a] = [...pointers.values()];
  return {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    distance: Math.hypot(a.x - b.x, a.y - b.y),
  };
}

// Ghi lại trạng thái mỗi khi số ngón tay thay đổi.
function startGesture() {
  drag = pointers.size
    ? { ...measure(), ox: offsetX, oy: offsetY, zoom }
    : null;
}

function inCircle(point) {
  return Math.hypot(point.x - CIRCLE.x, point.y - CIRCLE.y) <= CIRCLE.radius;
}

// Trên cảm ứng: chạm trong vòng tròn là chỉnh ảnh, chạm ngoài là cuộn trang.
canvas.addEventListener(
  "touchstart",
  (event) => {
    if (!photo) return;
    if (
      event.touches.length > 1 ||
      inCircle(toCanvasPoint(event.touches[0]))
    ) {
      event.preventDefault();
    }
  },
  { passive: false },
);
canvas.addEventListener(
  "touchmove",
  (event) => {
    if (drag && event.cancelable) event.preventDefault();
  },
  { passive: false },
);

canvas.addEventListener("pointerdown", (event) => {
  if (!photo || pointers.size >= 2) return;
  const point = toCanvasPoint(event);
  if (event.pointerType === "touch" && !pointers.size && !inCircle(point)) {
    return;
  }
  canvas.setPointerCapture(event.pointerId);
  pointers.set(event.pointerId, point);
  startGesture();
});

canvas.addEventListener("pointermove", (event) => {
  if (!drag || !pointers.has(event.pointerId)) return;
  pointers.set(event.pointerId, toCanvasPoint(event));
  const now = measure();
  let factor = 1;

  if (pointers.size === 2 && drag.distance > 0) {
    const min = Number(zoomInput.min) / 100;
    const max = Number(zoomInput.max || 100) / 100;
    zoom = Math.min(max, Math.max(min, (drag.zoom * now.distance) / drag.distance));
    factor = zoom / drag.zoom;
    zoomInput.value = Math.round(zoom * 100);
    zoomValue.textContent = `${zoomInput.value}%`;
  }

  // Phóng to quanh điểm giữa hai ngón tay.
  offsetX = now.x - CIRCLE.x - (drag.x - CIRCLE.x - drag.ox) * factor;
  offsetY = now.y - CIRCLE.y - (drag.y - CIRCLE.y - drag.oy) * factor;
  scheduleDraw();
});

function endPointer(event) {
  if (pointers.delete(event.pointerId)) startGesture();
}
canvas.addEventListener("pointerup", endPointer);
canvas.addEventListener("pointercancel", endPointer);
downloadButton.addEventListener("click", () => {
  if (!photo) return;

  downloadButton.disabled = true;
  statusText.textContent = "Đang xuất ảnh PNG...";

  try {
    const output = document.createElement("canvas");
    output.width = SIZE;
    output.height = SIZE;
    render(output.getContext("2d"), SIZE, background, photo, overlay);

    output.toBlob((blob) => {
      downloadButton.disabled = false;

      if (!blob) {
        // Fallback: thử dataURL nếu toBlob thất bại do bộ nhớ/định dạng
        try {
          const dataUrl = output.toDataURL("image/png");
          const link = document.createElement("a");
          link.href = dataUrl;
          link.download = "anh-tet-2027.png";
          document.body.appendChild(link);
          link.click();
          link.remove();
          statusText.textContent =
            "Đã xuất ảnh qua dự phòng. Kiểm tra thư mục tải xuống.";
        } catch (fallbackErr) {
          console.error(fallbackErr);
          statusText.textContent =
            "Không thể xuất ảnh (có thể do CORS hoặc thiếu RAM).";
        }
        return;
      }

      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "anh-tet-2027.png";
      link.rel = "noopener";
      document.body.appendChild(link);
      link.click();
      link.remove();

      // Trì hoãn revoke để trình duyệt kịp bắt đầu tải
      setTimeout(() => URL.revokeObjectURL(url), 15000);
      statusText.textContent = "Đã tạo ảnh PNG. Kiểm tra thư mục tải xuống.";
    }, "image/png");
  } catch (err) {
    downloadButton.disabled = false;
    console.error(err);
    statusText.textContent = "Lỗi bảo mật/CORS khi xuất ảnh từ Canvas.";
  }
});

draw();

/* const canvas = document.getElementById("editorCanvas");
const ctx = canvas.getContext("2d");
const photoInput = document.getElementById("photoInput");
const emptyState = document.getElementById("emptyState");
const zoomInput = document.getElementById("zoom");
const zoomValue = document.getElementById("zoomValue");
const downloadButton = document.getElementById("download");
const statusText = document.getElementById("status");
const reloadPhotoButton = document.getElementById("reloadPhoto");

// Hai lop khung do nguoi dung cung cap, cung kich thuoc 1920 x 1920.
const SIZE = 1920;
const CIRCLE = { x: 960, y: 960, radius: 772 };

// Canvas xem trước nhỏ hơn để điện thoại vẽ nhanh; ảnh tải về vẫn là 1920px.
const screenPixels = Math.round(
  Math.min(screen.width, screen.height) * (window.devicePixelRatio || 1),
);
const PREVIEW = Math.min(1080, Math.max(720, screenPixels));
canvas.width = PREVIEW;
canvas.height = PREVIEW;
// Chặn trình duyệt cuộn/zoom trang khi đang thao tác trên ảnh.
canvas.style.touchAction = "none";

let photo = null;
let background = null;
let overlay = null;
let previewBackground = null;
let previewOverlay = null;
let zoom = 1;
let rotation = 0;
let offsetX = 0;
let offsetY = 0;
let drag = null;
const pointers = new Map();

let previewPhoto = null;
let rafId = null;

function scheduleDraw() {
  if (rafId !== null) return;
  rafId = requestAnimationFrame(() => {
    rafId = null;
    draw();
  });
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (window.location.protocol !== "file:") {
      img.crossOrigin = "anonymous";
    }
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Không tải được ảnh: ${src}`));
    img.src = src;
  });
}

Promise.all([
  loadImage("assets/background.webp"),
  loadImage("assets/overlay.webp"),
])
  .then(([back, front]) => {
    background = back;
    overlay = front;
    // Thu nhỏ sẵn hai lớp khung, không phải co giãn lại ở mỗi khung hình.
    previewBackground = downscale(back, PREVIEW);
    previewOverlay = downscale(front, PREVIEW);
    draw();
  })
  .catch((err) => {
    console.error(err);
    statusText.textContent =
      "Không tải được hai lớp khung trong thư mục assets.";
  });

// Tạo bản sao thu nhỏ, cạnh dài nhất không quá maxSide.
function downscale(img, maxSide) {
  const ratio = Math.min(1, maxSide / Math.max(img.width, img.height));
  const copy = document.createElement("canvas");
  copy.width = Math.max(1, Math.round(img.width * ratio));
  copy.height = Math.max(1, Math.round(img.height * ratio));
  copy.getContext("2d").drawImage(img, 0, 0, copy.width, copy.height);
  return copy;
}

// Vẽ toàn bộ khung theo tọa độ 1920, lên canvas có kích thước bất kỳ.
function render(target, size, back, image, front) {
  target.setTransform(size / SIZE, 0, 0, size / SIZE, 0, 0);
  target.clearRect(0, 0, SIZE, SIZE);
  if (back) target.drawImage(back, 0, 0, SIZE, SIZE);

  // Anh nguoi dung chi hien thi ben trong vung tron.
  if (image) {
    target.save();
    target.beginPath();
    target.arc(CIRCLE.x, CIRCLE.y, CIRCLE.radius, 0, Math.PI * 2);
    target.clip();

    const baseScale = Math.max(
      (CIRCLE.radius * 2) / image.width,
      (CIRCLE.radius * 2) / image.height,
    );
    const scale = baseScale * zoom;
    target.translate(CIRCLE.x + offsetX, CIRCLE.y + offsetY);
    target.rotate((rotation * Math.PI) / 180);
    target.drawImage(
      image,
      (-image.width * scale) / 2,
      (-image.height * scale) / 2,
      image.width * scale,
      image.height * scale,
    );
    target.restore();
  }

  // Lop trang tri phia truoc luon nam tren anh.
  if (front) target.drawImage(front, 0, 0, SIZE, SIZE);
}

function draw() {
  render(ctx, PREVIEW, previewBackground, previewPhoto, previewOverlay);
}

function setEditorEnabled(enabled) {
  zoomInput.disabled = !enabled;
  document.getElementById("rotateLeft").disabled = !enabled;
  document.getElementById("rotateRight").disabled = !enabled;
  document.getElementById("reset").disabled = !enabled;
  downloadButton.disabled = !enabled;
  if (reloadPhotoButton) reloadPhotoButton.disabled = !enabled;
}

reloadPhotoButton?.addEventListener("click", () => {
  photoInput.value = "";
  photoInput.click();
});

photoInput.addEventListener("change", (event) => {
  const file = event.target.files && event.target.files[0];
  if (!file) return;
  if (!file.type.startsWith("image/")) {
    statusText.textContent = "Vui lòng chọn một tệp hình ảnh hợp lệ.";
    return;
  }
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    photo = img;
    previewPhoto = downscale(img, 1600);

    zoom = 1;
    rotation = 0;
    offsetX = 0;
    offsetY = 0;
    drag = null;
    pointers.clear();
    zoomInput.value = 100;
    zoomValue.textContent = "100%";
    emptyState.classList.add("hidden");
    setEditorEnabled(true);
    statusText.textContent =
      "Đã tải ảnh mới. Kéo ảnh để căn chỉnh trong hình tròn.";
    draw();
    URL.revokeObjectURL(url);
  };
  img.onerror = () => {
    statusText.textContent = "Không thể đọc ảnh này. Hãy thử một tệp khác.";
    URL.revokeObjectURL(url);
  };
  img.src = url;
});

function clearPhoto() {
  photo = null;
  previewPhoto = null;
  drag = null;
  zoom = 1;
  rotation = 0;
  offsetX = 0;
  offsetY = 0;
  photoInput.value = "";
  zoomInput.value = 100;
  zoomValue.textContent = "100%";
  emptyState.classList.remove("hidden");
  setEditorEnabled(false);
  statusText.textContent = "Đã xóa ảnh. Hãy chọn ảnh mới.";
  draw();
}

zoomInput.addEventListener("input", () => {
  zoom = Number(zoomInput.value) / 100;
  zoomValue.textContent = `${zoomInput.value}%`;
  scheduleDraw();
});
document.getElementById("rotateLeft").addEventListener("click", () => {
  rotation -= 90;
  draw();
});
document.getElementById("rotateRight").addEventListener("click", () => {
  rotation += 90;
  draw();
});
document.getElementById("reset").addEventListener("click", () => {
  zoom = 1;
  rotation = 0;
  offsetX = 0;
  offsetY = 0;
  zoomInput.value = 100;
  zoomValue.textContent = "100%";
  draw();
});

// Đổi tọa độ màn hình sang tọa độ 1920 của khung.
function toCanvasPoint(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: ((event.clientX - rect.left) * SIZE) / rect.width,
    y: ((event.clientY - rect.top) * SIZE) / rect.height,
  };
}

// Tâm và khoảng cách của một hoặc hai ngón tay.
function measure() {
  const [a, b = a] = [...pointers.values()];
  return {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    distance: Math.hypot(a.x - b.x, a.y - b.y),
  };
}

// Ghi lại trạng thái mỗi khi số ngón tay thay đổi.
function startGesture() {
  drag = pointers.size
    ? { ...measure(), ox: offsetX, oy: offsetY, zoom }
    : null;
}

canvas.addEventListener("pointerdown", (event) => {
  if (!photo || pointers.size >= 2) return;
  canvas.setPointerCapture(event.pointerId);
  pointers.set(event.pointerId, toCanvasPoint(event));
  startGesture();
});

canvas.addEventListener("pointermove", (event) => {
  if (!drag || !pointers.has(event.pointerId)) return;
  pointers.set(event.pointerId, toCanvasPoint(event));
  const now = measure();
  let factor = 1;

  if (pointers.size === 2 && drag.distance > 0) {
    const min = Number(zoomInput.min) / 100;
    const max = Number(zoomInput.max || 100) / 100;
    zoom = Math.min(max, Math.max(min, (drag.zoom * now.distance) / drag.distance));
    factor = zoom / drag.zoom;
    zoomInput.value = Math.round(zoom * 100);
    zoomValue.textContent = `${zoomInput.value}%`;
  }

  // Phóng to quanh điểm giữa hai ngón tay.
  offsetX = now.x - CIRCLE.x - (drag.x - CIRCLE.x - drag.ox) * factor;
  offsetY = now.y - CIRCLE.y - (drag.y - CIRCLE.y - drag.oy) * factor;
  scheduleDraw();
});

function endPointer(event) {
  if (pointers.delete(event.pointerId)) startGesture();
}
canvas.addEventListener("pointerup", endPointer);
canvas.addEventListener("pointercancel", endPointer);
downloadButton.addEventListener("click", () => {
  if (!photo) return;

  downloadButton.disabled = true;
  statusText.textContent = "Đang xuất ảnh PNG...";

  try {
    const output = document.createElement("canvas");
    output.width = SIZE;
    output.height = SIZE;
    render(output.getContext("2d"), SIZE, background, photo, overlay);

    output.toBlob((blob) => {
      downloadButton.disabled = false;

      if (!blob) {
        // Fallback: thử dataURL nếu toBlob thất bại do bộ nhớ/định dạng
        try {
          const dataUrl = output.toDataURL("image/png");
          const link = document.createElement("a");
          link.href = dataUrl;
          link.download = "anh-tet-2027.png";
          document.body.appendChild(link);
          link.click();
          link.remove();
          statusText.textContent =
            "Đã xuất ảnh qua dự phòng. Kiểm tra thư mục tải xuống.";
        } catch (fallbackErr) {
          console.error(fallbackErr);
          statusText.textContent =
            "Không thể xuất ảnh (có thể do CORS hoặc thiếu RAM).";
        }
        return;
      }

      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "anh-tet-2027.png";
      link.rel = "noopener";
      document.body.appendChild(link);
      link.click();
      link.remove();

      // Trì hoãn revoke để trình duyệt kịp bắt đầu tải
      setTimeout(() => URL.revokeObjectURL(url), 15000);
      statusText.textContent = "Đã tạo ảnh PNG. Kiểm tra thư mục tải xuống.";
    }, "image/png");
  } catch (err) {
    downloadButton.disabled = false;
    console.error(err);
    statusText.textContent = "Lỗi bảo mật/CORS khi xuất ảnh từ Canvas.";
  }
});

draw(); */
/* const canvas = document.getElementById("editorCanvas");
const ctx = canvas.getContext("2d");
const photoInput = document.getElementById("photoInput");
const emptyState = document.getElementById("emptyState");
const zoomInput = document.getElementById("zoom");
const zoomValue = document.getElementById("zoomValue");
const downloadButton = document.getElementById("download");
const statusText = document.getElementById("status");
const reloadPhotoButton = document.getElementById("reloadPhoto");

// Hai lop khung do nguoi dung cung cap, cung kich thuoc 1920 x 1920.
const SIZE = 1920;
const CIRCLE = { x: 960, y: 960, radius: 690 };
canvas.width = SIZE;
canvas.height = SIZE;

let photo = null;
let background = null;
let overlay = null;
let zoom = 1;
let rotation = 0;
let offsetX = 0;
let offsetY = 0;
let drag = null;

let previewPhoto = null;
let rafId = null;

function scheduleDraw() {
  if (rafId !== null) return;
  rafId = requestAnimationFrame(() => {
    rafId = null;
    draw();
  });
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (window.location.protocol !== "file:") {
      img.crossOrigin = "anonymous";
    }
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Không tải được ảnh: ${src}`));
    img.src = src;
  });
}

Promise.all([
  loadImage("assets/background.webp"),
  loadImage("assets/overlay.webp"),
])
  .then(([back, front]) => {
    background = back;
    overlay = front;
    draw();
  })
  .catch((err) => {
    console.error(err);
    statusText.textContent =
      "Không tải được hai lớp khung trong thư mục assets.";
  });

function draw() {
  ctx.clearRect(0, 0, SIZE, SIZE);
  if (background) ctx.drawImage(background, 0, 0, SIZE, SIZE);

  // Anh nguoi dung chi hien thi ben trong vung tron.
  
  if (photo) {
    const srcImg = drag && previewPhoto ? previewPhoto : photo;
    ctx.save();
    ctx.beginPath();
    ctx.arc(CIRCLE.x, CIRCLE.y, CIRCLE.radius, 0, Math.PI * 2);
    ctx.clip();

    const baseScale = Math.max(
      (CIRCLE.radius * 2) / srcImg.width,
      (CIRCLE.radius * 2) / srcImg.height,
    );
    const scale = baseScale * zoom;
    ctx.translate(CIRCLE.x + offsetX, CIRCLE.y + offsetY);
    ctx.rotate((rotation * Math.PI) / 180);
    ctx.drawImage(
      srcImg,
      (-srcImg.width * scale) / 2,
      (-srcImg.height * scale) / 2,
      srcImg.width * scale,
      srcImg.height * scale,
    );
    ctx.restore();
  }

  // Lop trang tri phia truoc luon nam tren anh.
  if (overlay) ctx.drawImage(overlay, 0, 0, SIZE, SIZE);
}

function setEditorEnabled(enabled) {
  zoomInput.disabled = !enabled;
  document.getElementById("rotateLeft").disabled = !enabled;
  document.getElementById("rotateRight").disabled = !enabled;
  document.getElementById("reset").disabled = !enabled;
  downloadButton.disabled = !enabled;
  if (reloadPhotoButton) reloadPhotoButton.disabled = !enabled;
}

reloadPhotoButton?.addEventListener("click", () => {
  photoInput.value = "";
  photoInput.click();
});

photoInput.addEventListener("change", (event) => {
  const file = event.target.files && event.target.files[0];
  if (!file) return;
  if (!file.type.startsWith("image/")) {
    statusText.textContent = "Vui lòng chọn một tệp hình ảnh hợp lệ.";
    return;
  }
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    photo = img;
    if (previewPhoto && typeof previewPhoto.close === "function")
      previewPhoto.close();
    previewPhoto = null;
    if (typeof createImageBitmap === "function") {
      const maxSide = Math.max(img.width, img.height);
      const ratio = maxSide > 2048 ? 2048 / maxSide : 1;
      createImageBitmap(img, {
        resizeWidth: Math.max(1, Math.round(img.width * ratio)),
        resizeHeight: Math.max(1, Math.round(img.height * ratio)),
        resizeQuality: "medium",
      })
        .then((bmp) => {
          previewPhoto = bmp;
        })
        .catch(() => {});
    }

    zoom = 1;
    rotation = 0;
    offsetX = 0;
    offsetY = 0;
    drag = null;
    zoomInput.value = 100;
    zoomValue.textContent = "100%";
    emptyState.classList.add("hidden");
    setEditorEnabled(true);
    statusText.textContent =
      "Đã tải ảnh mới. Kéo ảnh để căn chỉnh trong hình tròn.";
    draw();
    URL.revokeObjectURL(url);
  };
  img.onerror = () => {
    statusText.textContent = "Không thể đọc ảnh này. Hãy thử một tệp khác.";
    URL.revokeObjectURL(url);
  };
  img.src = url;
});

function clearPhoto() {
  photo = null;
  drag = null;
  zoom = 1;
  rotation = 0;
  offsetX = 0;
  offsetY = 0;
  photoInput.value = "";
  zoomInput.value = 100;
  zoomValue.textContent = "100%";
  emptyState.classList.remove("hidden");
  setEditorEnabled(false);
  statusText.textContent = "Đã xóa ảnh. Hãy chọn ảnh mới.";
  draw();
}

zoomInput.addEventListener("input", () => {
  zoom = Number(zoomInput.value) / 100;
  zoomValue.textContent = `${zoomInput.value}%`;
  scheduleDraw();
});
document.getElementById("rotateLeft").addEventListener("click", () => {
  rotation -= 90;
  draw();
});
document.getElementById("rotateRight").addEventListener("click", () => {
  rotation += 90;
  draw();
});
document.getElementById("reset").addEventListener("click", () => {
  zoom = 1;
  rotation = 0;
  offsetX = 0;
  offsetY = 0;
  zoomInput.value = 100;
  zoomValue.textContent = "100%";
  draw();
});

canvas.addEventListener("pointerdown", (event) => {
  if (!photo) return;
  canvas.setPointerCapture(event.pointerId);
  const rect = canvas.getBoundingClientRect();
  drag = {
    x: event.clientX,
    y: event.clientY,
    ox: offsetX,
    oy: offsetY,
    sx: SIZE / rect.width,
    sy: SIZE / rect.height,
  };
});
canvas.addEventListener("pointermove", (event) => {
  if (!drag) return;
  offsetX = drag.ox + (event.clientX - drag.x) * drag.sx;
  offsetY = drag.oy + (event.clientY - drag.y) * drag.sy;
  scheduleDraw();
});
canvas.addEventListener("pointerup", () => {
  drag = null;
});
canvas.addEventListener("pointercancel", () => {
  drag = null;
});
downloadButton.addEventListener("click", () => {
  if (!photo) return;

  downloadButton.disabled = true;
  statusText.textContent = "Đang xuất ảnh PNG...";

  try {
    canvas.toBlob((blob) => {
      downloadButton.disabled = false;

      if (!blob) {
        // Fallback: thử dataURL nếu toBlob thất bại do bộ nhớ/định dạng
        try {
          const prevDrag = drag;
          drag = null;
          draw();
          const dataUrl = canvas.toDataURL("image/png");
          const link = document.createElement("a");
          link.href = dataUrl;
          link.download = "anh-tet-2027.png";
          document.body.appendChild(link);
          link.click();
          link.remove();
          statusText.textContent =
            "Đã xuất ảnh qua dự phòng. Kiểm tra thư mục tải xuống.";
        } catch (fallbackErr) {
          console.error(fallbackErr);
          statusText.textContent =
            "Không thể xuất ảnh (có thể do CORS hoặc thiếu RAM).";
        }
        return;
      }

      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "anh-tet-2027.png";
      link.rel = "noopener";
      document.body.appendChild(link);
      link.click();
      link.remove();

      // Trì hoãn revoke để trình duyệt kịp bắt đầu tải
      setTimeout(() => URL.revokeObjectURL(url), 15000);
      statusText.textContent = "Đã tạo ảnh PNG. Kiểm tra thư mục tải xuống.";
    }, "image/png");
  } catch (err) {
    downloadButton.disabled = false;
    console.error(err);
    statusText.textContent = "Lỗi bảo mật/CORS khi xuất ảnh từ Canvas.";
  }
});

draw();
 */
/* const canvas = document.getElementById("editorCanvas");
const ctx = canvas.getContext("2d");
const photoInput = document.getElementById("photoInput");
const emptyState = document.getElementById("emptyState");
const zoomInput = document.getElementById("zoom");
const zoomValue = document.getElementById("zoomValue");
const downloadButton = document.getElementById("download");
const statusText = document.getElementById("status");
const reloadPhotoButton = document.getElementById("reloadPhoto");

// Hai lop khung do nguoi dung cung cap, cung kich thuoc 1920 x 1920.
const SIZE = 1920;
const CIRCLE = { x: 960, y: 960, radius: 690 };

// Canvas xem trước nhỏ hơn để điện thoại vẽ nhanh; ảnh tải về vẫn là 1920px.
const screenPixels = Math.round(
  Math.min(screen.width, screen.height) * (window.devicePixelRatio || 1),
);
const PREVIEW = Math.min(1080, Math.max(720, screenPixels));
canvas.width = PREVIEW;
canvas.height = PREVIEW;
// Chặn trình duyệt cuộn/zoom trang khi đang thao tác trên ảnh.
canvas.style.touchAction = "none";

let photo = null;
let background = null;
let overlay = null;
let previewBackground = null;
let previewOverlay = null;
let zoom = 1;
let rotation = 0;
let offsetX = 0;
let offsetY = 0;
let drag = null;
const pointers = new Map();

let previewPhoto = null;
let rafId = null;

function scheduleDraw() {
  if (rafId !== null) return;
  rafId = requestAnimationFrame(() => {
    rafId = null;
    draw();
  });
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (window.location.protocol !== "file:") {
      img.crossOrigin = "anonymous";
    }
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Không tải được ảnh: ${src}`));
    img.src = src;
  });
}

Promise.all([
  loadImage("assets/background.webp"),
  loadImage("assets/overlay.webp"),
])
  .then(([back, front]) => {
    background = back;
    overlay = front;
    // Thu nhỏ sẵn hai lớp khung, không phải co giãn lại ở mỗi khung hình.
    previewBackground = downscale(back, PREVIEW);
    previewOverlay = downscale(front, PREVIEW);
    draw();
  })
  .catch((err) => {
    console.error(err);
    statusText.textContent =
      "Không tải được hai lớp khung trong thư mục assets.";
  });

// Tạo bản sao thu nhỏ, cạnh dài nhất không quá maxSide.
function downscale(img, maxSide) {
  const ratio = Math.min(1, maxSide / Math.max(img.width, img.height));
  const copy = document.createElement("canvas");
  copy.width = Math.max(1, Math.round(img.width * ratio));
  copy.height = Math.max(1, Math.round(img.height * ratio));
  copy.getContext("2d").drawImage(img, 0, 0, copy.width, copy.height);
  return copy;
}

// Vẽ toàn bộ khung theo tọa độ 1920, lên canvas có kích thước bất kỳ.
function render(target, size, back, image, front) {
  target.setTransform(size / SIZE, 0, 0, size / SIZE, 0, 0);
  target.clearRect(0, 0, SIZE, SIZE);
  if (back) target.drawImage(back, 0, 0, SIZE, SIZE);

  // Anh nguoi dung chi hien thi ben trong vung tron.
  if (image) {
    target.save();
    target.beginPath();
    target.arc(CIRCLE.x, CIRCLE.y, CIRCLE.radius, 0, Math.PI * 2);
    target.clip();

    const baseScale = Math.max(
      (CIRCLE.radius * 2) / image.width,
      (CIRCLE.radius * 2) / image.height,
    );
    const scale = baseScale * zoom;
    target.translate(CIRCLE.x + offsetX, CIRCLE.y + offsetY);
    target.rotate((rotation * Math.PI) / 180);
    target.drawImage(
      image,
      (-image.width * scale) / 2,
      (-image.height * scale) / 2,
      image.width * scale,
      image.height * scale,
    );
    target.restore();
  }

  // Lop trang tri phia truoc luon nam tren anh.
  if (front) target.drawImage(front, 0, 0, SIZE, SIZE);
}

function draw() {
  render(ctx, PREVIEW, previewBackground, previewPhoto, previewOverlay);
}

function setEditorEnabled(enabled) {
  zoomInput.disabled = !enabled;
  document.getElementById("rotateLeft").disabled = !enabled;
  document.getElementById("rotateRight").disabled = !enabled;
  document.getElementById("reset").disabled = !enabled;
  downloadButton.disabled = !enabled;
  if (reloadPhotoButton) reloadPhotoButton.disabled = !enabled;
}

reloadPhotoButton?.addEventListener("click", () => {
  photoInput.value = "";
  photoInput.click();
});

photoInput.addEventListener("change", (event) => {
  const file = event.target.files && event.target.files[0];
  if (!file) return;
  if (!file.type.startsWith("image/")) {
    statusText.textContent = "Vui lòng chọn một tệp hình ảnh hợp lệ.";
    return;
  }
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    photo = img;
    previewPhoto = downscale(img, 1600);

    zoom = 1;
    rotation = 0;
    offsetX = 0;
    offsetY = 0;
    drag = null;
    pointers.clear();
    zoomInput.value = 100;
    zoomValue.textContent = "100%";
    emptyState.classList.add("hidden");
    setEditorEnabled(true);
    statusText.textContent =
      "Đã tải ảnh mới. Kéo ảnh để căn chỉnh trong hình tròn.";
    draw();
    URL.revokeObjectURL(url);
  };
  img.onerror = () => {
    statusText.textContent = "Không thể đọc ảnh này. Hãy thử một tệp khác.";
    URL.revokeObjectURL(url);
  };
  img.src = url;
});

function clearPhoto() {
  photo = null;
  previewPhoto = null;
  drag = null;
  zoom = 1;
  rotation = 0;
  offsetX = 0;
  offsetY = 0;
  photoInput.value = "";
  zoomInput.value = 100;
  zoomValue.textContent = "100%";
  emptyState.classList.remove("hidden");
  setEditorEnabled(false);
  statusText.textContent = "Đã xóa ảnh. Hãy chọn ảnh mới.";
  draw();
}

zoomInput.addEventListener("input", () => {
  zoom = Number(zoomInput.value) / 100;
  zoomValue.textContent = `${zoomInput.value}%`;
  scheduleDraw();
});
document.getElementById("rotateLeft").addEventListener("click", () => {
  rotation -= 90;
  draw();
});
document.getElementById("rotateRight").addEventListener("click", () => {
  rotation += 90;
  draw();
});
document.getElementById("reset").addEventListener("click", () => {
  zoom = 1;
  rotation = 0;
  offsetX = 0;
  offsetY = 0;
  zoomInput.value = 100;
  zoomValue.textContent = "100%";
  draw();
});

// Đổi tọa độ màn hình sang tọa độ 1920 của khung.
function toCanvasPoint(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: ((event.clientX - rect.left) * SIZE) / rect.width,
    y: ((event.clientY - rect.top) * SIZE) / rect.height,
  };
}

// Tâm và khoảng cách của một hoặc hai ngón tay.
function measure() {
  const [a, b = a] = [...pointers.values()];
  return {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    distance: Math.hypot(a.x - b.x, a.y - b.y),
  };
}

// Ghi lại trạng thái mỗi khi số ngón tay thay đổi.
function startGesture() {
  drag = pointers.size
    ? { ...measure(), ox: offsetX, oy: offsetY, zoom }
    : null;
}

canvas.addEventListener("pointerdown", (event) => {
  if (!photo || pointers.size >= 2) return;
  canvas.setPointerCapture(event.pointerId);
  pointers.set(event.pointerId, toCanvasPoint(event));
  startGesture();
});

canvas.addEventListener("pointermove", (event) => {
  if (!drag || !pointers.has(event.pointerId)) return;
  pointers.set(event.pointerId, toCanvasPoint(event));
  const now = measure();
  let factor = 1;

  if (pointers.size === 2 && drag.distance > 0) {
    const min = Number(zoomInput.min) / 100;
    const max = Number(zoomInput.max || 100) / 100;
    zoom = Math.min(max, Math.max(min, (drag.zoom * now.distance) / drag.distance));
    factor = zoom / drag.zoom;
    zoomInput.value = Math.round(zoom * 100);
    zoomValue.textContent = `${zoomInput.value}%`;
  }

  // Phóng to quanh điểm giữa hai ngón tay.
  offsetX = now.x - CIRCLE.x - (drag.x - CIRCLE.x - drag.ox) * factor;
  offsetY = now.y - CIRCLE.y - (drag.y - CIRCLE.y - drag.oy) * factor;
  scheduleDraw();
});

function endPointer(event) {
  if (pointers.delete(event.pointerId)) startGesture();
}
canvas.addEventListener("pointerup", endPointer);
canvas.addEventListener("pointercancel", endPointer);
downloadButton.addEventListener("click", () => {
  if (!photo) return;

  downloadButton.disabled = true;
  statusText.textContent = "Đang xuất ảnh PNG...";

  try {
    const output = document.createElement("canvas");
    output.width = SIZE;
    output.height = SIZE;
    render(output.getContext("2d"), SIZE, background, photo, overlay);

    output.toBlob((blob) => {
      downloadButton.disabled = false;

      if (!blob) {
        // Fallback: thử dataURL nếu toBlob thất bại do bộ nhớ/định dạng
        try {
          const dataUrl = output.toDataURL("image/png");
          const link = document.createElement("a");
          link.href = dataUrl;
          link.download = "anh-tet-2027.png";
          document.body.appendChild(link);
          link.click();
          link.remove();
          statusText.textContent =
            "Đã xuất ảnh qua dự phòng. Kiểm tra thư mục tải xuống.";
        } catch (fallbackErr) {
          console.error(fallbackErr);
          statusText.textContent =
            "Không thể xuất ảnh (có thể do CORS hoặc thiếu RAM).";
        }
        return;
      }

      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "anh-tet-2027.png";
      link.rel = "noopener";
      document.body.appendChild(link);
      link.click();
      link.remove();

      // Trì hoãn revoke để trình duyệt kịp bắt đầu tải
      setTimeout(() => URL.revokeObjectURL(url), 15000);
      statusText.textContent = "Đã tạo ảnh PNG. Kiểm tra thư mục tải xuống.";
    }, "image/png");
  } catch (err) {
    downloadButton.disabled = false;
    console.error(err);
    statusText.textContent = "Lỗi bảo mật/CORS khi xuất ảnh từ Canvas.";
  }
});

draw(); */