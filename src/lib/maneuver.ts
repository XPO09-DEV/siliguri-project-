import type { RouteStep, TravelMode } from '../types';

export type ManeuverIcon =
  | 'depart' | 'arrive' | 'straight' | 'left' | 'right' | 'slight-left' | 'slight-right'
  | 'sharp-left' | 'sharp-right' | 'uturn' | 'roundabout' | 'merge' | 'fork-left' | 'fork-right';

const dir = (m?: string) => (m ? m.replace('slight ', 'slightly ').replace('sharp ', 'sharply ') : '');

export function maneuverIcon(step: RouteStep): ManeuverIcon {
  const { type, modifier } = step;
  if (type === 'depart') return 'depart';
  if (type === 'arrive') return 'arrive';
  if (type === 'roundabout' || type === 'rotary' || type === 'roundabout turn' || type === 'exit roundabout' || type === 'exit rotary') return 'roundabout';
  if (type === 'merge') return 'merge';
  if (type === 'fork') return modifier?.includes('left') ? 'fork-left' : 'fork-right';
  switch (modifier) {
    case 'left': return 'left';
    case 'right': return 'right';
    case 'slight left': return 'slight-left';
    case 'slight right': return 'slight-right';
    case 'sharp left': return 'sharp-left';
    case 'sharp right': return 'sharp-right';
    case 'uturn': return 'uturn';
    default: return 'straight';
  }
}

/** Human, Google-style instruction: "Turn left onto Hill Cart Road". */
export function instructionFor(step: RouteStep, mode: TravelMode, destinationName?: string): string {
  const road = step.name ? ` onto ${step.name}` : '';
  const on = step.name ? ` on ${step.name}` : '';
  const verb = mode === 'drive' ? 'Head' : mode === 'bike' ? 'Cycle' : 'Walk';
  switch (step.type) {
    case 'depart': return `${verb} ${step.modifier ? `${dir(step.modifier)} ` : ''}${step.name ? `on ${step.name}` : ''}`.replace(/\s+/g, ' ').trim();
    case 'arrive': return destinationName ? `Arrive at ${destinationName}` : 'You have arrived';
    case 'roundabout':
    case 'rotary':
    case 'roundabout turn': return step.exit ? `At the roundabout, take exit ${step.exit}${road}` : `Enter the roundabout${road}`;
    case 'exit roundabout':
    case 'exit rotary': return `Exit the roundabout${road}`;
    case 'on ramp': return `Take the ramp${step.modifier ? ` to the ${dir(step.modifier)}` : ''}${road}`;
    case 'off ramp': return `Take the exit${step.modifier ? ` to the ${dir(step.modifier)}` : ''}${road}`;
    case 'use lane': return `Continue in your lane${on}`;
    case 'notification': return `Continue${on || ' straight'}`;
    case 'merge': return `Merge ${dir(step.modifier) || 'ahead'}${road}`;
    case 'fork': return `Keep ${step.modifier?.includes('left') ? 'left' : 'right'} at the fork${road}`;
    case 'end of road': return `At the end of the road, turn ${dir(step.modifier)}${road}`;
    case 'continue': return step.modifier === 'uturn' ? 'Make a U-turn' : `Continue ${dir(step.modifier) === 'straight' ? 'straight' : dir(step.modifier)}${on}`.replace(/\s+/g, ' ').trim();
    case 'new name': return `Continue${on || ' straight'}`;
    default:
      if (step.modifier === 'uturn') return 'Make a U-turn';
      if (step.modifier === 'straight') return `Continue straight${on}`;
      return step.modifier ? `Turn ${dir(step.modifier)}${road}` : `Continue${on || ' straight'}`;
  }
}
