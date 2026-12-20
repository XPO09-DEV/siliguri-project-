import type { CategoryId } from '../types';

export interface CategoryMeta { id: CategoryId; label: string; emoji: string; color: string }

// Google-Maps-like category palette
export const CATEGORIES: CategoryMeta[] = [
  { id: 'restaurant', label: 'Restaurants', emoji: '🍽️', color: '#e8710a' },
  { id: 'cafe', label: 'Cafés', emoji: '☕', color: '#a5632a' },
  { id: 'street', label: 'Street food', emoji: '🥟', color: '#d93025' },
  { id: 'park', label: 'Parks', emoji: '🌳', color: '#188038' },
  { id: 'mall', label: 'Malls', emoji: '🛍️', color: '#1a73e8' },
  { id: 'market', label: 'Markets', emoji: '🧺', color: '#9334e6' },
  { id: 'temple', label: 'Temples', emoji: '🛕', color: '#b06000' },
  { id: 'sight', label: 'Sights', emoji: '🎭', color: '#c5221f' },
  { id: 'hotel', label: 'Hotels', emoji: '🏨', color: '#007b83' },
  { id: 'hospital', label: 'Hospitals', emoji: '🏥', color: '#d93025' },
  { id: 'transit', label: 'Transport', emoji: '🚉', color: '#185abc' },
  { id: 'edu', label: 'Education', emoji: '🎓', color: '#5f6368' },
];

export const CATEGORY_BY_ID = Object.fromEntries(CATEGORIES.map((c) => [c.id, c])) as Record<CategoryId, CategoryMeta>;
export const priceLabel = (p: number) => (p === 0 ? 'Free / varies' : '₹'.repeat(p));
