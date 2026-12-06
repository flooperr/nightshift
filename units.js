const METERS_PER_MILE = 1609.344;

export const speedInMph = metersPerSecond => Math.round(metersPerSecond * 3600 / METERS_PER_MILE);
export const mphToMetersPerSecond = mph => mph * METERS_PER_MILE / 3600;
export const distanceInMiles = meters => (meters / METERS_PER_MILE).toFixed(2);
