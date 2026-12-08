/** Accommodation-request SLA published on the accessibility statement. */
export const ACCESSIBILITY_RESPONSE_BUSINESS_DAYS = 5;

/** Checklist offered to hosts; values are stored as-is in Property.accessibilityFeatures. */
export const ACCESSIBILITY_FEATURE_OPTIONS = [
  "Acceso sin escalones",
  "Baño adaptado",
  "Ascensor",
  "Puertas anchas",
  "Rampa de acceso",
  "Estacionamiento accesible",
  "Barras de apoyo",
  "Ducha a nivel de piso",
] as const;

export const ACCESSIBILITY_REQUEST_LIMITS = {
  name: 120,
  email: 254,
  message: 2000,
  propertyId: 64,
} as const;
export const ACCESSIBILITY_REQUEST_MIN_MESSAGE = 10;

export interface AccessibilityRequestInput {
  name: string;
  email: string;
  message: string;
  propertyId: string | null;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Validates an untrusted accommodation-request payload; throws TypeError/RangeError with a user-safe message. */
export function parseAccessibilityRequest(body: unknown): AccessibilityRequestInput {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new TypeError("Invalid request payload.");
  }
  const raw = body as Record<string, unknown>;
  const text = (key: string) => (typeof raw[key] === "string" ? (raw[key] as string).trim() : "");
  const name = text("name");
  const email = text("email").toLowerCase();
  const message = text("message");
  const propertyId = text("propertyId");
  if (name.length < 2 || name.length > ACCESSIBILITY_REQUEST_LIMITS.name) {
    throw new RangeError("Name is required (2-120 characters).");
  }
  if (email.length > ACCESSIBILITY_REQUEST_LIMITS.email || !EMAIL_PATTERN.test(email)) {
    throw new RangeError("A valid email is required.");
  }
  if (
    message.length < ACCESSIBILITY_REQUEST_MIN_MESSAGE ||
    message.length > ACCESSIBILITY_REQUEST_LIMITS.message
  ) {
    throw new RangeError("Message is required (10-2000 characters).");
  }
  if (propertyId.length > ACCESSIBILITY_REQUEST_LIMITS.propertyId) {
    throw new RangeError("Invalid property reference.");
  }
  return { name, email, message, propertyId: propertyId || null };
}

/** Adds business days (Mon-Fri, UTC) to a date; holidays are not modelled. */
export function addBusinessDays(from: Date, days: number): Date {
  const result = new Date(from.getTime());
  let remaining = days;
  while (remaining > 0) {
    result.setUTCDate(result.getUTCDate() + 1);
    const day = result.getUTCDay();
    if (day !== 0 && day !== 6) remaining -= 1;
  }
  return result;
}
