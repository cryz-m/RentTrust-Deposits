export const PROPERTY_TYPE_LABELS: Record<string, string> = {
  HOTEL: "Hotel",
  AIRBNB: "Airbnb",
  VACATION_RENTAL: "Alquiler vacacional",
  OTHER: "Otro",
};

export const propertyTypeLabel = (type: string) => PROPERTY_TYPE_LABELS[type] ?? type;
