import type { ConvoyFix } from "@/lib/convoy-position";

const MIN_FOLLOW_SPEED_KPH = 2;

function normalizeHeading(heading: number) {
  return (heading % 360 + 360) % 360;
}

export function bearingBetween(from: ConvoyFix, to: ConvoyFix) {
  const radians = Math.PI / 180;
  const latitude1 = from.lat * radians;
  const latitude2 = to.lat * radians;
  const longitudeDifference = (to.lng - from.lng) * radians;
  const y = Math.sin(longitudeDifference) * Math.cos(latitude2);
  const x = Math.cos(latitude1) * Math.sin(latitude2)
    - Math.sin(latitude1) * Math.cos(latitude2) * Math.cos(longitudeDifference);
  return normalizeHeading(Math.atan2(y, x) * 180 / Math.PI);
}

/** Prefer the phone's course while moving, then derive it from successive GPS fixes. */
export function getFollowHeading(
  fix: ConvoyFix,
  previousFix: ConvoyFix | null,
  lastHeading: number | null,
) {
  if (fix.heading !== null && (fix.speed === null || fix.speed >= MIN_FOLLOW_SPEED_KPH)) {
    return normalizeHeading(fix.heading);
  }

  if (previousFix && fix.timestamp > previousFix.timestamp) {
    const latitudeDifference = (fix.lat - previousFix.lat) * Math.PI / 180;
    const longitudeDifference = (fix.lng - previousFix.lng) * Math.PI / 180;
    const latitude1 = previousFix.lat * Math.PI / 180;
    const latitude2 = fix.lat * Math.PI / 180;
    const arc = Math.sin(latitudeDifference / 2) ** 2
      + Math.cos(latitude1) * Math.cos(latitude2) * Math.sin(longitudeDifference / 2) ** 2;
    const distance = 12_742_000 * Math.asin(Math.sqrt(Math.min(arc, 1)));
    const elapsedSeconds = (fix.timestamp - previousFix.timestamp) / 1000;
    const minimumDistance = Math.max(5, Math.min(previousFix.accuracy, fix.accuracy) * 0.5);
    if (distance >= minimumDistance && distance / elapsedSeconds * 3.6 >= MIN_FOLLOW_SPEED_KPH) {
      return bearingBetween(previousFix, fix);
    }
  }

  return lastHeading === null ? null : normalizeHeading(lastHeading);
}

export function movedEnoughToUpdateHeading(previousFix: ConvoyFix | null, fix: ConvoyFix) {
  if (!previousFix || fix.timestamp <= previousFix.timestamp) return false;
  const radians = Math.PI / 180;
  const latitudeDifference = (fix.lat - previousFix.lat) * radians;
  const longitudeDifference = (fix.lng - previousFix.lng) * radians;
  const latitude1 = previousFix.lat * radians;
  const latitude2 = fix.lat * radians;
  const arc = Math.sin(latitudeDifference / 2) ** 2
    + Math.cos(latitude1) * Math.cos(latitude2) * Math.sin(longitudeDifference / 2) ** 2;
  const distance = 12_742_000 * Math.asin(Math.sqrt(Math.min(arc, 1)));
  return distance >= Math.max(5, Math.min(previousFix.accuracy, fix.accuracy) * 0.5);
}

export function headingDifference(a: number, b: number) {
  return Math.abs(((normalizeHeading(a) - normalizeHeading(b) + 540) % 360) - 180);
}
