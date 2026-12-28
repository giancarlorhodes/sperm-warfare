/**
 * Shared distance formatting for the HUD and the result summary.
 *
 * Distances are whole world units with thousands separators. A positive
 * distance below one world unit reads "<1 wu", never "0 wu": 0 is reserved
 * for actual contact, so a swimmer 0.017 wu short of the membrane is not shown
 * as touching it. Values that round up to 1 (0.5–1) also read "<1 wu".
 */
export function formatDistance(wu: number): string {
  if (!(wu > 0)) return '0 wu';
  if (wu < 1) return '<1 wu';
  return `${Math.round(wu).toLocaleString('en-US')} wu`;
}
