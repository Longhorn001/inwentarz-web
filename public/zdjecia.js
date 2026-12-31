// Miniatura do Firestore: dłuższy bok do 480 px, JPEG do ok. 50 KB. To samo robi Android (ui/Photos.kt).
const SIDE = 480;
const LIMIT = 50_000;

const toBlob = (canvas, quality) => new Promise((resolve, reject) =>
  canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Przeglądarka nie zapisała zdjęcia"))), "image/jpeg", quality));

const toBase64 = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(",") + 1));
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

/** Plik ze zdjęciem → miniatura JPEG w base64. */
export async function thumbnail(file) {
  let image;
  try {
    image = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error(`Przeglądarka nie otwiera tego pliku (${file.type || "nieznany typ"}). Użyj JPG, PNG albo WebP.`);
  }
  const scale = Math.min(1, SIDE / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const pen = canvas.getContext("2d");
  pen.fillStyle = "#fff";
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  let blob;
  for (const quality of [0.8, 0.65, 0.5, 0.35]) {
    blob = await toBlob(canvas, quality);
    if (blob.size <= LIMIT) break;
  }
  return toBase64(blob);
}
