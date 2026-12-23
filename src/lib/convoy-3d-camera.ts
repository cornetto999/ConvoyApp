export type Camera3D = { pitch: number; bearing: number };

export const defaultCamera3D: Camera3D = { pitch: 55, bearing: -24 };
export const BUILDING_ZOOM = 16.8;
const cameraKey = "convoy.3d.camera.v1";

function validCamera(value: unknown): Camera3D | null {
  if (!value || typeof value !== "object") return null;
  const { pitch, bearing } = value as Partial<Camera3D>;
  if (typeof pitch !== "number" || !Number.isFinite(pitch) || pitch < 0 || pitch > 85
    || typeof bearing !== "number" || !Number.isFinite(bearing)) return null;
  return { pitch, bearing: ((bearing + 180) % 360 + 360) % 360 - 180 };
}

export function readCamera3D(): Camera3D {
  try {
    return validCamera(JSON.parse(localStorage.getItem(cameraKey) ?? "null")) ?? { ...defaultCamera3D };
  } catch {
    return { ...defaultCamera3D };
  }
}

export function saveCamera3D(camera: Camera3D): void {
  const valid = validCamera(camera);
  if (!valid) return;
  try {
    localStorage.setItem(cameraKey, JSON.stringify(valid));
  } catch {
    // The map still works when browser storage is unavailable.
  }
}
